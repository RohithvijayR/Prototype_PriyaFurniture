import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Factory,
  FileText,
  IndianRupee,
  MessageSquareText,
  Package,
  Receipt,
  RefreshCw,
  Wallet,
  Wrench,
} from 'lucide-react';
import { getRoleLabel } from '../../auth';
import {
  AdminBarChart,
  AdminBreakdownBars,
  AdminEmptyState,
  AdminErrorState,
  AdminGlassPanel,
  AdminLoadingRows,
  formatDateTime,
  formatInr,
  formatShortDate,
  formatStatusLabel,
  getStatusTextTone,
} from '../../components/admin/AdminUiPrimitives';
import { useAuth } from '../../contexts/AuthContext';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import { AdminErpError, fetchAdminDashboardData } from '../../services/adminErpService';
import type { AdminDashboardData } from '../../types/adminErp';
import { ADMIN_MODULES, formatAdminTodayDate, type AdminModuleId } from '../../utils/adminNavigation';

type LoadState = 'loading' | 'ready' | 'error';

const QUICK_ACTIONS: ReadonlyArray<{
  label: string;
  detail: string;
  to: string;
  moduleId: Exclude<AdminModuleId, 'dashboard'>;
}> = [
  {
    label: 'Review Quotations',
    detail: 'Prepare factory pricing, GST, and PDF quotes',
    to: '/admin/quotations',
    moduleId: 'quotations',
  },
  {
    label: 'Log Phone / WhatsApp Enquiry',
    detail: 'Capture direct leads and assign sales follow-up',
    to: '/admin/enquiries',
    moduleId: 'enquiries',
  },
  {
    label: 'Manage Active Orders',
    detail: 'Track production stages and delivery schedules',
    to: '/admin/orders',
    moduleId: 'orders',
  },
  {
    label: 'Browse Customer Directory',
    detail: 'Commercial salons, partners, and quote history',
    to: '/admin/customers',
    moduleId: 'customers',
  },
  {
    label: 'Product Catalogue & Rates',
    detail: 'All 5 collections, PF models, specs & availability',
    to: '/admin/products',
    moduleId: 'products',
  },
  {
    label: 'Workshop Job Cards',
    detail: 'Assign cutting, upholstery, assembly & QC tasks',
    to: '/admin/manufacturing',
    moduleId: 'manufacturing',
  },
  {
    label: 'Custom / Offline Bill Generator',
    detail: 'Create GST or Proforma bills directly without an order',
    to: '/admin/billing?mode=custom',
    moduleId: 'billing',
  },
  {
    label: 'Issue GST / Proforma Invoice',
    detail: 'Bill confirmed orders, print PDFs & log receipts',
    to: '/admin/billing',
    moduleId: 'billing',
  },
  {
    label: 'Workshop Stores Inventory',
    detail: 'Track foam, hydraulics, ceramics & reorder alerts',
    to: '/admin/inventory',
    moduleId: 'inventory',
  },
  {
    label: 'Business & Tax Settings',
    detail: 'GSTIN, quotation terms, and validity defaults',
    to: '/admin/settings',
    moduleId: 'settings',
  },
];

export function AdminDashboardPage() {
  const { user, profile } = useAuth();
  const { role, canAccessModule } = useAuthorization();
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [errorInfo, setErrorInfo] = useState<{ code: AdminErpError['code'] | null; message: string } | null>(null);
  const [data, setData] = useState<AdminDashboardData | null>(null);

  const displayName = (
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Owner'
  ).trim();
  const roleLabel = getRoleLabel(role);
  const todayFormatted = formatAdminTodayDate();

  const loadDashboard = useCallback(async () => {
    setLoadState('loading');
    setErrorInfo(null);
    try {
      const result = await fetchAdminDashboardData();
      setData(result);
      setLoadState('ready');
    } catch (err) {
      if (err instanceof AdminErpError) {
        setErrorInfo({ code: err.code, message: err.message });
      } else {
        setErrorInfo({
          code: 'unknown',
          message: 'Unable to load live ERP dashboard metrics right now.',
        });
      }
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const kpiCards = data
    ? [
        {
          label: 'Total Customers',
          value: data.kpis.totalCustomers.toLocaleString('en-IN'),
          sub: `${data.customerCategoryCounts.business} business · ${data.customerCategoryCounts.individual} individual`,
          to: '/admin/customers',
          icon: Building2,
        },
        {
          label: 'Total Enquiries',
          value: data.kpis.totalEnquiries.toLocaleString('en-IN'),
          sub: `${data.enquirySourceCounts.website} web · ${data.enquirySourceCounts.phone} phone · ${data.enquirySourceCounts.whatsapp} WhatsApp`,
          to: '/admin/enquiries',
          icon: MessageSquareText,
        },
        {
          label: 'Pending Quotations',
          value: data.kpis.pendingQuotations.toLocaleString('en-IN'),
          sub: 'Awaiting review, pricing, or approval',
          to: '/admin/quotations',
          icon: FileText,
        },
        {
          label: 'Approved Quotations',
          value: data.kpis.approvedQuotations.toLocaleString('en-IN'),
          sub:
            data.kpis.approvedPipelineValueInr > 0
              ? `Pipeline ${formatInr(data.kpis.approvedPipelineValueInr)}`
              : 'Ready for order conversion',
          to: '/admin/quotations',
          icon: CheckCircle2,
        },
        {
          label: 'Active Orders',
          value: data.kpis.activeOrders.toLocaleString('en-IN'),
          sub: 'Confirmed through dispatched',
          to: '/admin/orders',
          icon: ClipboardList,
        },
        {
          label: 'Orders in Production',
          value: data.kpis.ordersInProduction.toLocaleString('en-IN'),
          sub: 'In fabrication or quality check',
          to: '/admin/orders',
          icon: Factory,
        },
        {
          label: 'Completed Orders',
          value: data.kpis.completedOrders.toLocaleString('en-IN'),
          sub: 'Delivered to customer',
          to: '/admin/orders',
          icon: CheckCircle2,
        },
        {
          label: 'Verified Revenue',
          value: formatInr(data.kpis.verifiedOrderRevenueInr),
          sub:
            data.kpis.collectedAdvanceInr > 0
              ? `Collected ${formatInr(data.kpis.collectedAdvanceInr)}`
              : 'Based strictly on non-cancelled orders',
          to: '/admin/reports',
          icon: IndianRupee,
        },
      ]
    : [];

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#D9CBB8]/85 dark:border-slate-800">
        <div>
          <p className="text-xs font-medium text-[#9B4D17] dark:text-amber-400 mb-1">
            Priya Furniture ERP · {roleLabel} Command Center
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#202735] dark:text-slate-100 leading-tight">
            Welcome back, {displayName}
          </h1>
          <p className="mt-1.5 text-sm text-[#586070] dark:text-slate-400 max-w-2xl leading-relaxed">
            Monitor live enquiries, quotation approvals, workshop production orders, and verified
            revenue from one unified workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span className="inline-flex items-center gap-2 text-xs font-mono tabular-nums text-[#586070] dark:text-slate-400">
            <Calendar className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400" aria-hidden="true" />
            <span>{todayFormatted}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            disabled={loadState === 'loading'}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 bg-white/85 dark:bg-slate-900/85 text-[#202735] dark:text-slate-100 hover:border-[#202735]/40 dark:hover:border-slate-500 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadState === 'loading' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh Live Data</span>
          </button>
        </div>
      </section>

      {loadState === 'loading' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="h-32 rounded-2xl skeleton-shimmer dark:bg-slate-800/80" />
            ))}
          </div>
          <AdminGlassPanel>
            <AdminLoadingRows rows={5} />
          </AdminGlassPanel>
        </div>
      )}

      {loadState === 'error' && errorInfo && (
        <AdminErrorState
          code={errorInfo.code}
          message={errorInfo.message}
          onRetry={() => void loadDashboard()}
        />
      )}

      {loadState === 'ready' && data && (
        <>
          {/* 8 Core KPI Cards */}
          <section aria-labelledby="kpi-overview-heading">
            <div className="flex items-baseline justify-between gap-4 mb-3.5">
              <h2 id="kpi-overview-heading" className="text-sm font-semibold text-[#202735] dark:text-slate-100">
                Business Overview
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#586070] dark:text-slate-400">
                Synced {formatDateTime(data.generatedAtIso)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {kpiCards.map((card) => {
                const Icon = card.icon;
                return (
                  <Link
                    key={card.label}
                    to={card.to}
                    className="group admin-glass-surface rounded-2xl border border-[#D9CBB8]/80 dark:border-slate-700/80 hover:border-[#9B4D17]/50 dark:hover:border-amber-500/50 p-5 transition-all flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-[#586070] dark:text-slate-400 truncate">
                        {card.label}
                      </span>
                      <Icon
                        className="w-4 h-4 text-[#586070] dark:text-slate-400 group-hover:text-[#9B4D17] dark:group-hover:text-amber-400 transition-colors shrink-0"
                        aria-hidden="true"
                      />
                    </div>
                    <div>
                      <p className="font-mono text-2xl font-semibold text-[#202735] dark:text-slate-100 tabular-nums leading-none">
                        {card.value}
                      </p>
                      <p className="mt-2 text-xs text-[#586070] dark:text-slate-400 truncate">
                        {card.sub}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Workshop Operations & Finance Pulse */}
          {data.operationsFinance && (
            <section aria-labelledby="ops-finance-heading">
              <div className="flex items-baseline justify-between gap-4 mb-3.5">
                <h2
                  id="ops-finance-heading"
                  className="text-sm font-semibold text-[#202735] dark:text-slate-100"
                >
                  Workshop Operations &amp; Finance Pulse
                </h2>
                <span className="text-xs text-[#586070] dark:text-slate-400">
                  Stores, floor job cards, billing &amp; ledgers
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Workshop Inventory',
                    value: `${data.operationsFinance.totalInventoryItems.toLocaleString('en-IN')} SKUs`,
                    sub:
                      data.operationsFinance.lowStockItems > 0
                        ? `${data.operationsFinance.lowStockItems} low-stock alert${data.operationsFinance.lowStockItems === 1 ? '' : 's'} · ${formatInr(data.operationsFinance.inventoryValuationInr)}`
                        : `Valuation ${formatInr(data.operationsFinance.inventoryValuationInr)}`,
                    to: '/admin/inventory',
                    icon: Package,
                    alert: data.operationsFinance.lowStockItems > 0,
                  },
                  {
                    label: 'Active Job Cards',
                    value: data.operationsFinance.activeJobCards.toLocaleString('en-IN'),
                    sub:
                      data.operationsFinance.urgentJobCards > 0
                        ? `${data.operationsFinance.urgentJobCards} urgent on workshop floor`
                        : 'Fabrication through QC stages',
                    to: '/admin/manufacturing',
                    icon: Wrench,
                    alert: data.operationsFinance.urgentJobCards > 0,
                  },
                  {
                    label: 'Invoice Receivables',
                    value: formatInr(data.operationsFinance.outstandingReceivablesInr),
                    sub: `${data.operationsFinance.openInvoicesCount} open invoice${data.operationsFinance.openInvoicesCount === 1 ? '' : 's'} awaiting payment`,
                    to: '/admin/billing',
                    icon: Receipt,
                    alert: false,
                  },
                  {
                    label: 'Pending Payables',
                    value: formatInr(data.operationsFinance.pendingPayablesInr),
                    sub: 'Unsettled supplier & workshop ledger dues',
                    to: '/admin/accounting',
                    icon: Wallet,
                    alert: false,
                  },
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <Link
                      key={card.label}
                      to={card.to}
                      className="group admin-glass-surface rounded-2xl border border-[#D9CBB8]/80 dark:border-slate-700/80 hover:border-[#9B4D17]/50 dark:hover:border-amber-500/50 p-5 transition-all flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-medium text-[#586070] dark:text-slate-400 truncate">
                          {card.label}
                        </span>
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            card.alert
                              ? 'text-[#9B4D17] dark:text-amber-400'
                              : 'text-[#586070] dark:text-slate-400 group-hover:text-[#9B4D17] dark:group-hover:text-amber-400'
                          }`}
                          aria-hidden="true"
                        />
                      </div>
                      <div>
                        <p className="font-mono text-xl font-semibold text-[#202735] dark:text-slate-100 tabular-nums leading-none">
                          {card.value}
                        </p>
                        <p
                          className={`mt-2 text-xs truncate ${
                            card.alert
                              ? 'text-[#9B4D17] dark:text-amber-400 font-medium'
                              : 'text-[#586070] dark:text-slate-400'
                          }`}
                        >
                          {card.sub}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {/* Charts & Revenue Overview */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <AdminGlassPanel className="lg:col-span-7 p-5 sm:p-6 flex flex-col justify-between">
              <div className="flex items-baseline justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
                    Sales &amp; Verified Revenue (Last 6 Months)
                  </h2>
                  <p className="text-xs text-[#586070] dark:text-slate-400 mt-0.5">
                    Calculated exclusively from confirmed and completed ERP orders.
                  </p>
                </div>
                <Link
                  to="/admin/reports"
                  className="text-xs font-medium text-[#9B4D17] dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Full Reports
                </Link>
              </div>
              <AdminBarChart
                data={data.monthlySeries.map((m) => ({
                  label: m.label,
                  value: m.revenueInr,
                }))}
                valueFormatter={(v) => formatInr(v)}
                primaryLabel="Verified Order Revenue (INR)"
              />
            </AdminGlassPanel>

            <AdminGlassPanel className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between">
              <div className="flex items-baseline justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
                    Quotation &amp; Order Pipeline
                  </h2>
                  <p className="text-xs text-[#586070] dark:text-slate-400 mt-0.5">
                    Monthly quotation requests vs. converted orders
                  </p>
                </div>
              </div>
              <AdminBarChart
                data={data.monthlySeries.map((m) => ({
                  label: m.label,
                  value: m.quotations,
                  secondaryValue: m.orders,
                }))}
                primaryLabel="Quotations"
                secondaryLabel="Orders"
              />
            </AdminGlassPanel>
          </section>

          {/* Pending Actions + Quick Action Shortcuts + Notifications Feed */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Pending Administrative Actions */}
            <AdminGlassPanel className="lg:col-span-4 overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#9B4D17] dark:text-amber-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
                    Pending Actions
                  </h2>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#586070] dark:text-slate-400">
                  {data.pendingActions.length}
                </span>
              </div>

              {data.pendingActions.length === 0 ? (
                <AdminEmptyState
                  title="All queues clear"
                  description="No pending quotation reviews, unassigned enquiries, or urgent workshop actions."
                />
              ) : (
                <div className="divide-y divide-[#E9E0D3] dark:divide-slate-800">
                  {data.pendingActions.map((item) => (
                    <Link
                      key={item.id}
                      to={item.linkTo}
                      className="group flex items-start justify-between gap-3 px-5 py-3.5 hover:bg-[#FAF8F4] dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#202735] dark:text-slate-100 group-hover:text-[#9B4D17] dark:group-hover:text-amber-400 transition-colors">
                          {item.title}
                        </p>
                        <p className="text-xs text-[#586070] dark:text-slate-400 mt-0.5 leading-relaxed">
                          {item.detail}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#9B4D17] dark:text-amber-400 shrink-0 mt-0.5">
                        {item.count}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </AdminGlassPanel>

            {/* Activity & Notifications Feed */}
            <AdminGlassPanel className="lg:col-span-4 overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#586070] dark:text-slate-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
                    Activity Feed
                  </h2>
                </div>
                <span className="text-xs text-[#586070] dark:text-slate-400">Latest events</span>
              </div>

              {data.activityFeed.length === 0 ? (
                <AdminEmptyState
                  title="No activity recorded yet"
                  description="New customer enquiries, quotation updates, orders, and staff audits will appear here automatically."
                />
              ) : (
                <div className="divide-y divide-[#E9E0D3] dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                  {data.activityFeed.slice(0, 10).map((evt) => (
                    <Link
                      key={evt.id}
                      to={evt.linkTo}
                      className="block px-5 py-3 hover:bg-[#FAF8F4] dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-xs font-medium text-[#202735] dark:text-slate-100 truncate">
                          {evt.title}
                        </p>
                        <span className={`text-[11px] font-medium shrink-0 ${getStatusTextTone(evt.status)}`}>
                          {formatStatusLabel(evt.status)}
                        </span>
                      </div>
                      <p className="text-xs text-[#586070] dark:text-slate-400 truncate mt-0.5">
                        {evt.detail}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[#586070]/80 dark:text-slate-500 mt-1">
                        {formatDateTime(evt.timestampIso)}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </AdminGlassPanel>

            {/* Quick Action Shortcuts */}
            <AdminGlassPanel className="lg:col-span-4 overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
                  Quick Actions
                </h2>
                <Link
                  to="/"
                  className="inline-flex items-center gap-1 text-xs text-[#586070] dark:text-slate-400 hover:text-[#202735] dark:hover:text-white"
                >
                  <span>Storefront</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
              <div className="divide-y divide-[#E9E0D3] dark:divide-slate-800">
                {QUICK_ACTIONS.filter((a) =>
                  canAccessModule(ADMIN_MODULES[a.moduleId].requiredPermissions)
                ).map((action) => (
                  <Link
                    key={action.to}
                    to={action.to}
                    className="group flex items-center justify-between gap-3 px-5 py-3 hover:bg-[#FAF8F4] dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#202735] dark:text-slate-100 group-hover:text-[#9B4D17] dark:group-hover:text-amber-400 transition-colors truncate">
                        {action.label}
                      </p>
                      <p className="text-xs text-[#586070] dark:text-slate-400 truncate mt-0.5">
                        {action.detail}
                      </p>
                    </div>
                    <ArrowRight
                      className="w-4 h-4 text-[#586070] dark:text-slate-400 group-hover:text-[#9B4D17] dark:group-hover:text-amber-400 group-hover:translate-x-0.5 transition-all shrink-0"
                      aria-hidden="true"
                    />
                  </Link>
                ))}
              </div>
            </AdminGlassPanel>
          </section>

          {/* Recent Quotations, Recent Orders & Recent Enquiries */}
          <section className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
            {/* Recent Quotations */}
            <AdminGlassPanel className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
                  Recent Quotation Activities
                </h2>
                <Link
                  to="/admin/quotations"
                  className="text-xs font-medium text-[#9B4D17] dark:text-amber-400 hover:underline whitespace-nowrap"
                >
                  View All
                </Link>
              </div>
              {data.recentQuotations.length === 0 ? (
                <AdminEmptyState
                  title="No quotation requests yet"
                  description="Storefront RFQs submitted by customers will appear here immediately."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[#586070] dark:text-slate-400">
                        <th className="py-2.5 px-5 font-medium">Reference</th>
                        <th className="py-2.5 px-3 font-medium">Customer</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-5 font-medium text-right">Quoted Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E9E0D3]/80 dark:divide-slate-800">
                      {data.recentQuotations.map((q) => (
                        <tr
                          key={q.id}
                          className="hover:bg-[#FAF8F4]/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3 px-5 font-mono tabular-nums font-medium text-[#202735] dark:text-slate-100 whitespace-nowrap">
                            {q.referenceNumber}
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-medium text-[#202735] dark:text-slate-100 truncate max-w-[160px]">
                              {q.customerName}
                            </p>
                            <p className="text-[11px] text-[#586070] dark:text-slate-400 truncate max-w-[160px]">
                              {q.organizationName || `${q.itemCount} item(s) · Qty ${q.totalQuantity}`}
                            </p>
                          </td>
                          <td className={`py-3 px-3 font-medium whitespace-nowrap ${getStatusTextTone(q.status)}`}>
                            {formatStatusLabel(q.status)}
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums text-[#202735] dark:text-slate-100 whitespace-nowrap">
                            {q.grandTotalInr !== null ? formatInr(q.grandTotalInr) : 'Pending quote'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </AdminGlassPanel>

            {/* Recent Orders */}
            <AdminGlassPanel className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
                  Recent Orders
                </h2>
                <Link
                  to="/admin/orders"
                  className="text-xs font-medium text-[#9B4D17] dark:text-amber-400 hover:underline whitespace-nowrap"
                >
                  View All
                </Link>
              </div>
              {data.recentOrders.length === 0 ? (
                <AdminEmptyState
                  title="No confirmed orders yet"
                  description="Approve a formal quotation and convert it into a workshop order to track delivery progress here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[#586070] dark:text-slate-400">
                        <th className="py-2.5 px-5 font-medium">Order</th>
                        <th className="py-2.5 px-3 font-medium">Customer</th>
                        <th className="py-2.5 px-3 font-medium">Stage</th>
                        <th className="py-2.5 px-5 font-medium text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E9E0D3]/80 dark:divide-slate-800">
                      {data.recentOrders.map((o) => (
                        <tr
                          key={o.id}
                          className="hover:bg-[#FAF8F4]/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3 px-5 font-mono tabular-nums font-medium text-[#202735] dark:text-slate-100 whitespace-nowrap">
                            {o.orderNumber}
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-medium text-[#202735] dark:text-slate-100 truncate max-w-[160px]">
                              {o.customerName}
                            </p>
                            <p className="text-[11px] text-[#586070] dark:text-slate-400">
                              {o.expectedDeliveryDateIso
                                ? `Due ${formatShortDate(o.expectedDeliveryDateIso)}`
                                : o.organizationName || 'Delivery TBD'}
                            </p>
                          </td>
                          <td className={`py-3 px-3 font-medium whitespace-nowrap ${getStatusTextTone(o.status)}`}>
                            {formatStatusLabel(o.status)}
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums font-medium text-[#202735] dark:text-slate-100 whitespace-nowrap">
                            {formatInr(o.grandTotalInr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </AdminGlassPanel>
          </section>

          {/* Recent Enquiries + Status Distribution */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <AdminGlassPanel className="xl:col-span-7 overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
                  Recent Customer Enquiries
                </h2>
                <Link
                  to="/admin/enquiries"
                  className="text-xs font-medium text-[#9B4D17] dark:text-amber-400 hover:underline whitespace-nowrap"
                >
                  Open Enquiries
                </Link>
              </div>
              {data.recentEnquiries.length === 0 ? (
                <AdminEmptyState
                  title="No direct enquiries logged"
                  description="Log phone and WhatsApp enquiries from the Enquiries module to track follow-up history."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[#586070] dark:text-slate-400">
                        <th className="py-2.5 px-5 font-medium">Reference</th>
                        <th className="py-2.5 px-3 font-medium">Customer</th>
                        <th className="py-2.5 px-3 font-medium">Source</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-5 font-medium text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E9E0D3]/80 dark:divide-slate-800">
                      {data.recentEnquiries.map((e) => (
                        <tr key={e.id} className="hover:bg-[#FAF8F4]/80 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-5 font-mono tabular-nums text-[#202735] dark:text-slate-100 whitespace-nowrap">
                            {e.referenceNumber}
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-medium text-[#202735] dark:text-slate-100 truncate max-w-[160px]">
                              {e.customerName}
                            </p>
                            {e.organizationName && (
                              <p className="text-[11px] text-[#586070] dark:text-slate-400 truncate max-w-[160px]">
                                {e.organizationName}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-3 capitalize text-[#586070] dark:text-slate-300">
                            {e.source}
                          </td>
                          <td className={`py-3 px-3 font-medium whitespace-nowrap ${getStatusTextTone(e.status)}`}>
                            {formatStatusLabel(e.status)}
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums text-[#586070] dark:text-slate-400 whitespace-nowrap">
                            {formatShortDate(e.createdAtIso)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </AdminGlassPanel>

            <AdminGlassPanel className="xl:col-span-5 p-5 sm:p-6">
              <h2 className="text-sm font-semibold text-[#202735] dark:text-slate-100 mb-1">
                Quotation Status Distribution
              </h2>
              <p className="text-xs text-[#586070] dark:text-slate-400 mb-4">
                Live breakdown across all recorded quotation requests
              </p>
              <AdminBreakdownBars
                items={[
                  { label: 'Submitted', value: data.quotationStatusCounts.submitted ?? 0 },
                  { label: 'Under Review', value: data.quotationStatusCounts.under_review ?? 0 },
                  {
                    label: 'Prepared / Awaiting Approval',
                    value:
                      (data.quotationStatusCounts.quotation_prepared ?? 0) +
                      (data.quotationStatusCounts.awaiting_customer_approval ?? 0),
                  },
                  {
                    label: 'Approved',
                    value: data.quotationStatusCounts.approved ?? 0,
                    toneClass: 'bg-emerald-600 dark:bg-emerald-500',
                  },
                  {
                    label: 'Converted to Order',
                    value: data.quotationStatusCounts.converted_to_order ?? 0,
                    toneClass: 'bg-[#202735] dark:bg-sky-500',
                  },
                  {
                    label: 'Declined / Expired',
                    value:
                      (data.quotationStatusCounts.declined ?? 0) +
                      (data.quotationStatusCounts.expired ?? 0),
                    toneClass: 'bg-rose-600/80 dark:bg-rose-500',
                  },
                ]}
              />
            </AdminGlassPanel>
          </section>
        </>
      )}
    </div>
  );
}
