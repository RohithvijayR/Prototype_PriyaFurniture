import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminFirestore } from '../config/firebase';
import { roleHasPermission, type ErpPermission } from '../rbac/policy';
import type {
  AdminBusinessSettingsRecord,
  AdminCustomerRecord,
  AdminDashboardActivityItem,
  AdminDashboardData,
  AdminEnquiryRecord,
  AdminOrderRecord,
  AdminPendingActionItem,
  AdminProductOverrideRecord,
  AdminQuotationInternalNoteRecord,
  AdminQuotationRecord,
  AdminQuotationStatus,
  AdminQuotationVersionRecord,
  ConvertQuotationToOrderInput,
  CreateAdminEnquiryInput,
  CreateQuotationVersionInput,
  CustomerCategory,
  EnquirySource,
  EnquiryStatus,
  MonthlyMetricPoint,
  OrderStatus,
  ProductDemandMetric,
  QuotationVersionLineItem,
  RecordQuotationSendInput,
  UpdateAdminEnquiryInput,
  UpdateAdminOrderInput,
  UpdateQuotationStatusInput,
  UpsertAdminCustomerInput,
} from '../types/adminErp';
import { StaffAccessError } from '../utils/errors';
import { verifyInternalActor, type CallableAuthContext, type VerifiedActor } from './authVerifier';
import { createFirebaseAuthAdminPort, createFirestoreStaffAccessStorePort } from './ports';
import {
  AdminProductValidationError,
  isValidProductCategory,
  validateAdminProductInput,
} from './productCatalogueValidation';

const COLLECTIONS = {
  USERS: 'users',
  CUSTOMERS: 'customers',
  PRODUCTS: 'products',
  ENQUIRIES: 'enquiries',
  QUOTATION_REQUESTS: 'quotationRequests',
  ORDERS: 'orders',
  SETTINGS: 'settings',
  STAFF_ACCESS: 'staffAccess',
  ROLE_AUDIT_LOGS: 'roleAuditLogs',
  INVENTORY_ITEMS: 'inventoryItems',
  MANUFACTURING_JOB_CARDS: 'manufacturingJobCards',
  INVOICES: 'invoices',
  ACCOUNTING_LEDGER: 'accountingLedger',
} as const;

const VALID_ENQUIRY_SOURCES = new Set<EnquirySource>(['website', 'phone', 'whatsapp']);
const VALID_ENQUIRY_STATUSES = new Set<EnquiryStatus>([
  'new',
  'contacted',
  'qualified',
  'quotation_sent',
  'converted',
  'closed',
]);
const VALID_QUOTATION_STATUSES = new Set<AdminQuotationStatus>([
  'submitted',
  'under_review',
  'quotation_prepared',
  'awaiting_customer_approval',
  'approved',
  'declined',
  'expired',
  'converted_to_order',
]);
const VALID_ORDER_STATUSES = new Set<OrderStatus>([
  'confirmed',
  'in_production',
  'quality_check',
  'ready_for_dispatch',
  'dispatched',
  'delivered',
  'cancelled',
]);
const VALID_CUSTOMER_CATEGORIES = new Set<CustomerCategory>(['individual', 'business', 'partner']);

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === 'string') return value;
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function cleanStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function cleanNum(value: unknown, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new StaffAccessError('INVALID_ARGUMENT', `Numeric value must be between ${min} and ${max}.`);
  }
  return Math.round(num * 100) / 100;
}

function generateId(prefix: string): string {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}_${stamp}_${rand}`;
}

function generateReference(prefix: string): string {
  const year = new Date().getFullYear();
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${year}-${rand}`;
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function assertHasPermission(actor: VerifiedActor, permission: ErpPermission): void {
  const allowed = actor.permissions.includes(permission) || roleHasPermission(actor.role, permission);
  if (!allowed) {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      `Your role (${actor.role}) does not have the required permission (${permission}).`
    );
  }
}

async function requireVerifiedActor(
  authContext: CallableAuthContext | null | undefined,
  permission?: ErpPermission
): Promise<VerifiedActor> {
  const authPort = createFirebaseAuthAdminPort(getAdminAuth());
  const store = createFirestoreStaffAccessStorePort(getAdminFirestore());
  const actor = await verifyInternalActor(authContext, authPort, store);
  if (permission) {
    assertHasPermission(actor, permission);
  }
  return actor;
}

function getDefaultSettings(): AdminBusinessSettingsRecord {
  return {
    general: {
      companyDisplayName: 'Priya Furniture',
      legalEntityName: 'Priya Furniture',
      contactEmail: '',
      contactPhone: '+91 90030 21099',
      whatsappNumber: '+91 90030 21099',
      factoryAddress: '',
      city: '',
      state: 'Tamil Nadu',
      postalCode: '',
      gstNumber: '',
      panNumber: '',
      bankName: '',
      bankAccountNumber: '',
      bankIfsc: '',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    },
    quotation: {
      referencePrefix: 'PF-RFQ',
      defaultValidityDays: 15,
      defaultGstPercent: 18,
      defaultTermsAndConditions:
        '1. Prices quoted are ex-factory in INR unless explicitly specified.\n2. 50% advance payment upon order confirmation; balance 50% prior to dispatch.\n3. Custom upholstery shades and dimensions are manufactured to order.\n4. Delivery timeline commences from receipt of advance payment and final finish confirmation.',
      pricingDisclaimerText:
        'Catalogue starting rates are indicative reference prices only. Final pricing is confirmed via formal quotation.',
      maxItemsPerRequest: 10,
      notifyOnNewQuotation: true,
      notifyOnOrderStatusChange: true,
      notificationEmail: '',
    },
    catalogue: {
      catalogueSource: 'static',
      showIndicativeStartingRates: true,
    },
    updatedAtIso: null,
    updatedByUid: null,
  };
}

function mapQuotationVersion(
  docId: string,
  quotationRequestId: string,
  data: Record<string, unknown>
): AdminQuotationVersionRecord {
  const rawItems = Array.isArray(data.lineItems) ? data.lineItems : [];
  const lineItems: QuotationVersionLineItem[] = rawItems.map((raw) => {
    const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return {
      productId: cleanStr(item.productId, 128),
      productCode: cleanStr(item.productCode, 40),
      productName: cleanStr(item.productName, 180),
      categoryName: cleanStr(item.categoryName, 120),
      quantity: Number(item.quantity ?? 1),
      customizationDetails: cleanStr(item.customizationDetails, 500),
      unitPriceInr: Number(item.unitPriceInr ?? 0),
      lineTotalInr: Number(item.lineTotalInr ?? 0),
      indicativeReferenceRateInr:
        typeof item.indicativeReferenceRateInr === 'number'
          ? item.indicativeReferenceRateInr
          : null,
    };
  });

  return {
    id: docId,
    quotationRequestId,
    versionNumber: Number(data.versionNumber ?? 1),
    lineItems,
    subtotalInr: Number(data.subtotalInr ?? 0),
    discountPercent: Number(data.discountPercent ?? 0),
    discountAmountInr: Number(data.discountAmountInr ?? 0),
    freightAndPackingInr: Number(data.freightAndPackingInr ?? 0),
    taxableAmountInr: Number(data.taxableAmountInr ?? 0),
    gstPercent: Number(data.gstPercent ?? 18),
    gstAmountInr: Number(data.gstAmountInr ?? 0),
    grandTotalInr: Number(data.grandTotalInr ?? 0),
    validUntilIso: cleanStr(data.validUntilIso, 40),
    termsAndConditions: cleanStr(data.termsAndConditions, 4000),
    preparedByUid: cleanStr(data.preparedByUid, 128),
    preparedByEmail: cleanStr(data.preparedByEmail, 254),
    approvedByUid: data.approvedByUid ? cleanStr(data.approvedByUid, 128) : null,
    approvedByEmail: data.approvedByEmail ? cleanStr(data.approvedByEmail, 254) : null,
    sentAtIso: toIso(data.sentAt) ?? (typeof data.sentAtIso === 'string' ? data.sentAtIso : null),
    sentVia:
      data.sentVia === 'email' || data.sentVia === 'whatsapp' || data.sentVia === 'pdf_download'
        ? data.sentVia
        : null,
    createdAtIso: toIso(data.createdAt) ?? new Date().toISOString(),
  };
}

function mapOrderRecord(docId: string, data: Record<string, unknown>): AdminOrderRecord {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const rawTimeline = Array.isArray(data.timeline) ? data.timeline : [];

  return {
    id: docId,
    orderNumber: cleanStr(data.orderNumber, 40) || docId,
    quotationRequestId: cleanStr(data.quotationRequestId, 128),
    quotationReferenceNumber: cleanStr(data.quotationReferenceNumber, 40),
    quotationVersionId: cleanStr(data.quotationVersionId, 128),
    customerUid: data.customerUid ? cleanStr(data.customerUid, 128) : null,
    customerName: cleanStr(data.customerName, 120),
    organizationName: cleanStr(data.organizationName, 160),
    email: cleanStr(data.email, 254),
    phone: cleanStr(data.phone, 32),
    deliveryLocation: cleanStr(data.deliveryLocation, 200),
    status: VALID_ORDER_STATUSES.has(data.status as OrderStatus)
      ? (data.status as OrderStatus)
      : 'confirmed',
    expectedDeliveryDateIso:
      typeof data.expectedDeliveryDateIso === 'string' ? data.expectedDeliveryDateIso : null,
    assignedToUid: data.assignedToUid ? cleanStr(data.assignedToUid, 128) : null,
    assignedToEmail: data.assignedToEmail ? cleanStr(data.assignedToEmail, 254) : null,
    items: rawItems.map((raw) => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return {
        productId: cleanStr(item.productId, 128),
        productCode: cleanStr(item.productCode, 40),
        productName: cleanStr(item.productName, 180),
        categoryName: cleanStr(item.categoryName, 120),
        quantity: Number(item.quantity ?? 1),
        customizationDetails: cleanStr(item.customizationDetails, 500),
        unitPriceInr: Number(item.unitPriceInr ?? 0),
        lineTotalInr: Number(item.lineTotalInr ?? 0),
        indicativeReferenceRateInr:
          typeof item.indicativeReferenceRateInr === 'number'
            ? item.indicativeReferenceRateInr
            : null,
      };
    }),
    subtotalInr: Number(data.subtotalInr ?? 0),
    discountAmountInr: Number(data.discountAmountInr ?? 0),
    freightAndPackingInr: Number(data.freightAndPackingInr ?? 0),
    gstPercent: Number(data.gstPercent ?? 18),
    gstAmountInr: Number(data.gstAmountInr ?? 0),
    grandTotalInr: Number(data.grandTotalInr ?? 0),
    advancePaidInr: Number(data.advancePaidInr ?? 0),
    paymentStatus:
      data.paymentStatus === 'paid' || data.paymentStatus === 'advance_received'
        ? data.paymentStatus
        : 'unpaid',
    notes: cleanStr(data.notes, 2000),
    timeline: rawTimeline.map((raw) => {
      const entry = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return {
        id: cleanStr(entry.id, 64),
        status: VALID_ORDER_STATUSES.has(entry.status as OrderStatus)
          ? (entry.status as OrderStatus)
          : 'confirmed',
        actorUid: cleanStr(entry.actorUid, 128),
        actorEmail: cleanStr(entry.actorEmail, 254),
        note: cleanStr(entry.note, 500),
        createdAtIso: cleanStr(entry.createdAtIso, 40),
      };
    }),
    createdByUid: cleanStr(data.createdByUid, 128),
    createdAtIso: toIso(data.createdAt),
    updatedAtIso: toIso(data.updatedAt),
  };
}

function mapEnquiryRecord(docId: string, data: Record<string, unknown>): AdminEnquiryRecord {
  const rawProducts = Array.isArray(data.requestedProducts) ? data.requestedProducts : [];
  const rawNotes = Array.isArray(data.internalNotes) ? data.internalNotes : [];
  const rawHistory = Array.isArray(data.history) ? data.history : [];

  return {
    id: docId,
    referenceNumber: cleanStr(data.referenceNumber, 40) || docId,
    source: VALID_ENQUIRY_SOURCES.has(data.source as EnquirySource)
      ? (data.source as EnquirySource)
      : 'website',
    status: VALID_ENQUIRY_STATUSES.has(data.status as EnquiryStatus)
      ? (data.status as EnquiryStatus)
      : 'new',
    customerId: data.customerId ? cleanStr(data.customerId, 128) : null,
    customerName: cleanStr(data.customerName, 120),
    organizationName: cleanStr(data.organizationName, 160),
    email: cleanStr(data.email, 254),
    phone: cleanStr(data.phone, 32),
    requestedProductSummary: cleanStr(data.requestedProductSummary, 500),
    requestedProducts: rawProducts.map((raw) => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return {
        productId: cleanStr(item.productId, 128),
        productCode: cleanStr(item.productCode, 40),
        productName: cleanStr(item.productName, 180),
        categoryName: cleanStr(item.categoryName, 120),
        quantity: Number(item.quantity ?? 1),
      };
    }),
    deliveryLocation: cleanStr(data.deliveryLocation, 200),
    requirements: cleanStr(data.requirements, 2000),
    assignedToUid: data.assignedToUid ? cleanStr(data.assignedToUid, 128) : null,
    assignedToEmail: data.assignedToEmail ? cleanStr(data.assignedToEmail, 254) : null,
    linkedQuotationId: data.linkedQuotationId ? cleanStr(data.linkedQuotationId, 128) : null,
    internalNotes: rawNotes.map((raw) => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return {
        id: cleanStr(item.id, 64),
        authorUid: cleanStr(item.authorUid, 128),
        authorEmail: cleanStr(item.authorEmail, 254),
        note: cleanStr(item.note, 2000),
        createdAtIso: cleanStr(item.createdAtIso, 40),
      };
    }),
    history: rawHistory.map((raw) => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return {
        id: cleanStr(item.id, 64),
        action: cleanStr(item.action, 80),
        actorUid: cleanStr(item.actorUid, 128),
        actorEmail: cleanStr(item.actorEmail, 254),
        note: cleanStr(item.note, 500),
        createdAtIso: cleanStr(item.createdAtIso, 40),
      };
    }),
    createdAtIso: toIso(data.createdAt),
    updatedAtIso: toIso(data.updatedAt),
  };
}

function buildLast6MonthKeys(now: Date): MonthlyMetricPoint[] {
  const points: MonthlyMetricPoint[] = [];
  const formatter = new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit' });
  for (let offset = 5; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    points.push({
      monthKey: key,
      label: formatter.format(d),
      enquiries: 0,
      quotations: 0,
      orders: 0,
      revenueInr: 0,
    });
  }
  return points;
}

function isoToMonthKey(iso: string | null): string | null {
  if (!iso || iso.length < 7) return null;
  return iso.slice(0, 7);
}

async function aggregateCustomers(db: Firestore): Promise<AdminCustomerRecord[]> {
  const [usersSnap, crmSnap, quotesSnap, enquiriesSnap, ordersSnap] = await Promise.all([
    db.collection(COLLECTIONS.USERS).limit(500).get(),
    db.collection(COLLECTIONS.CUSTOMERS).limit(500).get(),
    db.collection(COLLECTIONS.QUOTATION_REQUESTS).limit(500).get(),
    db.collection(COLLECTIONS.ENQUIRIES).limit(500).get(),
    db.collection(COLLECTIONS.ORDERS).limit(500).get(),
  ]);

  const byKey = new Map<string, AdminCustomerRecord>();

  const registerOrMerge = (
    key: string,
    record: Omit<AdminCustomerRecord, 'enquiryCount' | 'quotationCount' | 'orderCount' | 'totalOrderValueInr'>
  ): AdminCustomerRecord => {
    const existing = byKey.get(key);
    if (!existing) {
      const created: AdminCustomerRecord = {
        ...record,
        enquiryCount: 0,
        quotationCount: 0,
        orderCount: 0,
        totalOrderValueInr: 0,
      };
      byKey.set(key, created);
      return created;
    }
    if (!existing.phoneNumber && record.phoneNumber) existing.phoneNumber = record.phoneNumber;
    if (!existing.organizationName && record.organizationName) {
      existing.organizationName = record.organizationName;
    }
    if (!existing.city && record.city) existing.city = record.city;
    if (!existing.state && record.state) existing.state = record.state;
    if (!existing.gstNumber && record.gstNumber) existing.gstNumber = record.gstNumber;
    if (!existing.notes && record.notes) existing.notes = record.notes;
    return existing;
  };

  for (const docSnap of usersSnap.docs) {
    const data = docSnap.data();
    const role = cleanStr(data.role, 32);
    if (role === 'owner' || role === 'admin' || role === 'staff') continue;
    const email = cleanStr(data.email, 254).toLowerCase();
    const key = email || `uid:${docSnap.id}`;
    const addr = (data.billingAddress && typeof data.billingAddress === 'object'
      ? data.billingAddress
      : null) as Record<string, unknown> | null;
    const rawType = cleanStr(data.accountType, 24);
    const category: CustomerCategory =
      rawType === 'business' ? 'business' : rawType === 'partner' ? 'partner' : 'individual';

    registerOrMerge(key, {
      id: docSnap.id,
      uid: docSnap.id,
      source: 'registered_user',
      displayName: cleanStr(data.displayName, 120) || email || 'Registered Customer',
      email,
      phoneNumber: cleanStr(data.phoneNumber, 32),
      organizationName: cleanStr(data.organizationName, 160),
      category,
      city: cleanStr(addr?.city, 100),
      state: cleanStr(addr?.state, 100),
      gstNumber: cleanStr(data.gstNumber, 32),
      notes: cleanStr(data.notes, 2000),
      createdAtIso: toIso(data.createdAt),
      updatedAtIso: toIso(data.updatedAt),
    });
  }

  for (const docSnap of crmSnap.docs) {
    const data = docSnap.data();
    const email = cleanStr(data.email, 254).toLowerCase();
    const phone = cleanStr(data.phoneNumber, 32);
    const key = email || (phone ? `phone:${phone}` : `crm:${docSnap.id}`);
    const cat = VALID_CUSTOMER_CATEGORIES.has(data.category as CustomerCategory)
      ? (data.category as CustomerCategory)
      : 'business';
    const existing = registerOrMerge(key, {
      id: docSnap.id,
      uid: data.uid ? cleanStr(data.uid, 128) : null,
      source: 'admin_created',
      displayName: cleanStr(data.displayName, 120) || 'Customer',
      email,
      phoneNumber: phone,
      organizationName: cleanStr(data.organizationName, 160),
      category: cat,
      city: cleanStr(data.city, 100),
      state: cleanStr(data.state, 100),
      gstNumber: cleanStr(data.gstNumber, 32),
      notes: cleanStr(data.notes, 2000),
      createdAtIso: toIso(data.createdAt),
      updatedAtIso: toIso(data.updatedAt),
    });
    // CRM document overrides editable commercial fields
    existing.displayName = cleanStr(data.displayName, 120) || existing.displayName;
    existing.organizationName = cleanStr(data.organizationName, 160) || existing.organizationName;
    existing.category = cat;
    existing.city = cleanStr(data.city, 100) || existing.city;
    existing.state = cleanStr(data.state, 100) || existing.state;
    existing.gstNumber = cleanStr(data.gstNumber, 32) || existing.gstNumber;
    existing.notes = cleanStr(data.notes, 2000) || existing.notes;
    existing.id = docSnap.id;
  }

  for (const docSnap of quotesSnap.docs) {
    const data = docSnap.data();
    const email = cleanStr(data.email, 254).toLowerCase();
    const phone = cleanStr(data.phone, 32);
    const key = email || (phone ? `phone:${phone}` : `quote:${docSnap.id}`);
    const org = cleanStr(data.organizationName, 160);
    const rec = registerOrMerge(key, {
      id: data.userId ? cleanStr(data.userId, 128) : `contact_${slugify(email || phone || docSnap.id)}`,
      uid: data.userId ? cleanStr(data.userId, 128) : null,
      source: 'quotation_contact',
      displayName: cleanStr(data.customerName, 120) || 'Customer',
      email,
      phoneNumber: phone,
      organizationName: org,
      category: org ? 'business' : 'individual',
      city: cleanStr(data.deliveryLocation, 100),
      state: '',
      gstNumber: '',
      notes: '',
      createdAtIso: toIso(data.createdAt),
      updatedAtIso: toIso(data.updatedAt),
    });
    rec.quotationCount += 1;
  }

  for (const docSnap of enquiriesSnap.docs) {
    const data = docSnap.data();
    const email = cleanStr(data.email, 254).toLowerCase();
    const phone = cleanStr(data.phone, 32);
    const key = email || (phone ? `phone:${phone}` : `enq:${docSnap.id}`);
    const org = cleanStr(data.organizationName, 160);
    const rec = registerOrMerge(key, {
      id: `contact_${slugify(email || phone || docSnap.id)}`,
      uid: null,
      source: 'enquiry_contact',
      displayName: cleanStr(data.customerName, 120) || 'Customer',
      email,
      phoneNumber: phone,
      organizationName: org,
      category: org ? 'business' : 'individual',
      city: cleanStr(data.deliveryLocation, 100),
      state: '',
      gstNumber: '',
      notes: '',
      createdAtIso: toIso(data.createdAt),
      updatedAtIso: toIso(data.updatedAt),
    });
    rec.enquiryCount += 1;
  }

  for (const docSnap of ordersSnap.docs) {
    const data = docSnap.data();
    const email = cleanStr(data.email, 254).toLowerCase();
    const phone = cleanStr(data.phone, 32);
    const key = email || (phone ? `phone:${phone}` : `ord:${docSnap.id}`);
    const rec = byKey.get(key);
    if (rec) {
      rec.orderCount += 1;
      if (data.status !== 'cancelled') {
        rec.totalOrderValueInr += Number(data.grandTotalInr ?? 0);
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) =>
    (b.updatedAtIso ?? b.createdAtIso ?? '').localeCompare(a.updatedAtIso ?? a.createdAtIso ?? '')
  );
}

// =============================================================================
// Public Service Operations (invoked by adminErpCallables.ts)
// =============================================================================

export async function getAdminDashboardDataService(
  authContext: CallableAuthContext | null | undefined
): Promise<AdminDashboardData> {
  await requireVerifiedActor(authContext);
  const db = getAdminFirestore();
  const now = new Date();

  const [
    customers,
    quotesSnap,
    enquiriesSnap,
    ordersSnap,
    staffSnap,
    auditSnap,
    inventorySnap,
    jobCardsSnap,
    invoicesSnap,
    ledgerSnap,
  ] = await Promise.all([
    aggregateCustomers(db),
    db.collection(COLLECTIONS.QUOTATION_REQUESTS).orderBy('createdAt', 'desc').limit(300).get(),
    db.collection(COLLECTIONS.ENQUIRIES).orderBy('createdAt', 'desc').limit(300).get(),
    db.collection(COLLECTIONS.ORDERS).orderBy('createdAt', 'desc').limit(300).get(),
    db.collection(COLLECTIONS.STAFF_ACCESS).limit(100).get(),
    db.collection(COLLECTIONS.ROLE_AUDIT_LOGS).orderBy('createdAt', 'desc').limit(15).get(),
    db.collection(COLLECTIONS.INVENTORY_ITEMS).limit(200).get(),
    db.collection(COLLECTIONS.MANUFACTURING_JOB_CARDS).orderBy('updatedAt', 'desc').limit(200).get(),
    db.collection(COLLECTIONS.INVOICES).orderBy('createdAt', 'desc').limit(200).get(),
    db.collection(COLLECTIONS.ACCOUNTING_LEDGER).limit(200).get(),
  ]);

  const quotationStatusCounts: Record<string, number> = {};
  const orderStatusCounts: Record<string, number> = {};
  const enquirySourceCounts: Record<EnquirySource, number> = {
    website: 0,
    phone: 0,
    whatsapp: 0,
  };
  const customerCategoryCounts: Record<CustomerCategory, number> = {
    individual: 0,
    business: 0,
    partner: 0,
  };

  for (const c of customers) {
    customerCategoryCounts[c.category] = (customerCategoryCounts[c.category] ?? 0) + 1;
  }

  const monthlySeries = buildLast6MonthKeys(now);
  const monthMap = new Map<string, MonthlyMetricPoint>(monthlySeries.map((m) => [m.monthKey, m]));
  const productMap = new Map<string, ProductDemandMetric>();

  let pendingQuotations = 0;
  let approvedQuotations = 0;
  let approvedPipelineValueInr = 0;

  const recentQuotations: AdminDashboardData['recentQuotations'] = [];
  const activityFeed: AdminDashboardActivityItem[] = [];

  for (const docSnap of quotesSnap.docs) {
    const data = docSnap.data();
    const status = VALID_QUOTATION_STATUSES.has(data.status as AdminQuotationStatus)
      ? (data.status as AdminQuotationStatus)
      : 'submitted';
    quotationStatusCounts[status] = (quotationStatusCounts[status] ?? 0) + 1;

    if (
      status === 'submitted' ||
      status === 'under_review' ||
      status === 'quotation_prepared' ||
      status === 'awaiting_customer_approval'
    ) {
      pendingQuotations += 1;
    }
    if (status === 'approved') {
      approvedQuotations += 1;
      if (typeof data.activeGrandTotalInr === 'number') {
        approvedPipelineValueInr += data.activeGrandTotalInr;
      }
    }

    const createdAtIso = toIso(data.createdAt);
    const mKey = isoToMonthKey(createdAtIso);
    if (mKey && monthMap.has(mKey)) {
      monthMap.get(mKey)!.quotations += 1;
    }

    // Track product demand from real requestedProducts
    const requestedProducts = Array.isArray(data.requestedProducts) ? data.requestedProducts : [];
    for (const rawItem of requestedProducts) {
      const item = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<string, unknown>;
      const code = cleanStr(item.productCode, 40) || 'CUSTOM';
      const name = cleanStr(item.productName, 180) || 'Custom Furniture';
      const catName = cleanStr(item.categoryName, 120) || 'Custom';
      const pKey = `${catName}::${code}`;
      const existing = productMap.get(pKey) ?? {
        productCode: code,
        productName: name,
        categoryName: catName,
        requestedQty: 0,
        orderedQty: 0,
        revenueInr: 0,
      };
      existing.requestedQty += Number(item.quantity ?? 0);
      productMap.set(pKey, existing);
    }

    if (recentQuotations.length < 6) {
      recentQuotations.push({
        id: docSnap.id,
        referenceNumber: cleanStr(data.referenceNumber, 40) || docSnap.id,
        customerName: cleanStr(data.customerName, 120),
        organizationName: cleanStr(data.organizationName, 160),
        status,
        itemCount: Number(data.itemCount ?? requestedProducts.length),
        totalQuantity: Number(data.totalQuantity ?? 0),
        grandTotalInr:
          typeof data.activeGrandTotalInr === 'number' ? data.activeGrandTotalInr : null,
        createdAtIso,
      });
    }

    if (activityFeed.length < 18) {
      activityFeed.push({
        id: `q_${docSnap.id}`,
        kind: 'quotation',
        title: `Quotation ${cleanStr(data.referenceNumber, 40) || docSnap.id}`,
        detail: `${cleanStr(data.customerName, 120)}${data.organizationName ? ` · ${cleanStr(data.organizationName, 120)}` : ''}`,
        status,
        timestampIso: toIso(data.updatedAt) ?? createdAtIso,
        linkTo: '/admin/quotations',
      });
    }
  }

  const recentEnquiries: AdminDashboardData['recentEnquiries'] = [];
  let newEnquiriesCount = 0;
  for (const docSnap of enquiriesSnap.docs) {
    const enq = mapEnquiryRecord(docSnap.id, docSnap.data());
    enquirySourceCounts[enq.source] = (enquirySourceCounts[enq.source] ?? 0) + 1;
    if (enq.status === 'new') newEnquiriesCount += 1;

    const mKey = isoToMonthKey(enq.createdAtIso);
    if (mKey && monthMap.has(mKey)) {
      monthMap.get(mKey)!.enquiries += 1;
    }

    if (recentEnquiries.length < 6) {
      recentEnquiries.push({
        id: enq.id,
        referenceNumber: enq.referenceNumber,
        customerName: enq.customerName,
        organizationName: enq.organizationName,
        source: enq.source,
        status: enq.status,
        createdAtIso: enq.createdAtIso,
      });
    }

    activityFeed.push({
      id: `e_${enq.id}`,
      kind: 'enquiry',
      title: `Enquiry ${enq.referenceNumber} (${enq.source})`,
      detail: `${enq.customerName}${enq.organizationName ? ` · ${enq.organizationName}` : ''}`,
      status: enq.status,
      timestampIso: enq.updatedAtIso ?? enq.createdAtIso,
      linkTo: '/admin/enquiries',
    });
  }

  let activeOrders = 0;
  let ordersInProduction = 0;
  let completedOrders = 0;
  let verifiedOrderRevenueInr = 0;
  let collectedAdvanceInr = 0;
  const recentOrders: AdminDashboardData['recentOrders'] = [];

  for (const docSnap of ordersSnap.docs) {
    const order = mapOrderRecord(docSnap.id, docSnap.data());
    orderStatusCounts[order.status] = (orderStatusCounts[order.status] ?? 0) + 1;

    if (
      order.status === 'confirmed' ||
      order.status === 'in_production' ||
      order.status === 'quality_check' ||
      order.status === 'ready_for_dispatch' ||
      order.status === 'dispatched'
    ) {
      activeOrders += 1;
    }
    if (order.status === 'in_production' || order.status === 'quality_check') {
      ordersInProduction += 1;
    }
    if (order.status === 'delivered') {
      completedOrders += 1;
    }
    if (order.status !== 'cancelled') {
      verifiedOrderRevenueInr += order.grandTotalInr;
      collectedAdvanceInr += order.advancePaidInr;

      const mKey = isoToMonthKey(order.createdAtIso);
      if (mKey && monthMap.has(mKey)) {
        monthMap.get(mKey)!.orders += 1;
        monthMap.get(mKey)!.revenueInr += order.grandTotalInr;
      }

      for (const item of order.items) {
        const pKey = `${item.categoryName || 'Custom'}::${item.productCode || 'CUSTOM'}`;
        const existing = productMap.get(pKey) ?? {
          productCode: item.productCode || 'CUSTOM',
          productName: item.productName || 'Custom Furniture',
          categoryName: item.categoryName || 'Custom',
          requestedQty: 0,
          orderedQty: 0,
          revenueInr: 0,
        };
        existing.orderedQty += item.quantity;
        existing.revenueInr += item.lineTotalInr;
        productMap.set(pKey, existing);
      }
    }

    if (recentOrders.length < 6) {
      recentOrders.push({
        id: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        organizationName: order.organizationName,
        status: order.status,
        grandTotalInr: order.grandTotalInr,
        expectedDeliveryDateIso: order.expectedDeliveryDateIso,
        createdAtIso: order.createdAtIso,
      });
    }

    activityFeed.push({
      id: `o_${order.id}`,
      kind: 'order',
      title: `Order ${order.orderNumber}`,
      detail: `${order.customerName} · ₹${Math.round(order.grandTotalInr).toLocaleString('en-IN')}`,
      status: order.status,
      timestampIso: order.updatedAtIso ?? order.createdAtIso,
      linkTo: '/admin/orders',
    });
  }

  for (const docSnap of auditSnap.docs) {
    const data = docSnap.data();
    activityFeed.push({
      id: `a_${docSnap.id}`,
      kind: 'audit',
      title: `Staff Access · ${cleanStr(data.operation, 60).replace(/_/g, ' ')}`,
      detail: cleanStr(data.reason, 120) || cleanStr(data.targetUid, 60),
      status: cleanStr(data.outcome, 30) || 'succeeded',
      timestampIso: toIso(data.createdAt),
      linkTo: '/admin/users',
    });
  }

  let lowStockItems = 0;
  let inventoryValuationInr = 0;
  for (const docSnap of inventorySnap.docs) {
    const data = docSnap.data();
    const qty = Number(data.quantityOnHand ?? 0);
    const reserved = Number(data.reservedQuantity ?? 0);
    const reorder = Number(data.reorderLevel ?? 0);
    const unitCost = Number(data.unitCostInr ?? 0);
    if (qty - reserved <= reorder) lowStockItems += 1;
    inventoryValuationInr += Math.max(0, qty) * Math.max(0, unitCost);
  }

  let activeJobCards = 0;
  let urgentJobCards = 0;
  for (const docSnap of jobCardsSnap.docs) {
    const data = docSnap.data();
    const stage = cleanStr(data.stage, 40) || 'queued';
    const priority = cleanStr(data.priority, 20) || 'normal';
    if (stage !== 'packed') {
      activeJobCards += 1;
      if (priority === 'urgent') urgentJobCards += 1;
    }
    activityFeed.push({
      id: `jc_${docSnap.id}`,
      kind: 'manufacturing',
      title: `Job Card ${cleanStr(data.jobCardNumber, 40) || docSnap.id}`,
      detail: `${cleanStr(data.productCode, 40)} · ${cleanStr(data.customerName, 120)}`,
      status: stage,
      timestampIso: toIso(data.updatedAt) ?? toIso(data.createdAt),
      linkTo: '/admin/manufacturing',
    });
  }

  let openInvoicesCount = 0;
  let outstandingReceivablesInr = 0;
  for (const docSnap of invoicesSnap.docs) {
    const data = docSnap.data();
    const status = cleanStr(data.status, 30) || 'issued';
    const isSuperseded = Boolean(data.supersededByInvoiceId);
    const balanceDue = Math.max(0, Number(data.balanceDueInr ?? 0));
    if (!isSuperseded && status !== 'cancelled' && status !== 'paid' && balanceDue > 0) {
      openInvoicesCount += 1;
      outstandingReceivablesInr += balanceDue;
    }
    activityFeed.push({
      id: `inv_${docSnap.id}`,
      kind: 'invoice',
      title: `Invoice ${cleanStr(data.invoiceNumber, 40) || docSnap.id}`,
      detail: `${cleanStr(data.customerName, 120)} · ₹${Math.round(Number(data.grandTotalInr ?? 0)).toLocaleString('en-IN')}`,
      status,
      timestampIso: toIso(data.updatedAt) ?? toIso(data.createdAt),
      linkTo: '/admin/billing',
    });
  }

  let pendingPayablesCount = 0;
  let pendingPayablesInr = 0;
  for (const docSnap of ledgerSnap.docs) {
    const data = docSnap.data();
    const entryType = cleanStr(data.entryType, 40);
    const status = cleanStr(data.status, 20);
    const amount = Math.max(0, Number(data.amountInr ?? 0));
    if (entryType !== 'receivable_receipt' && status === 'pending' && amount > 0) {
      pendingPayablesCount += 1;
      pendingPayablesInr += amount;
    }
  }

  activityFeed.sort((a, b) => (b.timestampIso ?? '').localeCompare(a.timestampIso ?? ''));

  const pendingActions: AdminPendingActionItem[] = [];
  const submittedQuotes = quotationStatusCounts.submitted ?? 0;
  if (submittedQuotes > 0) {
    pendingActions.push({
      id: 'pending-submitted-quotes',
      priority: 'high',
      title: 'Review new quotation requests',
      detail: `${submittedQuotes} newly submitted customer RFQ${submittedQuotes === 1 ? '' : 's'} awaiting factory review.`,
      linkTo: '/admin/quotations?status=submitted',
      count: submittedQuotes,
    });
  }
  if (approvedQuotations > 0) {
    pendingActions.push({
      id: 'approved-ready-orders',
      priority: 'high',
      title: 'Convert approved quotations to orders',
      detail: `${approvedQuotations} approved quotation${approvedQuotations === 1 ? '' : 's'} ready for production order conversion.`,
      linkTo: '/admin/quotations?status=approved',
      count: approvedQuotations,
    });
  }
  if (lowStockItems > 0) {
    pendingActions.push({
      id: 'low-stock-inventory',
      priority: 'high',
      title: 'Restock low workshop inventory',
      detail: `${lowStockItems} raw material or component SKU${lowStockItems === 1 ? '' : 's'} at or below reorder threshold.`,
      linkTo: '/admin/inventory?lowStock=1',
      count: lowStockItems,
    });
  }
  if (urgentJobCards > 0) {
    pendingActions.push({
      id: 'urgent-job-cards',
      priority: 'high',
      title: 'Expedite urgent workshop job cards',
      detail: `${urgentJobCards} urgent fabrication job card${urgentJobCards === 1 ? '' : 's'} active on the shop floor.`,
      linkTo: '/admin/manufacturing?urgent=1',
      count: urgentJobCards,
    });
  }
  if (openInvoicesCount > 0) {
    pendingActions.push({
      id: 'open-invoices',
      priority: 'medium',
      title: 'Collect unpaid / partial invoices',
      detail: `${openInvoicesCount} open invoice${openInvoicesCount === 1 ? '' : 's'} with ₹${Math.round(outstandingReceivablesInr).toLocaleString('en-IN')} receivable.`,
      linkTo: '/admin/billing?status=open',
      count: openInvoicesCount,
    });
  }
  if (newEnquiriesCount > 0) {
    pendingActions.push({
      id: 'new-enquiries',
      priority: 'medium',
      title: 'Respond to new customer enquiries',
      detail: `${newEnquiriesCount} unassigned or untouched enquir${newEnquiriesCount === 1 ? 'y' : 'ies'} requiring follow-up.`,
      linkTo: '/admin/enquiries?status=new',
      count: newEnquiriesCount,
    });
  }
  if (pendingPayablesCount > 0) {
    pendingActions.push({
      id: 'pending-payables',
      priority: 'normal',
      title: 'Settle pending supplier payables',
      detail: `${pendingPayablesCount} pending ledger entr${pendingPayablesCount === 1 ? 'y' : 'ies'} totaling ₹${Math.round(pendingPayablesInr).toLocaleString('en-IN')}.`,
      linkTo: '/admin/accounting?status=pending',
      count: pendingPayablesCount,
    });
  }
  if (ordersInProduction > 0) {
    pendingActions.push({
      id: 'production-orders',
      priority: 'normal',
      title: 'Monitor workshop production orders',
      detail: `${ordersInProduction} order${ordersInProduction === 1 ? '' : 's'} currently in fabrication or quality check.`,
      linkTo: '/admin/orders?status=in_production',
      count: ordersInProduction,
    });
  }

  const staffDirectory = staffSnap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      uid: docSnap.id,
      email: cleanStr(data.email, 254),
      displayName: cleanStr(data.displayName, 120) || cleanStr(data.email, 254),
      role: cleanStr(data.role, 32),
      accountStatus: cleanStr(data.accountStatus, 32),
    };
  });

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.revenueInr - a.revenueInr || b.requestedQty - a.requestedQty)
    .slice(0, 10);

  return {
    generatedAtIso: now.toISOString(),
    kpis: {
      totalCustomers: customers.length,
      totalEnquiries: enquiriesSnap.size + quotesSnap.docs.filter((d) => d.data().source === 'web_catalogue').length,
      pendingQuotations,
      approvedQuotations,
      activeOrders,
      ordersInProduction,
      completedOrders,
      verifiedOrderRevenueInr: Math.round(verifiedOrderRevenueInr),
      collectedAdvanceInr: Math.round(collectedAdvanceInr),
      approvedPipelineValueInr: Math.round(approvedPipelineValueInr),
    },
    operationsFinance: {
      totalInventoryItems: inventorySnap.size,
      lowStockItems,
      inventoryValuationInr: Math.round(inventoryValuationInr),
      activeJobCards,
      urgentJobCards,
      openInvoicesCount,
      outstandingReceivablesInr: Math.round(outstandingReceivablesInr),
      pendingPayablesInr: Math.round(pendingPayablesInr),
    },
    quotationStatusCounts,
    orderStatusCounts,
    enquirySourceCounts,
    customerCategoryCounts,
    monthlySeries,
    topProducts,
    recentEnquiries,
    recentQuotations,
    recentOrders,
    pendingActions,
    activityFeed: activityFeed.slice(0, 15),
    staffDirectory,
  };
}

// -----------------------------------------------------------------------------
// Customers
// -----------------------------------------------------------------------------

export async function listAdminCustomersService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ items: AdminCustomerRecord[] }> {
  await requireVerifiedActor(authContext, 'customers.read');
  const db = getAdminFirestore();
  const items = await aggregateCustomers(db);
  return { items };
}

export async function upsertAdminCustomerService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ customer: AdminCustomerRecord }> {
  const actor = await requireVerifiedActor(authContext, 'customers.manage');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<UpsertAdminCustomerInput>;

  const displayName = cleanStr(input.displayName, 120);
  const email = cleanStr(input.email, 254).toLowerCase();
  const phoneNumber = cleanStr(input.phoneNumber, 32);
  if (!displayName) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Customer name is required.');
  }
  if (!email && !phoneNumber) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Provide at least an email address or phone number.');
  }
  const category: CustomerCategory = VALID_CUSTOMER_CATEGORIES.has(input.category as CustomerCategory)
    ? (input.category as CustomerCategory)
    : 'business';

  const db = getAdminFirestore();
  const docId = cleanStr(input.id, 128) || generateId('cust');
  const ref = db.collection(COLLECTIONS.CUSTOMERS).doc(docId);
  const existing = await ref.get();

  const payload = {
    id: docId,
    displayName,
    email,
    phoneNumber,
    organizationName: cleanStr(input.organizationName, 160),
    category,
    city: cleanStr(input.city, 100),
    state: cleanStr(input.state, 100),
    gstNumber: cleanStr(input.gstNumber, 32).toUpperCase(),
    notes: cleanStr(input.notes, 2000),
    updatedByUid: actor.uid,
    updatedAt: FieldValue.serverTimestamp(),
    ...(existing.exists ? {} : { createdAt: FieldValue.serverTimestamp(), createdByUid: actor.uid }),
  };

  await ref.set(payload, { merge: true });
  const customers = await aggregateCustomers(db);
  const match = customers.find((c) => c.id === docId || (email && c.email === email));
  return {
    customer: match ?? {
      id: docId,
      uid: null,
      source: 'admin_created',
      displayName,
      email,
      phoneNumber,
      organizationName: payload.organizationName,
      category,
      city: payload.city,
      state: payload.state,
      gstNumber: payload.gstNumber,
      notes: payload.notes,
      enquiryCount: 0,
      quotationCount: 0,
      orderCount: 0,
      totalOrderValueInr: 0,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    },
  };
}

// -----------------------------------------------------------------------------
// Product & Catalogue Overlays (preserves static catalogue as source of truth)
// -----------------------------------------------------------------------------

export async function listAdminProductOverridesService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ items: AdminProductOverrideRecord[] }> {
  await requireVerifiedActor(authContext, 'products.read');
  const db = getAdminFirestore();
  const snap = await db.collection(COLLECTIONS.PRODUCTS).limit(500).get();
  const items: AdminProductOverrideRecord[] = snap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      slug: cleanStr(data.slug, 128) || docSnap.id,
      productCode: cleanStr(data.productCode, 32),
      categoryId: isValidProductCategory(cleanStr(data.categoryId, 40))
        ? (cleanStr(data.categoryId, 40) as AdminProductOverrideRecord['categoryId'])
        : 'barber-chairs',
      categoryLabel: cleanStr(data.categoryLabel, 120),
      name: cleanStr(data.name, 180),
      description: cleanStr(data.description, 2000),
      features: Array.isArray(data.features)
        ? data.features.map((f: unknown) => cleanStr(f, 240)).filter(Boolean)
        : [],
      specifications: Array.isArray(data.specifications)
        ? data.specifications
            .map((s: unknown) => {
              const obj = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
              return { label: cleanStr(obj.label, 80), value: cleanStr(obj.value, 160) };
            })
            .filter((s: { label: string; value: string }) => Boolean(s.label && s.value))
        : [],
      imagePaths: Array.isArray(data.imagePaths)
        ? data.imagePaths.map((p: unknown) => cleanStr(p, 300)).filter(Boolean)
        : [],
      indicativeBaseRateInr:
        typeof data.indicativeBaseRateInr === 'number' ? data.indicativeBaseRateInr : null,
      pricingMode:
        data.pricingMode === 'quote_only' ? 'quote_only' : 'indicative_starting_from',
      isCustomizable: Boolean(data.isCustomizable ?? true),
      customizationOptions: Array.isArray(data.customizationOptions)
        ? data.customizationOptions.map((o: unknown) => cleanStr(o, 160)).filter(Boolean)
        : [],
      isActive: data.isActive !== false,
      featured: Boolean(data.featured),
      updatedByUid: cleanStr(data.updatedByUid, 128),
      updatedAtIso: toIso(data.updatedAt),
    };
  });
  return { items };
}

export interface ProductOverrideTransactionPort {
  exists: boolean;
  set: (data: Record<string, unknown>, options: { merge: true }) => void;
}

export async function applyAdminProductOverrideWithTx(
  actor: VerifiedActor,
  rawInput: unknown,
  runTx: (
    compositeId: string,
    operation: (port: ProductOverrideTransactionPort) => Promise<void>
  ) => Promise<void>
): Promise<{ product: AdminProductOverrideRecord }> {
  let validated;
  try {
    validated = validateAdminProductInput(rawInput);
  } catch (error) {
    if (error instanceof AdminProductValidationError) {
      throw new StaffAccessError('INVALID_ARGUMENT', error.message);
    }
    throw error;
  }

  let savedRecordData: Record<string, unknown> | null = null;
  await runTx(validated.compositeId, async (port) => {
    assertHasPermission(actor, port.exists ? 'products.update' : 'products.create');

    const recordData: Record<string, unknown> = {
      id: validated.compositeId,
      slug: validated.slug,
      productCode: validated.productCode,
      categoryId: validated.categoryId,
      categoryLabel: validated.categoryLabel,
      name: validated.name,
      description: validated.description,
      features: validated.features,
      specifications: validated.specifications,
      imagePaths: validated.imagePaths,
      indicativeBaseRateInr: validated.indicativeBaseRateInr,
      pricingMode: validated.pricingMode,
      isCustomizable: validated.isCustomizable,
      customizationOptions: validated.customizationOptions,
      isActive: validated.isActive,
      featured: validated.featured,
      updatedByUid: actor.uid,
      updatedAt: FieldValue.serverTimestamp(),
      ...(port.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    };

    port.set(recordData, { merge: true });
    savedRecordData = recordData;
  });

  const recordData = savedRecordData!;
  return {
    product: {
      id: validated.compositeId,
      slug: validated.slug,
      productCode: validated.productCode,
      categoryId: validated.categoryId,
      categoryLabel: validated.categoryLabel,
      name: validated.name,
      description: validated.description,
      features: validated.features,
      specifications: validated.specifications,
      imagePaths: validated.imagePaths,
      indicativeBaseRateInr: validated.indicativeBaseRateInr,
      pricingMode: validated.pricingMode,
      isCustomizable: validated.isCustomizable,
      customizationOptions: validated.customizationOptions,
      isActive: validated.isActive,
      featured: validated.featured,
      updatedByUid: String(recordData.updatedByUid ?? actor.uid),
      updatedAtIso: new Date().toISOString(),
    },
  };
}

export async function upsertAdminProductOverrideService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ product: AdminProductOverrideRecord }> {
  const actor = await requireVerifiedActor(authContext);
  const db = getAdminFirestore();

  return applyAdminProductOverrideWithTx(actor, rawInput, async (compositeId, operation) => {
    const ref = db.collection(COLLECTIONS.PRODUCTS).doc(compositeId);
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(ref);
      await operation({
        exists: existing.exists,
        set: (data, options) => {
          tx.set(ref, data, options);
        },
      });
    });
  });
}

// -----------------------------------------------------------------------------
// Enquiries
// -----------------------------------------------------------------------------

export async function listAdminEnquiriesService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ items: AdminEnquiryRecord[] }> {
  await requireVerifiedActor(authContext, 'quotations.read');
  const db = getAdminFirestore();
  const snap = await db
    .collection(COLLECTIONS.ENQUIRIES)
    .orderBy('createdAt', 'desc')
    .limit(200)
    .get();
  return {
    items: snap.docs.map((docSnap) => mapEnquiryRecord(docSnap.id, docSnap.data())),
  };
}

export async function createAdminEnquiryService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ enquiry: AdminEnquiryRecord }> {
  const actor = await requireVerifiedActor(authContext, 'quotations.create');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<CreateAdminEnquiryInput>;

  const source: EnquirySource = VALID_ENQUIRY_SOURCES.has(input.source as EnquirySource)
    ? (input.source as EnquirySource)
    : 'phone';
  const customerName = cleanStr(input.customerName, 120);
  const phone = cleanStr(input.phone, 32);
  const requestedProductSummary = cleanStr(input.requestedProductSummary, 500);
  if (!customerName || !phone || !requestedProductSummary) {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'Customer name, phone number, and requested product summary are required.'
    );
  }

  const db = getAdminFirestore();
  const enquiryId = generateId('enq');
  const referenceNumber = generateReference('PF-ENQ');
  const nowIso = new Date().toISOString();

  const history = [
    {
      id: generateId('act'),
      action: 'created',
      actorUid: actor.uid,
      actorEmail: actor.email,
      note: `Logged ${source} enquiry.`,
      createdAtIso: nowIso,
    },
  ];

  const docData = {
    id: enquiryId,
    referenceNumber,
    source,
    status: 'new' as EnquiryStatus,
    customerId: null,
    customerName,
    organizationName: cleanStr(input.organizationName, 160),
    email: cleanStr(input.email, 254).toLowerCase(),
    phone,
    requestedProductSummary,
    requestedProducts: [],
    deliveryLocation: cleanStr(input.deliveryLocation, 200),
    requirements: cleanStr(input.requirements, 2000),
    assignedToUid: input.assignedToUid ? cleanStr(input.assignedToUid, 128) : actor.uid,
    assignedToEmail: actor.email,
    linkedQuotationId: null,
    internalNotes: [],
    history,
    createdByUid: actor.uid,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };

  await db.collection(COLLECTIONS.ENQUIRIES).doc(enquiryId).set(docData);
  return {
    enquiry: {
      ...docData,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
  };
}

export async function updateAdminEnquiryService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ enquiry: AdminEnquiryRecord }> {
  const actor = await requireVerifiedActor(authContext, 'quotations.update');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<UpdateAdminEnquiryInput>;
  const enquiryId = cleanStr(input.enquiryId, 128);
  if (!enquiryId) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'enquiryId is required.');
  }

  const db = getAdminFirestore();
  const ref = db.collection(COLLECTIONS.ENQUIRIES).doc(enquiryId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new StaffAccessError('NOT_FOUND', 'Enquiry record was not found.');
  }

  const current = mapEnquiryRecord(snap.id, snap.data() ?? {});
  const nowIso = new Date().toISOString();
  const updates: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };
  const newHistory = [...current.history];
  const newNotes = [...current.internalNotes];

  if (input.status && VALID_ENQUIRY_STATUSES.has(input.status) && input.status !== current.status) {
    updates.status = input.status;
    newHistory.push({
      id: generateId('act'),
      action: 'status_changed',
      actorUid: actor.uid,
      actorEmail: actor.email,
      note: `Status updated from ${current.status} to ${input.status}.`,
      createdAtIso: nowIso,
    });
  }

  if (input.assignedToUid !== undefined) {
    updates.assignedToUid = input.assignedToUid ? cleanStr(input.assignedToUid, 128) : null;
    updates.assignedToEmail = input.assignedToEmail ? cleanStr(input.assignedToEmail, 254) : null;
    newHistory.push({
      id: generateId('act'),
      action: 'reassigned',
      actorUid: actor.uid,
      actorEmail: actor.email,
      note: updates.assignedToEmail
        ? `Assigned to ${updates.assignedToEmail}.`
        : 'Cleared staff assignment.',
      createdAtIso: nowIso,
    });
  }

  if (input.linkedQuotationId !== undefined) {
    updates.linkedQuotationId = input.linkedQuotationId
      ? cleanStr(input.linkedQuotationId, 128)
      : null;
  }

  const noteText = cleanStr(input.note, 2000);
  if (noteText) {
    newNotes.push({
      id: generateId('note'),
      authorUid: actor.uid,
      authorEmail: actor.email,
      note: noteText,
      createdAtIso: nowIso,
    });
    newHistory.push({
      id: generateId('act'),
      action: 'note_added',
      actorUid: actor.uid,
      actorEmail: actor.email,
      note: 'Added internal follow-up note.',
      createdAtIso: nowIso,
    });
  }

  updates.internalNotes = newNotes;
  updates.history = newHistory;
  await ref.update(updates);

  const refreshed = await ref.get();
  return { enquiry: mapEnquiryRecord(refreshed.id, refreshed.data() ?? {}) };
}

export async function convertEnquiryToQuotationService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ enquiry: AdminEnquiryRecord; quotation: AdminQuotationRecord }> {
  const actor = await requireVerifiedActor(authContext, 'quotations.create');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as {
    enquiryId?: string;
  };
  const enquiryId = cleanStr(input.enquiryId, 128);
  if (!enquiryId) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'enquiryId is required.');
  }

  const db = getAdminFirestore();
  const enquiryRef = db.collection(COLLECTIONS.ENQUIRIES).doc(enquiryId);
  const quotationId = generateId('qr');
  const referenceNumber = generateReference('PF-RFQ');
  const quoteRef = db.collection(COLLECTIONS.QUOTATION_REQUESTS).doc(quotationId);
  const nowIso = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const enquirySnap = await tx.get(enquiryRef);
    if (!enquirySnap.exists) {
      throw new StaffAccessError('NOT_FOUND', 'Enquiry record was not found.');
    }
    const enq = mapEnquiryRecord(enquirySnap.id, enquirySnap.data() ?? {});
    if (enq.linkedQuotationId) {
      throw new StaffAccessError(
        'ALREADY_EXISTS',
        `This enquiry is already linked to quotation ${enq.linkedQuotationId}.`
      );
    }
    if (enq.status === 'closed') {
      throw new StaffAccessError(
        'FAILED_PRECONDITION',
        'Closed enquiries cannot be converted into quotation requests. Re-open the enquiry first.'
      );
    }

    const requestedProducts = [
      {
        productId: 'custom',
        categoryId: 'custom',
        categoryName: 'Custom / Enquiry Brief',
        productCode: 'CUSTOM',
        productName: cleanStr(enq.requestedProductSummary, 180) || 'Enquiry Requirement',
        quantity: 1,
        customizationDetails: cleanStr(enq.requirements, 500),
        dimensions: '',
        materialFinishPreferences: '',
        indicativeBaseRateInr: null,
        imagePath: null,
      },
    ];

    tx.set(quoteRef, {
      id: quotationId,
      referenceNumber,
      userId: null,
      enquiryId,
      enquiryReferenceNumber: enq.referenceNumber,
      source: 'admin_enquiry',
      customerName: enq.customerName,
      organizationName: enq.organizationName || enq.customerName,
      email: enq.email || 'pending-enquiry@priyafurniture.local',
      phone: enq.phone,
      requestedProducts,
      itemCount: requestedProducts.length,
      totalQuantity: 1,
      deliveryLocation: enq.deliveryLocation || 'To be confirmed',
      additionalRequirements: enq.requirements || enq.requestedProductSummary,
      status: 'under_review' as AdminQuotationStatus,
      revisionNumber: 1,
      parentQuotationRequestId: null,
      activeQuotationVersionId: null,
      convertedOrderId: null,
      createdByUid: actor.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const nextHistory = [
      ...enq.history,
      {
        id: generateId('act'),
        action: 'converted_to_quotation',
        actorUid: actor.uid,
        actorEmail: actor.email,
        note: `Created quotation request ${referenceNumber}.`,
        createdAtIso: nowIso,
      },
    ];

    tx.update(enquiryRef, {
      linkedQuotationId: quotationId,
      status: 'quotation_sent' as EnquiryStatus,
      history: nextHistory,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  const [refreshedEnq, refreshedQuote] = await Promise.all([enquiryRef.get(), quoteRef.get()]);
  return {
    enquiry: mapEnquiryRecord(refreshedEnq.id, refreshedEnq.data() ?? {}),
    quotation: await hydrateQuotation(db, refreshedQuote.id, refreshedQuote.data() ?? {}, true),
  };
}

// -----------------------------------------------------------------------------
// Quotations, Versions & Isolated Internal Notes
// -----------------------------------------------------------------------------

async function hydrateQuotation(
  db: Firestore,
  docId: string,
  data: Record<string, unknown>,
  includeDetails: boolean
): Promise<AdminQuotationRecord> {
  const rawProducts = Array.isArray(data.requestedProducts) ? data.requestedProducts : [];
  const requestedProducts = rawProducts.map((raw) => {
    const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return {
      productId: cleanStr(item.productId, 128),
      categoryId: cleanStr(item.categoryId, 40),
      categoryName: cleanStr(item.categoryName, 120),
      productCode: cleanStr(item.productCode, 40),
      productName: cleanStr(item.productName, 180),
      quantity: Number(item.quantity ?? 1),
      customizationDetails: cleanStr(item.customizationDetails, 500),
      dimensions: cleanStr(item.dimensions, 200),
      materialFinishPreferences: cleanStr(item.materialFinishPreferences, 200),
      indicativeBaseRateInr:
        typeof item.indicativeBaseRateInr === 'number' ? item.indicativeBaseRateInr : null,
      imagePath: typeof item.imagePath === 'string' ? item.imagePath : null,
    };
  });

  let versions: AdminQuotationVersionRecord[] = [];
  let internalNotes: AdminQuotationInternalNoteRecord[] = [];
  const activeVersionId = data.activeQuotationVersionId
    ? cleanStr(data.activeQuotationVersionId, 128)
    : null;

  if (includeDetails) {
    const [versionsSnap, notesSnap] = await Promise.all([
      db
        .collection(COLLECTIONS.QUOTATION_REQUESTS)
        .doc(docId)
        .collection('versions')
        .orderBy('versionNumber', 'desc')
        .limit(20)
        .get(),
      db
        .collection(COLLECTIONS.QUOTATION_REQUESTS)
        .doc(docId)
        .collection('internalNotes')
        .orderBy('createdAt', 'desc')
        .limit(50)
        .get(),
    ]);

    versions = versionsSnap.docs.map((v) => mapQuotationVersion(v.id, docId, v.data()));
    internalNotes = notesSnap.docs.map((n) => {
      const nd = n.data();
      return {
        id: n.id,
        authorUid: cleanStr(nd.authorUid, 128),
        authorEmail: cleanStr(nd.authorEmail, 254),
        note: cleanStr(nd.note, 4000),
        createdAtIso: toIso(nd.createdAt) ?? new Date().toISOString(),
      };
    });
  }

  const activeVersion = activeVersionId
    ? versions.find((v) => v.id === activeVersionId) ?? versions[0] ?? null
    : versions[0] ?? null;

  return {
    id: docId,
    referenceNumber: cleanStr(data.referenceNumber, 40) || docId,
    userId: data.userId ? cleanStr(data.userId, 128) : null,
    source: cleanStr(data.source, 40) || 'web_catalogue',
    customerName: cleanStr(data.customerName, 120),
    organizationName: cleanStr(data.organizationName, 160),
    email: cleanStr(data.email, 254),
    phone: cleanStr(data.phone, 32),
    deliveryLocation: cleanStr(data.deliveryLocation, 200),
    additionalRequirements: cleanStr(data.additionalRequirements, 2000),
    status: VALID_QUOTATION_STATUSES.has(data.status as AdminQuotationStatus)
      ? (data.status as AdminQuotationStatus)
      : 'submitted',
    revisionNumber: Number(data.revisionNumber ?? 1),
    activeQuotationVersionId: activeVersionId,
    convertedOrderId: data.convertedOrderId ? cleanStr(data.convertedOrderId, 128) : null,
    itemCount: Number(data.itemCount ?? requestedProducts.length),
    totalQuantity: Number(data.totalQuantity ?? 0),
    requestedProducts,
    activeVersion,
    versions,
    internalNotes,
    createdAtIso: toIso(data.createdAt),
    updatedAtIso: toIso(data.updatedAt),
  };
}

export async function listAdminQuotationsService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ items: AdminQuotationRecord[] }> {
  await requireVerifiedActor(authContext, 'quotations.read');
  const db = getAdminFirestore();
  const snap = await db
    .collection(COLLECTIONS.QUOTATION_REQUESTS)
    .orderBy('createdAt', 'desc')
    .limit(150)
    .get();

  const items = await Promise.all(
    snap.docs.map((docSnap) => hydrateQuotation(db, docSnap.id, docSnap.data(), true))
  );
  return { items };
}

export async function createAdminQuotationVersionService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ quotation: AdminQuotationRecord; version: AdminQuotationVersionRecord }> {
  const actor = await requireVerifiedActor(authContext, 'quotations.update');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<CreateQuotationVersionInput>;

  const quotationRequestId = cleanStr(input.quotationRequestId, 128);
  if (!quotationRequestId) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'quotationRequestId is required.');
  }

  const rawItems = Array.isArray(input.lineItems) ? input.lineItems : [];
  if (rawItems.length === 0 || rawItems.length > 20) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Quotation must include between 1 and 20 priced items.');
  }

  const discountPercent = cleanNum(input.discountPercent ?? 0, 0, 50);
  const freightAndPackingInr = cleanNum(input.freightAndPackingInr ?? 0, 0, 10_000_000);
  const gstPercent = cleanNum(input.gstPercent ?? 18, 0, 28);
  const markApproved = Boolean(input.markApproved);

  // Security & commercial governance: discounts > 0 and final approval require `quotations.approve`.
  if (discountPercent > 0 || markApproved) {
    assertHasPermission(actor, 'quotations.approve');
  }

  const lineItems: QuotationVersionLineItem[] = rawItems.map((item) => {
    const qty = cleanNum(item.quantity, 1, 10_000);
    // Final unit pricing must be explicitly entered and positive (never auto-inherited from indicative rate).
    const unitPriceInr = cleanNum(item.unitPriceInr, 1, 10_000_000);
    return {
      productId: cleanStr(item.productId, 128) || 'custom',
      productCode: cleanStr(item.productCode, 40) || 'CUSTOM',
      productName: cleanStr(item.productName, 180) || 'Custom Furniture',
      categoryName: cleanStr(item.categoryName, 120) || 'Custom',
      quantity: Math.round(qty),
      customizationDetails: cleanStr(item.customizationDetails, 500),
      unitPriceInr,
      lineTotalInr: Math.round(unitPriceInr * Math.round(qty) * 100) / 100,
      indicativeReferenceRateInr:
        typeof item.indicativeReferenceRateInr === 'number'
          ? item.indicativeReferenceRateInr
          : null,
    };
  });

  const subtotalInr = Math.round(lineItems.reduce((sum, i) => sum + i.lineTotalInr, 0) * 100) / 100;
  const discountAmountInr = Math.round(subtotalInr * (discountPercent / 100) * 100) / 100;
  const taxableAmountInr =
    Math.round(Math.max(0, subtotalInr - discountAmountInr + freightAndPackingInr) * 100) / 100;
  const gstAmountInr = Math.round(taxableAmountInr * (gstPercent / 100) * 100) / 100;
  const grandTotalInr = Math.round((taxableAmountInr + gstAmountInr) * 100) / 100;

  const validUntilIso =
    cleanStr(input.validUntilIso, 40) ||
    new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const termsAndConditions = cleanStr(input.termsAndConditions, 4000);

  const db = getAdminFirestore();
  const quoteRef = db.collection(COLLECTIONS.QUOTATION_REQUESTS).doc(quotationRequestId);

  const versionId = generateId('qv');
  const nowIso = new Date().toISOString();

  let createdVersion: AdminQuotationVersionRecord | null = null;

  await db.runTransaction(async (tx) => {
    const quoteSnap = await tx.get(quoteRef);
    if (!quoteSnap.exists) {
      throw new StaffAccessError('NOT_FOUND', 'Quotation request was not found.');
    }
    const qData = quoteSnap.data() ?? {};
    if (qData.convertedOrderId) {
      throw new StaffAccessError(
        'FAILED_PRECONDITION',
        'Cannot create a new quotation revision after conversion to an order.'
      );
    }

    const prevVersionsSnap = await tx.get(
      quoteRef.collection('versions').orderBy('versionNumber', 'desc').limit(1)
    );
    const nextVersionNumber = prevVersionsSnap.empty
      ? 1
      : Number(prevVersionsSnap.docs[0].data().versionNumber ?? 0) + 1;

    const versionDoc = {
      id: versionId,
      quotationRequestId,
      versionNumber: nextVersionNumber,
      lineItems,
      subtotalInr,
      discountPercent,
      discountAmountInr,
      freightAndPackingInr,
      taxableAmountInr,
      gstPercent,
      gstAmountInr,
      grandTotalInr,
      validUntilIso,
      termsAndConditions,
      preparedByUid: actor.uid,
      preparedByEmail: actor.email,
      approvedByUid: markApproved ? actor.uid : null,
      approvedByEmail: markApproved ? actor.email : null,
      sentAt: null,
      sentVia: null,
      createdAt: FieldValue.serverTimestamp(),
    };

    const nextStatus: AdminQuotationStatus = markApproved ? 'approved' : 'quotation_prepared';

    tx.set(quoteRef.collection('versions').doc(versionId), versionDoc);
    tx.update(quoteRef, {
      status: nextStatus,
      revisionNumber: nextVersionNumber,
      activeQuotationVersionId: versionId,
      activeGrandTotalInr: grandTotalInr,
      updatedAt: FieldValue.serverTimestamp(),
    });

    createdVersion = {
      ...versionDoc,
      sentAtIso: null,
      createdAtIso: nowIso,
    };
  });

  const refreshed = await quoteRef.get();
  const quotation = await hydrateQuotation(db, refreshed.id, refreshed.data() ?? {}, true);
  return { quotation, version: createdVersion! };
}

export async function updateAdminQuotationStatusService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ quotation: AdminQuotationRecord }> {
  const actor = await requireVerifiedActor(authContext, 'quotations.update');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<UpdateQuotationStatusInput>;
  const quotationRequestId = cleanStr(input.quotationRequestId, 128);
  const status = input.status;

  if (!quotationRequestId || !status || !VALID_QUOTATION_STATUSES.has(status)) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Valid quotationRequestId and status are required.');
  }

  if (status === 'approved' || status === 'converted_to_order') {
    assertHasPermission(actor, 'quotations.approve');
  }

  const db = getAdminFirestore();
  const ref = db.collection(COLLECTIONS.QUOTATION_REQUESTS).doc(quotationRequestId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new StaffAccessError('NOT_FOUND', 'Quotation request was not found.');
  }

  const qData = snap.data() ?? {};
  if (qData.convertedOrderId && status !== 'converted_to_order') {
    throw new StaffAccessError(
      'FAILED_PRECONDITION',
      'This quotation has already been converted to a confirmed order and its status cannot be changed.'
    );
  }
  if (status === 'approved' && !qData.activeQuotationVersionId) {
    throw new StaffAccessError(
      'FAILED_PRECONDITION',
      'Prepare a priced quotation version with authorized rates before marking it approved.'
    );
  }

  await ref.update({
    status,
    updatedAt: FieldValue.serverTimestamp(),
  });

  const noteText = cleanStr(input.note, 2000);
  if (noteText) {
    await ref.collection('internalNotes').doc(generateId('note')).set({
      authorUid: actor.uid,
      authorEmail: actor.email,
      note: `[Status -> ${status}] ${noteText}`,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  const refreshed = await ref.get();
  return { quotation: await hydrateQuotation(db, refreshed.id, refreshed.data() ?? {}, true) };
}

export async function addAdminQuotationNoteService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ quotation: AdminQuotationRecord }> {
  const actor = await requireVerifiedActor(authContext, 'quotations.update');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as {
    quotationRequestId?: string;
    note?: string;
  };
  const quotationRequestId = cleanStr(input.quotationRequestId, 128);
  const note = cleanStr(input.note, 4000);
  if (!quotationRequestId || !note) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Quotation ID and note text are required.');
  }

  const db = getAdminFirestore();
  const ref = db.collection(COLLECTIONS.QUOTATION_REQUESTS).doc(quotationRequestId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new StaffAccessError('NOT_FOUND', 'Quotation request was not found.');
  }

  await ref.collection('internalNotes').doc(generateId('note')).set({
    authorUid: actor.uid,
    authorEmail: actor.email,
    note,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  const refreshed = await ref.get();
  return { quotation: await hydrateQuotation(db, refreshed.id, refreshed.data() ?? {}, true) };
}

export async function recordAdminQuotationSentService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ quotation: AdminQuotationRecord }> {
  const actor = await requireVerifiedActor(authContext, 'quotations.update');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<RecordQuotationSendInput>;
  const quotationRequestId = cleanStr(input.quotationRequestId, 128);
  const versionId = cleanStr(input.versionId, 128);
  const channel =
    input.channel === 'email' || input.channel === 'whatsapp' || input.channel === 'pdf_download'
      ? input.channel
      : null;

  if (!quotationRequestId || !versionId || !channel) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'quotationRequestId, versionId, and channel are required.');
  }

  const db = getAdminFirestore();
  const quoteRef = db.collection(COLLECTIONS.QUOTATION_REQUESTS).doc(quotationRequestId);
  const versionRef = quoteRef.collection('versions').doc(versionId);

  const [quoteSnap, versionSnap] = await Promise.all([quoteRef.get(), versionRef.get()]);
  if (!quoteSnap.exists || !versionSnap.exists) {
    throw new StaffAccessError('NOT_FOUND', 'Quotation or version was not found.');
  }

  const currentStatus = cleanStr(quoteSnap.data()?.status, 40);
  const batch = db.batch();
  batch.update(versionRef, {
    sentAt: FieldValue.serverTimestamp(),
    sentVia: channel,
  });
  if (currentStatus === 'quotation_prepared' || currentStatus === 'under_review' || currentStatus === 'submitted') {
    batch.update(quoteRef, {
      status: 'awaiting_customer_approval',
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    batch.update(quoteRef, { updatedAt: FieldValue.serverTimestamp() });
  }
  batch.set(quoteRef.collection('internalNotes').doc(generateId('note')), {
    authorUid: actor.uid,
    authorEmail: actor.email,
    note: `Quotation revision shared via ${channel}.`,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();

  const refreshed = await quoteRef.get();
  return { quotation: await hydrateQuotation(db, refreshed.id, refreshed.data() ?? {}, true) };
}

// -----------------------------------------------------------------------------
// Orders
// -----------------------------------------------------------------------------

export async function listAdminOrdersService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ items: AdminOrderRecord[] }> {
  await requireVerifiedActor(authContext, 'manufacturing.read');
  const db = getAdminFirestore();
  const snap = await db
    .collection(COLLECTIONS.ORDERS)
    .orderBy('createdAt', 'desc')
    .limit(200)
    .get();
  return {
    items: snap.docs.map((docSnap) => mapOrderRecord(docSnap.id, docSnap.data())),
  };
}

export async function convertQuotationToOrderService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ order: AdminOrderRecord }> {
  const actor = await requireVerifiedActor(authContext, 'quotations.approve');
  assertHasPermission(actor, 'manufacturing.manage');

  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<ConvertQuotationToOrderInput>;
  const quotationRequestId = cleanStr(input.quotationRequestId, 128);
  if (!quotationRequestId) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'quotationRequestId is required.');
  }

  const advancePaidInr = cleanNum(input.advancePaidInr ?? 0, 0, 50_000_000);
  const db = getAdminFirestore();
  const quoteRef = db.collection(COLLECTIONS.QUOTATION_REQUESTS).doc(quotationRequestId);
  const orderId = generateId('ord');
  const orderNumber = generateReference('PF-ORD');
  const orderRef = db.collection(COLLECTIONS.ORDERS).doc(orderId);
  const nowIso = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const quoteSnap = await tx.get(quoteRef);
    if (!quoteSnap.exists) {
      throw new StaffAccessError('NOT_FOUND', 'Quotation request was not found.');
    }
    const qData = quoteSnap.data() ?? {};
    if (qData.convertedOrderId) {
      throw new StaffAccessError(
        'ALREADY_EXISTS',
        `This quotation has already been converted to order ${qData.convertedOrderId}.`
      );
    }
    if (qData.status !== 'approved') {
      throw new StaffAccessError(
        'FAILED_PRECONDITION',
        'Only approved quotations with finalized pricing can be converted into orders.'
      );
    }
    const activeVersionId = cleanStr(qData.activeQuotationVersionId, 128);
    if (!activeVersionId) {
      throw new StaffAccessError(
        'FAILED_PRECONDITION',
        'No finalized quotation version is attached to this quotation request.'
      );
    }

    const versionSnap = await tx.get(quoteRef.collection('versions').doc(activeVersionId));
    if (!versionSnap.exists) {
      throw new StaffAccessError('NOT_FOUND', 'Active quotation version document was not found.');
    }
    const version = mapQuotationVersion(versionSnap.id, quotationRequestId, versionSnap.data() ?? {});

    const paymentStatus: AdminOrderRecord['paymentStatus'] =
      advancePaidInr >= version.grandTotalInr
        ? 'paid'
        : advancePaidInr > 0
          ? 'advance_received'
          : 'unpaid';

    const orderDoc = {
      id: orderId,
      orderNumber,
      quotationRequestId,
      quotationReferenceNumber: cleanStr(qData.referenceNumber, 40) || quotationRequestId,
      quotationVersionId: activeVersionId,
      customerUid: qData.userId ? cleanStr(qData.userId, 128) : null,
      customerName: cleanStr(qData.customerName, 120),
      organizationName: cleanStr(qData.organizationName, 160),
      email: cleanStr(qData.email, 254),
      phone: cleanStr(qData.phone, 32),
      deliveryLocation: cleanStr(qData.deliveryLocation, 200),
      status: 'confirmed' as OrderStatus,
      expectedDeliveryDateIso: input.expectedDeliveryDateIso
        ? cleanStr(input.expectedDeliveryDateIso, 40)
        : null,
      assignedToUid: input.assignedToUid ? cleanStr(input.assignedToUid, 128) : actor.uid,
      assignedToEmail: input.assignedToEmail ? cleanStr(input.assignedToEmail, 254) : actor.email,
      items: version.lineItems,
      subtotalInr: version.subtotalInr,
      discountAmountInr: version.discountAmountInr,
      freightAndPackingInr: version.freightAndPackingInr,
      gstPercent: version.gstPercent,
      gstAmountInr: version.gstAmountInr,
      grandTotalInr: version.grandTotalInr,
      advancePaidInr,
      paymentStatus,
      notes: cleanStr(input.notes, 2000),
      timeline: [
        {
          id: generateId('tl'),
          status: 'confirmed' as OrderStatus,
          actorUid: actor.uid,
          actorEmail: actor.email,
          note: `Converted from approved quotation ${cleanStr(qData.referenceNumber, 40)} (Rev v${version.versionNumber}).`,
          createdAtIso: nowIso,
        },
      ],
      createdByUid: actor.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const linkedEnquiryId = qData.enquiryId ? cleanStr(qData.enquiryId, 128) : '';
    const linkedEnquiryRef = linkedEnquiryId
      ? db.collection(COLLECTIONS.ENQUIRIES).doc(linkedEnquiryId)
      : null;
    const linkedEnquirySnap = linkedEnquiryRef ? await tx.get(linkedEnquiryRef) : null;

    tx.set(orderRef, orderDoc);
    tx.update(quoteRef, {
      status: 'converted_to_order',
      convertedOrderId: orderId,
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (linkedEnquiryRef && linkedEnquirySnap?.exists) {
      const enqData = mapEnquiryRecord(linkedEnquirySnap.id, linkedEnquirySnap.data() ?? {});
      tx.update(linkedEnquiryRef, {
        status: 'converted' as EnquiryStatus,
        history: [
          ...enqData.history,
          {
            id: generateId('act'),
            action: 'converted_to_order',
            actorUid: actor.uid,
            actorEmail: actor.email,
            note: `Quotation converted to Sales Order ${orderNumber}.`,
            createdAtIso: nowIso,
          },
        ],
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  });

  const saved = await orderRef.get();
  return { order: mapOrderRecord(saved.id, saved.data() ?? {}) };
}

export async function updateAdminOrderService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ order: AdminOrderRecord }> {
  const actor = await requireVerifiedActor(authContext, 'manufacturing.manage');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<UpdateAdminOrderInput>;
  const orderId = cleanStr(input.orderId, 128);
  if (!orderId) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'orderId is required.');
  }

  const db = getAdminFirestore();
  const ref = db.collection(COLLECTIONS.ORDERS).doc(orderId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new StaffAccessError('NOT_FOUND', 'Order was not found.');
  }

  const current = mapOrderRecord(snap.id, snap.data() ?? {});
  const nowIso = new Date().toISOString();
  const updates: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };
  const timeline = [...current.timeline];

  if (input.status && VALID_ORDER_STATUSES.has(input.status) && input.status !== current.status) {
    updates.status = input.status;
    timeline.push({
      id: generateId('tl'),
      status: input.status,
      actorUid: actor.uid,
      actorEmail: actor.email,
      note:
        cleanStr(input.timelineNote, 500) ||
        `Order stage moved from ${current.status.replace(/_/g, ' ')} to ${input.status.replace(/_/g, ' ')}.`,
      createdAtIso: nowIso,
    });
  } else if (cleanStr(input.timelineNote, 500)) {
    timeline.push({
      id: generateId('tl'),
      status: current.status,
      actorUid: actor.uid,
      actorEmail: actor.email,
      note: cleanStr(input.timelineNote, 500),
      createdAtIso: nowIso,
    });
  }

  if (input.expectedDeliveryDateIso !== undefined) {
    updates.expectedDeliveryDateIso = input.expectedDeliveryDateIso
      ? cleanStr(input.expectedDeliveryDateIso, 40)
      : null;
  }

  if (input.assignedToUid !== undefined) {
    updates.assignedToUid = input.assignedToUid ? cleanStr(input.assignedToUid, 128) : null;
    updates.assignedToEmail = input.assignedToEmail ? cleanStr(input.assignedToEmail, 254) : null;
  }

  if (input.advancePaidInr !== undefined) {
    const paid = cleanNum(input.advancePaidInr, 0, 50_000_000);
    updates.advancePaidInr = paid;
    updates.paymentStatus =
      paid >= current.grandTotalInr ? 'paid' : paid > 0 ? 'advance_received' : 'unpaid';
  }

  if (input.notes !== undefined) {
    updates.notes = cleanStr(input.notes, 2000);
  }

  updates.timeline = timeline;
  await ref.update(updates);

  const refreshed = await ref.get();
  return { order: mapOrderRecord(refreshed.id, refreshed.data() ?? {}) };
}

// -----------------------------------------------------------------------------
// Business Settings (`/settings/general`, `/settings/quotation`, `/settings/catalogue`)
// -----------------------------------------------------------------------------

export async function getAdminBusinessSettingsService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ settings: AdminBusinessSettingsRecord }> {
  await requireVerifiedActor(authContext);
  const db = getAdminFirestore();
  const defaults = getDefaultSettings();

  const [genSnap, quoteSnap, catSnap] = await Promise.all([
    db.collection(COLLECTIONS.SETTINGS).doc('general').get(),
    db.collection(COLLECTIONS.SETTINGS).doc('quotation').get(),
    db.collection(COLLECTIONS.SETTINGS).doc('catalogue').get(),
  ]);

  const g = genSnap.data() ?? {};
  const q = quoteSnap.data() ?? {};
  const c = catSnap.data() ?? {};

  const updatedAtIso =
    [toIso(g.updatedAt), toIso(q.updatedAt), toIso(c.updatedAt)]
      .filter((v): v is string => Boolean(v))
      .sort()
      .pop() ?? null;

  return {
    settings: {
      general: {
        ...defaults.general,
        companyDisplayName: cleanStr(g.companyDisplayName, 120) || defaults.general.companyDisplayName,
        legalEntityName: cleanStr(g.legalEntityName, 160) || defaults.general.legalEntityName,
        contactEmail: cleanStr(g.contactEmail, 254),
        contactPhone: cleanStr(g.contactPhone, 32) || defaults.general.contactPhone,
        whatsappNumber: cleanStr(g.whatsappNumber, 32) || defaults.general.whatsappNumber,
        factoryAddress: cleanStr(g.factoryAddress, 400),
        city: cleanStr(g.city, 100),
        state: cleanStr(g.state, 100) || defaults.general.state,
        postalCode: cleanStr(g.postalCode, 20),
        gstNumber: cleanStr(g.gstNumber, 32),
        panNumber: cleanStr(g.panNumber, 20),
        bankName: cleanStr(g.bankName, 120),
        bankAccountNumber: cleanStr(g.bankAccountNumber, 40),
        bankIfsc: cleanStr(g.bankIfsc, 20),
        currencyCode: 'INR',
        timezone: cleanStr(g.timezone, 60) || defaults.general.timezone,
      },
      quotation: {
        ...defaults.quotation,
        referencePrefix: cleanStr(q.referencePrefix, 20) || defaults.quotation.referencePrefix,
        defaultValidityDays:
          typeof q.defaultValidityDays === 'number'
            ? q.defaultValidityDays
            : defaults.quotation.defaultValidityDays,
        defaultGstPercent:
          typeof q.defaultGstPercent === 'number'
            ? q.defaultGstPercent
            : defaults.quotation.defaultGstPercent,
        defaultTermsAndConditions:
          cleanStr(q.defaultTermsAndConditions, 4000) ||
          defaults.quotation.defaultTermsAndConditions,
        pricingDisclaimerText:
          cleanStr(q.pricingDisclaimerText, 500) || defaults.quotation.pricingDisclaimerText,
        maxItemsPerRequest:
          typeof q.maxItemsPerRequest === 'number'
            ? q.maxItemsPerRequest
            : defaults.quotation.maxItemsPerRequest,
        notifyOnNewQuotation:
          typeof q.notifyOnNewQuotation === 'boolean'
            ? q.notifyOnNewQuotation
            : defaults.quotation.notifyOnNewQuotation,
        notifyOnOrderStatusChange:
          typeof q.notifyOnOrderStatusChange === 'boolean'
            ? q.notifyOnOrderStatusChange
            : defaults.quotation.notifyOnOrderStatusChange,
        notificationEmail: cleanStr(q.notificationEmail, 254),
      },
      catalogue: {
        catalogueSource: c.catalogueSource === 'firestore' ? 'firestore' : 'static',
        showIndicativeStartingRates:
          typeof c.showIndicativeStartingRates === 'boolean'
            ? c.showIndicativeStartingRates
            : true,
      },
      updatedAtIso,
      updatedByUid: cleanStr(g.updatedBy ?? q.updatedBy ?? c.updatedBy, 128) || null,
    },
  };
}

export async function updateAdminBusinessSettingsService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ settings: AdminBusinessSettingsRecord }> {
  const actor = await requireVerifiedActor(authContext, 'settings.manage');
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<AdminBusinessSettingsRecord>;
  const defaults = getDefaultSettings();

  const gen = input.general ?? defaults.general;
  const quo = input.quotation ?? defaults.quotation;
  const cat = input.catalogue ?? defaults.catalogue;

  const defaultValidityDays = Math.round(cleanNum(quo.defaultValidityDays ?? 15, 1, 180));
  const defaultGstPercent = cleanNum(quo.defaultGstPercent ?? 18, 0, 28);
  const maxItemsPerRequest = Math.round(cleanNum(quo.maxItemsPerRequest ?? 10, 1, 25));

  const db = getAdminFirestore();
  const batch = db.batch();

  batch.set(
    db.collection(COLLECTIONS.SETTINGS).doc('general'),
    {
      id: 'general',
      schemaVersion: 1,
      updatedBy: actor.uid,
      companyDisplayName: cleanStr(gen.companyDisplayName, 120) || 'Priya Furniture',
      legalEntityName: cleanStr(gen.legalEntityName, 160) || 'Priya Furniture',
      contactEmail: cleanStr(gen.contactEmail, 254),
      contactPhone: cleanStr(gen.contactPhone, 32),
      whatsappNumber: cleanStr(gen.whatsappNumber, 32),
      factoryAddress: cleanStr(gen.factoryAddress, 400),
      city: cleanStr(gen.city, 100),
      state: cleanStr(gen.state, 100),
      postalCode: cleanStr(gen.postalCode, 20),
      gstNumber: cleanStr(gen.gstNumber, 32).toUpperCase(),
      panNumber: cleanStr(gen.panNumber, 20).toUpperCase(),
      bankName: cleanStr(gen.bankName, 120),
      bankAccountNumber: cleanStr(gen.bankAccountNumber, 40),
      bankIfsc: cleanStr(gen.bankIfsc, 20).toUpperCase(),
      currencyCode: 'INR',
      timezone: cleanStr(gen.timezone, 60) || 'Asia/Kolkata',
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  batch.set(
    db.collection(COLLECTIONS.SETTINGS).doc('quotation'),
    {
      id: 'quotation',
      schemaVersion: 1,
      updatedBy: actor.uid,
      referencePrefix: cleanStr(quo.referencePrefix, 20).toUpperCase() || 'PF-RFQ',
      defaultValidityDays,
      defaultGstPercent,
      defaultTermsAndConditions: cleanStr(quo.defaultTermsAndConditions, 4000),
      pricingDisclaimerText: cleanStr(quo.pricingDisclaimerText, 500),
      maxItemsPerRequest,
      notifyOnNewQuotation: Boolean(quo.notifyOnNewQuotation),
      notifyOnOrderStatusChange: Boolean(quo.notifyOnOrderStatusChange),
      notificationEmail: cleanStr(quo.notificationEmail, 254),
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  batch.set(
    db.collection(COLLECTIONS.SETTINGS).doc('catalogue'),
    {
      id: 'catalogue',
      schemaVersion: 1,
      updatedBy: actor.uid,
      catalogueSource: cat.catalogueSource === 'firestore' ? 'firestore' : 'static',
      showIndicativeStartingRates: Boolean(cat.showIndicativeStartingRates),
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await batch.commit();
  return getAdminBusinessSettingsService(authContext);
}
