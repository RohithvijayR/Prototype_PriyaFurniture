import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  ClipboardPlus,
  Clock,
  Receipt,
  RefreshCw,
  Search,
  Truck,
  Wrench,
} from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  AdminErpError,
  convertQuotationToOrder,
  fetchAdminDashboardData,
  fetchAdminOrders,
  fetchAdminQuotations,
  updateAdminOrder,
} from '../../services/adminErpService';
import type {
  AdminDashboardData,
  AdminOrderRecord,
  AdminQuotationRecord,
  OrderStatus,
} from '../../types/adminErp';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminGlassPanel,
  AdminLoadingRows,
  AdminModal,
  AdminPageHeader,
  AdminSlideOver,
  formatDateTime,
  formatInr,
  formatShortDate,
  formatStatusLabel,
  getStatusTextTone,
} from '../../components/admin/AdminUiPrimitives';

const ORDER_STAGES: readonly OrderStatus[] = [
  'confirmed',
  'in_production',
  'quality_check',
  'ready_for_dispatch',
  'dispatched',
  'delivered',
  'cancelled',
];

function defaultDeliveryIso(): string {
  const target = new Date();
  target.setDate(target.getDate() + 14);
  return target.toISOString().slice(0, 10);
}

export function AdminOrdersPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { hasPermission } = useAuthorization();
  const canManage = hasPermission('manufacturing.manage');
  const canApproveQuote = hasPermission('quotations.approve');
  const canCreateBilling = hasPermission('billing.create');

  const [orders, setOrders] = useState<AdminOrderRecord[]>([]);
  const [approvedQuotes, setApprovedQuotes] = useState<AdminQuotationRecord[]>([]);
  const [staffDirectory, setStaffDirectory] = useState<AdminDashboardData['staffDirectory']>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>(() => {
    const param = searchParams.get('status');
    return param && ORDER_STAGES.includes(param as OrderStatus) ? (param as OrderStatus) : 'all';
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  // Selected order slide-over
  const [selectedOrder, setSelectedOrder] = useState<AdminOrderRecord | null>(null);
  const [editStatus, setEditStatus] = useState<OrderStatus>('confirmed');
  const [editDeliveryDate, setEditDeliveryDate] = useState('');
  const [editAssigneeUid, setEditAssigneeUid] = useState('');
  const [editAdvanceInr, setEditAdvanceInr] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [timelineNote, setTimelineNote] = useState('');
  const [savingOrder, setSavingOrder] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Convert Approved Quotation Modal
  const [convertOpen, setConvertOpen] = useState(false);
  const [selectedQuoteId, setSelectedQuoteId] = useState('');
  const [convertDelivery, setConvertDelivery] = useState(defaultDeliveryIso);
  const [convertAdvance, setConvertAdvance] = useState('0');
  const [convertAssigneeUid, setConvertAssigneeUid] = useState('');
  const [convertNotes, setConvertNotes] = useState('');
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordRes, quoteRes, dashRes] = await Promise.allSettled([
        fetchAdminOrders(),
        fetchAdminQuotations(),
        fetchAdminDashboardData(),
      ]);
      if (ordRes.status === 'rejected') {
        throw ordRes.reason;
      }
      setOrders(ordRes.value.items);
      if (quoteRes.status === 'fulfilled') {
        setApprovedQuotes(
          quoteRes.value.items.filter(
            (q) => q.status === 'approved' && !q.convertedOrderId && Boolean(q.activeVersion)
          )
        );
      }
      if (dashRes.status === 'fulfilled') {
        setStaffDirectory(dashRes.value.staffDirectory);
      }
      setSelectedOrder((prev) => {
        if (!prev) return null;
        return ordRes.value.items.find((o) => o.id === prev.id) ?? null;
      });
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load manufacturing orders.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const openOrderDetail = (order: AdminOrderRecord) => {
    setSelectedOrder(order);
    setEditStatus(order.status);
    setEditDeliveryDate(order.expectedDeliveryDateIso || '');
    setEditAssigneeUid(order.assignedToUid || '');
    setEditAdvanceInr(String(order.advancePaidInr));
    setEditNotes(order.notes || '');
    setTimelineNote('');
    setDetailError(null);
  };

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((ord) => {
      if (statusFilter !== 'all' && ord.status !== statusFilter) return false;
      if (!q) return true;
      return (
        ord.orderNumber.toLowerCase().includes(q) ||
        ord.quotationReferenceNumber.toLowerCase().includes(q) ||
        ord.customerName.toLowerCase().includes(q) ||
        ord.organizationName.toLowerCase().includes(q) ||
        ord.phone.toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    let active = 0;
    let inProduction = 0;
    let delivered = 0;
    let totalRevenue = 0;
    let totalAdvance = 0;
    for (const o of orders) {
      if (o.status !== 'cancelled') {
        totalRevenue += o.grandTotalInr;
        totalAdvance += o.advancePaidInr;
      }
      if (o.status === 'delivered') {
        delivered += 1;
      } else if (o.status !== 'cancelled') {
        active += 1;
      }
      if (o.status === 'in_production' || o.status === 'quality_check') {
        inProduction += 1;
      }
    }
    return { active, inProduction, delivered, totalRevenue, totalAdvance };
  }, [orders]);

  const handleUpdateOrder = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedOrder) return;
    setDetailError(null);
    setSavingOrder(true);
    try {
      const assignee = staffDirectory.find((s) => s.uid === editAssigneeUid) || null;
      const { order } = await updateAdminOrder({
        orderId: selectedOrder.id,
        status: editStatus,
        expectedDeliveryDateIso: editDeliveryDate || null,
        assignedToUid: assignee ? assignee.uid : null,
        assignedToEmail: assignee ? assignee.email : null,
        advancePaidInr: Math.max(0, Math.round(Number(editAdvanceInr) || 0)),
        notes: editNotes.trim(),
        timelineNote: timelineNote.trim() || undefined,
      });
      setSelectedOrder(order);
      setTimelineNote('');
      setFeedback(`Updated order ${order.orderNumber} (${formatStatusLabel(order.status)}).`);
      await loadOrders();
    } catch (err) {
      setDetailError(err instanceof AdminErpError ? err.message : 'Unable to update order.');
    } finally {
      setSavingOrder(false);
    }
  };

  const handleConvertApproved = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedQuoteId) {
      setConvertError('Select an approved quotation to convert.');
      return;
    }
    setConvertError(null);
    setConverting(true);
    try {
      const assignee = staffDirectory.find((s) => s.uid === convertAssigneeUid) || null;
      const { order } = await convertQuotationToOrder({
        quotationRequestId: selectedQuoteId,
        expectedDeliveryDateIso: convertDelivery || null,
        assignedToUid: assignee ? assignee.uid : null,
        assignedToEmail: assignee ? assignee.email : null,
        advancePaidInr: Math.max(0, Math.round(Number(convertAdvance) || 0)),
        notes: convertNotes.trim() || undefined,
      });
      setConvertOpen(false);
      setFeedback(`Created Order ${order.orderNumber} from quotation ${order.quotationReferenceNumber}.`);
      await loadOrders();
    } catch (err) {
      setConvertError(
        err instanceof AdminErpError ? err.message : 'Unable to convert quotation to order.'
      );
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Business Management · Fulfillment & Production"
        title="Order Management"
        description="Convert approved quotations into confirmed workshop orders, track production and quality inspection milestones, record advance payments, and coordinate customer dispatch dates."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadOrders()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canManage && canApproveQuote && (
              <button
                type="button"
                onClick={() => {
                  setConvertError(null);
                  setSelectedQuoteId(approvedQuotes[0]?.id || '');
                  setConvertDelivery(defaultDeliveryIso());
                  setConvertAdvance('0');
                  setConvertAssigneeUid('');
                  setConvertNotes('');
                  setConvertOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 cursor-pointer whitespace-nowrap"
              >
                <ClipboardPlus className="w-3.5 h-3.5" />
                <span>Convert Approved Quote ({approvedQuotes.length})</span>
              </button>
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
          <p className="text-xs text-[#586070] dark:text-slate-400">Active Orders</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {kpis.active}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">In Production / QC</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
            {kpis.inProduction}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Delivered Orders</p>
          <p className="mt-1 font-display text-2xl font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
            {kpis.delivered}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Verified Order Value</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {formatInr(kpis.totalRevenue)}
          </p>
          <p className="text-[11px] text-[#586070] dark:text-slate-400 font-mono mt-0.5">
            Advance: {formatInr(kpis.totalAdvance)}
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
              placeholder="Search order number, quote reference, customer, salon, or phone..."
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>
          <select
            aria-label="Filter orders by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
            className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
          >
            <option value="all">All Stages ({orders.length})</option>
            {ORDER_STAGES.map((st) => (
              <option key={st} value={st}>
                {formatStatusLabel(st)}
              </option>
            ))}
          </select>
        </div>
      </AdminGlassPanel>

      {/* Orders Table */}
      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error ? (
        <AdminErrorState code={error.code} message={error.message} onRetry={() => void loadOrders()} />
      ) : filteredOrders.length === 0 ? (
        <AdminGlassPanel>
          <AdminEmptyState
            title={orders.length === 0 ? 'No confirmed orders yet' : 'No matching orders'}
            description={
              orders.length === 0
                ? 'Orders are created atomically from approved quotations so pricing, GST, and item specifications stay locked.'
                : 'Adjust your search keywords or stage filter.'
            }
          />
        </AdminGlassPanel>
      ) : (
        <AdminGlassPanel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[11px] uppercase tracking-wider text-[#586070] dark:text-slate-400">
                  <th className="py-3 px-5 font-medium">Order &amp; Quote Ref</th>
                  <th className="py-3 px-4 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Stage</th>
                  <th className="py-3 px-4 font-medium">Expected Delivery</th>
                  <th className="py-3 px-4 font-medium text-right">Order Value</th>
                  <th className="py-3 px-5 font-medium text-right">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80 text-sm">
                {filteredOrders.map((ord) => (
                  <tr
                    key={ord.id}
                    onClick={() => openOrderDetail(ord)}
                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-5">
                      <div className="font-mono text-xs font-semibold text-[#202735] dark:text-slate-100">
                        {ord.orderNumber}
                      </div>
                      <div className="font-mono text-[11px] text-[#586070] dark:text-slate-400">
                        From {ord.quotationReferenceNumber}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#202735] dark:text-slate-100">
                        {ord.customerName}
                      </div>
                      <div className="text-xs text-[#586070] dark:text-slate-400">
                        {ord.organizationName ? `${ord.organizationName} · ` : ''}
                        {ord.items.length} line items
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium">
                      <span className={getStatusTextTone(ord.status)}>
                        {formatStatusLabel(ord.status)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono text-[#586070] dark:text-slate-300">
                      {ord.expectedDeliveryDateIso
                        ? formatShortDate(ord.expectedDeliveryDateIso)
                        : 'TBD'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold tabular-nums text-[#202735] dark:text-slate-100">
                      {formatInr(ord.grandTotalInr)}
                    </td>
                    <td className="py-3.5 px-5 text-right text-xs">
                      <div className={`font-medium ${getStatusTextTone(ord.paymentStatus)}`}>
                        {formatStatusLabel(ord.paymentStatus)}
                      </div>
                      <div className="font-mono text-[11px] text-[#586070] dark:text-slate-400">
                        Paid: {formatInr(ord.advancePaidInr)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminGlassPanel>
      )}

      {/* Order Detail & Lifecycle Slide-Over */}
      <AdminSlideOver
        open={Boolean(selectedOrder)}
        title={selectedOrder ? `${selectedOrder.orderNumber}` : 'Order Details'}
        subtitle={
          selectedOrder
            ? `${selectedOrder.customerName} · Quote ${selectedOrder.quotationReferenceNumber}`
            : undefined
        }
        onClose={() => setSelectedOrder(null)}
      >
        {selectedOrder && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700 text-xs">
              <div className="space-y-1">
                <p className="text-[#586070] dark:text-slate-400">Customer &amp; Delivery</p>
                <p className="font-semibold text-[#202735] dark:text-slate-100">
                  {selectedOrder.customerName}
                </p>
                {selectedOrder.organizationName && (
                  <p className="text-[#586070] dark:text-slate-300">
                    {selectedOrder.organizationName}
                  </p>
                )}
                <p className="text-[#586070] dark:text-slate-300">{selectedOrder.phone}</p>
                <p className="text-[#586070] dark:text-slate-400">
                  Delivery: {selectedOrder.deliveryLocation || 'Factory pickup / TBD'}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-[#586070] dark:text-slate-400">Financials &amp; Schedule</p>
                <p className="font-mono text-sm font-bold text-[#202735] dark:text-slate-100 tabular-nums">
                  Total: {formatInr(selectedOrder.grandTotalInr)}
                </p>
                <p className="font-mono text-[#586070] dark:text-slate-300 tabular-nums">
                  Paid: {formatInr(selectedOrder.advancePaidInr)} · Balance:{' '}
                  {formatInr(Math.max(0, selectedOrder.grandTotalInr - selectedOrder.advancePaidInr))}
                </p>
                <p className="inline-flex items-center gap-1 text-[#586070] dark:text-slate-400">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>
                    Expected:{' '}
                    {selectedOrder.expectedDeliveryDateIso
                      ? formatShortDate(selectedOrder.expectedDeliveryDateIso)
                      : 'Not scheduled'}
                  </span>
                </p>
              </div>
            </div>

            {/* Cross-Module Fulfillment & Billing Actions */}
            {selectedOrder.status !== 'cancelled' && (canManage || canCreateBilling) && (
              <div className="flex flex-wrap items-center gap-2.5">
                {canManage && selectedOrder.status !== 'delivered' && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/admin/manufacturing?orderId=${encodeURIComponent(selectedOrder.id)}`)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:border-[#9B4D17]/50 dark:hover:border-amber-500/50 transition-colors cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400" />
                    <span>Create Workshop Job Card</span>
                  </button>
                )}
                {canCreateBilling && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/admin/billing?orderId=${encodeURIComponent(selectedOrder.id)}`)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 transition-colors cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Issue GST / Proforma Invoice</span>
                  </button>
                )}
              </div>
            )}

            {/* Ordered Items */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Ordered Items ({selectedOrder.items.length})
              </h3>
              <div className="divide-y divide-[#EFE8DC] dark:divide-slate-800 border border-[#E9E0D3] dark:border-slate-800 rounded-xl px-3.5 text-xs">
                {selectedOrder.items.map((item, idx) => (
                  <div key={`${item.productId}-${idx}`} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-[#202735] dark:text-slate-100">
                        <span className="font-mono text-[#9B4D17] dark:text-amber-400">
                          {item.productCode}
                        </span>{' '}
                        — {item.productName}
                      </div>
                      <div className="text-[11px] text-[#586070] dark:text-slate-400">
                        Qty {item.quantity} × {formatInr(item.unitPriceInr)}
                        {item.customizationDetails ? ` · ${item.customizationDetails}` : ''}
                      </div>
                    </div>
                    <div className="font-mono font-semibold tabular-nums text-[#202735] dark:text-slate-100 shrink-0">
                      {formatInr(item.lineTotalInr)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Lifecycle Update Form */}
            {canManage && (
              <form
                onSubmit={handleUpdateOrder}
                className="p-4 rounded-xl border border-[#D9CBB8] dark:border-slate-700 bg-white/80 dark:bg-slate-800/40 space-y-4"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400 flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5" />
                  <span>Update Production Stage &amp; Payment</span>
                </h3>

                {detailError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {detailError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Order Stage
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as OrderStatus)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    >
                      {ORDER_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {formatStatusLabel(st)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Expected Delivery Date
                    </label>
                    <input
                      type="date"
                      value={editDeliveryDate}
                      onChange={(e) => setEditDeliveryDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Amount Received (INR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={editAdvanceInr}
                      onChange={(e) => setEditAdvanceInr(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Production Supervisor
                    </label>
                    <select
                      value={editAssigneeUid}
                      onChange={(e) => setEditAssigneeUid(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    >
                      <option value="">Unassigned</option>
                      {staffDirectory.map((s) => (
                        <option key={s.uid} value={s.uid}>
                          {s.displayName || s.email} ({s.role})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                    Order Notes
                  </label>
                  <textarea
                    rows={2}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                    Timeline Activity Remark (Optional)
                  </label>
                  <input
                    type="text"
                    value={timelineNote}
                    onChange={(e) => setTimelineNote(e.target.value)}
                    placeholder="e.g. Upholstery completed, moving to final quality inspection"
                    className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingOrder}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
                  >
                    {savingOrder ? 'Saving...' : 'Save Order Update'}
                  </button>
                </div>
              </form>
            )}

            {/* Activity Timeline */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Order Activity Timeline
              </h3>
              <div className="space-y-2">
                {selectedOrder.timeline.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2.5 text-xs pb-2 border-b border-[#EFE8DC] dark:border-slate-800 last:border-0"
                  >
                    <Clock className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-medium text-[#202735] dark:text-slate-200">
                        {formatStatusLabel(entry.status)}
                        {entry.note ? ` — ${entry.note}` : ''}
                      </p>
                      <p className="text-[11px] text-[#586070] dark:text-slate-400">
                        {entry.actorEmail} · {formatDateTime(entry.createdAtIso)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </AdminSlideOver>

      {/* Convert Approved Quotation Modal */}
      <AdminModal
        open={convertOpen}
        title="Convert Approved Quotation to Order"
        subtitle="Select an approved quotation with a finalized revision to create a confirmed manufacturing order."
        onClose={() => setConvertOpen(false)}
        maxWidthClass="max-w-lg"
      >
        {approvedQuotes.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-[#9B4D17] dark:text-amber-400 mx-auto" />
            <p className="text-sm font-medium text-[#202735] dark:text-slate-100">
              No approved quotations awaiting conversion
            </p>
            <p className="text-xs text-[#586070] dark:text-slate-400">
              Prepare and approve a priced quotation in the Quotations workspace first.
            </p>
          </div>
        ) : (
          <form onSubmit={handleConvertApproved} className="space-y-4">
            {convertError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                {convertError}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Approved Quotation *
              </label>
              <select
                required
                value={selectedQuoteId}
                onChange={(e) => setSelectedQuoteId(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                {approvedQuotes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.referenceNumber} — {q.customerName} ({formatInr(q.activeVersion?.grandTotalInr)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Expected Delivery Date
                </label>
                <input
                  type="date"
                  value={convertDelivery}
                  onChange={(e) => setConvertDelivery(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Advance Received (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={convertAdvance}
                  onChange={(e) => setConvertAdvance(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Production Supervisor
              </label>
              <select
                value={convertAssigneeUid}
                onChange={(e) => setConvertAssigneeUid(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                <option value="">Unassigned</option>
                {staffDirectory.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {s.displayName || s.email} ({s.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Order / Workshop Notes
              </label>
              <textarea
                rows={2}
                value={convertNotes}
                onChange={(e) => setConvertNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E9E0D3] dark:border-slate-800">
              <button
                type="button"
                onClick={() => setConvertOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={converting}
                className="px-4 py-2 rounded-xl text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
              >
                {converting ? 'Converting...' : 'Create Confirmed Order'}
              </button>
            </div>
          </form>
        )}
      </AdminModal>
    </div>
  );
}
