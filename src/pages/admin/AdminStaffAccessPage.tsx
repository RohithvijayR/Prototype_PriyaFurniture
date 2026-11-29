import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  RefreshCw,
  ServerOff,
  ShieldAlert,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import {
  StaffAccessBackendError,
  getRoleLabel,
  type AssignableStaffRole,
  type ManagedAccountStatus,
  type RoleAuditLogEntry,
  type StaffAccessSummary,
} from '../../auth';
import { PermissionGate } from '../../components/auth/PermissionGate';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import { getConfiguredFunctionsRegion } from '../../lib/firebase/client';
import {
  assignStaffRoleBackend,
  listRoleAuditLogsBackend,
  listStaffAccessBackend,
  provisionStaffAccessBackend,
  revokeStaffAccessBackend,
  setStaffAccountStatusBackend,
} from '../../services/staffAccessService';

type BackendState = 'loading' | 'ready' | 'unavailable' | 'denied' | 'error';

export function AdminStaffAccessPage() {
  const { role, isOwner, hasPermission, refreshClaims } = useAuthorization();
  const canManageRoles = hasPermission('roles.manage');
  const functionsRegion = getConfiguredFunctionsRegion();

  const [backendState, setBackendState] = useState<BackendState>('loading');
  const [backendMessage, setBackendMessage] = useState<string | null>(null);
  const [staffRecords, setStaffRecords] = useState<readonly StaffAccessSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<readonly RoleAuditLogEntry[]>([]);
  const [auditLogsMessage, setAuditLogsMessage] = useState<string | null>(null);

  const [refreshingClaims, setRefreshingClaims] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  // Minimal owner-only provisioning form state
  const [targetUid, setTargetUid] = useState('');
  const [provisionRole, setProvisionRole] = useState<AssignableStaffRole>('staff');
  const [provisionReason, setProvisionReason] = useState('');
  const [approveCustomerConversion, setApproveCustomerConversion] = useState(false);
  const [conversionRef, setConversionRef] = useState('');

  const loadBackendData = useCallback(async () => {
    setBackendState('loading');
    setBackendMessage(null);
    setAuditLogsMessage(null);

    try {
      const listResult = await listStaffAccessBackend(50);
      setStaffRecords(listResult.items);
      setBackendState('ready');

      if (canManageRoles) {
        try {
          const auditResult = await listRoleAuditLogsBackend(20);
          setAuditLogs(auditResult.items);
        } catch (auditErr) {
          const classified =
            auditErr instanceof StaffAccessBackendError ? auditErr.message : 'Unable to load audit logs.';
          setAuditLogsMessage(classified);
        }
      }
    } catch (error) {
      if (error instanceof StaffAccessBackendError) {
        setBackendMessage(error.message);
        if (error.code === 'backend-unavailable') {
          setBackendState('unavailable');
          return;
        }
        if (error.code === 'permission-denied' || error.code === 'unauthenticated') {
          setBackendState('denied');
          return;
        }
      } else {
        setBackendMessage('Unable to connect to the trusted staff access backend.');
      }
      setBackendState('error');
    }
  }, [canManageRoles]);

  useEffect(() => {
    void loadBackendData();
  }, [loadBackendData]);

  const handleRefreshClaims = async () => {
    setRefreshingClaims(true);
    try {
      await refreshClaims();
      await loadBackendData();
    } finally {
      setRefreshingClaims(false);
    }
  };

  const handleProvisionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionFeedback(null);
    setBusyAction('provision');

    try {
      const res = await provisionStaffAccessBackend({
        targetUid: targetUid.trim(),
        role: provisionRole,
        reason: provisionReason.trim(),
        ...(approveCustomerConversion
          ? {
              customerConversionApproval: {
                approved: true,
                approvalReference: conversionRef.trim(),
                acknowledgement: 'CONVERT_CUSTOMER_TO_INTERNAL_STAFF' as const,
              },
            }
          : {}),
      });
      setActionFeedback({
        tone: 'success',
        message: `Provisioned ${res.targetUid} as ${getRoleLabel(res.role)} (audit ${res.auditId}). Target user must refresh their token or sign in again.`,
      });
      setTargetUid('');
      setProvisionReason('');
      setApproveCustomerConversion(false);
      setConversionRef('');
      await loadBackendData();
    } catch (error) {
      setActionFeedback({
        tone: 'error',
        message:
          error instanceof Error ? error.message : 'Unable to provision staff access.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleChangeRole = async (record: StaffAccessSummary, nextRole: AssignableStaffRole) => {
    setActionFeedback(null);
    setBusyAction(`role:${record.uid}`);
    try {
      const res = await assignStaffRoleBackend({
        targetUid: record.uid,
        role: nextRole,
        reason: `Role updated to ${nextRole} via ERP Staff Access administration.`,
      });
      setActionFeedback({
        tone: 'success',
        message: `Updated ${record.uid} to ${getRoleLabel(res.role)} (audit ${res.auditId}).`,
      });
      await loadBackendData();
    } catch (error) {
      setActionFeedback({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Unable to update role.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleStatusToggle = async (
    record: StaffAccessSummary,
    nextStatus: ManagedAccountStatus
  ) => {
    setActionFeedback(null);
    setBusyAction(`status:${record.uid}`);
    try {
      const res = await setStaffAccountStatusBackend({
        targetUid: record.uid,
        accountStatus: nextStatus,
        reason:
          nextStatus === 'suspended'
            ? 'Internal access suspended via ERP Staff Access administration.'
            : 'Internal access reactivated via ERP Staff Access administration.',
      });
      setActionFeedback({
        tone: 'success',
        message: `Set ${record.uid} status to ${res.accountStatus} (audit ${res.auditId}).`,
      });
      await loadBackendData();
    } catch (error) {
      setActionFeedback({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Unable to update account status.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevoke = async (record: StaffAccessSummary) => {
    setActionFeedback(null);
    setBusyAction(`revoke:${record.uid}`);
    try {
      const res = await revokeStaffAccessBackend({
        targetUid: record.uid,
        reason: 'Internal ERP access revoked via Staff Access administration.',
      });
      setActionFeedback({
        tone: 'success',
        message: `Revoked internal access for ${record.uid} (audit ${res.auditId}). Refresh tokens invalidated.`,
      });
      await loadBackendData();
    } catch (error) {
      setActionFeedback({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Unable to revoke internal access.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#D9CBB8]">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white border border-[#D9CBB8] flex items-center justify-center text-[#9B4D17] shrink-0 mt-0.5">
            <UserCog className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#586070] mb-1">
              Administration · Trusted Backend Integration
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#202735] leading-tight">
              Staff &amp; Access Management
            </h1>
            <p className="mt-2 text-sm text-[#586070] max-w-2xl leading-relaxed">
              Manage internal ERP staff roles and account status exclusively through server-verified
              Firebase Cloud Functions and Firebase Custom Claims.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleRefreshClaims()}
            disabled={refreshingClaims}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border border-[#D9CBB8] bg-white text-[#202735] hover:border-[#202735] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-4 h-4 ${refreshingClaims ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{refreshingClaims ? 'Refreshing...' : 'Refresh Claims'}</span>
          </button>

          <Link
            to="/admin"
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border border-[#D9CBB8] bg-white text-[#202735] hover:border-[#202735] transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Dashboard</span>
          </Link>
        </div>
      </section>

      {/* Verified Session Summary */}
      <section className="bg-white border border-[#D9CBB8] rounded-xl px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-sm">
        <div className="flex items-center gap-2.5 text-[#202735]">
          <ShieldCheck className="w-4 h-4 text-[#9B4D17] shrink-0" aria-hidden="true" />
          <span>
            Verified session role:{' '}
            <strong className="font-semibold">{getRoleLabel(role)}</strong>
          </span>
        </div>
        <span className="text-xs text-[#586070] font-mono">
          Cloud Functions region: {functionsRegion}
        </span>
      </section>

      {actionFeedback && (
        <section
          role="status"
          className={`rounded-xl border px-5 py-4 text-sm flex items-start gap-3 ${
            actionFeedback.tone === 'success'
              ? 'bg-[#F3F8F4] border-[#BBD6C2] text-[#1E462A]'
              : 'bg-[#FDF4F2] border-[#E5B8AE] text-[#7D2B1D]'
          }`}
        >
          {actionFeedback.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <p className="leading-relaxed">{actionFeedback.message}</p>
        </section>
      )}

      {/* Backend State Banner */}
      {backendState === 'loading' && (
        <section className="bg-white border border-[#D9CBB8] rounded-xl px-6 py-10 text-center text-sm text-[#586070]">
          Connecting to the trusted Staff Access Cloud Functions backend...
        </section>
      )}

      {backendState === 'unavailable' && (
        <section className="bg-white border border-[#D9CBB8] rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-9 h-9 rounded-lg bg-[#FAF8F4] border border-[#D9CBB8] flex items-center justify-center text-[#9B4D17] shrink-0">
              <ServerOff className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-medium text-[#202735]">
                Trusted Backend Not Deployed or Unreachable
              </h2>
              <p className="text-sm text-[#586070] leading-relaxed max-w-3xl">
                {backendMessage}
              </p>
              <p className="text-xs text-[#586070] leading-relaxed max-w-3xl">
                No privileged role changes or custom claims can be written from the browser. Deploy
                the Cloud Functions backend under <span className="font-mono">functions/</span> or
                run the Firebase Emulator Suite to enable live staff provisioning and audit history.
              </p>
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={() => void loadBackendData()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#202735] text-white hover:bg-[#2E3647] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Retry Backend Connection</span>
            </button>
          </div>
        </section>
      )}

      {(backendState === 'denied' || backendState === 'error') && (
        <section className="bg-white border border-[#E5B8AE] rounded-xl p-6 space-y-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-[#9B4D17] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-base font-medium text-[#202735]">
                {backendState === 'denied'
                  ? 'Backend Authorization Denied'
                  : 'Unable to Load Staff Access Records'}
              </h2>
              <p className="text-sm text-[#586070] leading-relaxed">{backendMessage}</p>
            </div>
          </div>
        </section>
      )}

      {/* Connected State */}
      {backendState === 'ready' && (
        <>
          {/* Staff Directory */}
          <section className="bg-white border border-[#D9CBB8] rounded-xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-[#E9E0D3] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-medium text-[#202735]">
                  Managed Staff Access Records
                </h2>
                <p className="text-xs text-[#586070] mt-0.5">
                  Loaded via authenticated <span className="font-mono">listStaffAccess</span> Cloud
                  Function.
                </p>
              </div>
              <span className="text-xs font-mono text-[#586070]">
                {staffRecords.length} record{staffRecords.length === 1 ? '' : 's'}
              </span>
            </div>

            {staffRecords.length === 0 ? (
              <div className="px-6 py-8 text-sm text-[#586070]">
                No managed staff access records returned yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#E9E0D3] bg-[#FAF8F4] text-xs text-[#586070]">
                      <th className="py-3 px-5 font-medium">Account</th>
                      <th className="py-3 px-4 font-medium">Role</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium">Last Updated</th>
                      <th className="py-3 px-5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9E0D3]">
                    {staffRecords.map((record) => {
                      const isOwnerTarget = record.assignedInternalRole === 'owner';
                      const canToggleStatus =
                        !isOwnerTarget &&
                        record.assignedInternalRole !== null &&
                        (isOwner() || record.assignedInternalRole === 'staff');

                      return (
                        <tr key={record.uid} className="align-middle">
                          <td className="py-3.5 px-5">
                            <div className="font-medium text-[#202735]">
                              {record.displayName || record.email || record.uid}
                            </div>
                            <div className="text-xs text-[#586070] font-mono">{record.uid}</div>
                          </td>
                          <td className="py-3.5 px-4 text-[#202735]">
                            {getRoleLabel(record.role)}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`text-xs font-medium ${
                                record.accountStatus === 'active'
                                  ? 'text-[#1E462A]'
                                  : 'text-[#7D2B1D]'
                              }`}
                            >
                              {record.accountStatus === 'active' ? 'Active' : 'Suspended'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[#586070] font-mono">
                            {record.updatedAtIso ? record.updatedAtIso.slice(0, 19).replace('T', ' ') : '—'}
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            {isOwnerTarget ? (
                              <span className="text-xs text-[#586070]">Protected owner</span>
                            ) : (
                              <div className="inline-flex flex-wrap justify-end gap-2">
                                {canManageRoles &&
                                  record.assignedInternalRole &&
                                  record.accountStatus === 'active' && (
                                    <button
                                      type="button"
                                      disabled={busyAction !== null}
                                      onClick={() =>
                                        void handleChangeRole(
                                          record,
                                          record.role === 'admin' ? 'staff' : 'admin'
                                        )
                                      }
                                      className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#D9CBB8] text-[#202735] hover:border-[#202735] cursor-pointer disabled:opacity-50"
                                    >
                                      Switch to {record.role === 'admin' ? 'Staff' : 'Admin'}
                                    </button>
                                  )}

                                {canToggleStatus && (
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() =>
                                      void handleStatusToggle(
                                        record,
                                        record.accountStatus === 'active' ? 'suspended' : 'active'
                                      )
                                    }
                                    className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#D9CBB8] text-[#202735] hover:border-[#202735] cursor-pointer disabled:opacity-50"
                                  >
                                    {record.accountStatus === 'active' ? 'Suspend' : 'Reactivate'}
                                  </button>
                                )}

                                {canManageRoles && record.assignedInternalRole && (
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() => void handleRevoke(record)}
                                    className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#E5B8AE] text-[#7D2B1D] hover:bg-[#FDF4F2] cursor-pointer disabled:opacity-50"
                                  >
                                    Revoke
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Owner-Only Provisioning Form */}
          <PermissionGate permission="roles.manage">
            <section className="bg-white border border-[#D9CBB8] rounded-xl p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="text-sm font-medium text-[#202735]">
                  Provision Internal Staff Access (Owner Only)
                </h2>
                <p className="text-xs text-[#586070] mt-1">
                  Assigns <span className="font-mono">staff</span> or{' '}
                  <span className="font-mono">admin</span> via Firebase Admin SDK custom claims.
                  Owner privileges cannot be assigned through this form.
                </p>
              </div>

              <form onSubmit={(e) => void handleProvisionSubmit(e)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="staff-target-uid" className="block text-xs font-medium text-[#202735] mb-1.5">
                    Firebase Auth UID
                  </label>
                  <input
                    id="staff-target-uid"
                    type="text"
                    required
                    value={targetUid}
                    onChange={(e) => setTargetUid(e.target.value)}
                    placeholder="e.g. uid_staff_member_01"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[#D9CBB8] bg-[#FAF8F4] text-[#202735] focus:outline-none focus:border-[#9B4D17]"
                  />
                </div>

                <div>
                  <label htmlFor="staff-role-select" className="block text-xs font-medium text-[#202735] mb-1.5">
                    Approved Internal Role
                  </label>
                  <select
                    id="staff-role-select"
                    value={provisionRole}
                    onChange={(e) => setProvisionRole(e.target.value as AssignableStaffRole)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[#D9CBB8] bg-[#FAF8F4] text-[#202735] focus:outline-none focus:border-[#9B4D17]"
                  >
                    <option value="staff">Staff</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label htmlFor="staff-reason" className="block text-xs font-medium text-[#202735] mb-1.5">
                    Audit Reason
                  </label>
                  <input
                    id="staff-reason"
                    type="text"
                    required
                    minLength={3}
                    maxLength={500}
                    value={provisionReason}
                    onChange={(e) => setProvisionReason(e.target.value)}
                    placeholder="e.g. Onboarding sales desk coordinator"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[#D9CBB8] bg-[#FAF8F4] text-[#202735] focus:outline-none focus:border-[#9B4D17]"
                  />
                </div>

                <div className="md:col-span-2 space-y-2.5 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-[#202735] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={approveCustomerConversion}
                      onChange={(e) => setApproveCustomerConversion(e.target.checked)}
                      className="rounded border-[#D9CBB8]"
                    />
                    <span>
                      Explicitly approve conversion if target UID is an existing customer account
                    </span>
                  </label>

                  {approveCustomerConversion && (
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={120}
                      value={conversionRef}
                      onChange={(e) => setConversionRef(e.target.value)}
                      placeholder="Approval reference (e.g. HR-CONV-2026-01)"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-[#D9CBB8] bg-[#FAF8F4] text-[#202735] focus:outline-none focus:border-[#9B4D17]"
                    />
                  )}
                </div>

                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#9B4D17] text-white hover:bg-[#7E3D10] transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <span>
                      {busyAction === 'provision' ? 'Provisioning...' : 'Provision Staff Access'}
                    </span>
                  </button>
                </div>
              </form>
            </section>

            {/* Owner-Only Audit Log Summary */}
            <section className="bg-white border border-[#D9CBB8] rounded-xl overflow-hidden">
              <div className="px-5 sm:px-6 py-4 border-b border-[#E9E0D3] flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-[#202735]">
                  Recent Privileged Audit Log (Owner Only)
                </h2>
                <span className="text-xs font-mono text-[#586070]">
                  {auditLogs.length} entries
                </span>
              </div>

              {auditLogsMessage ? (
                <div className="px-6 py-5 text-sm text-[#7D2B1D]">{auditLogsMessage}</div>
              ) : auditLogs.length === 0 ? (
                <div className="px-6 py-6 text-sm text-[#586070]">No audit log entries found.</div>
              ) : (
                <ul className="divide-y divide-[#E9E0D3] text-xs">
                  {auditLogs.map((entry) => (
                    <li
                      key={entry.auditId}
                      className="px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <span className="font-mono font-medium text-[#202735]">
                          {entry.operation}
                        </span>{' '}
                        <span
                          className={
                            entry.outcome === 'succeeded' ? 'text-[#1E462A]' : 'text-[#7D2B1D]'
                          }
                        >
                          ({entry.outcome})
                        </span>
                        <div className="text-[#586070]">
                          Target: <span className="font-mono">{entry.targetUid ?? '—'}</span> ·
                          Actor: <span className="font-mono">{entry.actorUid ?? 'unauthenticated'}</span>
                        </div>
                      </div>
                      <div className="font-mono text-[#586070]">
                        {entry.timestampIso.slice(0, 19).replace('T', ' ')}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </PermissionGate>
        </>
      )}
    </div>
  );
}
