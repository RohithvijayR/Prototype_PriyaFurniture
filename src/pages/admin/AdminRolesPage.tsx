import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { Check, Lock, Minus, ShieldCheck, Terminal, UserCog } from 'lucide-react';
import {
  ERP_PERMISSIONS_BY_DOMAIN,
  ERP_ROLES,
  ROLE_METADATA,
  ROLE_PERMISSIONS,
  type ErpPermission,
} from '../../auth';
import { AdminGlassPanel, AdminPageHeader } from '../../components/admin/AdminUiPrimitives';

const DOMAIN_LABELS: Record<keyof typeof ERP_PERMISSIONS_BY_DOMAIN, string> = {
  customers: 'Customer Management',
  quotations: 'Enquiries & Quotations',
  products: 'Product Catalogue',
  inventory: 'Workshop Inventory (Planned)',
  manufacturing: 'Orders & Manufacturing',
  billing: 'Billing & Invoicing (Planned)',
  accounting: 'Accounting & Ledgers (Planned)',
  administration: 'ERP Administration & Governance',
};

export function AdminRolesPage() {
  const domainEntries = Object.entries(ERP_PERMISSIONS_BY_DOMAIN) as Array<
    [keyof typeof ERP_PERMISSIONS_BY_DOMAIN, readonly ErpPermission[]]
  >;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Administration · Security & Access Control"
        title="Roles & Permissions Matrix"
        description="Authoritative role-based access control (RBAC) enforced on both client UI guards and server-side Firebase Cloud Functions using cryptographically signed Firebase Auth Custom Claims."
        actions={
          <Link
            to="/admin/users"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 transition-colors whitespace-nowrap"
          >
            <UserCog className="w-3.5 h-3.5" />
            <span>Manage Staff &amp; Users</span>
          </Link>
        }
      />

      {/* Role Overview Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {ERP_ROLES.map((role) => {
          const meta = ROLE_METADATA[role];
          const perms = ROLE_PERMISSIONS[role];
          return (
            <AdminGlassPanel key={role} className="p-5 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs uppercase tracking-wider text-[#9B4D17] dark:text-amber-400 font-semibold">
                    {role}
                  </span>
                  <span className="font-mono text-xs text-[#586070] dark:text-slate-400 tabular-nums">
                    {perms.length} perms
                  </span>
                </div>
                <h2 className="mt-1 font-display text-lg font-medium text-[#202735] dark:text-slate-100">
                  {meta.label}
                </h2>
                <p className="mt-1.5 text-xs text-[#586070] dark:text-slate-400 leading-relaxed">
                  {meta.description}
                </p>
              </div>
              <div className="pt-3 border-t border-[#EFE8DC] dark:border-slate-800 text-[11px] text-[#586070] dark:text-slate-400">
                {meta.isInternalWorkspaceRole
                  ? 'Permitted in /admin ERP workspace'
                  : 'Isolated to public customer portal'}
              </div>
            </AdminGlassPanel>
          );
        })}
      </section>

      {/* Permission Matrix Table */}
      <AdminGlassPanel className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E9E0D3] dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
              Domain Permission Matrix
            </h2>
            <p className="text-xs text-[#586070] dark:text-slate-400 mt-0.5">
              Defined in `src/auth/permissions.ts` and mirrored server-side in `functions/src/auth/rbac.ts`.
            </p>
          </div>
          <ShieldCheck className="w-5 h-5 text-[#9B4D17] dark:text-amber-400 shrink-0" />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[11px] uppercase tracking-wider text-[#586070] dark:text-slate-400">
                <th className="py-3 px-5 font-medium">Permission</th>
                {ERP_ROLES.map((role) => (
                  <th key={role} className="py-3 px-4 font-medium text-center">
                    {ROLE_METADATA[role].label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80">
              {domainEntries.map(([domainKey, permissions]) => (
                <Fragment key={domainKey}>
                  <tr className="bg-[#FAF8F4]/90 dark:bg-slate-800/60">
                    <td
                      colSpan={ERP_ROLES.length + 1}
                      className="py-2 px-5 text-[11px] font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400"
                    >
                      {DOMAIN_LABELS[domainKey]}
                    </td>
                  </tr>
                  {permissions.map((perm) => (
                    <tr
                      key={perm}
                      className="hover:bg-[#FAF8F4]/50 dark:hover:bg-slate-800/30"
                    >
                      <td className="py-2.5 px-5 font-mono text-[#202735] dark:text-slate-200">
                        {perm}
                      </td>
                      {ERP_ROLES.map((role) => {
                        const allowed = ROLE_PERMISSIONS[role].includes(perm);
                        return (
                          <td key={`${perm}-${role}`} className="py-2.5 px-4 text-center">
                            {allowed ? (
                              <Check
                                className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mx-auto"
                                aria-label="Granted"
                              />
                            ) : (
                              <Minus
                                className="w-3.5 h-3.5 text-[#C8BAAA] dark:text-slate-600 mx-auto"
                                aria-label="Not granted"
                              />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </AdminGlassPanel>

      {/* Governance & Owner Bootstrap Info */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <AdminGlassPanel className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-[#9B4D17] dark:text-amber-400">
            <Lock className="w-4 h-4" />
            <h3 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
              Zero-Trust Enforcement Rules
            </h3>
          </div>
          <ul className="space-y-2 text-xs text-[#586070] dark:text-slate-400 leading-relaxed list-disc pl-4">
            <li>
              Frontend route guards inspect only signed Firebase ID token custom claims (never
              Firestore user fields or browser storage).
            </li>
            <li>
              Firestore security rules default-deny direct client reads/writes to internal ERP
              collections; every admin mutation executes through Admin SDK Cloud Functions v2.
            </li>
            <li>
              Role provisioning, suspension, and revocation are logged immutably to{' '}
              <span className="font-mono text-[#202735] dark:text-slate-200">/roleAuditLogs</span>.
            </li>
          </ul>
        </AdminGlassPanel>

        <AdminGlassPanel className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-[#9B4D17] dark:text-amber-400">
            <Terminal className="w-4 h-4" />
            <h3 className="text-sm font-semibold text-[#202735] dark:text-slate-100">
              Initial Owner Bootstrap (CLI Only)
            </h3>
          </div>
          <p className="text-xs text-[#586070] dark:text-slate-400 leading-relaxed">
            The first Owner account is never created through public registration. It is provisioned
            once via the server-side Admin SDK script, which writes a lock at{' '}
            <span className="font-mono text-[#202735] dark:text-slate-200">
              /systemBootstrap/owner
            </span>{' '}
            and sets verified custom claims:
          </p>
          <pre className="p-3 rounded-xl bg-[#202735] text-slate-100 text-[11px] font-mono overflow-x-auto">
            {`npm --prefix functions run bootstrap:owner -- --email=<owner-email> --confirm`}
          </pre>
        </AdminGlassPanel>
      </section>
    </div>
  );
}
