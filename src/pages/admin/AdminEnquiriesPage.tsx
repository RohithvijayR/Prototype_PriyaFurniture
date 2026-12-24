import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  FileText,
  Globe,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
} from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  AdminErpError,
  convertEnquiryToQuotation,
  createAdminEnquiry,
  fetchAdminDashboardData,
  fetchAdminEnquiries,
  updateAdminEnquiry,
} from '../../services/adminErpService';
import type {
  AdminDashboardData,
  AdminEnquiryRecord,
  CreateAdminEnquiryInput,
  EnquirySource,
  EnquiryStatus,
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
  getStatusTextTone,
} from '../../components/admin/AdminUiPrimitives';

const ENQUIRY_STATUSES: readonly EnquiryStatus[] = [
  'new',
  'contacted',
  'qualified',
  'quotation_sent',
  'converted',
  'closed',
];

const SOURCE_LABELS: Record<EnquirySource, string> = {
  website: 'Website',
  phone: 'Phone Call',
  whatsapp: 'WhatsApp',
};

function emptyEnquiryForm(): CreateAdminEnquiryInput {
  return {
    source: 'phone',
    customerName: '',
    organizationName: '',
    email: '',
    phone: '',
    requestedProductSummary: '',
    deliveryLocation: '',
    requirements: '',
    assignedToUid: null,
  };
}

export function AdminEnquiriesPage() {
  const { hasPermission } = useAuthorization();
  const canCreate = hasPermission('quotations.create');
  const canUpdate = hasPermission('quotations.update');

  const [enquiries, setEnquiries] = useState<AdminEnquiryRecord[]>([]);
  const [staffDirectory, setStaffDirectory] = useState<AdminDashboardData['staffDirectory']>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);

  const [searchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | EnquirySource>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | EnquiryStatus>(() => {
    const param = searchParams.get('status') as EnquiryStatus | null;
    return param && ENQUIRY_STATUSES.includes(param) ? param : 'all';
  });

  const [selectedEnquiry, setSelectedEnquiry] = useState<AdminEnquiryRecord | null>(null);
  const [editStatus, setEditStatus] = useState<EnquiryStatus>('new');
  const [editAssigneeUid, setEditAssigneeUid] = useState<string>('');
  const [newNote, setNewNote] = useState('');
  const [updating, setUpdating] = useState(false);
  const [converting, setConverting] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateAdminEnquiryInput>(emptyEnquiryForm);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [enqRes, dashRes] = await Promise.allSettled([
        fetchAdminEnquiries(),
        fetchAdminDashboardData(),
      ]);
      if (enqRes.status === 'rejected') {
        throw enqRes.reason;
      }
      setEnquiries(enqRes.value.items);
      if (dashRes.status === 'fulfilled') {
        setStaffDirectory(dashRes.value.staffDirectory);
      }
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load customer enquiries.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openDetail = (enquiry: AdminEnquiryRecord) => {
    setSelectedEnquiry(enquiry);
    setEditStatus(enquiry.status);
    setEditAssigneeUid(enquiry.assignedToUid || '');
    setNewNote('');
    setDetailError(null);
  };

  const filteredEnquiries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enquiries.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.referenceNumber.toLowerCase().includes(q) ||
        item.customerName.toLowerCase().includes(q) ||
        item.organizationName.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.requestedProductSummary.toLowerCase().includes(q)
      );
    });
  }, [enquiries, sourceFilter, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    const bySource: Record<EnquirySource, number> = { website: 0, phone: 0, whatsapp: 0 };
    let openCount = 0;
    for (const item of enquiries) {
      bySource[item.source] = (bySource[item.source] || 0) + 1;
      if (item.status !== 'converted' && item.status !== 'closed') {
        openCount += 1;
      }
    }
    return { bySource, openCount };
  }, [enquiries]);

  const handleCreateEnquiry = async (event: FormEvent) => {
    event.preventDefault();
    setCreateError(null);
    if (!createForm.customerName.trim() || !createForm.phone.trim()) {
      setCreateError('Customer name and phone number are required.');
      return;
    }
    if (!createForm.requestedProductSummary.trim()) {
      setCreateError('Enter requested products or furniture requirements.');
      return;
    }

    setCreating(true);
    try {
      const { enquiry } = await createAdminEnquiry({
        ...createForm,
        customerName: createForm.customerName.trim(),
        organizationName: createForm.organizationName?.trim() || '',
        email: createForm.email?.trim() || '',
        phone: createForm.phone.trim(),
        requestedProductSummary: createForm.requestedProductSummary.trim(),
        deliveryLocation: createForm.deliveryLocation?.trim() || '',
        requirements: createForm.requirements?.trim() || '',
        assignedToUid: createForm.assignedToUid || null,
      });
      setCreateOpen(false);
      setCreateForm(emptyEnquiryForm());
      setFeedback(`Logged enquiry ${enquiry.referenceNumber} for ${enquiry.customerName}.`);
      await loadData();
    } catch (err) {
      setCreateError(
        err instanceof AdminErpError ? err.message : 'Unable to log customer enquiry.'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateEnquiry = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedEnquiry) return;
    setDetailError(null);
    setUpdating(true);
    try {
      const assignee = staffDirectory.find((s) => s.uid === editAssigneeUid) || null;
      const { enquiry } = await updateAdminEnquiry({
        enquiryId: selectedEnquiry.id,
        status: editStatus,
        assignedToUid: assignee ? assignee.uid : null,
        assignedToEmail: assignee ? assignee.email : null,
        note: newNote.trim() || undefined,
      });
      setSelectedEnquiry(enquiry);
      setNewNote('');
      setFeedback(`Updated enquiry ${enquiry.referenceNumber}.`);
      await loadData();
    } catch (err) {
      setDetailError(
        err instanceof AdminErpError ? err.message : 'Unable to update enquiry.'
      );
    } finally {
      setUpdating(false);
    }
  };

  const handleConvertToQuotation = async () => {
    if (!selectedEnquiry || selectedEnquiry.linkedQuotationId) return;
    setDetailError(null);
    setConverting(true);
    try {
      const { enquiry, quotation } = await convertEnquiryToQuotation(selectedEnquiry.id);
      setSelectedEnquiry(enquiry);
      setEditStatus(enquiry.status);
      setFeedback(
        `Converted enquiry ${enquiry.referenceNumber} into Quotation Request ${quotation.referenceNumber}.`
      );
      await loadData();
    } catch (err) {
      setDetailError(
        err instanceof AdminErpError
          ? err.message
          : 'Unable to convert enquiry into a quotation request.'
      );
    } finally {
      setConverting(false);
    }
  };

  const renderSourceIcon = (source: EnquirySource) => {
    if (source === 'whatsapp') return <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
    if (source === 'phone') return <Phone className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400" />;
    return <Globe className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />;
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Business Management · Lead Intake"
        title="Enquiry Management"
        description="Track website, phone call, and WhatsApp customer enquiries, assign internal sales staff, log follow-up notes, and progress leads to formal quotations."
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
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setCreateOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Log Phone / WhatsApp Enquiry</span>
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

      {/* Channel & Open KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Open Enquiries</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
            {counts.openCount}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Website Enquiries</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {counts.bySource.website}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Phone Enquiries</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {counts.bySource.phone}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">WhatsApp Enquiries</p>
          <p className="mt-1 font-display text-2xl font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
            {counts.bySource.whatsapp}
          </p>
        </AdminGlassPanel>
      </section>

      {/* Filter Bar */}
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
              placeholder="Search reference, customer, phone, organisation, or requested furniture..."
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'all' | EnquirySource)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Channels</option>
              <option value="website">Website</option>
              <option value="phone">Phone Call</option>
              <option value="whatsapp">WhatsApp</option>
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | EnquiryStatus)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Statuses</option>
              {ENQUIRY_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {formatStatusLabel(st)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </AdminGlassPanel>

      {/* Enquiry List */}
      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error ? (
        <AdminErrorState code={error.code} message={error.message} onRetry={() => void loadData()} />
      ) : filteredEnquiries.length === 0 ? (
        <AdminGlassPanel>
          <AdminEmptyState
            title={enquiries.length === 0 ? 'No enquiries recorded yet' : 'No matching enquiries'}
            description={
              enquiries.length === 0
                ? 'Log incoming phone calls or WhatsApp leads here, or review website quote requests as customers submit them.'
                : 'Adjust your search terms or channel/status filters.'
            }
            action={
              canCreate ? (
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log First Enquiry</span>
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
                  <th className="py-3 px-5 font-medium">Reference &amp; Channel</th>
                  <th className="py-3 px-4 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Requested Products</th>
                  <th className="py-3 px-4 font-medium">Assigned To</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80 text-sm">
                {filteredEnquiries.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => openDetail(item)}
                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-5">
                      <div className="font-mono text-xs font-semibold text-[#202735] dark:text-slate-100">
                        {item.referenceNumber}
                      </div>
                      <div className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-[#586070] dark:text-slate-400">
                        {renderSourceIcon(item.source)}
                        <span>{SOURCE_LABELS[item.source]}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#202735] dark:text-slate-100">
                        {item.customerName}
                      </div>
                      <div className="text-xs text-[#586070] dark:text-slate-400">
                        {item.organizationName ? `${item.organizationName} · ` : ''}
                        {item.phone}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#202735] dark:text-slate-200 max-w-[260px]">
                      <div className="truncate">{item.requestedProductSummary || 'General enquiry'}</div>
                      {item.deliveryLocation && (
                        <div className="text-[11px] text-[#586070] dark:text-slate-400 truncate">
                          Delivery: {item.deliveryLocation}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#586070] dark:text-slate-300">
                      {item.assignedToEmail || 'Unassigned'}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium">
                      <span className={getStatusTextTone(item.status)}>
                        {formatStatusLabel(item.status)}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right text-xs font-mono text-[#586070] dark:text-slate-400 whitespace-nowrap">
                      {formatShortDate(item.createdAtIso)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminGlassPanel>
      )}

      {/* Enquiry Detail Slide-Over */}
      <AdminSlideOver
        open={Boolean(selectedEnquiry)}
        title={selectedEnquiry ? `${selectedEnquiry.referenceNumber} · ${selectedEnquiry.customerName}` : 'Enquiry'}
        subtitle={
          selectedEnquiry
            ? `${SOURCE_LABELS[selectedEnquiry.source]} enquiry · Created ${formatDateTime(selectedEnquiry.createdAtIso)}`
            : undefined
        }
        onClose={() => setSelectedEnquiry(null)}
      >
        {selectedEnquiry && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700 text-xs">
              <div>
                <p className="text-[#586070] dark:text-slate-400">Customer &amp; Business</p>
                <p className="mt-0.5 font-semibold text-[#202735] dark:text-slate-100">
                  {selectedEnquiry.customerName}
                </p>
                {selectedEnquiry.organizationName && (
                  <p className="text-[#586070] dark:text-slate-300">
                    {selectedEnquiry.organizationName}
                  </p>
                )}
              </div>
              <div>
                <p className="text-[#586070] dark:text-slate-400">Contact &amp; Delivery</p>
                <p className="mt-0.5 font-medium text-[#202735] dark:text-slate-100">
                  {selectedEnquiry.phone}
                </p>
                {selectedEnquiry.email && (
                  <p className="text-[#586070] dark:text-slate-300">{selectedEnquiry.email}</p>
                )}
                {selectedEnquiry.deliveryLocation && (
                  <p className="text-[#586070] dark:text-slate-400">
                    Delivery: {selectedEnquiry.deliveryLocation}
                  </p>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Requested Furniture &amp; Requirements
              </h3>
              <div className="p-4 rounded-xl border border-[#E9E0D3] dark:border-slate-800 space-y-2 text-xs text-[#202735] dark:text-slate-200">
                <p className="font-medium">{selectedEnquiry.requestedProductSummary}</p>
                {selectedEnquiry.requirements && (
                  <p className="text-[#586070] dark:text-slate-400 whitespace-pre-line">
                    {selectedEnquiry.requirements}
                  </p>
                )}
                {selectedEnquiry.linkedQuotationId ? (
                  <div className="pt-2.5 border-t border-[#EFE8DC] dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Quotation Request Linked</span>
                    </span>
                    <Link
                      to={`/admin/quotations?quoteId=${encodeURIComponent(selectedEnquiry.linkedQuotationId)}`}
                      className="inline-flex items-center gap-1 text-[#9B4D17] dark:text-amber-400 font-medium hover:underline"
                    >
                      <span>Open in Quotations</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                ) : (
                  canCreate &&
                  selectedEnquiry.status !== 'closed' && (
                    <div className="pt-2.5 border-t border-[#EFE8DC] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#586070] dark:text-slate-400">
                        Ready to prepare itemized pricing for this lead?
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleConvertToQuotation()}
                        disabled={converting}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#9B4D17] text-white hover:bg-[#7E3D10] disabled:opacity-60 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {converting ? 'Creating Quotation...' : 'Convert to Quotation Request'}
                        </span>
                      </button>
                    </div>
                  )
                )}
              </div>
            </div>

            {canUpdate && (
              <form
                onSubmit={handleUpdateEnquiry}
                className="p-4 rounded-xl border border-[#D9CBB8] dark:border-slate-700 bg-white/80 dark:bg-slate-800/40 space-y-4"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400">
                  Update Status, Assignment &amp; Internal Note
                </h3>

                {detailError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {detailError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Enquiry Status
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as EnquiryStatus)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    >
                      {ENQUIRY_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {formatStatusLabel(st)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Assigned Sales Staff
                    </label>
                    <select
                      value={editAssigneeUid}
                      onChange={(e) => setEditAssigneeUid(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    >
                      <option value="">Unassigned</option>
                      {staffDirectory.map((staff) => (
                        <option key={staff.uid} value={staff.uid}>
                          {staff.displayName || staff.email} ({staff.role})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                    Add Follow-Up / Internal Note
                  </label>
                  <textarea
                    rows={2}
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder="Record call summary, leatherette sample sent, or follow-up date..."
                    className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={updating}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
                  >
                    {updating ? 'Saving...' : 'Save Update'}
                  </button>
                </div>
              </form>
            )}

            {/* Internal Notes */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Internal Notes ({selectedEnquiry.internalNotes.length})
              </h3>
              {selectedEnquiry.internalNotes.length === 0 ? (
                <p className="text-xs text-[#586070] dark:text-slate-400">
                  No internal notes recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedEnquiry.internalNotes.map((note) => (
                    <div
                      key={note.id}
                      className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700 text-xs"
                    >
                      <p className="text-[#202735] dark:text-slate-100">{note.note}</p>
                      <p className="mt-1 text-[11px] text-[#586070] dark:text-slate-400">
                        {note.authorEmail} · {formatDateTime(note.createdAtIso)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Chronological History */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Chronological Activity History
              </h3>
              <div className="space-y-2">
                {selectedEnquiry.history.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2.5 text-xs pb-2 border-b border-[#EFE8DC] dark:border-slate-800 last:border-0"
                  >
                    <Clock className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-medium text-[#202735] dark:text-slate-200">
                        {formatStatusLabel(entry.action)}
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

      {/* Log New Phone / WhatsApp Enquiry Modal */}
      <AdminModal
        open={createOpen}
        title="Log Customer Enquiry"
        subtitle="Capture incoming phone call or WhatsApp leads directly into the ERP sales pipeline."
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateEnquiry} className="space-y-4">
          {createError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Enquiry Channel *
              </label>
              <select
                value={createForm.source}
                onChange={(e) =>
                  setCreateForm((s) => ({ ...s, source: e.target.value as EnquirySource }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                <option value="phone">Phone Call</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="website">Website (Manual Entry)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Assign To (Optional)
              </label>
              <select
                value={createForm.assignedToUid || ''}
                onChange={(e) =>
                  setCreateForm((s) => ({ ...s, assignedToUid: e.target.value || null }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                <option value="">Unassigned</option>
                {staffDirectory.map((staff) => (
                  <option key={staff.uid} value={staff.uid}>
                    {staff.displayName || staff.email} ({staff.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Customer Name *
              </label>
              <input
                type="text"
                required
                value={createForm.customerName}
                onChange={(e) => setCreateForm((s) => ({ ...s, customerName: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Phone / WhatsApp Number *
              </label>
              <input
                type="tel"
                required
                value={createForm.phone}
                onChange={(e) => setCreateForm((s) => ({ ...s, phone: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Salon / Business Name
              </label>
              <input
                type="text"
                value={createForm.organizationName || ''}
                onChange={(e) => setCreateForm((s) => ({ ...s, organizationName: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Email Address (Optional)
              </label>
              <input
                type="email"
                value={createForm.email || ''}
                onChange={(e) => setCreateForm((s) => ({ ...s, email: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Requested Products &amp; Quantities *
            </label>
            <input
              type="text"
              required
              value={createForm.requestedProductSummary}
              onChange={(e) =>
                setCreateForm((s) => ({ ...s, requestedProductSummary: e.target.value }))
              }
              placeholder="e.g. 6x Barber Chairs PF 008, 2x Hairwash Stations PF 005"
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Delivery City / Location
            </label>
            <input
              type="text"
              value={createForm.deliveryLocation || ''}
              onChange={(e) => setCreateForm((s) => ({ ...s, deliveryLocation: e.target.value }))}
              placeholder="e.g. Chennai, Bengaluru, Coimbatore"
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Additional Requirements / Customisation Notes
            </label>
            <textarea
              rows={3}
              value={createForm.requirements || ''}
              onChange={(e) => setCreateForm((s) => ({ ...s, requirements: e.target.value }))}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E9E0D3] dark:border-slate-800">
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
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>{creating ? 'Logging...' : 'Log Enquiry'}</span>
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
