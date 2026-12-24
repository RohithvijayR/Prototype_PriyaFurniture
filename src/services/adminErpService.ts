import { httpsCallable } from 'firebase/functions';
import { PRODUCTS } from '../data/catalogue';
import { getFirebaseAuth, getFirebaseFunctions } from '../lib/firebase/client';
import { buildProductDocId } from '../lib/firebase/collections';
import type {
  AdminAccountingSummary,
  AdminBusinessSettingsRecord,
  AdminCustomerRecord,
  AdminDashboardData,
  AdminEnquiryRecord,
  AdminInventoryItemRecord,
  AdminInvoiceRecord,
  AdminJobCardRecord,
  AdminLedgerEntryRecord,
  AdminMergedProduct,
  AdminOrderRecord,
  AdminProductOverrideRecord,
  AdminQuotationRecord,
  AdminQuotationVersionRecord,
  AdjustAdminInventoryStockInput,
  ConvertQuotationToOrderInput,
  CreateAdminEnquiryInput,
  CreateAdminInvoiceInput,
  CreateQuotationVersionInput,
  RecordAdminInvoicePaymentInput,
  RecordQuotationSendInput,
  UpdateAdminEnquiryInput,
  UpdateAdminOrderInput,
  UpdateQuotationStatusInput,
  UpsertAdminCustomerInput,
  UpsertAdminInventoryItemInput,
  UpsertAdminJobCardInput,
  UpsertAdminLedgerEntryInput,
  UpsertAdminProductInput,
} from '../types/adminErp';
import { resolvePublicAsset } from '../utils/assetPath';

export type AdminErpErrorCode =
  | 'backend-unavailable'
  | 'unauthenticated'
  | 'permission-denied'
  | 'validation'
  | 'precondition-failed'
  | 'not-found'
  | 'already-exists'
  | 'unknown';

export class AdminErpError extends Error {
  readonly code: AdminErpErrorCode;

  constructor(code: AdminErpErrorCode, message: string) {
    super(message);
    this.name = 'AdminErpError';
    this.code = code;
  }
}

export function classifyAdminErpError(error: unknown): AdminErpError {
  if (error instanceof AdminErpError) return error;

  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code).toLowerCase()
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lowerMessage = rawMessage.toLowerCase();

  if (rawCode === 'functions/unauthenticated' || rawCode === 'unauthenticated') {
    return new AdminErpError(
      'unauthenticated',
      'Your ERP session is not authenticated. Please sign in again.'
    );
  }
  if (rawCode === 'functions/permission-denied' || rawCode === 'permission-denied') {
    return new AdminErpError(
      'permission-denied',
      rawMessage || 'Your verified ERP role does not permit this operation.'
    );
  }
  if (rawCode === 'functions/invalid-argument' || rawCode === 'invalid-argument') {
    return new AdminErpError('validation', rawMessage || 'Please check the entered details.');
  }
  if (rawCode === 'functions/failed-precondition' || rawCode === 'failed-precondition') {
    return new AdminErpError(
      'precondition-failed',
      rawMessage || 'This action cannot be completed in the current record state.'
    );
  }
  if (rawCode === 'functions/already-exists' || rawCode === 'already-exists') {
    return new AdminErpError('already-exists', rawMessage || 'This record already exists.');
  }
  if (
    rawCode === 'functions/unavailable' ||
    rawCode === 'functions/not-found' ||
    (rawCode === 'functions/internal' &&
      (lowerMessage === 'internal' || lowerMessage.includes('cors') || lowerMessage.includes('fetch'))) ||
    lowerMessage.includes('failed to fetch') ||
    lowerMessage.includes('network') ||
    lowerMessage.includes('cors') ||
    lowerMessage.includes('err_connection_refused')
  ) {
    return new AdminErpError(
      'backend-unavailable',
      'The ERP Cloud Functions backend is not currently deployed or reachable for this environment. Deploy `functions/` or run the Firebase Emulator Suite to load live records.'
    );
  }

  return new AdminErpError(
    'unknown',
    rawMessage || 'Unable to reach the ERP backend right now. Please try again.'
  );
}

async function invokeAdminCallable<TRequest, TResponse>(
  functionName: string,
  payload: TRequest
): Promise<TResponse> {
  const auth = getFirebaseAuth();
  const functionsInstance = getFirebaseFunctions();

  if (!auth || !functionsInstance) {
    throw new AdminErpError(
      'backend-unavailable',
      'Firebase Functions client is unavailable in this environment. Verify Firebase configuration and App Check settings.'
    );
  }

  if (!auth.currentUser) {
    throw new AdminErpError(
      'unauthenticated',
      'Sign in with a verified internal ERP account to access this module.'
    );
  }

  try {
    const callable = httpsCallable<TRequest, TResponse>(functionsInstance, functionName);
    const result = await callable(payload);
    return result.data;
  } catch (error) {
    throw classifyAdminErpError(error);
  }
}

export function fetchAdminDashboardData(): Promise<AdminDashboardData> {
  return invokeAdminCallable<Record<string, never>, AdminDashboardData>('getAdminDashboardData', {});
}

export function fetchAdminCustomers(): Promise<{ items: AdminCustomerRecord[] }> {
  return invokeAdminCallable<Record<string, never>, { items: AdminCustomerRecord[] }>(
    'listAdminCustomers',
    {}
  );
}

export function saveAdminCustomer(
  input: UpsertAdminCustomerInput
): Promise<{ customer: AdminCustomerRecord }> {
  return invokeAdminCallable<UpsertAdminCustomerInput, { customer: AdminCustomerRecord }>(
    'upsertAdminCustomer',
    input
  );
}

export function fetchAdminProductOverrides(): Promise<{ items: AdminProductOverrideRecord[] }> {
  return invokeAdminCallable<Record<string, never>, { items: AdminProductOverrideRecord[] }>(
    'listAdminProductOverrides',
    {}
  );
}

export function saveAdminProductOverride(
  input: UpsertAdminProductInput
): Promise<{ product: AdminProductOverrideRecord }> {
  return invokeAdminCallable<UpsertAdminProductInput, { product: AdminProductOverrideRecord }>(
    'upsertAdminProductOverride',
    input
  );
}

/**
 * Merges the authoritative 59-product static catalogue (`src/data/catalogue.ts`) with any
 * Firestore `/products/{compositeId}` overlays or additions so the storefront catalogue remains
 * the single source of truth without creating conflicting product databases.
 */
export function mergeCatalogueWithOverrides(
  overrides: readonly AdminProductOverrideRecord[]
): AdminMergedProduct[] {
  const overrideMap = new Map<string, AdminProductOverrideRecord>(
    overrides.map((item) => [item.id, item])
  );
  const merged: AdminMergedProduct[] = [];
  const consumedIds = new Set<string>();

  for (const product of PRODUCTS) {
    const compositeId = buildProductDocId(product.categoryId, product.productCode);
    const override = overrideMap.get(compositeId);
    consumedIds.add(compositeId);

    const staticImagePaths = product.images.map((img) => img.url);
    if (override) {
      merged.push({
        ...override,
        imagePaths: override.imagePaths.length > 0 ? override.imagePaths : staticImagePaths,
        primaryImageUrl:
          override.imagePaths[0]
            ? resolvePublicAsset(override.imagePaths[0])
            : product.images[0]?.url ?? null,
        recordOrigin: 'catalogue_with_override',
      });
    } else {
      merged.push({
        id: compositeId,
        slug: product.slug,
        productCode: product.productCode,
        categoryId: product.categoryId,
        categoryLabel: product.categoryLabel,
        name: product.name,
        description: product.description,
        features: [...product.features],
        specifications: (product.specifications ?? []).map((s) => ({ ...s })),
        imagePaths: staticImagePaths,
        indicativeBaseRateInr:
          typeof product.baseReferenceRate === 'number' ? product.baseReferenceRate : null,
        pricingMode:
          typeof product.baseReferenceRate === 'number'
            ? 'indicative_starting_from'
            : 'quote_only',
        isCustomizable: true,
        customizationOptions: [
          'Upholstery leatherette colour customisation',
          'Frame finish & chrome / wood options',
          'Custom salon dimensions on bulk orders',
        ],
        isActive: true,
        featured: Boolean(product.featured),
        updatedByUid: '',
        updatedAtIso: null,
        recordOrigin: 'static_catalogue',
        primaryImageUrl: product.images[0]?.url ?? null,
      });
    }
  }

  for (const override of overrides) {
    if (!consumedIds.has(override.id)) {
      merged.push({
        ...override,
        primaryImageUrl: override.imagePaths[0] ? resolvePublicAsset(override.imagePaths[0]) : null,
        recordOrigin: 'firestore_addition',
      });
    }
  }

  return merged;
}

export function fetchAdminEnquiries(): Promise<{ items: AdminEnquiryRecord[] }> {
  return invokeAdminCallable<Record<string, never>, { items: AdminEnquiryRecord[] }>(
    'listAdminEnquiries',
    {}
  );
}

export function createAdminEnquiry(
  input: CreateAdminEnquiryInput
): Promise<{ enquiry: AdminEnquiryRecord }> {
  return invokeAdminCallable<CreateAdminEnquiryInput, { enquiry: AdminEnquiryRecord }>(
    'createAdminEnquiry',
    input
  );
}

export function updateAdminEnquiry(
  input: UpdateAdminEnquiryInput
): Promise<{ enquiry: AdminEnquiryRecord }> {
  return invokeAdminCallable<UpdateAdminEnquiryInput, { enquiry: AdminEnquiryRecord }>(
    'updateAdminEnquiry',
    input
  );
}

export function convertEnquiryToQuotation(
  enquiryId: string
): Promise<{ enquiry: AdminEnquiryRecord; quotation: AdminQuotationRecord }> {
  return invokeAdminCallable<
    { enquiryId: string },
    { enquiry: AdminEnquiryRecord; quotation: AdminQuotationRecord }
  >('convertEnquiryToQuotation', { enquiryId });
}

export function fetchAdminQuotations(): Promise<{ items: AdminQuotationRecord[] }> {
  return invokeAdminCallable<Record<string, never>, { items: AdminQuotationRecord[] }>(
    'listAdminQuotations',
    {}
  );
}

export function createAdminQuotationVersion(
  input: CreateQuotationVersionInput
): Promise<{ quotation: AdminQuotationRecord; version: AdminQuotationVersionRecord }> {
  return invokeAdminCallable<
    CreateQuotationVersionInput,
    { quotation: AdminQuotationRecord; version: AdminQuotationVersionRecord }
  >('createAdminQuotationVersion', input);
}

export function updateAdminQuotationStatus(
  input: UpdateQuotationStatusInput
): Promise<{ quotation: AdminQuotationRecord }> {
  return invokeAdminCallable<UpdateQuotationStatusInput, { quotation: AdminQuotationRecord }>(
    'updateAdminQuotationStatus',
    input
  );
}

export function addAdminQuotationNote(
  quotationRequestId: string,
  note: string
): Promise<{ quotation: AdminQuotationRecord }> {
  return invokeAdminCallable<
    { quotationRequestId: string; note: string },
    { quotation: AdminQuotationRecord }
  >('addAdminQuotationNote', { quotationRequestId, note });
}

export function recordAdminQuotationSent(
  input: RecordQuotationSendInput
): Promise<{ quotation: AdminQuotationRecord }> {
  return invokeAdminCallable<RecordQuotationSendInput, { quotation: AdminQuotationRecord }>(
    'recordAdminQuotationSent',
    input
  );
}

export function fetchAdminOrders(): Promise<{ items: AdminOrderRecord[] }> {
  return invokeAdminCallable<Record<string, never>, { items: AdminOrderRecord[] }>(
    'listAdminOrders',
    {}
  );
}

export function convertQuotationToOrder(
  input: ConvertQuotationToOrderInput
): Promise<{ order: AdminOrderRecord }> {
  return invokeAdminCallable<ConvertQuotationToOrderInput, { order: AdminOrderRecord }>(
    'convertQuotationToOrder',
    input
  );
}

export function updateAdminOrder(
  input: UpdateAdminOrderInput
): Promise<{ order: AdminOrderRecord }> {
  return invokeAdminCallable<UpdateAdminOrderInput, { order: AdminOrderRecord }>(
    'updateAdminOrder',
    input
  );
}

export function fetchAdminBusinessSettings(): Promise<{ settings: AdminBusinessSettingsRecord }> {
  return invokeAdminCallable<Record<string, never>, { settings: AdminBusinessSettingsRecord }>(
    'getAdminBusinessSettings',
    {}
  );
}

export function saveAdminBusinessSettings(
  input: AdminBusinessSettingsRecord
): Promise<{ settings: AdminBusinessSettingsRecord }> {
  return invokeAdminCallable<AdminBusinessSettingsRecord, { settings: AdminBusinessSettingsRecord }>(
    'updateAdminBusinessSettings',
    input
  );
}

export function fetchAdminInventory(): Promise<{ items: AdminInventoryItemRecord[] }> {
  return invokeAdminCallable<Record<string, never>, { items: AdminInventoryItemRecord[] }>(
    'listAdminInventory',
    {}
  );
}

export function saveAdminInventoryItem(
  input: UpsertAdminInventoryItemInput
): Promise<{ item: AdminInventoryItemRecord }> {
  return invokeAdminCallable<UpsertAdminInventoryItemInput, { item: AdminInventoryItemRecord }>(
    'upsertAdminInventoryItem',
    input
  );
}

export function adjustAdminInventoryStock(
  input: AdjustAdminInventoryStockInput
): Promise<{ item: AdminInventoryItemRecord }> {
  return invokeAdminCallable<AdjustAdminInventoryStockInput, { item: AdminInventoryItemRecord }>(
    'adjustAdminInventoryStock',
    input
  );
}

export function fetchAdminJobCards(): Promise<{ items: AdminJobCardRecord[] }> {
  return invokeAdminCallable<Record<string, never>, { items: AdminJobCardRecord[] }>(
    'listAdminJobCards',
    {}
  );
}

export function saveAdminJobCard(
  input: UpsertAdminJobCardInput
): Promise<{ jobCard: AdminJobCardRecord }> {
  return invokeAdminCallable<UpsertAdminJobCardInput, { jobCard: AdminJobCardRecord }>(
    'upsertAdminJobCard',
    input
  );
}

export function fetchAdminInvoices(): Promise<{ items: AdminInvoiceRecord[] }> {
  return invokeAdminCallable<Record<string, never>, { items: AdminInvoiceRecord[] }>(
    'listAdminInvoices',
    {}
  );
}

export function createAdminInvoice(
  input: CreateAdminInvoiceInput
): Promise<{ invoice: AdminInvoiceRecord }> {
  return invokeAdminCallable<CreateAdminInvoiceInput, { invoice: AdminInvoiceRecord }>(
    'createAdminInvoice',
    input
  );
}

export function recordAdminInvoicePayment(
  input: RecordAdminInvoicePaymentInput
): Promise<{ invoice: AdminInvoiceRecord }> {
  return invokeAdminCallable<RecordAdminInvoicePaymentInput, { invoice: AdminInvoiceRecord }>(
    'recordAdminInvoicePayment',
    input
  );
}

export function fetchAdminLedgerEntries(): Promise<{
  items: AdminLedgerEntryRecord[];
  summary: AdminAccountingSummary;
}> {
  return invokeAdminCallable<
    Record<string, never>,
    { items: AdminLedgerEntryRecord[]; summary: AdminAccountingSummary }
  >('listAdminLedgerEntries', {});
}

export function saveAdminLedgerEntry(
  input: UpsertAdminLedgerEntryInput
): Promise<{ entry: AdminLedgerEntryRecord }> {
  return invokeAdminCallable<UpsertAdminLedgerEntryInput, { entry: AdminLedgerEntryRecord }>(
    'upsertAdminLedgerEntry',
    input
  );
}
