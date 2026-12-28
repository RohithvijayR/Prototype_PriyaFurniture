import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CreditCard,
  FilePlus2,
  Printer,
  Receipt,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  AdminErpError,
  createAdminInvoice,
  fetchAdminBusinessSettings,
  fetchAdminCustomers,
  fetchAdminInvoices,
  fetchAdminOrders,
  recordAdminInvoicePayment,
} from '../../services/adminErpService';
import type {
  AdminBusinessSettingsRecord,
  AdminCustomerRecord,
  AdminInvoiceRecord,
  AdminOrderRecord,
  InvoicePaymentEntry,
  InvoiceStatus,
  InvoiceType,
} from '../../types/adminErp';
import { printInvoiceDocument } from '../../utils/invoiceDocument';
import { CustomInvoiceModal } from '../../components/admin/CustomInvoiceModal';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminGlassPanel,
  AdminLoadingRows,
  AdminModal,
  AdminPageHeader,
  AdminSlideOver,
  formatInr,
  formatShortDate,
  formatStatusLabel,
  getStatusTextTone,
} from '../../components/admin/AdminUiPrimitives';

function defaultDueDateIso(): string {
  const target = new Date();
  target.setDate(target.getDate() + 15);
  return target.toISOString().slice(0, 10);
}

export function AdminBillingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasPermission } = useAuthorization();
  const canCreate = hasPermission('billing.create');

  const [invoices, setInvoices] = useState<AdminInvoiceRecord[]>([]);
  const [orders, setOrders] = useState<AdminOrderRecord[]>([]);
  const [customers, setCustomers] = useState<AdminCustomerRecord[]>([]);
  const [settings, setSettings] = useState<AdminBusinessSettingsRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | InvoiceType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | InvoiceStatus>(() => {
    const param = searchParams.get('status');
    if (
      param === 'open' ||
      param === 'issued' ||
      param === 'partially_paid' ||
      param === 'paid' ||
      param === 'cancelled'
    ) {
      return param;
    }
    return 'all';
  });
  const [upgradingProforma, setUpgradingProforma] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Order-linked invoice modal
  const [createOpen, setCreateOpen] = useState(false);
  // Direct / offline custom bill modal
  const [customCreateOpen, setCustomCreateOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [invoiceType, setInvoiceType] = useState<InvoiceType>('tax_invoice');
  const [customerGstin, setCustomerGstin] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [dueDateIso, setDueDateIso] = useState(defaultDueDateIso);
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Selected invoice + payment recording
  const [selectedInvoice, setSelectedInvoice] = useState<AdminInvoiceRecord | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<InvoicePaymentEntry['mode']>('bank_transfer');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payNote, setPayNote] = useState('');
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [invRes, ordRes, setRes, custRes] = await Promise.allSettled([
        fetchAdminInvoices(),
        fetchAdminOrders(),
        fetchAdminBusinessSettings(),
        fetchAdminCustomers(),
      ]);
      if (invRes.status === 'rejected') throw invRes.reason;
      setInvoices(invRes.value.items);
      if (ordRes.status === 'fulfilled') {
        setOrders(ordRes.value.items.filter((o) => o.status !== 'cancelled'));
      }
      if (setRes.status === 'fulfilled') {
        setSettings(setRes.value.settings);
      }
      if (custRes.status === 'fulfilled') {
        setCustomers(custRes.value.items);
      }
      setSelectedInvoice((prev) =>
        prev ? invRes.value.items.find((i) => i.id === prev.id) ?? null : null
      );
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load billing invoices.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Auto-open Custom / Offline Bill Generator when deep-linked (?mode=custom)
  useEffect(() => {
    const requestedMode = searchParams.get('mode');
    if (requestedMode !== 'custom' || loading || !canCreate) return;
    setCustomCreateOpen(true);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, loading, canCreate]);

  // Auto-open prefilled GST/Proforma Invoice modal when deep-linked from Orders (?orderId=...)
  useEffect(() => {
    const requestedOrderId = searchParams.get('orderId');
    if (!requestedOrderId || loading || !canCreate || orders.length === 0) return;
    const ord = orders.find((o) => o.id === requestedOrderId);
    if (!ord) return;
    setCreateError(null);
    setOrderId(ord.id);
    setBillingAddress(ord.deliveryLocation || '');
    setCustomerGstin('');
    setInvoiceType('tax_invoice');
    setDueDateIso(defaultDueDateIso());
    setNotes('');
    setCreateOpen(true);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, loading, canCreate, orders]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (typeFilter !== 'all' && inv.type !== typeFilter) return false;
      if (statusFilter === 'open') {
        if (
          inv.status === 'cancelled' ||
          inv.status === 'paid' ||
          Boolean(inv.supersededByInvoiceId) ||
          inv.balanceDueInr <= 0
        ) {
          return false;
        }
      } else if (statusFilter !== 'all' && inv.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.orderNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.organizationName.toLowerCase().includes(q) ||
        inv.customerGstin.toLowerCase().includes(q)
      );
    });
  }, [invoices, typeFilter, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    let billed = 0;
    let collected = 0;
    let balance = 0;
    let paidCount = 0;
    let activeCount = 0;
    for (const inv of invoices) {
      // Skip cancelled invoices and Proformas that were upgraded to a final GST Tax Invoice
      if (inv.status === 'cancelled' || Boolean(inv.supersededByInvoiceId)) continue;
      activeCount += 1;
      billed += inv.grandTotalInr;
      collected += inv.amountPaidInr;
      balance += inv.balanceDueInr;
      if (inv.status === 'paid') paidCount += 1;
    }
    return { billed, collected, balance, paidCount, activeCount };
  }, [invoices]);

  const handleOpenCreate = () => {
    setCreateError(null);
    const firstOrder = orders[0];
    setOrderId(firstOrder?.id || '');
    setBillingAddress(firstOrder?.deliveryLocation || '');
    setCustomerGstin('');
    setInvoiceType('tax_invoice');
    setDueDateIso(defaultDueDateIso());
    setNotes('');
    setCreateOpen(true);
  };

  const handleCreateInvoice = async (event: FormEvent) => {
    event.preventDefault();
    setCreateError(null);
    if (!orderId) {
      setCreateError('Select a confirmed order to generate an invoice.');
      return;
    }
    setCreating(true);
    try {
      const { invoice } = await createAdminInvoice({
        orderId,
        type: invoiceType,
        customerGstin: customerGstin.trim().toUpperCase() || undefined,
        billingAddress: billingAddress.trim() || undefined,
        dueDateIso,
        notes: notes.trim() || undefined,
      });
      setCreateOpen(false);
      setFeedback(
        `Generated ${invoice.type === 'proforma' ? 'Proforma' : 'GST Tax'} Invoice ${invoice.invoiceNumber} (${formatInr(invoice.grandTotalInr)}).`
      );
      await loadData();
    } catch (err) {
      setCreateError(
        err instanceof AdminErpError ? err.message : 'Unable to generate invoice.'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleRecordPayment = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedInvoice) return;
    setPayError(null);
    const amount = Number(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setPayError('Enter a valid positive receipt amount in INR.');
      return;
    }
    setRecordingPayment(true);
    try {
      const { invoice } = await recordAdminInvoicePayment({
        invoiceId: selectedInvoice.id,
        amountInr: Math.round(amount),
        mode: payMode,
        reference: payRef.trim() || undefined,
        paidAtIso: payDate,
        note: payNote.trim() || undefined,
      });
      setSelectedInvoice(invoice);
      setPayAmount('');
      setPayRef('');
      setPayNote('');
      setFeedback(
        `Recorded ${formatInr(amount)} receipt against ${invoice.invoiceNumber}. Balance due: ${formatInr(invoice.balanceDueInr)}.`
      );
      await loadData();
    } catch (err) {
      setPayError(
        err instanceof AdminErpError ? err.message : 'Unable to record invoice payment.'
      );
    } finally {
      setRecordingPayment(false);
    }
  };

  const handleUpgradeProformaToTaxInvoice = async () => {
    if (!selectedInvoice || selectedInvoice.type !== 'proforma' || selectedInvoice.supersededByInvoiceId) {
      return;
    }
    setPayError(null);
    setUpgradingProforma(true);
    try {
      const { invoice } = await createAdminInvoice(
        selectedInvoice.orderId
          ? {
              mode: 'order',
              orderId: selectedInvoice.orderId,
              type: 'tax_invoice',
              customerGstin: selectedInvoice.customerGstin || undefined,
              billingAddress: selectedInvoice.billingAddress || undefined,
              dueDateIso: selectedInvoice.dueDateIso || defaultDueDateIso(),
              notes: selectedInvoice.notes || undefined,
            }
          : {
              sourceProformaInvoiceId: selectedInvoice.id,
              type: 'tax_invoice',
              customerGstin: selectedInvoice.customerGstin || undefined,
              billingAddress: selectedInvoice.billingAddress || undefined,
              dueDateIso: selectedInvoice.dueDateIso || defaultDueDateIso(),
              notes: selectedInvoice.notes || undefined,
            }
      );
      setSelectedInvoice(invoice);
      setFeedback(
        `Upgraded Proforma ${selectedInvoice.invoiceNumber} to final GST Tax Invoice ${invoice.invoiceNumber}. All verified advances were carried forward without double-counting.`
      );
      await loadData();
    } catch (err) {
      setPayError(
        err instanceof AdminErpError
          ? err.message
          : 'Unable to upgrade Proforma to GST Tax Invoice.'
      );
    } finally {
      setUpgradingProforma(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Finance & Analytics · Commercial Billing"
        title="Billing & GST Invoicing"
        description="Generate Proforma and GST Tax Invoices from confirmed orders or directly for walk-in and offline sales, print A4 invoices with company GST/bank details, and record payment receipts."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canCreate && (
              <>
                <button
                  type="button"
                  onClick={() => setCustomCreateOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#9B4D17] hover:bg-[#7E3D10] dark:bg-amber-600 dark:hover:bg-amber-500 text-white cursor-pointer whitespace-nowrap"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Custom / Offline Bill</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-slate-700 text-white hover:bg-[#2E3647] dark:hover:bg-slate-600 cursor-pointer whitespace-nowrap"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Invoice From Order</span>
                </button>
              </>
            )}
          </>
        }
      />

      {feedback && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/40 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Total Billed</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {formatInr(kpis.billed)}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Total Collected</p>
          <p className="mt-1 font-display text-2xl font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatInr(kpis.collected)}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Balance Receivable</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
            {formatInr(kpis.balance)}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Invoices Settled</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {kpis.paidCount} / {kpis.activeCount}
          </p>
        </AdminGlassPanel>
      </section>

      {/* Filters */}
      <AdminGlassPanel className="p-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-[#586070] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search invoice #, order #, customer, organisation, or buyer GSTIN..."
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by invoice type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | InvoiceType)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Types</option>
              <option value="tax_invoice">GST Tax Invoice</option>
              <option value="proforma">Proforma Invoice</option>
            </select>
            <select
              aria-label="Filter by invoice status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'open' | InvoiceStatus)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open / Receivable</option>
              <option value="issued">Issued</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="paid">Paid</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>
      </AdminGlassPanel>

      {/* Invoices Table */}
      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error ? (
        <AdminErrorState code={error.code} message={error.message} onRetry={() => void loadData()} />
      ) : filteredInvoices.length === 0 ? (
        <AdminGlassPanel>
          <AdminEmptyState
            title={invoices.length === 0 ? 'No invoices generated yet' : 'No matching invoices'}
            description={
              invoices.length === 0
                ? 'Generate a Custom / Offline Bill for walk-in or phone orders, or issue an invoice from a confirmed ERP order.'
                : 'Adjust your search keywords or filter selections.'
            }
            action={
              canCreate ? (
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCustomCreateOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#9B4D17] dark:bg-amber-600 text-white cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Create Custom / Offline Bill</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenCreate}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-slate-700 text-white cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>Invoice From Order</span>
                  </button>
                </div>
              ) : undefined
            }
          />
        </AdminGlassPanel>
      ) : (
        <AdminGlassPanel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[11px] uppercase tracking-wider text-[#586070] dark:text-slate-400">
                  <th className="py-3 px-5 font-medium">Invoice &amp; Order</th>
                  <th className="py-3 px-4 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Invoice Total</th>
                  <th className="py-3 px-4 font-medium text-right">Balance Due</th>
                  <th className="py-3 px-5 font-medium text-right">Due Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80 text-sm">
                {filteredInvoices.map((inv) => (
                  <tr
                    key={inv.id}
                    onClick={() => {
                      setPayError(null);
                      setPayAmount(inv.balanceDueInr > 0 ? String(inv.balanceDueInr) : '');
                      setSelectedInvoice(inv);
                    }}
                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-5">
                      <div className="font-mono text-xs font-semibold text-[#202735] dark:text-slate-100">
                        {inv.invoiceNumber}
                      </div>
                      <div className="text-[11px] text-[#586070] dark:text-slate-400">
                        {inv.type === 'proforma' ? 'Proforma' : 'GST Tax Invoice'} ·{' '}
                        {inv.orderId ? inv.orderNumber : 'Direct / Offline'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#202735] dark:text-slate-100">
                        {inv.customerName}
                      </div>
                      <div className="text-xs text-[#586070] dark:text-slate-400">
                        {inv.organizationName || inv.customerPhone}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium">
                      {inv.supersededByInvoiceNumber ? (
                        <div>
                          <span className="text-[#586070] dark:text-slate-400">Upgraded</span>
                          <div className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                            → {inv.supersededByInvoiceNumber}
                          </div>
                        </div>
                      ) : (
                        <span className={getStatusTextTone(inv.status)}>
                          {formatStatusLabel(inv.status)}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold tabular-nums text-[#202735] dark:text-slate-100">
                      {formatInr(inv.grandTotalInr)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-[#9B4D17] dark:text-amber-400">
                      {inv.balanceDueInr > 0 ? formatInr(inv.balanceDueInr) : '₹0'}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-xs text-[#586070] dark:text-slate-400">
                      {formatShortDate(inv.dueDateIso)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminGlassPanel>
      )}

      {/* Invoice Detail & Receipt Slide-Over */}
      <AdminSlideOver
        open={Boolean(selectedInvoice)}
        title={selectedInvoice ? selectedInvoice.invoiceNumber : 'Invoice'}
        subtitle={
          selectedInvoice
            ? `${selectedInvoice.type === 'proforma' ? 'Proforma Invoice' : 'GST Tax Invoice'} · ${
                selectedInvoice.orderId
                  ? `Order ${selectedInvoice.orderNumber}`
                  : 'Direct / Offline Sale'
              }`
            : undefined
        }
        onClose={() => setSelectedInvoice(null)}
      >
        {selectedInvoice && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E9E0D3] dark:border-slate-800">
              <div className="text-xs">
                <span className={`font-semibold ${getStatusTextTone(selectedInvoice.status)}`}>
                  {formatStatusLabel(selectedInvoice.status)}
                </span>
                <span className="text-[#586070] dark:text-slate-400">
                  {' '}
                  · Issued {formatShortDate(selectedInvoice.issueDateIso)} · Due{' '}
                  {formatShortDate(selectedInvoice.dueDateIso)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => printInvoiceDocument(selectedInvoice, settings)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / Save A4 PDF</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700">
                <p className="text-[11px] text-[#586070] dark:text-slate-400">Invoice Total</p>
                <p className="font-mono text-base font-semibold text-[#202735] dark:text-slate-100 tabular-nums">
                  {formatInr(selectedInvoice.grandTotalInr)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700">
                <p className="text-[11px] text-[#586070] dark:text-slate-400">Collected</p>
                <p className="font-mono text-base font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatInr(selectedInvoice.amountPaidInr)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700">
                <p className="text-[11px] text-[#586070] dark:text-slate-400">Balance Due</p>
                <p className="font-mono text-base font-semibold text-[#9B4D17] dark:text-amber-400 tabular-nums">
                  {formatInr(selectedInvoice.balanceDueInr)}
                </p>
              </div>
            </div>

            {selectedInvoice.supersededByInvoiceNumber && (
              <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-900 dark:text-emerald-300">
                This Proforma Invoice was upgraded to final GST Tax Invoice{' '}
                <span className="font-mono font-semibold">
                  {selectedInvoice.supersededByInvoiceNumber}
                </span>
                . It is preserved for audit history and excluded from Billing, Ledger, and GST
                totals to prevent double-counting. Record any new receipts on{' '}
                <span className="font-mono font-semibold">
                  {selectedInvoice.supersededByInvoiceNumber}
                </span>
                .
              </div>
            )}

            {canCreate &&
              selectedInvoice.type === 'proforma' &&
              selectedInvoice.status !== 'cancelled' &&
              !selectedInvoice.supersededByInvoiceId && (
                <div className="p-4 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/60 border border-[#D9CBB8] dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#202735] dark:text-slate-100">
                      Ready to issue final GST Tax Invoice?
                    </p>
                    <p className="text-[#586070] dark:text-slate-400 mt-0.5">
                      Carries forward all recorded advances and marks this Proforma as upgraded.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={upgradingProforma}
                    onClick={() => void handleUpgradeProformaToTaxInvoice()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-medium bg-[#9B4D17] text-white hover:bg-[#7E3D10] disabled:opacity-60 cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>
                      {upgradingProforma ? 'Generating GST Invoice...' : 'Upgrade to GST Tax Invoice'}
                    </span>
                  </button>
                </div>
              )}

            {/* Record Payment Form */}
            {canCreate &&
              !selectedInvoice.supersededByInvoiceId &&
              selectedInvoice.balanceDueInr > 0 &&
              selectedInvoice.status !== 'cancelled' && (
              <form
                onSubmit={handleRecordPayment}
                className="p-4 rounded-xl border border-[#D9CBB8] dark:border-slate-700 bg-white/80 dark:bg-slate-800/40 space-y-3"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Record Payment Receipt</span>
                </h3>
                {payError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {payError}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Amount Received (INR) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={selectedInvoice.balanceDueInr}
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Payment Mode
                    </label>
                    <select
                      value={payMode}
                      onChange={(e) => setPayMode(e.target.value as InvoicePaymentEntry['mode'])}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    >
                      <option value="bank_transfer">Bank Transfer (NEFT / RTGS / IMPS)</option>
                      <option value="upi">UPI</option>
                      <option value="cheque">Cheque</option>
                      <option value="cash">Cash</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="UTR / Cheque / Transaction Ref"
                    className="px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                  />
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                  />
                </div>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Receipt remark (optional)..."
                  className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={recordingPayment}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
                  >
                    {recordingPayment ? 'Recording...' : 'Record Receipt'}
                  </button>
                </div>
              </form>
            )}

            {/* Payment History */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Recorded Receipts ({selectedInvoice.payments.length})
              </h3>
              {selectedInvoice.payments.length === 0 ? (
                <p className="text-xs text-[#586070] dark:text-slate-400">
                  No payment receipts recorded against this invoice yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedInvoice.payments.map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl border border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-medium text-[#202735] dark:text-slate-100">
                          {formatStatusLabel(p.mode)}
                          {p.reference ? ` · Ref: ${p.reference}` : ''}
                        </p>
                        <p className="text-[11px] text-[#586070] dark:text-slate-400">
                          {p.paidAtIso} · {p.recordedByEmail}
                          {p.note ? ` · ${p.note}` : ''}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatInr(p.amountInr)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </AdminSlideOver>

      {/* Generate Invoice Modal */}
      <AdminModal
        open={createOpen}
        title="Generate Proforma or GST Tax Invoice"
        subtitle="Pulls verified items, GST, and advance received directly from a confirmed order."
        onClose={() => setCreateOpen(false)}
        maxWidthClass="max-w-lg"
      >
        {orders.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <Receipt className="w-8 h-8 text-[#9B4D17] dark:text-amber-400 mx-auto" />
            <p className="text-sm font-medium text-[#202735] dark:text-slate-100">
              No confirmed orders available to invoice
            </p>
            <p className="text-xs text-[#586070] dark:text-slate-400">
              Need a bill for a walk-in, phone, or WhatsApp sale without creating an order? Use the
              Custom / Offline Bill Generator instead.
            </p>
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setCustomCreateOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#9B4D17] hover:bg-[#7E3D10] dark:bg-amber-600 text-white cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Open Custom / Offline Bill Generator</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleCreateInvoice} className="space-y-4">
            {createError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                {createError}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Confirmed Order *
              </label>
              <select
                required
                value={orderId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setOrderId(nextId);
                  const found = orders.find((o) => o.id === nextId);
                  if (found) setBillingAddress(found.deliveryLocation);
                }}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                {orders.map((ord) => (
                  <option key={ord.id} value={ord.id}>
                    {ord.orderNumber} — {ord.customerName} ({formatInr(ord.grandTotalInr)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Document Type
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
                  Payment Due Date
                </label>
                <input
                  type="date"
                  required
                  value={dueDateIso}
                  onChange={(e) => setDueDateIso(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>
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
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Billing Address
              </label>
              <textarea
                rows={2}
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Invoice Remarks (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E9E0D3] dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
              >
                {creating ? 'Generating...' : 'Generate Invoice'}
              </button>
            </div>
          </form>
        )}
      </AdminModal>

      {/* Custom / Direct Offline Bill Generator Modal */}
      <CustomInvoiceModal
        open={customCreateOpen}
        onClose={() => setCustomCreateOpen(false)}
        customers={customers}
        settings={settings}
        onCreated={(invoice) => {
          setCustomCreateOpen(false);
          setSelectedInvoice(invoice);
          setPayError(null);
          setPayAmount(invoice.balanceDueInr > 0 ? String(invoice.balanceDueInr) : '');
          setFeedback(
            `Generated Direct / Offline ${invoice.type === 'proforma' ? 'Proforma' : 'GST Tax'} Bill ${invoice.invoiceNumber} (${formatInr(invoice.grandTotalInr)}). You can print or save the A4 PDF immediately.`
          );
          void loadData();
        }}
      />
    </div>
  );
}
