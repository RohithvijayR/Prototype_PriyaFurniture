/**
 * Priya Furniture ERP — Server-Side Admin ERP Contracts
 *
 * Shared request/response and Firestore record types for privileged Admin Panel
 * operations executed exclusively via Firebase Cloud Functions v2 (Admin SDK).
 */

import type { ProductCategoryId } from '../services/productCatalogueValidation';

export type EnquirySource = 'website' | 'phone' | 'whatsapp';

export type EnquiryStatus =
  | 'new'
  | 'contacted'
  | 'qualified'
  | 'quotation_sent'
  | 'converted'
  | 'closed';

export type AdminQuotationStatus =
  | 'submitted'
  | 'under_review'
  | 'quotation_prepared'
  | 'awaiting_customer_approval'
  | 'approved'
  | 'declined'
  | 'expired'
  | 'converted_to_order';

export type OrderStatus =
  | 'confirmed'
  | 'in_production'
  | 'quality_check'
  | 'ready_for_dispatch'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

export type CustomerCategory = 'individual' | 'business' | 'partner';

export interface AdminCustomerRecord {
  id: string;
  uid: string | null;
  source: 'registered_user' | 'quotation_contact' | 'enquiry_contact' | 'admin_created';
  displayName: string;
  email: string;
  phoneNumber: string;
  organizationName: string;
  category: CustomerCategory;
  city: string;
  state: string;
  gstNumber: string;
  notes: string;
  enquiryCount: number;
  quotationCount: number;
  orderCount: number;
  totalOrderValueInr: number;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface UpsertAdminCustomerInput {
  id?: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  organizationName?: string;
  category: CustomerCategory;
  city?: string;
  state?: string;
  gstNumber?: string;
  notes?: string;
}

export type { ProductCategoryId };

export interface AdminProductOverrideRecord {
  id: string;
  slug: string;
  productCode: string;
  categoryId: ProductCategoryId;
  categoryLabel: string;
  name: string;
  description: string;
  features: string[];
  specifications: Array<{ label: string; value: string }>;
  imagePaths: string[];
  indicativeBaseRateInr: number | null;
  pricingMode: 'indicative_starting_from' | 'quote_only';
  isCustomizable: boolean;
  customizationOptions: string[];
  isActive: boolean;
  featured: boolean;
  updatedByUid: string;
  updatedAtIso: string | null;
}

export interface UpsertAdminProductInput {
  id?: string;
  productCode: string;
  categoryId: ProductCategoryId;
  categoryLabel: string;
  name: string;
  description: string;
  features: string[];
  specifications: Array<{ label: string; value: string }>;
  imagePaths: string[];
  indicativeBaseRateInr: number | null;
  pricingMode: 'indicative_starting_from' | 'quote_only';
  isCustomizable: boolean;
  customizationOptions: string[];
  isActive: boolean;
  featured: boolean;
}

export interface EnquiryActivityItem {
  id: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  note: string;
  createdAtIso: string;
}

export interface AdminEnquiryRecord {
  id: string;
  referenceNumber: string;
  source: EnquirySource;
  status: EnquiryStatus;
  customerId: string | null;
  customerName: string;
  organizationName: string;
  email: string;
  phone: string;
  requestedProductSummary: string;
  requestedProducts: Array<{
    productId: string;
    productCode: string;
    productName: string;
    categoryName: string;
    quantity: number;
  }>;
  deliveryLocation: string;
  requirements: string;
  assignedToUid: string | null;
  assignedToEmail: string | null;
  linkedQuotationId: string | null;
  internalNotes: Array<{
    id: string;
    authorUid: string;
    authorEmail: string;
    note: string;
    createdAtIso: string;
  }>;
  history: EnquiryActivityItem[];
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface CreateAdminEnquiryInput {
  source: EnquirySource;
  customerName: string;
  organizationName?: string;
  email?: string;
  phone: string;
  requestedProductSummary: string;
  deliveryLocation?: string;
  requirements?: string;
  assignedToUid?: string | null;
}

export interface UpdateAdminEnquiryInput {
  enquiryId: string;
  status?: EnquiryStatus;
  assignedToUid?: string | null;
  assignedToEmail?: string | null;
  note?: string;
  linkedQuotationId?: string | null;
}

export interface QuotationVersionLineItem {
  productId: string;
  productCode: string;
  productName: string;
  categoryName: string;
  quantity: number;
  customizationDetails: string;
  /** Authorized unit selling price in INR — explicitly entered by staff/admin/owner, never auto-filled from indicative rate. */
  unitPriceInr: number;
  lineTotalInr: number;
  /** Snapshot of indicative reference rate shown for comparison only. */
  indicativeReferenceRateInr: number | null;
}

export interface AdminQuotationVersionRecord {
  id: string;
  quotationRequestId: string;
  versionNumber: number;
  lineItems: QuotationVersionLineItem[];
  subtotalInr: number;
  discountPercent: number;
  discountAmountInr: number;
  freightAndPackingInr: number;
  taxableAmountInr: number;
  gstPercent: number;
  gstAmountInr: number;
  grandTotalInr: number;
  validUntilIso: string;
  termsAndConditions: string;
  preparedByUid: string;
  preparedByEmail: string;
  approvedByUid: string | null;
  approvedByEmail: string | null;
  sentAtIso: string | null;
  sentVia: 'email' | 'whatsapp' | 'pdf_download' | null;
  createdAtIso: string;
}

export interface AdminQuotationInternalNoteRecord {
  id: string;
  authorUid: string;
  authorEmail: string;
  note: string;
  createdAtIso: string;
}

export interface AdminQuotationRecord {
  id: string;
  referenceNumber: string;
  userId: string | null;
  source: string;
  customerName: string;
  organizationName: string;
  email: string;
  phone: string;
  deliveryLocation: string;
  additionalRequirements: string;
  status: AdminQuotationStatus;
  revisionNumber: number;
  activeQuotationVersionId: string | null;
  convertedOrderId: string | null;
  itemCount: number;
  totalQuantity: number;
  requestedProducts: Array<{
    productId: string;
    categoryId: string;
    categoryName: string;
    productCode: string;
    productName: string;
    quantity: number;
    customizationDetails: string;
    dimensions: string;
    materialFinishPreferences: string;
    indicativeBaseRateInr: number | null;
    imagePath: string | null;
  }>;
  activeVersion: AdminQuotationVersionRecord | null;
  versions: AdminQuotationVersionRecord[];
  internalNotes: AdminQuotationInternalNoteRecord[];
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface CreateQuotationVersionInput {
  quotationRequestId: string;
  lineItems: Array<{
    productId: string;
    productCode: string;
    productName: string;
    categoryName: string;
    quantity: number;
    customizationDetails?: string;
    unitPriceInr: number;
    indicativeReferenceRateInr?: number | null;
  }>;
  discountPercent: number;
  freightAndPackingInr: number;
  gstPercent: number;
  validUntilIso: string;
  termsAndConditions: string;
  markApproved?: boolean;
}

export interface UpdateQuotationStatusInput {
  quotationRequestId: string;
  status: AdminQuotationStatus;
  note?: string;
}

export interface RecordQuotationSendInput {
  quotationRequestId: string;
  versionId: string;
  channel: 'email' | 'whatsapp' | 'pdf_download';
}

export interface OrderTimelineEntry {
  id: string;
  status: OrderStatus;
  actorUid: string;
  actorEmail: string;
  note: string;
  createdAtIso: string;
}

export interface AdminOrderRecord {
  id: string;
  orderNumber: string;
  quotationRequestId: string;
  quotationReferenceNumber: string;
  quotationVersionId: string;
  customerUid: string | null;
  customerName: string;
  organizationName: string;
  email: string;
  phone: string;
  deliveryLocation: string;
  status: OrderStatus;
  expectedDeliveryDateIso: string | null;
  assignedToUid: string | null;
  assignedToEmail: string | null;
  items: QuotationVersionLineItem[];
  subtotalInr: number;
  discountAmountInr: number;
  freightAndPackingInr: number;
  gstPercent: number;
  gstAmountInr: number;
  grandTotalInr: number;
  advancePaidInr: number;
  paymentStatus: 'unpaid' | 'advance_received' | 'paid';
  notes: string;
  timeline: OrderTimelineEntry[];
  createdByUid: string;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface ConvertQuotationToOrderInput {
  quotationRequestId: string;
  expectedDeliveryDateIso?: string | null;
  assignedToUid?: string | null;
  assignedToEmail?: string | null;
  advancePaidInr?: number;
  notes?: string;
}

export interface UpdateAdminOrderInput {
  orderId: string;
  status?: OrderStatus;
  expectedDeliveryDateIso?: string | null;
  assignedToUid?: string | null;
  assignedToEmail?: string | null;
  advancePaidInr?: number;
  notes?: string;
  timelineNote?: string;
}

export interface AdminBusinessSettingsRecord {
  general: {
    companyDisplayName: string;
    legalEntityName: string;
    contactEmail: string;
    contactPhone: string;
    whatsappNumber: string;
    factoryAddress: string;
    city: string;
    state: string;
    postalCode: string;
    gstNumber: string;
    panNumber: string;
    bankName: string;
    bankAccountNumber: string;
    bankIfsc: string;
    currencyCode: 'INR';
    timezone: string;
  };
  quotation: {
    referencePrefix: string;
    defaultValidityDays: number;
    defaultGstPercent: number;
    defaultTermsAndConditions: string;
    pricingDisclaimerText: string;
    maxItemsPerRequest: number;
    notifyOnNewQuotation: boolean;
    notifyOnOrderStatusChange: boolean;
    notificationEmail: string;
  };
  catalogue: {
    catalogueSource: 'static' | 'firestore';
    showIndicativeStartingRates: boolean;
  };
  updatedAtIso: string | null;
  updatedByUid: string | null;
}

export interface AdminDashboardActivityItem {
  id: string;
  kind: 'enquiry' | 'quotation' | 'order' | 'audit' | 'manufacturing' | 'invoice';
  title: string;
  detail: string;
  status: string;
  timestampIso: string | null;
  linkTo: string;
}

export interface AdminPendingActionItem {
  id: string;
  priority: 'high' | 'medium' | 'normal';
  title: string;
  detail: string;
  linkTo: string;
  count: number;
}

export interface MonthlyMetricPoint {
  monthKey: string;
  label: string;
  enquiries: number;
  quotations: number;
  orders: number;
  revenueInr: number;
}

export interface ProductDemandMetric {
  productCode: string;
  productName: string;
  categoryName: string;
  requestedQty: number;
  orderedQty: number;
  revenueInr: number;
}

export interface AdminDashboardOperationsFinance {
  totalInventoryItems: number;
  lowStockItems: number;
  inventoryValuationInr: number;
  activeJobCards: number;
  urgentJobCards: number;
  openInvoicesCount: number;
  outstandingReceivablesInr: number;
  pendingPayablesInr: number;
}

export interface AdminDashboardData {
  generatedAtIso: string;
  kpis: {
    totalCustomers: number;
    totalEnquiries: number;
    pendingQuotations: number;
    approvedQuotations: number;
    activeOrders: number;
    ordersInProduction: number;
    completedOrders: number;
    verifiedOrderRevenueInr: number;
    collectedAdvanceInr: number;
    approvedPipelineValueInr: number;
  };
  operationsFinance?: AdminDashboardOperationsFinance;
  quotationStatusCounts: Record<string, number>;
  orderStatusCounts: Record<string, number>;
  enquirySourceCounts: Record<EnquirySource, number>;
  customerCategoryCounts: Record<CustomerCategory, number>;
  monthlySeries: MonthlyMetricPoint[];
  topProducts: ProductDemandMetric[];
  recentEnquiries: Array<{
    id: string;
    referenceNumber: string;
    customerName: string;
    organizationName: string;
    source: EnquirySource;
    status: EnquiryStatus;
    createdAtIso: string | null;
  }>;
  recentQuotations: Array<{
    id: string;
    referenceNumber: string;
    customerName: string;
    organizationName: string;
    status: AdminQuotationStatus;
    itemCount: number;
    totalQuantity: number;
    grandTotalInr: number | null;
    createdAtIso: string | null;
  }>;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    customerName: string;
    organizationName: string;
    status: OrderStatus;
    grandTotalInr: number;
    expectedDeliveryDateIso: string | null;
    createdAtIso: string | null;
  }>;
  pendingActions: AdminPendingActionItem[];
  activityFeed: AdminDashboardActivityItem[];
  staffDirectory: Array<{
    uid: string;
    email: string;
    displayName: string;
    role: string;
    accountStatus: string;
  }>;
}

/* -------------------------------------------------------------------------- */
/* Operations & Finance ERP Types (Inventory, Manufacturing, Billing, Ledger) */
/* -------------------------------------------------------------------------- */

export type InventoryCategory =
  | 'raw_material'
  | 'hardware_hydraulic'
  | 'upholstery_foam'
  | 'ceramic_plumbing'
  | 'finished_goods';

export interface InventoryMovementEntry {
  id: string;
  type: 'inward' | 'outward' | 'reserve' | 'release' | 'adjustment';
  delta: number;
  resultingQuantity: number;
  note: string;
  reference: string;
  actorUid: string;
  actorEmail: string;
  createdAtIso: string;
}

export interface AdminInventoryItemRecord {
  id: string;
  sku: string;
  name: string;
  category: InventoryCategory;
  unit: string;
  quantityOnHand: number;
  reservedQuantity: number;
  reorderLevel: number;
  unitCostInr: number;
  supplierName: string;
  location: string;
  notes: string;
  recentMovements: InventoryMovementEntry[];
  updatedByUid: string;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface UpsertAdminInventoryItemInput {
  id?: string;
  sku: string;
  name: string;
  category: InventoryCategory;
  unit: string;
  quantityOnHand: number;
  reservedQuantity?: number;
  reorderLevel: number;
  unitCostInr: number;
  supplierName?: string;
  location?: string;
  notes?: string;
}

export interface AdjustAdminInventoryStockInput {
  itemId: string;
  type: 'inward' | 'outward' | 'reserve' | 'release' | 'adjustment';
  quantity: number;
  reference?: string;
  note?: string;
}

export type JobCardStage =
  | 'queued'
  | 'cutting_fabrication'
  | 'powder_coating'
  | 'upholstery'
  | 'assembly'
  | 'quality_inspection'
  | 'packed';

export interface JobCardStageLogEntry {
  id: string;
  stage: JobCardStage;
  actorUid: string;
  actorEmail: string;
  note: string;
  createdAtIso: string;
}

export interface AdminJobCardRecord {
  id: string;
  jobCardNumber: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  productCode: string;
  productName: string;
  quantity: number;
  customizationDetails: string;
  stage: JobCardStage;
  priority: 'normal' | 'urgent';
  assignedToName: string;
  targetDateIso: string | null;
  notes: string;
  stageHistory: JobCardStageLogEntry[];
  createdByUid: string;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface UpsertAdminJobCardInput {
  id?: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  productCode: string;
  productName: string;
  quantity: number;
  customizationDetails?: string;
  stage: JobCardStage;
  priority?: 'normal' | 'urgent';
  assignedToName?: string;
  targetDateIso?: string | null;
  notes?: string;
  stageNote?: string;
}

export type InvoiceType = 'proforma' | 'tax_invoice';

export type InvoiceSource = 'order' | 'direct_offline';

export type InvoiceStatus = 'issued' | 'partially_paid' | 'paid' | 'cancelled';

export interface InvoicePaymentEntry {
  id: string;
  amountInr: number;
  mode: 'bank_transfer' | 'upi' | 'cash' | 'cheque';
  reference: string;
  paidAtIso: string;
  recordedByEmail: string;
  note: string;
}

export interface AdminInvoiceRecord {
  id: string;
  invoiceNumber: string;
  type: InvoiceType;
  source?: InvoiceSource;
  status: InvoiceStatus;
  orderId: string;
  orderNumber: string;
  customerName: string;
  organizationName: string;
  customerEmail: string;
  customerPhone: string;
  customerGstin: string;
  billingAddress: string;
  items: QuotationVersionLineItem[];
  subtotalInr: number;
  discountAmountInr: number;
  freightAndPackingInr: number;
  taxableAmountInr: number;
  gstPercent: number;
  gstAmountInr: number;
  grandTotalInr: number;
  amountPaidInr: number;
  balanceDueInr: number;
  issueDateIso: string;
  dueDateIso: string;
  notes: string;
  payments: InvoicePaymentEntry[];
  proformaInvoiceId?: string | null;
  supersededByInvoiceId?: string | null;
  supersededByInvoiceNumber?: string | null;
  createdByUid: string;
  createdByEmail: string;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface CreateAdminDirectInvoiceItemInput {
  productId?: string;
  productCode?: string;
  productName: string;
  categoryName?: string;
  customizationDetails?: string;
  quantity: number;
  unitPriceInr: number;
}

export interface CreateAdminInvoiceInitialPaymentInput {
  amountInr: number;
  mode: InvoicePaymentEntry['mode'];
  reference?: string;
  paidAtIso?: string;
  note?: string;
}

export interface CreateAdminInvoiceInput {
  mode?: 'order' | 'direct';
  orderId?: string;
  sourceProformaInvoiceId?: string;
  type: InvoiceType;
  customerName?: string;
  organizationName?: string;
  customerEmail?: string;
  customerPhone?: string;
  customerGstin?: string;
  billingAddress?: string;
  items?: CreateAdminDirectInvoiceItemInput[];
  discountPercent?: number;
  freightAndPackingInr?: number;
  gstPercent?: number;
  issueDateIso?: string;
  dueDateIso?: string;
  notes?: string;
  initialPayment?: CreateAdminInvoiceInitialPaymentInput;
}

export interface RecordAdminInvoicePaymentInput {
  invoiceId: string;
  amountInr: number;
  mode: 'bank_transfer' | 'upi' | 'cash' | 'cheque';
  reference?: string;
  paidAtIso?: string;
  note?: string;
}

export type LedgerEntryType = 'receivable_receipt' | 'supplier_payable' | 'workshop_expense' | 'freight_expense';

export type LedgerEntryStatus = 'pending' | 'settled';

export interface AdminLedgerEntryRecord {
  id: string;
  entryNumber: string;
  type: LedgerEntryType;
  status: LedgerEntryStatus;
  partyName: string;
  category: string;
  referenceNumber: string;
  amountInr: number;
  entryDateIso: string;
  dueDateIso: string | null;
  paymentMode: string;
  notes: string;
  createdByUid: string;
  createdByEmail: string;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface UpsertAdminLedgerEntryInput {
  id?: string;
  type: LedgerEntryType;
  status: LedgerEntryStatus;
  partyName: string;
  category: string;
  referenceNumber?: string;
  amountInr: number;
  entryDateIso: string;
  dueDateIso?: string | null;
  paymentMode?: string;
  notes?: string;
}

export interface AdminAccountingSummary {
  totalInvoicedInr: number;
  totalCollectedInr: number;
  totalReceivablesInr: number;
  totalPayablesPendingInr: number;
  totalExpensesSettledInr: number;
  netCashPositionInr: number;
}

