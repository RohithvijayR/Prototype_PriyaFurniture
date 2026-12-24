import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Clock, Factory, Flame, Plus, RefreshCw, Search } from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  AdminErpError,
  fetchAdminJobCards,
  fetchAdminOrders,
  saveAdminJobCard,
} from '../../services/adminErpService';
import type {
  AdminJobCardRecord,
  AdminOrderRecord,
  JobCardStage,
  UpsertAdminJobCardInput,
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
  formatShortDate,
  formatStatusLabel,
} from '../../components/admin/AdminUiPrimitives';

const JOB_STAGES: readonly JobCardStage[] = [
  'queued',
  'cutting_fabrication',
  'powder_coating',
  'upholstery',
  'assembly',
  'quality_inspection',
  'packed',
];

function getStageTone(stage: JobCardStage): string {
  if (stage === 'packed') return 'text-emerald-700 dark:text-emerald-400';
  if (stage === 'quality_inspection' || stage === 'assembly')
    return 'text-[#9B4D17] dark:text-amber-400';
  return 'text-[#202735] dark:text-slate-200';
}

function emptyJobCardForm(): UpsertAdminJobCardInput {
  return {
    orderId: '',
    orderNumber: '',
    customerName: '',
    productCode: '',
    productName: '',
    quantity: 1,
    customizationDetails: '',
    stage: 'queued',
    priority: 'normal',
    assignedToName: '',
    targetDateIso: '',
    notes: '',
  };
}

export function AdminManufacturingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasPermission } = useAuthorization();
  const canManage = hasPermission('manufacturing.manage');

  const [jobCards, setJobCards] = useState<AdminJobCardRecord[]>([]);
  const [orders, setOrders] = useState<AdminOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | JobCardStage>('all');
  const [urgentOnly, setUrgentOnly] = useState(() => searchParams.get('urgent') === '1');
  const [selectedOrderItemIdx, setSelectedOrderItemIdx] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [formState, setFormState] = useState<UpsertAdminJobCardInput>(emptyJobCardForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Slide-over detail
  const [selectedCard, setSelectedCard] = useState<AdminJobCardRecord | null>(null);
  const [editStage, setEditStage] = useState<JobCardStage>('queued');
  const [editPriority, setEditPriority] = useState<'normal' | 'urgent'>('normal');
  const [editAssignedTo, setEditAssignedTo] = useState('');
  const [editTargetDate, setEditTargetDate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [stageNote, setStageNote] = useState('');
  const [updatingCard, setUpdatingCard] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jcRes, ordRes] = await Promise.allSettled([fetchAdminJobCards(), fetchAdminOrders()]);
      if (jcRes.status === 'rejected') throw jcRes.reason;
      setJobCards(jcRes.value.items);
      if (ordRes.status === 'fulfilled') {
        setOrders(
          ordRes.value.items.filter((o) => o.status !== 'cancelled' && o.status !== 'delivered')
        );
      }
      setSelectedCard((prev) =>
        prev ? jcRes.value.items.find((c) => c.id === prev.id) ?? null : null
      );
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load workshop job cards.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Auto-open prefilled Job Card modal when deep-linked from Orders (?orderId=...)
  useEffect(() => {
    const requestedOrderId = searchParams.get('orderId');
    if (!requestedOrderId || loading || !canManage || orders.length === 0) return;
    const ord = orders.find((o) => o.id === requestedOrderId);
    if (!ord) return;
    const firstItem = ord.items[0];
    setFormError(null);
    setFormState({
      ...emptyJobCardForm(),
      orderId: ord.id,
      orderNumber: ord.orderNumber,
      customerName: ord.customerName,
      productCode: firstItem?.productCode || '',
      productName: firstItem?.productName || '',
      quantity: firstItem?.quantity || 1,
      customizationDetails: firstItem?.customizationDetails || '',
      targetDateIso: ord.expectedDeliveryDateIso || '',
    });
    setCreateOpen(true);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, loading, canManage, orders]);

  const openDetail = (card: AdminJobCardRecord) => {
    setSelectedCard(card);
    setEditStage(card.stage);
    setEditPriority(card.priority);
    setEditAssignedTo(card.assignedToName);
    setEditTargetDate(card.targetDateIso || '');
    setEditNotes(card.notes);
    setStageNote('');
    setDetailError(null);
  };

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobCards.filter((card) => {
      if (stageFilter !== 'all' && card.stage !== stageFilter) return false;
      if (urgentOnly && card.priority !== 'urgent') return false;
      if (!q) return true;
      return (
        card.jobCardNumber.toLowerCase().includes(q) ||
        card.orderNumber.toLowerCase().includes(q) ||
        card.customerName.toLowerCase().includes(q) ||
        card.productCode.toLowerCase().includes(q) ||
        card.productName.toLowerCase().includes(q) ||
        card.assignedToName.toLowerCase().includes(q)
      );
    });
  }, [jobCards, stageFilter, urgentOnly, searchQuery]);

  const kpis = useMemo(() => {
    let activeOnFloor = 0;
    let qc = 0;
    let packed = 0;
    for (const c of jobCards) {
      if (c.stage === 'packed') packed += 1;
      else if (c.stage === 'quality_inspection') qc += 1;
      else activeOnFloor += 1;
    }
    return { activeOnFloor, qc, packed };
  }, [jobCards]);

  const handleSelectOrderForJobCard = (orderId: string) => {
    const ord = orders.find((o) => o.id === orderId);
    setSelectedOrderItemIdx(0);
    if (!ord) {
      setFormState((s) => ({ ...s, orderId: '' }));
      return;
    }
    const firstItem = ord.items[0];
    setFormState((s) => ({
      ...s,
      orderId: ord.id,
      orderNumber: ord.orderNumber,
      customerName: ord.customerName,
      productCode: firstItem?.productCode || s.productCode,
      productName: firstItem?.productName || s.productName,
      quantity: firstItem?.quantity || 1,
      customizationDetails: firstItem?.customizationDetails || '',
      targetDateIso: ord.expectedDeliveryDateIso || '',
    }));
  };

  const handleSelectOrderLineItem = (idx: number) => {
    setSelectedOrderItemIdx(idx);
    const ord = orders.find((o) => o.id === formState.orderId);
    const item = ord?.items[idx];
    if (!item) return;
    setFormState((s) => ({
      ...s,
      productCode: item.productCode || s.productCode,
      productName: item.productName || s.productName,
      quantity: item.quantity || 1,
      customizationDetails: item.customizationDetails || '',
    }));
  };

  const selectedModalOrder = useMemo(
    () => orders.find((o) => o.id === formState.orderId) ?? null,
    [orders, formState.orderId]
  );

  const handleCreateJobCard = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!formState.orderNumber.trim() || !formState.productCode.trim() || !formState.productName.trim()) {
      setFormError('Order number, PF model code, and product name are required.');
      return;
    }
    setSaving(true);
    try {
      const { jobCard } = await saveAdminJobCard({
        ...formState,
        orderNumber: formState.orderNumber.trim().toUpperCase(),
        productCode: formState.productCode.trim().toUpperCase(),
        productName: formState.productName.trim(),
        customerName: formState.customerName.trim(),
        customizationDetails: formState.customizationDetails?.trim() || '',
        assignedToName: formState.assignedToName?.trim() || '',
        notes: formState.notes?.trim() || '',
      });
      setCreateOpen(false);
      setFormState(emptyJobCardForm());
      setFeedback(`Issued workshop job card ${jobCard.jobCardNumber} for ${jobCard.productCode}.`);
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof AdminErpError ? err.message : 'Unable to create workshop job card.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateJobCard = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedCard) return;
    setDetailError(null);
    setUpdatingCard(true);
    try {
      const { jobCard } = await saveAdminJobCard({
        id: selectedCard.id,
        orderId: selectedCard.orderId,
        orderNumber: selectedCard.orderNumber,
        customerName: selectedCard.customerName,
        productCode: selectedCard.productCode,
        productName: selectedCard.productName,
        quantity: selectedCard.quantity,
        customizationDetails: selectedCard.customizationDetails,
        stage: editStage,
        priority: editPriority,
        assignedToName: editAssignedTo.trim(),
        targetDateIso: editTargetDate || null,
        notes: editNotes.trim(),
        stageNote: stageNote.trim() || undefined,
      });
      setSelectedCard(jobCard);
      setStageNote('');
      setFeedback(`Updated ${jobCard.jobCardNumber} → ${formatStatusLabel(jobCard.stage)}.`);
      await loadData();
    } catch (err) {
      setDetailError(
        err instanceof AdminErpError ? err.message : 'Unable to update job card.'
      );
    } finally {
      setUpdatingCard(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Operations · Factory Floor"
        title="Manufacturing & Job Cards"
        description="Issue workshop job cards from active orders and track fabrication, powder coating, upholstery finishing, assembly, quality inspection, and dispatch packing."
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
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setFormState(emptyJobCardForm());
                  setCreateOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Job Card</span>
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
          <p className="text-xs text-[#586070] dark:text-slate-400">Total Job Cards</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {jobCards.length}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Active on Workshop Floor</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
            {kpis.activeOnFloor}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Quality Inspection</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {kpis.qc}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Packed &amp; Ready</p>
          <p className="mt-1 font-display text-2xl font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
            {kpis.packed}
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
              placeholder="Search job card #, order #, PF code, customer, or technician..."
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter by manufacturing stage"
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as 'all' | JobCardStage)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Floor Stages</option>
              {JOB_STAGES.map((st) => (
                <option key={st} value={st}>
                  {formatStatusLabel(st)}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 text-xs text-[#202735] dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={urgentOnly}
                onChange={(e) => setUrgentOnly(e.target.checked)}
                className="accent-[#9B4D17]"
              />
              <span>Urgent only</span>
            </label>
          </div>
        </div>
      </AdminGlassPanel>

      {/* Job Cards Table */}
      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error ? (
        <AdminErrorState code={error.code} message={error.message} onRetry={() => void loadData()} />
      ) : filteredCards.length === 0 ? (
        <AdminGlassPanel>
          <AdminEmptyState
            title={jobCards.length === 0 ? 'No workshop job cards issued yet' : 'No matching job cards'}
            description={
              jobCards.length === 0
                ? 'Issue job cards from confirmed customer orders to track cutting, powder coating, upholstery, assembly, and QC milestones.'
                : 'Adjust your search keywords or stage filter.'
            }
            action={
              canManage ? (
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Issue First Job Card</span>
                </button>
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
                  <th className="py-3 px-5 font-medium">Job Card &amp; Order</th>
                  <th className="py-3 px-4 font-medium">Furniture Model</th>
                  <th className="py-3 px-4 font-medium">Workshop Stage</th>
                  <th className="py-3 px-4 font-medium">Assigned Lead</th>
                  <th className="py-3 px-5 font-medium text-right">Target Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80 text-sm">
                {filteredCards.map((card) => (
                  <tr
                    key={card.id}
                    onClick={() => openDetail(card)}
                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#202735] dark:text-slate-100">
                        <span>{card.jobCardNumber}</span>
                        {card.priority === 'urgent' && (
                          <Flame className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" aria-label="Urgent priority" />
                        )}
                      </div>
                      <div className="text-xs text-[#586070] dark:text-slate-400">
                        {card.orderNumber} · {card.customerName || 'Workshop batch'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-medium text-[#202735] dark:text-slate-100">
                        <span className="font-mono text-[#9B4D17] dark:text-amber-400">
                          {card.productCode}
                        </span>{' '}
                        — {card.productName}
                      </div>
                      <div className="text-[#586070] dark:text-slate-400">
                        Qty: <strong className="font-mono">{card.quantity}</strong>
                        {card.customizationDetails ? ` · ${card.customizationDetails}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium">
                      <span className={getStageTone(card.stage)}>
                        {formatStatusLabel(card.stage)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#586070] dark:text-slate-300">
                      {card.assignedToName || 'Unassigned'}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-xs text-[#586070] dark:text-slate-400">
                      {card.targetDateIso ? formatShortDate(card.targetDateIso) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminGlassPanel>
      )}

      {/* Job Card Detail Slide-Over */}
      <AdminSlideOver
        open={Boolean(selectedCard)}
        title={selectedCard ? `${selectedCard.jobCardNumber} · ${selectedCard.productCode}` : 'Job Card'}
        subtitle={
          selectedCard
            ? `Order ${selectedCard.orderNumber} · Qty ${selectedCard.quantity}`
            : undefined
        }
        onClose={() => setSelectedCard(null)}
      >
        {selectedCard && (
          <div className="space-y-6">
            <div className="p-4 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700 text-xs space-y-1">
              <p className="font-semibold text-[#202735] dark:text-slate-100">
                {selectedCard.productCode} — {selectedCard.productName} (×{selectedCard.quantity})
              </p>
              <p className="text-[#586070] dark:text-slate-300">
                Customer: {selectedCard.customerName || 'Workshop batch'} · Order:{' '}
                <span className="font-mono">{selectedCard.orderNumber}</span>
              </p>
              {selectedCard.customizationDetails && (
                <p className="text-[#9B4D17] dark:text-amber-400">
                  Customisation: {selectedCard.customizationDetails}
                </p>
              )}
            </div>

            {canManage && (
              <form
                onSubmit={handleUpdateJobCard}
                className="p-4 rounded-xl border border-[#D9CBB8] dark:border-slate-700 bg-white/80 dark:bg-slate-800/40 space-y-4"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400 flex items-center gap-1.5">
                  <Factory className="w-3.5 h-3.5" />
                  <span>Advance Workshop Stage</span>
                </h3>

                {detailError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {detailError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Current Stage
                    </label>
                    <select
                      value={editStage}
                      onChange={(e) => setEditStage(e.target.value as JobCardStage)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    >
                      {JOB_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {formatStatusLabel(st)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Priority
                    </label>
                    <select
                      value={editPriority}
                      onChange={(e) => setEditPriority(e.target.value as 'normal' | 'urgent')}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    >
                      <option value="normal">Normal</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Assigned Technician / Bay Lead
                    </label>
                    <input
                      type="text"
                      value={editAssignedTo}
                      onChange={(e) => setEditAssignedTo(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Target Completion Date
                    </label>
                    <input
                      type="date"
                      value={editTargetDate}
                      onChange={(e) => setEditTargetDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                    Workshop Notes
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
                    Stage Progress Remark (Optional)
                  </label>
                  <input
                    type="text"
                    value={stageNote}
                    onChange={(e) => setStageNote(e.target.value)}
                    placeholder="e.g. Black matte powder coat cured; moved to upholstery bay"
                    className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={updatingCard}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
                  >
                    {updatingCard ? 'Updating...' : 'Save Job Card'}
                  </button>
                </div>
              </form>
            )}

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Stage Progression Log
              </h3>
              <div className="space-y-2">
                {selectedCard.stageHistory.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2.5 text-xs pb-2 border-b border-[#EFE8DC] dark:border-slate-800 last:border-0"
                  >
                    <Clock className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400 mt-0.5 shrink-0" />
                    <div>
                      <p className="font-medium text-[#202735] dark:text-slate-200">
                        {formatStatusLabel(entry.stage)}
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

      {/* Create Job Card Modal */}
      <AdminModal
        open={createOpen}
        title="Issue Workshop Job Card"
        subtitle="Link to an active confirmed order or create a workshop production batch."
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateJobCard} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          {orders.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Pre-fill from Active Order (Optional)
              </label>
              <select
                value={formState.orderId}
                onChange={(e) => handleSelectOrderForJobCard(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                <option value="">Manual entry / stock batch</option>
                {orders.map((ord) => (
                  <option key={ord.id} value={ord.id}>
                    {ord.orderNumber} — {ord.customerName} ({ord.items.length} items)
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedModalOrder && selectedModalOrder.items.length > 1 && (
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Select Order Line Item ({selectedModalOrder.items.length} models on this order)
              </label>
              <select
                value={selectedOrderItemIdx}
                onChange={(e) => handleSelectOrderLineItem(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                {selectedModalOrder.items.map((item, idx) => (
                  <option key={`${item.productCode}-${idx}`} value={idx}>
                    {item.productCode} — {item.productName} (Qty {item.quantity})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Order / Batch Ref *
              </label>
              <input
                type="text"
                required
                value={formState.orderNumber}
                onChange={(e) => setFormState((s) => ({ ...s, orderNumber: e.target.value }))}
                placeholder="PF-ORD-2026-1001"
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Customer Name
              </label>
              <input
                type="text"
                value={formState.customerName}
                onChange={(e) => setFormState((s) => ({ ...s, customerName: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                PF Model Code *
              </label>
              <input
                type="text"
                required
                value={formState.productCode}
                onChange={(e) => setFormState((s) => ({ ...s, productCode: e.target.value }))}
                placeholder="PF 008"
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Quantity *
              </label>
              <input
                type="number"
                min={1}
                required
                value={formState.quantity}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, quantity: Math.max(1, Number(e.target.value) || 1) }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Product Name *
              </label>
              <input
                type="text"
                required
                value={formState.productName}
                onChange={(e) => setFormState((s) => ({ ...s, productName: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Assigned Bay Lead / Technician
              </label>
              <input
                type="text"
                value={formState.assignedToName || ''}
                onChange={(e) => setFormState((s) => ({ ...s, assignedToName: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Target Completion Date
              </label>
              <input
                type="date"
                value={formState.targetDateIso || ''}
                onChange={(e) => setFormState((s) => ({ ...s, targetDateIso: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Customisation / Finishing Instructions
            </label>
            <textarea
              rows={2}
              value={formState.customizationDetails || ''}
              onChange={(e) => setFormState((s) => ({ ...s, customizationDetails: e.target.value }))}
              placeholder="Upholstery shade, stitching pattern, chrome vs matte black frame..."
              className="w-full px-3.5 py-2 rounded-xl text-xs bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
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
              disabled={saving}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Issuing...' : 'Issue Job Card'}
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
