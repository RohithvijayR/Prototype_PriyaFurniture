import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Mail,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
} from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  AdminErpError,
  fetchAdminCustomers,
  fetchAdminEnquiries,
  fetchAdminOrders,
  fetchAdminQuotations,
  saveAdminCustomer,
} from '../../services/adminErpService';
import type {
  AdminCustomerRecord,
  AdminEnquiryRecord,
  AdminOrderRecord,
  AdminQuotationRecord,
  CustomerCategory,
  UpsertAdminCustomerInput,
} from '../../types/adminErp';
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

type SortField = 'updated' | 'name' | 'orders' | 'value';

const PAGE_SIZE = 10;

const CUSTOMER_CATEGORY_LABELS: Record<CustomerCategory, string> = {
  business: 'Business / Salon',
  individual: 'Individual',
  partner: 'Dealer / Partner',
};

const SOURCE_LABELS: Record<AdminCustomerRecord['source'], string> = {
  registered_user: 'Registered Account',
  quotation_contact: 'Quotation Request',
  enquiry_contact: 'Sales Enquiry',
  admin_created: 'Admin Directory',
};

function emptyCustomerForm(): UpsertAdminCustomerInput {
  return {
    displayName: '',
    email: '',
    phoneNumber: '',
    organizationName: '',
    category: 'business',
    city: '',
    state: '',
    gstNumber: '',
    notes: '',
  };
}

function matchesCustomer(
  customer: AdminCustomerRecord,
  record: { email?: string; phone?: string; userId?: string | null; customerUid?: string | null }
): boolean {
  if (customer.uid && (record.userId === customer.uid || record.customerUid === customer.uid)) {
    return true;
  }
  const cEmail = customer.email.trim().toLowerCase();
  const rEmail = (record.email || '').trim().toLowerCase();
  if (cEmail && rEmail && cEmail === rEmail) {
    return true;
  }
  const cDigits = customer.phoneNumber.replace(/[^\d]/g, '').slice(-10);
  const rDigits = (record.phone || '').replace(/[^\d]/g, '').slice(-10);
  return Boolean(cDigits && rDigits && cDigits === rDigits);
}

export function AdminCustomersPage() {
  const { hasPermission } = useAuthorization();
  const canManage = hasPermission('customers.manage');

  const [customers, setCustomers] = useState<AdminCustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CustomerCategory>('all');
  const [sortBy, setSortBy] = useState<SortField>('updated');
  const [page, setPage] = useState(1);

  const [selectedCustomer, setSelectedCustomer] = useState<AdminCustomerRecord | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [customerHistory, setCustomerHistory] = useState<{
    enquiries: AdminEnquiryRecord[];
    quotations: AdminQuotationRecord[];
    orders: AdminOrderRecord[];
  }>({ enquiries: [], quotations: [], orders: [] });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<AdminCustomerRecord | null>(null);
  const [formState, setFormState] = useState<UpsertAdminCustomerInput>(emptyCustomerForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchAdminCustomers();
      setCustomers(response.items);
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load customer directory.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const openCustomerDetail = useCallback(async (customer: AdminCustomerRecord) => {
    setSelectedCustomer(customer);
    setHistoryLoading(true);
    setCustomerHistory({ enquiries: [], quotations: [], orders: [] });
    try {
      const [enqRes, quoteRes, orderRes] = await Promise.allSettled([
        fetchAdminEnquiries(),
        fetchAdminQuotations(),
        fetchAdminOrders(),
      ]);
      setCustomerHistory({
        enquiries:
          enqRes.status === 'fulfilled'
            ? enqRes.value.items.filter((item) => matchesCustomer(customer, item))
            : [],
        quotations:
          quoteRes.status === 'fulfilled'
            ? quoteRes.value.items.filter((item) => matchesCustomer(customer, item))
            : [],
        orders:
          orderRes.status === 'fulfilled'
            ? orderRes.value.items.filter((item) => matchesCustomer(customer, item))
            : [],
      });
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const filteredCustomers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = customers.filter((customer) => {
      if (categoryFilter !== 'all' && customer.category !== categoryFilter) {
        return false;
      }
      if (!query) return true;
      return (
        customer.displayName.toLowerCase().includes(query) ||
        customer.organizationName.toLowerCase().includes(query) ||
        customer.email.toLowerCase().includes(query) ||
        customer.phoneNumber.toLowerCase().includes(query) ||
        customer.city.toLowerCase().includes(query) ||
        customer.gstNumber.toLowerCase().includes(query)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'name') {
        return a.displayName.localeCompare(b.displayName);
      }
      if (sortBy === 'orders') {
        return b.orderCount - a.orderCount || b.quotationCount - a.quotationCount;
      }
      if (sortBy === 'value') {
        return b.totalOrderValueInr - a.totalOrderValueInr;
      }
      return (b.updatedAtIso || b.createdAtIso || '').localeCompare(
        a.updatedAtIso || a.createdAtIso || ''
      );
    });
    return sorted;
  }, [customers, categoryFilter, searchQuery, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, categoryFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / PAGE_SIZE));
  const pagedCustomers = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredCustomers.slice(start, start + PAGE_SIZE);
  }, [filteredCustomers, page]);

  const summary = useMemo(() => {
    let business = 0;
    let individual = 0;
    let partner = 0;
    let totalOrderValue = 0;
    for (const c of customers) {
      if (c.category === 'business') business += 1;
      else if (c.category === 'partner') partner += 1;
      else individual += 1;
      totalOrderValue += c.totalOrderValueInr;
    }
    return { business, individual, partner, totalOrderValue };
  }, [customers]);

  const openCreateModal = () => {
    setEditingCustomer(null);
    setFormState(emptyCustomerForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (customer: AdminCustomerRecord) => {
    setEditingCustomer(customer);
    setFormState({
      id: customer.id,
      displayName: customer.displayName,
      email: customer.email,
      phoneNumber: customer.phoneNumber,
      organizationName: customer.organizationName,
      category: customer.category,
      city: customer.city,
      state: customer.state,
      gstNumber: customer.gstNumber,
      notes: customer.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveCustomer = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!formState.displayName.trim()) {
      setFormError('Customer full name is required.');
      return;
    }
    if (!formState.phoneNumber.trim() && !formState.email.trim()) {
      setFormError('Provide at least a phone number or email address.');
      return;
    }

    setSaving(true);
    try {
      const { customer } = await saveAdminCustomer({
        ...formState,
        displayName: formState.displayName.trim(),
        email: formState.email.trim(),
        phoneNumber: formState.phoneNumber.trim(),
        organizationName: formState.organizationName?.trim() || '',
        city: formState.city?.trim() || '',
        state: formState.state?.trim() || '',
        gstNumber: formState.gstNumber?.trim().toUpperCase() || '',
        notes: formState.notes?.trim() || '',
      });
      setModalOpen(false);
      setFeedback(
        editingCustomer
          ? `Updated customer profile for ${customer.displayName}.`
          : `Added ${customer.displayName} to the customer directory.`
      );
      await loadCustomers();
      if (selectedCustomer && selectedCustomer.id === customer.id) {
        setSelectedCustomer(customer);
      }
    } catch (err) {
      setFormError(
        err instanceof AdminErpError ? err.message : 'Unable to save customer record.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Business Management · CRM Directory"
        title="Customer Management"
        description="Unified directory combining registered website accounts, quotation contacts, sales enquiries, and commercial salon/institutional buyers."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadCustomers()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Customer</span>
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

      {/* Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Total Customers</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {customers.length}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Business / Salons</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {summary.business}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Individuals &amp; Partners</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {summary.individual + summary.partner}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Verified Order Volume</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {formatInr(summary.totalOrderValue)}
          </p>
        </AdminGlassPanel>
      </section>

      {/* Filter Toolbar */}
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
              placeholder="Search by name, salon / business, email, phone, city, or GSTIN..."
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 placeholder:text-[#586070]/70 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#9B4D17] dark:focus:border-amber-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by customer category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | CustomerCategory)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Categories</option>
              <option value="business">Business / Salon</option>
              <option value="individual">Individual</option>
              <option value="partner">Dealer / Partner</option>
            </select>

            <select
              aria-label="Sort customers"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortField)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="updated">Sort: Most Recent</option>
              <option value="name">Sort: Name (A–Z)</option>
              <option value="orders">Sort: Orders &amp; Quotes</option>
              <option value="value">Sort: Highest Order Value</option>
            </select>
          </div>
        </div>
      </AdminGlassPanel>

      {/* Main Directory Table */}
      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error ? (
        <AdminErrorState code={error.code} message={error.message} onRetry={() => void loadCustomers()} />
      ) : filteredCustomers.length === 0 ? (
        <AdminGlassPanel>
          <AdminEmptyState
            title={customers.length === 0 ? 'No customer records yet' : 'No matching customers'}
            description={
              customers.length === 0
                ? 'Customer profiles populate automatically from website registrations, quotation requests, and sales enquiries, or you can add a commercial buyer directly.'
                : 'Try adjusting your search keywords or category filter.'
            }
            action={
              canManage ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Customer Record</span>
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
                  <th className="py-3 px-5 font-medium">Customer / Organisation</th>
                  <th className="py-3 px-4 font-medium">Contact</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">Enq / Quote / Orders</th>
                  <th className="py-3 px-4 font-medium text-right">Order Value</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80 text-sm">
                {pagedCustomers.map((customer) => (
                  <tr
                    key={customer.id}
                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-5">
                      <button
                        type="button"
                        onClick={() => void openCustomerDetail(customer)}
                        className="text-left group cursor-pointer"
                      >
                        <div className="font-medium text-[#202735] dark:text-slate-100 group-hover:text-[#9B4D17] dark:group-hover:text-amber-400 transition-colors">
                          {customer.displayName}
                        </div>
                        <div className="text-xs text-[#586070] dark:text-slate-400 mt-0.5">
                          {customer.organizationName || SOURCE_LABELS[customer.source]}
                          {customer.city ? ` · ${customer.city}` : ''}
                        </div>
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#586070] dark:text-slate-300">
                      <div>{customer.phoneNumber || '—'}</div>
                      <div className="text-[#586070]/80 dark:text-slate-400 truncate max-w-[200px]">
                        {customer.email || '—'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-medium text-[#202735] dark:text-slate-200">
                        {CUSTOMER_CATEGORY_LABELS[customer.category]}
                      </div>
                      <div className="text-[11px] text-[#586070] dark:text-slate-400">
                        {customer.gstNumber ? `GST: ${customer.gstNumber}` : SOURCE_LABELS[customer.source]}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-[#202735] dark:text-slate-200">
                      {customer.enquiryCount} / {customer.quotationCount} / {customer.orderCount}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-medium tabular-nums text-[#202735] dark:text-slate-100">
                      {customer.totalOrderValueInr > 0 ? formatInr(customer.totalOrderValueInr) : '—'}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void openCustomerDetail(customer)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#202735] dark:text-slate-200 border border-[#D9CBB8] dark:border-slate-700 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Profile
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openEditModal(customer)}
                            className="p-1.5 rounded-lg text-[#586070] dark:text-slate-400 hover:text-[#9B4D17] dark:hover:text-amber-400 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                            aria-label={`Edit ${customer.displayName}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="px-5 py-3.5 border-t border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between text-xs text-[#586070] dark:text-slate-400">
            <span>
              Showing {(page - 1) * PAGE_SIZE + 1}–
              {Math.min(page * PAGE_SIZE, filteredCustomers.length)} of {filteredCustomers.length}{' '}
              customers
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-[#D9CBB8] dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-mono tabular-nums">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-[#D9CBB8] dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </AdminGlassPanel>
      )}

      {/* Customer Detail Slide-Over */}
      <AdminSlideOver
        open={Boolean(selectedCustomer)}
        title={selectedCustomer?.displayName || 'Customer Profile'}
        subtitle={
          selectedCustomer
            ? `${selectedCustomer.organizationName || CUSTOMER_CATEGORY_LABELS[selectedCustomer.category]} · ${SOURCE_LABELS[selectedCustomer.source]}`
            : undefined
        }
        onClose={() => setSelectedCustomer(null)}
      >
        {selectedCustomer && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E9E0D3] dark:border-slate-800">
              <div className="space-y-1 text-xs text-[#586070] dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400" />
                  <span className="text-[#202735] dark:text-slate-100 font-medium">
                    {selectedCustomer.phoneNumber || 'Not recorded'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400" />
                  <span className="text-[#202735] dark:text-slate-100">
                    {selectedCustomer.email || 'Not recorded'}
                  </span>
                </div>
                {(selectedCustomer.city || selectedCustomer.state) && (
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400" />
                    <span>
                      {[selectedCustomer.city, selectedCustomer.state].filter(Boolean).join(', ')}
                    </span>
                  </div>
                )}
                {selectedCustomer.gstNumber && (
                  <div className="flex items-center gap-2">
                    <Building2 className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400" />
                    <span className="font-mono">GSTIN: {selectedCustomer.gstNumber}</span>
                  </div>
                )}
                {selectedCustomer.uid && (
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Verified Portal Account</span>
                  </div>
                )}
              </div>

              {canManage && (
                <button
                  type="button"
                  onClick={() => openEditModal(selectedCustomer)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Profile</span>
                </button>
              )}
            </div>

            {selectedCustomer.notes && (
              <div className="p-3.5 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700 text-xs text-[#202735] dark:text-slate-200 leading-relaxed">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400 mb-1">
                  Internal Account Notes
                </p>
                {selectedCustomer.notes}
              </div>
            )}

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700">
                <p className="text-[11px] text-[#586070] dark:text-slate-400">Enquiries</p>
                <p className="font-mono text-lg font-semibold text-[#202735] dark:text-slate-100 tabular-nums">
                  {selectedCustomer.enquiryCount}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700">
                <p className="text-[11px] text-[#586070] dark:text-slate-400">Quotations</p>
                <p className="font-mono text-lg font-semibold text-[#202735] dark:text-slate-100 tabular-nums">
                  {selectedCustomer.quotationCount}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700">
                <p className="text-[11px] text-[#586070] dark:text-slate-400">Orders</p>
                <p className="font-mono text-lg font-semibold text-[#202735] dark:text-slate-100 tabular-nums">
                  {selectedCustomer.orderCount}
                </p>
              </div>
            </div>

            {historyLoading ? (
              <AdminLoadingRows rows={3} />
            ) : (
              <div className="space-y-5">
                {/* Linked Orders */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400">
                      Order History ({customerHistory.orders.length})
                    </h3>
                    <Link
                      to="/admin/orders"
                      className="text-xs font-medium text-[#9B4D17] dark:text-amber-400 hover:underline"
                    >
                      Open Orders
                    </Link>
                  </div>
                  {customerHistory.orders.length === 0 ? (
                    <p className="text-xs text-[#586070] dark:text-slate-400">
                      No converted orders recorded for this customer yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {customerHistory.orders.map((ord) => (
                        <div
                          key={ord.id}
                          className="p-3 rounded-xl border border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-mono font-semibold text-[#202735] dark:text-slate-100">
                              {ord.orderNumber}
                            </div>
                            <div className="text-[#586070] dark:text-slate-400">
                              {ord.items.length} items · {formatShortDate(ord.createdAtIso)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-mono font-medium text-[#202735] dark:text-slate-100">
                              {formatInr(ord.grandTotalInr)}
                            </div>
                            <div className={`font-medium ${getStatusTextTone(ord.status)}`}>
                              {formatStatusLabel(ord.status)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Linked Quotations */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400">
                      Quotation History ({customerHistory.quotations.length})
                    </h3>
                    <Link
                      to="/admin/quotations"
                      className="text-xs font-medium text-[#9B4D17] dark:text-amber-400 hover:underline"
                    >
                      Open Quotations
                    </Link>
                  </div>
                  {customerHistory.quotations.length === 0 ? (
                    <p className="text-xs text-[#586070] dark:text-slate-400">
                      No quotation requests linked to this customer.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {customerHistory.quotations.map((q) => (
                        <div
                          key={q.id}
                          className="p-3 rounded-xl border border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-mono font-semibold text-[#202735] dark:text-slate-100">
                              {q.referenceNumber}
                            </div>
                            <div className="text-[#586070] dark:text-slate-400">
                              {q.totalQuantity} units · {formatShortDate(q.createdAtIso)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-mono text-[#202735] dark:text-slate-100">
                              {q.activeVersion ? formatInr(q.activeVersion.grandTotalInr) : 'Pending quote'}
                            </div>
                            <div className={`font-medium ${getStatusTextTone(q.status)}`}>
                              {formatStatusLabel(q.status)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Linked Enquiries */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400">
                      Enquiry History ({customerHistory.enquiries.length})
                    </h3>
                    <Link
                      to="/admin/enquiries"
                      className="text-xs font-medium text-[#9B4D17] dark:text-amber-400 hover:underline"
                    >
                      Open Enquiries
                    </Link>
                  </div>
                  {customerHistory.enquiries.length === 0 ? (
                    <p className="text-xs text-[#586070] dark:text-slate-400">
                      No direct enquiries logged for this customer.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {customerHistory.enquiries.map((enq) => (
                        <div
                          key={enq.id}
                          className="p-3 rounded-xl border border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-[#202735] dark:text-slate-100">
                              {enq.referenceNumber} · {formatStatusLabel(enq.source)}
                            </div>
                            <div className="text-[#586070] dark:text-slate-400 truncate">
                              {enq.requestedProductSummary || 'General furniture enquiry'}
                            </div>
                          </div>
                          <div className={`font-medium shrink-0 ${getStatusTextTone(enq.status)}`}>
                            {formatStatusLabel(enq.status)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </AdminSlideOver>

      {/* Add / Edit Customer Modal */}
      <AdminModal
        open={modalOpen}
        title={editingCustomer ? 'Edit Customer Record' : 'Add New Customer'}
        subtitle="Saved to the ERP customer directory with full audit attribution."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveCustomer} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={formState.displayName}
                onChange={(e) => setFormState((s) => ({ ...s, displayName: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Category
              </label>
              <select
                value={formState.category}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, category: e.target.value as CustomerCategory }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                <option value="business">Business / Salon</option>
                <option value="individual">Individual</option>
                <option value="partner">Dealer / Partner</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Salon / Organisation Name
              </label>
              <input
                type="text"
                value={formState.organizationName || ''}
                onChange={(e) => setFormState((s) => ({ ...s, organizationName: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Phone Number *
              </label>
              <input
                type="tel"
                value={formState.phoneNumber}
                onChange={(e) => setFormState((s) => ({ ...s, phoneNumber: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Email Address
              </label>
              <input
                type="email"
                value={formState.email}
                onChange={(e) => setFormState((s) => ({ ...s, email: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                GSTIN (Optional)
              </label>
              <input
                type="text"
                maxLength={15}
                value={formState.gstNumber || ''}
                onChange={(e) => setFormState((s) => ({ ...s, gstNumber: e.target.value }))}
                placeholder="33XXXXX0000X1Z5"
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                City
              </label>
              <input
                type="text"
                value={formState.city || ''}
                onChange={(e) => setFormState((s) => ({ ...s, city: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                State
              </label>
              <input
                type="text"
                value={formState.state || ''}
                onChange={(e) => setFormState((s) => ({ ...s, state: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Internal Notes
            </label>
            <textarea
              rows={3}
              value={formState.notes || ''}
              onChange={(e) => setFormState((s) => ({ ...s, notes: e.target.value }))}
              placeholder="Preferred finish, upholstery colours, credit terms, or branch locations..."
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E9E0D3] dark:border-slate-800">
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
              {saving ? 'Saving...' : editingCustomer ? 'Save Changes' : 'Create Customer'}
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
