import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Download, Edit3, Plus, RefreshCw, Search } from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  AdminErpError,
  fetchAdminLedgerEntries,
  saveAdminLedgerEntry,
} from '../../services/adminErpService';
import type {
  AdminAccountingSummary,
  AdminLedgerEntryRecord,
  LedgerEntryStatus,
  LedgerEntryType,
  UpsertAdminLedgerEntryInput,
} from '../../types/adminErp';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminGlassPanel,
  AdminLoadingRows,
  AdminModal,
  AdminPageHeader,
  formatInr,
  formatShortDate,
} from '../../components/admin/AdminUiPrimitives';

const TYPE_LABELS: Record<LedgerEntryType, string> = {
  supplier_payable: 'Supplier Payable',
  workshop_expense: 'Workshop Expense',
  freight_expense: 'Freight & Logistics',
  receivable_receipt: 'Direct Receipt',
};

function emptyEntryForm(): UpsertAdminLedgerEntryInput {
  return {
    type: 'supplier_payable',
    status: 'pending',
    partyName: '',
    category: 'Raw Material Purchase',
    referenceNumber: '',
    amountInr: 0,
    entryDateIso: new Date().toISOString().slice(0, 10),
    dueDateIso: '',
    paymentMode: 'bank_transfer',
    notes: '',
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function AdminAccountingPage() {
  const [searchParams] = useSearchParams();
  const { hasPermission } = useAuthorization();
  const canManage = hasPermission('accounting.manage');

  const [entries, setEntries] = useState<AdminLedgerEntryRecord[]>([]);
  const [summary, setSummary] = useState<AdminAccountingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | LedgerEntryType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LedgerEntryStatus>(() => {
    const param = searchParams.get('status');
    return param === 'pending' || param === 'settled' ? param : 'all';
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<AdminLedgerEntryRecord | null>(null);
  const [formState, setFormState] = useState<UpsertAdminLedgerEntryInput>(emptyEntryForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminLedgerEntries();
      setEntries(res.items);
      setSummary(res.summary);
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load accounting ledger.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (!q) return true;
      return (
        entry.entryNumber.toLowerCase().includes(q) ||
        entry.partyName.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.referenceNumber.toLowerCase().includes(q) ||
        entry.notes.toLowerCase().includes(q)
      );
    });
  }, [entries, typeFilter, statusFilter, searchQuery]);

  const openCreateModal = () => {
    setEditingEntry(null);
    setFormState(emptyEntryForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (entry: AdminLedgerEntryRecord) => {
    setEditingEntry(entry);
    setFormState({
      id: entry.id,
      type: entry.type,
      status: entry.status,
      partyName: entry.partyName,
      category: entry.category,
      referenceNumber: entry.referenceNumber,
      amountInr: entry.amountInr,
      entryDateIso: entry.entryDateIso,
      dueDateIso: entry.dueDateIso || '',
      paymentMode: entry.paymentMode,
      notes: entry.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveEntry = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!formState.partyName.trim() || !formState.category.trim()) {
      setFormError('Party / vendor name and expense category are required.');
      return;
    }
    if (!Number.isFinite(formState.amountInr) || formState.amountInr <= 0) {
      setFormError('Enter a valid positive amount in INR.');
      return;
    }
    setSaving(true);
    try {
      const { entry } = await saveAdminLedgerEntry({
        ...formState,
        partyName: formState.partyName.trim(),
        category: formState.category.trim(),
        referenceNumber: formState.referenceNumber?.trim() || '',
        dueDateIso: formState.dueDateIso || null,
        notes: formState.notes?.trim() || '',
      });
      setModalOpen(false);
      setFeedback(
        editingEntry
          ? `Updated ledger entry ${entry.entryNumber}.`
          : `Recorded ledger entry ${entry.entryNumber} (${formatInr(entry.amountInr)}).`
      );
      await loadLedger();
    } catch (err) {
      setFormError(
        err instanceof AdminErpError ? err.message : 'Unable to save ledger entry.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickSettle = async (entry: AdminLedgerEntryRecord) => {
    try {
      await saveAdminLedgerEntry({
        id: entry.id,
        type: entry.type,
        status: 'settled',
        partyName: entry.partyName,
        category: entry.category,
        referenceNumber: entry.referenceNumber,
        amountInr: entry.amountInr,
        entryDateIso: entry.entryDateIso,
        dueDateIso: entry.dueDateIso,
        paymentMode: entry.paymentMode,
        notes: entry.notes,
      });
      setFeedback(`Marked ${entry.entryNumber} (${entry.partyName}) as settled.`);
      await loadLedger();
    } catch (err) {
      setError(
        err instanceof AdminErpError ? err : new AdminErpError('unknown', 'Unable to settle entry.')
      );
    }
  };

  const handleExportCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [
      'Entry Number',
      'Type',
      'Status',
      'Party / Vendor',
      'Category',
      'Reference',
      'Amount (INR)',
      'Entry Date',
      'Due Date',
      'Payment Mode',
      'Notes',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...filteredEntries.map((e) =>
        [
          e.entryNumber,
          TYPE_LABELS[e.type],
          e.status,
          e.partyName,
          e.category,
          e.referenceNumber,
          e.amountInr,
          e.entryDateIso,
          e.dueDateIso || '',
          e.paymentMode,
          e.notes,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `priya-furniture-ledger-${today}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Finance & Analytics · General Ledger"
        title="Accounting & Financial Ledgers"
        description="Monitor live customer receivables from GST invoices, track raw material supplier payables and workshop overhead expenses, and export ledger statements for statutory accounting."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadLedger()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={filteredEntries.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Ledger CSV</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Ledger Entry</span>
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

      {/* Accounting Summary Strip */}
      {summary && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <AdminGlassPanel className="p-4">
            <p className="text-xs text-[#586070] dark:text-slate-400">Open Customer Receivables</p>
            <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
              {formatInr(summary.totalReceivablesInr)}
            </p>
            <p className="text-[11px] text-[#586070] dark:text-slate-400 font-mono mt-0.5">
              Collected: {formatInr(summary.totalCollectedInr)}
            </p>
          </AdminGlassPanel>

          <AdminGlassPanel className="p-4">
            <p className="text-xs text-[#586070] dark:text-slate-400">Pending Supplier Payables</p>
            <p className="mt-1 font-display text-2xl font-medium text-rose-700 dark:text-rose-400 tabular-nums">
              {formatInr(summary.totalPayablesPendingInr)}
            </p>
          </AdminGlassPanel>

          <AdminGlassPanel className="p-4">
            <p className="text-xs text-[#586070] dark:text-slate-400">Settled Workshop Expenses</p>
            <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
              {formatInr(summary.totalExpensesSettledInr)}
            </p>
          </AdminGlassPanel>

          <AdminGlassPanel className="p-4">
            <p className="text-xs text-[#586070] dark:text-slate-400">Net Cash Position</p>
            <p
              className={`mt-1 font-display text-2xl font-medium tabular-nums ${
                summary.netCashPositionInr >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {formatInr(summary.netCashPositionInr)}
            </p>
          </AdminGlassPanel>
        </section>
      )}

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
              placeholder="Search entry #, vendor / party, category, or bill reference..."
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by ledger entry type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | LedgerEntryType)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Entry Types</option>
              {(Object.keys(TYPE_LABELS) as LedgerEntryType[]).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by settlement status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | LedgerEntryStatus)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="settled">Settled</option>
            </select>
          </div>
        </div>
      </AdminGlassPanel>

      {/* Ledger Table */}
      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error ? (
        <AdminErrorState code={error.code} message={error.message} onRetry={() => void loadLedger()} />
      ) : filteredEntries.length === 0 ? (
        <AdminGlassPanel>
          <AdminEmptyState
            title={entries.length === 0 ? 'No ledger entries recorded yet' : 'No matching ledger entries'}
            description={
              entries.length === 0
                ? 'Record supplier bills, raw material purchases, freight charges, or workshop overhead to maintain an auditable cashflow ledger.'
                : 'Adjust your search keywords or filter selections.'
            }
            action={
              canManage ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Record First Entry</span>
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
                  <th className="py-3 px-5 font-medium">Entry &amp; Date</th>
                  <th className="py-3 px-4 font-medium">Party / Vendor</th>
                  <th className="py-3 px-4 font-medium">Type &amp; Category</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80 text-sm">
                {filteredEntries.map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-5">
                      <div className="font-mono text-xs font-semibold text-[#202735] dark:text-slate-100">
                        {entry.entryNumber}
                      </div>
                      <div className="font-mono text-[11px] text-[#586070] dark:text-slate-400">
                        {formatShortDate(entry.entryDateIso)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#202735] dark:text-slate-100">
                        {entry.partyName}
                      </div>
                      <div className="text-xs text-[#586070] dark:text-slate-400">
                        {entry.referenceNumber ? `Ref: ${entry.referenceNumber}` : entry.notes || '—'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-medium text-[#202735] dark:text-slate-200">
                        {TYPE_LABELS[entry.type]}
                      </div>
                      <div className="text-[11px] text-[#586070] dark:text-slate-400">
                        {entry.category}
                      </div>
                    </td>
                    <td
                      className={`py-3.5 px-4 text-right font-mono text-xs font-semibold tabular-nums ${
                        entry.type === 'receivable_receipt'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-[#202735] dark:text-slate-100'
                      }`}
                    >
                      {entry.type === 'receivable_receipt' ? '+' : '-'}
                      {formatInr(entry.amountInr)}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium">
                      <span
                        className={
                          entry.status === 'settled'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-[#9B4D17] dark:text-amber-400'
                        }
                      >
                        {entry.status === 'settled' ? 'Settled' : 'Pending'}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      {canManage && (
                        <div className="inline-flex items-center gap-2">
                          {entry.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => void handleQuickSettle(entry)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Settle</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(entry)}
                            aria-label={`Edit ${entry.entryNumber}`}
                            className="p-1.5 rounded-lg text-[#586070] dark:text-slate-400 hover:text-[#9B4D17] dark:hover:text-amber-400 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminGlassPanel>
      )}

      {/* Add / Edit Ledger Entry Modal */}
      <AdminModal
        open={modalOpen}
        title={editingEntry ? `Edit ${editingEntry.entryNumber}` : 'Record Ledger Entry'}
        subtitle="Owner-governed accounting entry stored in `/accountingLedger`."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveEntry} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Entry Type
              </label>
              <select
                value={formState.type}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, type: e.target.value as LedgerEntryType }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                {(Object.keys(TYPE_LABELS) as LedgerEntryType[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Settlement Status
              </label>
              <select
                value={formState.status}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, status: e.target.value as LedgerEntryStatus }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                <option value="pending">Pending</option>
                <option value="settled">Settled</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Vendor / Party Name *
              </label>
              <input
                type="text"
                required
                value={formState.partyName}
                onChange={(e) => setFormState((s) => ({ ...s, partyName: e.target.value }))}
                placeholder="e.g. Sri Murugan Steel & Hydraulics"
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Expense / Account Category *
              </label>
              <input
                type="text"
                required
                value={formState.category}
                onChange={(e) => setFormState((s) => ({ ...s, category: e.target.value }))}
                placeholder="Raw Material Purchase / Upholstery / Freight"
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Amount (INR) *
              </label>
              <input
                type="number"
                min={1}
                step={50}
                required
                value={formState.amountInr || ''}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, amountInr: Number(e.target.value) || 0 }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Bill / Voucher Reference
              </label>
              <input
                type="text"
                value={formState.referenceNumber || ''}
                onChange={(e) => setFormState((s) => ({ ...s, referenceNumber: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Entry Date *
              </label>
              <input
                type="date"
                required
                value={formState.entryDateIso}
                onChange={(e) => setFormState((s) => ({ ...s, entryDateIso: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Due Date (Optional)
              </label>
              <input
                type="date"
                value={formState.dueDateIso || ''}
                onChange={(e) => setFormState((s) => ({ ...s, dueDateIso: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={formState.notes || ''}
              onChange={(e) => setFormState((s) => ({ ...s, notes: e.target.value }))}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E9E0D3] dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : editingEntry ? 'Save Changes' : 'Record Entry'}
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
