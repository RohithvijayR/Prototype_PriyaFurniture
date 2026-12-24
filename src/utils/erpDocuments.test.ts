/**
 * ERP Printable Document Generators & Share URL Security / Accuracy Test Suite
 *
 * Run with: npx tsx src/utils/erpDocuments.test.ts
 */
import assert from 'node:assert/strict';
import type {
  AdminBusinessSettingsRecord,
  AdminInvoiceRecord,
  AdminQuotationRecord,
  AdminQuotationVersionRecord,
} from '../types/adminErp';
import {
  buildMailtoQuotationUrl,
  buildQuotationDocumentHtml,
  buildQuotationShareSummary,
  buildWhatsAppQuotationUrl,
} from './quotationDocument';
import { buildInvoiceDocumentHtml } from './invoiceDocument';

let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const SAMPLE_SETTINGS: AdminBusinessSettingsRecord = {
  general: {
    companyDisplayName: 'Priya Furniture',
    legalEntityName: 'Priya Furniture Manufacturing Pvt Ltd',
    gstNumber: '33AAACP1234F1Z5',
    panNumber: 'AAACP1234F',
    factoryAddress: 'Plot 14, Ambattur Industrial Estate',
    city: 'Chennai',
    state: 'Tamil Nadu',
    postalCode: '600058',
    contactPhone: '+91 90030 21099',
    whatsappNumber: '+91 90030 21099',
    contactEmail: 'sales@priyafurniture.in',
    bankName: 'HDFC Bank',
    bankAccountNumber: '50200012345678',
    bankIfsc: 'HDFC0000123',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  },
  quotation: {
    referencePrefix: 'PF-QT',
    defaultValidityDays: 15,
    defaultGstPercent: 18,
    defaultTermsAndConditions: '50% advance on order confirmation.\nBalance prior to dispatch.',
    pricingDisclaimerText: 'Indicative factory pricing.',
    maxItemsPerRequest: 25,
    notifyOnNewQuotation: true,
    notifyOnOrderStatusChange: true,
    notificationEmail: 'owner@priyafurniture.in',
  },
  catalogue: {
    catalogueSource: 'static',
    showIndicativeStartingRates: true,
  },
  updatedAtIso: '2026-12-20T00:00:00.000Z',
  updatedByUid: 'owner-1',
};

const SAMPLE_QUOTATION: AdminQuotationRecord = {
  id: 'qr_1',
  referenceNumber: 'PF-QT-2026-0042',
  userId: 'cust_1',
  source: 'web_catalogue',
  status: 'quotation_prepared',
  customerName: 'Ananya <script>alert(1)</script> Nair',
  organizationName: 'Velvet & Glow Salon',
  email: 'ananya@velvetglow.in',
  phone: '9840123456',
  deliveryLocation: 'Indiranagar, Bengaluru',
  additionalRequirements: 'Custom walnut upholstery',
  requestedProducts: [
    {
      productId: 'barber-chairs-pf-bc-01',
      categoryId: 'barber-chairs',
      productCode: 'PF-BC-01',
      productName: 'Hydraulic Barber Chair',
      categoryName: 'Barber Chairs',
      quantity: 4,
      customizationDetails: 'Matte black hydraulic base',
      dimensions: 'Standard',
      materialFinishPreferences: 'Black PU leather',
      indicativeBaseRateInr: 25000,
      imagePath: null,
    },
  ],
  itemCount: 1,
  totalQuantity: 4,
  revisionNumber: 2,
  activeQuotationVersionId: 'qv_2',
  activeVersion: null,
  versions: [],
  internalNotes: [],
  convertedOrderId: null,
  createdAtIso: '2026-12-18T08:00:00.000Z',
  updatedAtIso: '2026-12-19T10:00:00.000Z',
};

const SAMPLE_VERSION: AdminQuotationVersionRecord = {
  id: 'qv_2',
  quotationRequestId: 'qr_1',
  versionNumber: 2,
  lineItems: [
    {
      productId: 'barber-chairs-pf-bc-01',
      productCode: 'PF-BC-01',
      productName: 'Hydraulic Barber Chair',
      categoryName: 'Barber Chairs',
      quantity: 4,
      unitPriceInr: 25000,
      lineTotalInr: 100000,
      indicativeReferenceRateInr: 25000,
      customizationDetails: 'Matte black <img src=x onerror=alert(1)> base',
    },
  ],
  subtotalInr: 100000,
  discountPercent: 5,
  discountAmountInr: 5000,
  freightAndPackingInr: 3000,
  taxableAmountInr: 98000,
  gstPercent: 18,
  gstAmountInr: 17640,
  grandTotalInr: 115640,
  validUntilIso: '2027-01-05',
  termsAndConditions: '50% advance on order confirmation.\nBalance prior to dispatch.',
  preparedByUid: 'staff-1',
  preparedByEmail: 'sales@priyafurniture.in',
  approvedByUid: 'owner-1',
  approvedByEmail: 'owner@priyafurniture.in',
  sentAtIso: null,
  sentVia: null,
  createdAtIso: '2026-12-19T09:00:00.000Z',
};

const SAMPLE_INVOICE: AdminInvoiceRecord = {
  id: 'inv_1',
  invoiceNumber: 'PF-INV-2026-0018',
  type: 'tax_invoice',
  status: 'partially_paid',
  orderId: 'ord_1',
  orderNumber: 'PF-ORD-2026-0012',
  customerName: 'Ananya <script>evil()</script> Nair',
  organizationName: 'Velvet & Glow Salon',
  customerEmail: 'ananya@velvetglow.in',
  customerPhone: '+91 98401 23456',
  customerGstin: '29AABCV1234K1Z2',
  billingAddress: '100ft Road, Indiranagar, Bengaluru',
  items: SAMPLE_VERSION.lineItems,
  subtotalInr: 100000,
  discountAmountInr: 5000,
  freightAndPackingInr: 3000,
  taxableAmountInr: 98000,
  gstPercent: 18,
  gstAmountInr: 17640,
  grandTotalInr: 115640,
  amountPaidInr: 50000,
  balanceDueInr: 65640,
  issueDateIso: '2026-12-20',
  dueDateIso: '2027-01-04',
  notes: 'Dispatch via insured surface carrier',
  payments: [],
  createdByUid: 'owner-1',
  createdByEmail: 'owner@priyafurniture.in',
  createdAtIso: '2026-12-20T05:00:00.000Z',
  updatedAtIso: '2026-12-20T06:00:00.000Z',
};

test('Quotation HTML renders commercial totals, GSTIN, bank details, and escapes untrusted HTML/XSS', () => {
  const html = buildQuotationDocumentHtml(SAMPLE_QUOTATION, SAMPLE_VERSION, SAMPLE_SETTINGS);

  assert.ok(html.includes('FORMAL QUOTATION'));
  assert.ok(html.includes('PF-QT-2026-0042'));
  assert.ok(html.includes('33AAACP1234F1Z5'));
  assert.ok(html.includes('HDFC Bank'));
  assert.ok(html.includes('₹1,15,640'));
  assert.ok(html.includes('GST (18%)'));

  // XSS payloads must be HTML-escaped, never injected raw
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('Quotation share summary, Mailto, and WhatsApp URLs normalize Indian 10-digit numbers cleanly', () => {
  const summary = buildQuotationShareSummary(SAMPLE_QUOTATION, SAMPLE_VERSION);
  assert.ok(summary.includes('PF-QT-2026-0042'));
  assert.ok(summary.includes('PF-BC-01'));
  assert.ok(summary.includes('Grand Total: ₹1,15,640'));

  const mailto = buildMailtoQuotationUrl(SAMPLE_QUOTATION, SAMPLE_VERSION);
  assert.ok(mailto.startsWith('mailto:ananya%40velvetglow.in?subject='));

  const whatsapp = buildWhatsAppQuotationUrl(SAMPLE_QUOTATION, SAMPLE_VERSION);
  assert.ok(whatsapp.startsWith('https://wa.me/919840123456?text='));
});

test('GST Tax Invoice HTML renders buyer GSTIN, tax breakdown, paid & balance due, and escapes XSS', () => {
  const html = buildInvoiceDocumentHtml(SAMPLE_INVOICE, SAMPLE_SETTINGS);

  assert.ok(html.includes('GST TAX INVOICE'));
  assert.ok(html.includes('PF-INV-2026-0018'));
  assert.ok(html.includes('PF-ORD-2026-0012'));
  assert.ok(html.includes('Buyer GSTIN: 29AABCV1234K1Z2'));
  assert.ok(html.includes('₹1,15,640'));
  assert.ok(html.includes('₹50,000'));
  assert.ok(html.includes('₹65,640'));
  assert.ok(html.includes('PARTIALLY PAID'));

  assert.equal(html.includes('<script>evil()</script>'), false);
  assert.ok(html.includes('&lt;script&gt;evil()&lt;/script&gt;'));
});

test('Proforma Invoice HTML switches document title cleanly to PROFORMA INVOICE', () => {
  const proforma: AdminInvoiceRecord = {
    ...SAMPLE_INVOICE,
    type: 'proforma',
    invoiceNumber: 'PF-PI-2026-0009',
  };
  const html = buildInvoiceDocumentHtml(proforma, SAMPLE_SETTINGS);
  assert.ok(html.includes('PROFORMA INVOICE'));
  assert.equal(html.includes('GST TAX INVOICE'), false);
  assert.ok(html.includes('PF-PI-2026-0009'));
});

console.log(`\nAll ${passed} ERP printable document tests passed.`);
