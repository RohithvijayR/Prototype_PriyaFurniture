import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Receipt, Trash2 } from 'lucide-react';
import { CATEGORIES } from '../../data/catalogue';
import { useCatalogue } from '../../contexts/CatalogueContext';
import { AdminErpError, createAdminInvoice } from '../../services/adminErpService';
import type {
  AdminBusinessSettingsRecord,
  AdminCustomerRecord,
  AdminInvoiceRecord,
  InvoicePaymentEntry,
  InvoiceType,
} from '../../types/adminErp';
import {
  computeDirectInvoiceTotals,
  type DirectInvoiceDraftItem,
} from '../../utils/customInvoicePricing';
import { AdminModal, formatInr } from './AdminUiPrimitives';

interface CustomInvoiceModalProps {
  open: boolean;
  onClose: () => void;
  customers: AdminCustomerRecord[];
  settings: AdminBusinessSettingsRecord | null;
  onCreated: (invoice: AdminInvoiceRecord) => void;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function defaultDueDateIso(): string {
  const target = new Date();
  target.setDate(target.getDate() + 15);
  return target.toISOString().slice(0, 10);
}

function createEmptyLineItem(index: number): DirectInvoiceDraftItem {
  return {
    id: `line-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    productId: '',
    productCode: '',
    productName: '',
    categoryName: '',
    customizationDetails: '',
    quantity: 1,
    unitPriceInr: 0,
  };
}

export function CustomInvoiceModal({
  open,
  onClose,
  customers,
  settings,
  onCreated,
}: CustomInvoiceModalProps) {
  const { products } = useCatalogue();
  const defaultGst = settings?.quotation.defaultGstPercent ?? 18;

  const [invoiceType, setInvoiceType] = useState<InvoiceType>('tax_invoice');
  const [issueDateIso, setIssueDateIso] = useState(todayIsoDate);
  const [dueDateIso, setDueDateIso] = useState(defaultDueDateIso);

  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [billingAddress, setBillingAddress] = useState('');

  const [items, setItems] = useState<DirectInvoiceDraftItem[]>(() => [createEmptyLineItem(1)]);
  const [discountPercent, setDiscountPercent] = useState('0');
  const [freightInr, setFreightInr] = useState('0');
  const [gstPercent, setGstPercent] = useState(String(defaultGst));
  const [notes, setNotes] = useState('');

  const [recordInitialPayment, setRecordInitialPayment] = useState(false);
  const [initialPayAmount, setInitialPayAmount] = useState('');
  const [initialPayMode, setInitialPayMode] = useState<InvoicePaymentEntry['mode']>('cash');
  const [initialPayRef, setInitialPayRef] = useState('');
  const [initialPayNote, setInitialPayNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setInvoiceType('tax_invoice');
    setIssueDateIso(todayIsoDate());
    setDueDateIso(defaultDueDateIso());
    setSelectedCustomerId('');
    setCustomerName('');
    setOrganizationName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setCustomerGstin('');
    setBillingAddress('');
    setItems([createEmptyLineItem(1)]);
    setDiscountPercent('0');
    setFreightInr('0');
    setGstPercent(String(settings?.quotation.defaultGstPercent ?? 18));
    setNotes('');
    setRecordInitialPayment(false);
    setInitialPayAmount('');
    setInitialPayMode('cash');
    setInitialPayRef('');
    setInitialPayNote('');
    setFormError(null);
  }, [open, settings]);

  const productsByCollection = useMemo(() => {
    const grouped = new Map<string, { label: string; items: typeof products }>();
    for (const col of CATEGORIES) {
      grouped.set(col.id, { label: col.shortName || col.name, items: [] });
    }
    for (const product of products) {
      const bucket = grouped.get(product.categoryId);
      if (bucket) {
        bucket.items.push(product);
      }
    }
    return Array.from(grouped.values()).filter((group) => group.items.length > 0);
  }, [products]);

  const totals = useMemo(
    () =>
      computeDirectInvoiceTotals({
        items,
        discountPercent: Number(discountPercent) || 0,
        freightAndPackingInr: Number(freightInr) || 0,
        gstPercent: Number(gstPercent) || 0,
        initialPaymentAmountInr: recordInitialPayment ? Number(initialPayAmount) || 0 : 0,
      }),
    [items, discountPercent, freightInr, gstPercent, recordInitialPayment, initialPayAmount]
  );

  const handleSelectCustomer = (customerId: string) => {
    setSelectedCustomerId(customerId);
    const found = customers.find((c) => c.id === customerId);
    if (!found) return;
    setCustomerName(found.displayName || '');
    setOrganizationName(found.organizationName || '');
    setCustomerPhone(found.phoneNumber || '');
    setCustomerEmail(found.email || '');
    setCustomerGstin(found.gstNumber || '');
    const locationText = [found.city, found.state].filter(Boolean).join(', ');
    if (locationText) {
      setBillingAddress(locationText);
    }
  };

  const handleSelectCatalogueProduct = (rowId: string, productId: string) => {
    const selected = products.find((p) => p.id === productId);
    setItems((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (!selected) {
          return {
            ...row,
            productId: '',
          };
        }
        return {
          ...row,
          productId: selected.id,
          productCode: selected.productCode,
          productName: selected.name,
          categoryName: selected.categoryLabel,
          unitPriceInr:
            typeof selected.baseReferenceRate === 'number' && selected.baseReferenceRate > 0
              ? selected.baseReferenceRate
              : row.unitPriceInr,
        };
      })
    );
  };

  const updateItemField = <K extends keyof DirectInvoiceDraftItem>(
    rowId: string,
    field: K,
    value: DirectInvoiceDraftItem[K]
  ) => {
    setItems((prev) => prev.map((row) => (row.id === rowId ? { ...row, [field]: value } : row)));
  };

  const handleAddRow = () => {
    if (items.length >= 30) return;
    setItems((prev) => [...prev, createEmptyLineItem(prev.length + 1)]);
  };

  const handleRemoveRow = (rowId: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== rowId) : prev));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const trimmedCustomer = customerName.trim();
    if (trimmedCustomer.length < 2) {
      setFormError('Enter the customer name to generate this invoice.');
      return;
    }

    const validItems = items.filter((row) => row.productName.trim().length > 0);
    if (validItems.length === 0) {
      setFormError('Add at least one item with a product or description name.');
      return;
    }

    for (let i = 0; i < validItems.length; i += 1) {
      const row = validItems[i];
      if (!Number.isFinite(row.quantity) || row.quantity < 1) {
        setFormError(`Line item #${i + 1} must have a quantity of at least 1.`);
        return;
      }
      if (!Number.isFinite(row.unitPriceInr) || row.unitPriceInr < 0) {
        setFormError(`Line item #${i + 1} must have a valid unit rate in INR.`);
        return;
      }
    }

    if (totals.grandTotalInr <= 0) {
      setFormError('Grand total must be greater than ₹0. Enter unit rates before saving.');
      return;
    }

    const parsedInitialPay = recordInitialPayment ? Number(initialPayAmount) || 0 : 0;
    if (recordInitialPayment && parsedInitialPay > totals.grandTotalInr) {
      setFormError(
        `Received payment (${formatInr(parsedInitialPay)}) cannot exceed the grand total (${formatInr(totals.grandTotalInr)}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const { invoice } = await createAdminInvoice({
        mode: 'direct',
        type: invoiceType,
        customerName: trimmedCustomer,
        organizationName: organizationName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        customerGstin: customerGstin.trim().toUpperCase() || undefined,
        billingAddress: billingAddress.trim() || undefined,
        issueDateIso,
        dueDateIso,
        discountPercent: Number(discountPercent) || 0,
        freightAndPackingInr: Number(freightInr) || 0,
        gstPercent: Number(gstPercent) || 0,
        notes: notes.trim() || undefined,
        items: validItems.map((row) => ({
          productId: row.productId || undefined,
          productCode: row.productCode.trim() || undefined,
          productName: row.productName.trim(),
          categoryName: row.categoryName.trim() || undefined,
          customizationDetails: row.customizationDetails.trim() || undefined,
          quantity: Math.floor(row.quantity),
          unitPriceInr: row.unitPriceInr,
        })),
        initialPayment:
          recordInitialPayment && parsedInitialPay > 0
            ? {
                amountInr: Math.round(parsedInitialPay * 100) / 100,
                mode: initialPayMode,
                reference: initialPayRef.trim() || undefined,
                paidAtIso: issueDateIso,
                note: initialPayNote.trim() || undefined,
              }
            : undefined,
      });

      onCreated(invoice);
    } catch (err) {
      setFormError(
        err instanceof AdminErpError ? err.message : 'Unable to generate custom invoice.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminModal
      open={open}
      title="Custom / Offline Bill Generator"
      subtitle="Issue a GST Tax Invoice or Proforma Invoice directly for walk-in, phone, or WhatsApp sales without creating an order first."
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {formError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
            {formError}
          </div>
        )}

        {/* 1. Document Type & Dates */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Document Type *
            </label>
            <select
              value={invoiceType}
              onChange={(e) => setInvoiceType(e.target.value as InvoiceType)}
              className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="tax_invoice">GST Tax Invoice</option>
              <option value="proforma">Proforma Invoice</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Issue Date *
            </label>
            <input
              type="date"
              required
              value={issueDateIso}
              onChange={(e) => setIssueDateIso(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Payment Due Date *
            </label>
            <input
              type="date"
              required
              value={dueDateIso}
              onChange={(e) => setDueDateIso(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>
        </section>

        {/* 2. Customer / Buyer Details */}
        <section className="p-4 rounded-xl border border-[#E9E0D3] dark:border-slate-800 bg-[#FAF8F4]/70 dark:bg-slate-800/40 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400">
              Customer / Billing Details
            </h3>
            {customers.length > 0 && (
              <select
                aria-label="Quick-fill from existing customer directory"
                value={selectedCustomerId}
                onChange={(e) => handleSelectCustomer(e.target.value)}
                className="px-3 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 max-w-xs"
              >
                <option value="">Quick-fill from Customer Directory (optional)</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                    {c.organizationName ? ` — ${c.organizationName}` : ''}
                    {c.phoneNumber ? ` (${c.phoneNumber})` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Customer Name *
              </label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Rajesh Kumar"
                className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Business / Salon Name
              </label>
              <input
                type="text"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                placeholder="Optional company or salon"
                className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Phone Number
              </label>
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+91 98XXX XXXXX"
                className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Email (Optional)
              </label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="buyer@example.com"
                className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Buyer GSTIN (Optional)
              </label>
              <input
                type="text"
                maxLength={15}
                value={customerGstin}
                onChange={(e) => setCustomerGstin(e.target.value)}
                placeholder="33XXXXX0000X1Z5"
                className="w-full px-3 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Billing Address
              </label>
              <input
                type="text"
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                placeholder="Street, area, city, state"
                className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>
        </section>

        {/* 3. Line Items Builder */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400">
                Bill Line Items ({items.length})
              </h3>
              <p className="text-[11px] text-[#586070] dark:text-slate-400 mt-0.5">
                Pick any model from your 5-collection catalogue or type custom items directly.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddRow}
              disabled={items.length >= 30}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#FAF8F4] dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:border-[#9B4D17] disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Item</span>
            </button>
          </div>

          <div className="space-y-3">
            {items.map((row, idx) => {
              const lineTotal = Math.round(
                Math.max(0, Math.floor(row.quantity || 0)) * Math.max(0, row.unitPriceInr || 0) * 100
              ) / 100;

              return (
                <div
                  key={row.id}
                  className="p-3.5 rounded-xl border border-[#E9E0D3] dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                      <span className="font-mono text-[11px] font-semibold text-[#586070] dark:text-slate-400">
                        #{idx + 1}
                      </span>
                      <select
                        aria-label={`Select catalogue product for item ${idx + 1}`}
                        value={row.productId}
                        onChange={(e) => handleSelectCatalogueProduct(row.id, e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-[#FAF8F4] dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                      >
                        <option value="">Custom / Manual Item (type below)</option>
                        {productsByCollection.map((group) => (
                          <optgroup key={group.label} label={group.label}>
                            {group.items.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.productCode} — {p.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-semibold text-[#202735] dark:text-slate-100 tabular-nums">
                        Line Total: {formatInr(lineTotal)}
                      </span>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.id)}
                          aria-label={`Remove item ${idx + 1}`}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[#586070] dark:text-slate-400 mb-0.5">
                        Code
                      </label>
                      <input
                        type="text"
                        value={row.productCode}
                        onChange={(e) => updateItemField(row.id, 'productCode', e.target.value)}
                        placeholder="PF-001"
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] text-[#586070] dark:text-slate-400 mb-0.5">
                        Product / Item Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={row.productName}
                        onChange={(e) => updateItemField(row.id, 'productName', e.target.value)}
                        placeholder="e.g. Royal 3-Seater Sofa"
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[#586070] dark:text-slate-400 mb-0.5">
                        Qty *
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        required
                        value={row.quantity}
                        onChange={(e) =>
                          updateItemField(row.id, 'quantity', Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] text-[#586070] dark:text-slate-400 mb-0.5">
                        Unit Rate (INR) *
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        required
                        value={row.unitPriceInr === 0 ? '' : row.unitPriceInr}
                        onChange={(e) =>
                          updateItemField(
                            row.id,
                            'unitPriceInr',
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        placeholder="0"
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <input
                        type="text"
                        value={row.categoryName}
                        onChange={(e) => updateItemField(row.id, 'categoryName', e.target.value)}
                        placeholder="Category (e.g. Sofas, Barber Chairs)"
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-8">
                      <input
                        type="text"
                        value={row.customizationDetails}
                        onChange={(e) =>
                          updateItemField(row.id, 'customizationDetails', e.target.value)
                        }
                        placeholder="Fabric colour, upholstery, dimensions, or custom specs (optional)"
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 4. Taxes, Charges, Payment & Live Summary */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Discount (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={discountPercent}
                  onChange={(e) => setDiscountPercent(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Freight &amp; Packing (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={freightInr}
                  onChange={(e) => setFreightInr(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  GST (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={28}
                  step="any"
                  value={gstPercent}
                  onChange={(e) => setGstPercent(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#586070] dark:text-slate-400">
              <span>Quick GST:</span>
              {[0, 5, 12, 18].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setGstPercent(String(rate))}
                  className={`px-2 py-0.5 rounded-md border font-mono cursor-pointer ${
                    Number(gstPercent) === rate
                      ? 'bg-[#202735] text-white border-[#202735] dark:bg-amber-600 dark:border-amber-600'
                      : 'border-[#D9CBB8] dark:border-slate-700 hover:border-[#202735]'
                  }`}
                >
                  {rate}%
                </button>
              ))}
            </div>

            {/* Optional Initial Payment */}
            <div className="p-3.5 rounded-xl border border-[#E9E0D3] dark:border-slate-800 bg-[#FAF8F4]/70 dark:bg-slate-800/40 space-y-3">
              <label className="flex items-center gap-2 text-xs font-medium text-[#202735] dark:text-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recordInitialPayment}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRecordInitialPayment(checked);
                    if (checked && !initialPayAmount && totals.grandTotalInr > 0) {
                      setInitialPayAmount(String(totals.grandTotalInr));
                    }
                  }}
                  className="rounded border-[#D9CBB8]"
                />
                <span>Payment already received at billing (Advance or Full Settlement)</span>
              </label>

              {recordInitialPayment && (
                <div className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-medium text-[#202735] dark:text-slate-200">
                          Received Amount (INR)
                        </label>
                        {totals.grandTotalInr > 0 && (
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <button
                              type="button"
                              onClick={() =>
                                setInitialPayAmount(String(Math.round(totals.grandTotalInr * 0.5)))
                              }
                              className="text-[#9B4D17] dark:text-amber-400 underline cursor-pointer"
                            >
                              50%
                            </button>
                            <button
                              type="button"
                              onClick={() => setInitialPayAmount(String(totals.grandTotalInr))}
                              className="text-[#9B4D17] dark:text-amber-400 underline cursor-pointer"
                            >
                              Full
                            </button>
                          </div>
                        )}
                      </div>
                      <input
                        type="number"
                        min={1}
                        max={totals.grandTotalInr || undefined}
                        step="any"
                        value={initialPayAmount}
                        onChange={(e) => setInitialPayAmount(e.target.value)}
                        placeholder="Amount paid"
                        className="w-full px-3 py-1.5 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#202735] dark:text-slate-200 mb-1">
                        Payment Mode
                      </label>
                      <select
                        value={initialPayMode}
                        onChange={(e) =>
                          setInitialPayMode(e.target.value as InvoicePaymentEntry['mode'])
                        }
                        className="w-full px-3 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                      >
                        <option value="cash">Cash</option>
                        <option value="upi">UPI</option>
                        <option value="bank_transfer">Bank Transfer (NEFT / RTGS / IMPS)</option>
                        <option value="cheque">Cheque</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={initialPayRef}
                      onChange={(e) => setInitialPayRef(e.target.value)}
                      placeholder="UTR / UPI / Receipt Ref (optional)"
                      className="px-3 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={initialPayNote}
                      onChange={(e) => setInitialPayNote(e.target.value)}
                      placeholder="Receipt note (optional)"
                      className="px-3 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    />
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Invoice Remarks / Delivery Terms (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Direct workshop pickup / Local tempo transport extra"
                className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>

          {/* Live Commercial Summary */}
          <div className="lg:col-span-5 p-4 rounded-xl border border-[#D9CBB8] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800/70 space-y-2 text-xs">
            <div className="flex items-center gap-1.5 text-[#9B4D17] dark:text-amber-400 font-semibold uppercase tracking-wider text-[11px] pb-1.5 border-b border-[#E9E0D3] dark:border-slate-700">
              <Receipt className="w-3.5 h-3.5" />
              <span>Bill Summary</span>
            </div>
            <div className="flex justify-between text-[#586070] dark:text-slate-300">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatInr(totals.subtotalInr)}</span>
            </div>
            {totals.discountAmountInr > 0 && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>Discount ({Number(discountPercent) || 0}%)</span>
                <span className="font-mono tabular-nums">- {formatInr(totals.discountAmountInr)}</span>
              </div>
            )}
            {totals.freightAndPackingInr > 0 && (
              <div className="flex justify-between text-[#586070] dark:text-slate-300">
                <span>Freight &amp; Packing</span>
                <span className="font-mono tabular-nums">
                  {formatInr(totals.freightAndPackingInr)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[#202735] dark:text-slate-100 font-medium pt-1 border-t border-[#E9E0D3] dark:border-slate-700">
              <span>Taxable Value</span>
              <span className="font-mono tabular-nums">{formatInr(totals.taxableAmountInr)}</span>
            </div>
            <div className="flex justify-between text-[#586070] dark:text-slate-300">
              <span>GST ({totals.gstPercent}%)</span>
              <span className="font-mono tabular-nums">{formatInr(totals.gstAmountInr)}</span>
            </div>
            <div className="flex justify-between text-sm font-semibold text-[#202735] dark:text-white pt-2 border-t-2 border-[#202735] dark:border-slate-600">
              <span>Grand Total</span>
              <span className="font-mono tabular-nums">{formatInr(totals.grandTotalInr)}</span>
            </div>
            {totals.amountPaidInr > 0 && (
              <>
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Received Now</span>
                  <span className="font-mono tabular-nums">{formatInr(totals.amountPaidInr)}</span>
                </div>
                <div className="flex justify-between font-semibold text-[#9B4D17] dark:text-amber-400">
                  <span>Balance Due</span>
                  <span className="font-mono tabular-nums">{formatInr(totals.balanceDueInr)}</span>
                </div>
              </>
            )}
          </div>
        </section>

        <div className="flex justify-end gap-2.5 pt-3 border-t border-[#E9E0D3] dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#9B4D17] hover:bg-[#7E3D10] dark:bg-amber-600 dark:hover:bg-amber-500 text-white disabled:opacity-60 cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>
              {submitting
                ? 'Generating Bill...'
                : invoiceType === 'proforma'
                  ? 'Generate Proforma Bill'
                  : 'Generate GST Tax Bill'}
            </span>
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
