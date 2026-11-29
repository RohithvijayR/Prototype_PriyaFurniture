import type {
  AssignableStaffRole,
  ErpPermission,
  ErpRole,
  InternalErpRole,
  ManagedAccountStatus,
} from '../rbac/policy';

export const BACKEND_COLLECTIONS = {
  STAFF_ACCESS: 'staffAccess',
  ROLE_AUDIT_LOGS: 'roleAuditLogs',
  SYSTEM_BOOTSTRAP: 'systemBootstrap',
  USERS: 'users',
  QUOTATION_REQUESTS: 'quotationRequests',
} as const;

export const OWNER_BOOTSTRAP_DOC_ID = 'owner_bootstrap' as const;

export type StaffAccessOperation =
  | 'provision_staff'
  | 'assign_role'
  | 'revoke_access'
  | 'suspend_account'
  | 'reactivate_account'
  | 'list_staff_access'
  | 'list_role_audit_logs'
  | 'bootstrap_owner';

export type AuditOutcome = 'succeeded' | 'denied' | 'failed';

export interface CustomerConversionApproval {
  approved: true;
  approvalReference: string;
  acknowledgement: 'CONVERT_CUSTOMER_TO_INTERNAL_STAFF';
}

export interface StaffAccessRecord {
  uid: string;
  email: string;
  displayName: string;
  role: ErpRole;
  /** Stores the internal role to restore if a suspended staff/admin is reactivated. */
  assignedInternalRole: InternalErpRole | null;
  accountStatus: ManagedAccountStatus;
  claimsVersion: number;
  convertedFromCustomer: boolean;
  conversionApprovalReference: string | null;
  provisionedAtIso: string;
  provisionedByUid: string;
  updatedAtIso: string;
  updatedByUid: string;
  lastSyncedAtIso: string;
  lastRevokedAtIso: string | null;
  lastSuspendedAtIso: string | null;
  lastReason: string;
}

export interface RoleAuditLogRecord {
  auditId: string;
  operation: StaffAccessOperation;
  outcome: AuditOutcome;
  actorUid: string | null;
  actorRole: ErpRole | null;
  targetUid: string | null;
  previousRole: ErpRole | null;
  newRole: ErpRole | null;
  previousAccountStatus: ManagedAccountStatus | null;
  newAccountStatus: ManagedAccountStatus | null;
  timestampIso: string;
  reason: string;
  errorCode: string | null;
  metadata: Record<string, string | number | boolean | null>;
}

export interface OwnerBootstrapLockRecord {
  lockId: typeof OWNER_BOOTSTRAP_DOC_ID;
  ownerUid: string;
  ownerEmail: string;
  bootstrappedAtIso: string;
  reason: string;
  claimsVersion: number;
  auditId: string;
}

export interface ProvisionStaffRequest {
  targetUid: string;
  role: AssignableStaffRole;
  reason: string;
  customerConversionApproval?: CustomerConversionApproval;
}

export interface AssignStaffRoleRequest {
  targetUid: string;
  role: AssignableStaffRole;
  reason: string;
}

export interface RevokeStaffAccessRequest {
  targetUid: string;
  reason: string;
}

export interface SetStaffAccountStatusRequest {
  targetUid: string;
  accountStatus: ManagedAccountStatus;
  reason: string;
}

export interface ListStaffAccessRequest {
  limit?: number;
}

export interface ListRoleAuditLogsRequest {
  limit?: number;
  targetUid?: string;
}

export interface StaffAccessMutationResponse {
  targetUid: string;
  role: ErpRole;
  accountStatus: ManagedAccountStatus;
  effectivePermissions: readonly ErpPermission[];
  claimsVersion: number;
  tokensRevoked: boolean;
  requiresTokenRefresh: true;
  auditId: string;
  updatedAtIso: string;
}

export interface StaffAccessListResponse {
  items: readonly StaffAccessRecord[];
  total: number;
}

export interface RoleAuditLogListResponse {
  items: readonly RoleAuditLogRecord[];
  total: number;
}
