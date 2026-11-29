import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Calendar,
  Clock,
  Lock,
  type LucideIcon,
} from 'lucide-react';
import { getRoleLabel } from '../../auth';
import { useAuth } from '../../contexts/AuthContext';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  ADMIN_MODULES,
  ADMIN_NAV_GROUPS,
  formatAdminTodayDate,
  type AdminModuleId,
} from '../../utils/adminNavigation';

interface OverviewPlaceholderCard {
  id: AdminModuleId;
  title: string;
  domainLabel: string;
  statusNote: string;
  to: string;
  icon: LucideIcon;
}

const OVERVIEW_PLACEHOLDERS: readonly OverviewPlaceholderCard[] = [
  {
    id: 'quotations',
    title: 'Quotation Requests',
    domainLabel: 'Business Management',
    statusNote: 'Available when Quotations module is enabled',
    to: '/admin/quotations',
    icon: ADMIN_MODULES.quotations.icon,
  },
  {
    id: 'customers',
    title: 'Commercial Accounts',
    domainLabel: 'Business Management',
    statusNote: 'Available when Customers module is enabled',
    to: '/admin/customers',
    icon: ADMIN_MODULES.customers.icon,
  },
  {
    id: 'manufacturing',
    title: 'Workshop & Inventory',
    domainLabel: 'Operations',
    statusNote: 'Available when Operations modules are enabled',
    to: '/admin/manufacturing',
    icon: ADMIN_MODULES.manufacturing.icon,
  },
  {
    id: 'billing',
    title: 'Billing & Ledger',
    domainLabel: 'Finance',
    statusNote: 'Available when Finance modules are enabled',
    to: '/admin/billing',
    icon: ADMIN_MODULES.billing.icon,
  },
];

const QUICK_ACTION_LINKS: ReadonlyArray<{
  label: string;
  detail: string;
  to: string;
  moduleId: Exclude<AdminModuleId, 'dashboard'>;
}> = [
  {
    label: 'Quotations Workspace',
    detail: 'Planned module · Review incoming inquiries',
    to: '/admin/quotations',
    moduleId: 'quotations',
  },
  {
    label: 'Catalogue Products',
    detail: 'Planned module · Manage PF models & rates',
    to: '/admin/products',
    moduleId: 'products',
  },
  {
    label: 'Roles & Permissions',
    detail: 'Owner governance · Verified Custom Claims RBAC',
    to: '/admin/roles',
    moduleId: 'roles',
  },
  {
    label: 'ERP Settings',
    detail: 'Planned module · Organization defaults',
    to: '/admin/settings',
    moduleId: 'settings',
  },
];

export function AdminDashboardPage() {
  const { user, profile } = useAuth();
  const { role, canAccessModule } = useAuthorization();
  const displayName = (
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'ERP User'
  ).trim();
  const roleLabel = getRoleLabel(role);
  const todayFormatted = formatAdminTodayDate();

  const operationalGroups = ADMIN_NAV_GROUPS.filter((group) => group.id !== 'overview');

  return (
    <div className="space-y-8">
      {/* Welcome Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#D9CBB8]">
        <div>
          <p className="text-xs font-medium text-[#9B4D17] mb-1.5">
            Priya Furniture ERP · {roleLabel} Workspace
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#202735] leading-tight">
            Welcome, {displayName}
          </h1>
          <p className="mt-2 text-sm text-[#586070] max-w-2xl leading-relaxed">
            This is the foundational workspace shell for Priya Furniture&apos;s internal ERP.
            Operational modules and live business records will connect progressively in subsequent
            phases.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 text-xs font-mono tabular-nums text-[#586070] shrink-0">
          <Calendar className="w-3.5 h-3.5 text-[#9B4D17]" aria-hidden="true" />
          <span>{todayFormatted}</span>
        </div>
      </section>

      {/* Dashboard Overview Placeholder Cards */}
      <section aria-labelledby="overview-heading">
        <div className="flex items-baseline justify-between gap-4 mb-3.5">
          <h2 id="overview-heading" className="text-sm font-medium text-[#202735]">
            Operational Overview
          </h2>
          <span className="text-xs text-[#586070]">
            Placeholder metrics · Live data not yet connected
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {OVERVIEW_PLACEHOLDERS.map((card) => {
            const Icon = card.icon;
            const permitted = canAccessModule(ADMIN_MODULES[card.id].requiredPermissions);
            const cardBody = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-[#586070] truncate">{card.domainLabel}</p>
                    <h3 className="text-sm font-medium text-[#202735] mt-0.5 truncate">
                      {card.title}
                    </h3>
                  </div>
                  {permitted ? (
                    <Icon
                      className="w-4 h-4 text-[#586070] group-hover:text-[#9B4D17] transition-colors shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  ) : (
                    <Lock
                      className="w-4 h-4 text-[#586070]/60 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  )}
                </div>

                <div>
                  <p className="font-mono text-2xl font-medium text-[#202735] tabular-nums leading-none">
                    —
                  </p>
                  <p className="mt-2 text-xs text-[#586070] leading-snug">
                    {permitted ? card.statusNote : 'Restricted to higher role permissions'}
                  </p>
                </div>
              </>
            );

            return permitted ? (
              <Link
                key={card.id}
                to={card.to}
                className="group bg-white border border-[#D9CBB8] hover:border-[#202735]/40 rounded-xl p-5 transition-colors flex flex-col justify-between gap-4"
              >
                {cardBody}
              </Link>
            ) : (
              <div
                key={card.id}
                aria-disabled="true"
                className="bg-[#FAF8F4] border border-[#E9E0D3] rounded-xl p-5 flex flex-col justify-between gap-4 opacity-80"
              >
                {cardBody}
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Activity & Quick Actions Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Recent Activity Placeholder */}
        <div className="lg:col-span-7 bg-white border border-[#D9CBB8] rounded-xl">
          <div className="px-5 sm:px-6 py-4 border-b border-[#E9E0D3] flex items-center justify-between gap-4">
            <h2 className="text-sm font-medium text-[#202735]">Recent Activity</h2>
            <span className="text-xs text-[#586070]">Not yet connected</span>
          </div>

          <div className="px-5 sm:px-6 py-10 flex flex-col items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#FAF8F4] border border-[#E9E0D3] flex items-center justify-center text-[#586070]">
              <Clock className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="space-y-1.5 max-w-lg">
              <h3 className="text-sm font-medium text-[#202735]">
                No operational activity recorded in this phase
              </h3>
              <p className="text-sm text-[#586070] leading-relaxed">
                Audit events for quotation reviews, customer onboarding, workshop production stages,
                and role updates will appear here once backend ERP modules and administrative
                permissions are enabled.
              </p>
            </div>
          </div>
        </div>

        {/* Quick Actions Placeholder */}
        <div className="lg:col-span-5 bg-white border border-[#D9CBB8] rounded-xl">
          <div className="px-5 sm:px-6 py-4 border-b border-[#E9E0D3] flex items-center justify-between gap-4">
            <h2 className="text-sm font-medium text-[#202735]">Quick Actions</h2>
            <span className="text-xs text-[#586070]">Navigation previews</span>
          </div>

          <div className="divide-y divide-[#E9E0D3]">
            {QUICK_ACTION_LINKS.map((action) => {
              const permitted = canAccessModule(ADMIN_MODULES[action.moduleId].requiredPermissions);
              if (!permitted) {
                return (
                  <div
                    key={action.to}
                    aria-disabled="true"
                    className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3.5 bg-[#FAF8F4]/70 text-[#586070]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#586070] truncate">{action.label}</p>
                      <p className="text-xs text-[#586070]/80 truncate mt-0.5">
                        Requires higher ERP permission
                      </p>
                    </div>
                    <Lock className="w-4 h-4 text-[#586070]/60 shrink-0" aria-hidden="true" />
                  </div>
                );
              }
              return (
                <Link
                  key={action.to}
                  to={action.to}
                  className="group flex items-center justify-between gap-3 px-5 sm:px-6 py-3.5 hover:bg-[#FAF8F4] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#202735] group-hover:text-[#9B4D17] transition-colors truncate">
                      {action.label}
                    </p>
                    <p className="text-xs text-[#586070] truncate mt-0.5">{action.detail}</p>
                  </div>
                  <ArrowRight
                    className="w-4 h-4 text-[#586070] group-hover:text-[#9B4D17] group-hover:translate-x-0.5 transition-all shrink-0"
                    aria-hidden="true"
                  />
                </Link>
              );
            })}

            <Link
              to="/"
              className="group flex items-center justify-between gap-3 px-5 sm:px-6 py-3.5 hover:bg-[#FAF8F4] transition-colors"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#202735] group-hover:text-[#9B4D17] transition-colors truncate">
                  Open Public Storefront
                </p>
                <p className="text-xs text-[#586070] truncate mt-0.5">
                  Return to customer catalogue and quote request desk
                </p>
              </div>
              <ArrowUpRight
                className="w-4 h-4 text-[#586070] group-hover:text-[#9B4D17] transition-colors shrink-0"
                aria-hidden="true"
              />
            </Link>
          </div>
        </div>
      </section>

      {/* Module Overview Directory */}
      <section aria-labelledby="modules-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3.5">
          <h2 id="modules-heading" className="text-sm font-medium text-[#202735]">
            ERP Module Architecture
          </h2>
          <span className="text-xs text-[#586070]">
            Planned operational modules · Navigation structure only
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {operationalGroups.map((group) => (
            <div
              key={group.id}
              className="bg-white border border-[#D9CBB8] rounded-xl flex flex-col"
            >
              <div className="px-5 py-3.5 border-b border-[#E9E0D3] flex items-center justify-between gap-3">
                <h3 className="text-sm font-medium text-[#202735]">{group.label}</h3>
                <span className="text-xs font-mono tabular-nums text-[#586070]">
                  {group.items.length} {group.items.length === 1 ? 'module' : 'modules'}
                </span>
              </div>

              <div className="divide-y divide-[#E9E0D3] flex-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.id}
                      to={item.path}
                      className="group flex items-start gap-3 px-5 py-3.5 hover:bg-[#FAF8F4] transition-colors"
                    >
                      <Icon
                        className="w-4 h-4 text-[#586070] group-hover:text-[#9B4D17] transition-colors shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-medium text-[#202735] group-hover:text-[#9B4D17] transition-colors truncate">
                            {item.label}
                          </span>
                          <span className="text-[11px] text-[#586070] shrink-0">Planned</span>
                        </div>
                        <p className="text-xs text-[#586070] leading-relaxed mt-0.5 line-clamp-2">
                          {item.summary}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
