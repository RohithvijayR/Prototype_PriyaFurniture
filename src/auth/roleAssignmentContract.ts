import type { ErpPermission } from './permissions';
import type { ErpRole, InternalErpRole } from './roles';

/**
 * Trusted Backend Role & Staff Access Contract (Phase 2.5.2 -> Phase 2.5.3)
 *
 * IMPORTANT DEPLOYMENT STATUS:
 * The Firebase Cloud Functions (2nd Gen) backend is implemented under `functions/`
 * with Firebase Admin SDK claims synchronization, live authorization checks, and
 * immutable audit logging, but is NOT automatically deployed to production.
 *
 * Security invariant:
 * - Client-side code MUST NEVER attempt to assign privileged roles or write
 *   privileged custom claims directly.
 * - All privileged role mutations, status changes, and audit logs execute solely
 *   through verified Cloud Functions endpoints backed by Firebase Admin SDK.
 */

export const TRUSTED_ROLE_BACKEND_STATUS = {
  deployed: false,
  backendImplemented: true,
  recommendedRuntime: 'Firebase Cloud Functions (2nd Gen) with Firebase Admin SDK',
  supportedOperationsOnceDeployed: [
    'provisionStaffAccess',
    'assignStaffRole',
    'revokeStaffAccess',
    'setStaffAccountStatus',
    'listStaffAccess',
    'listRoleAuditLogs',
  ] as const,
} as const;

export type AssignableStaffRole = 'admin' | 'staff';

export type ManagedAccountStatus = 'active' | 'suspended';

export type TrustedRoleAssignmentAction =
  | 'provision_staff'
  | 'assign_role'
  | 'revoke_access'
  | 'suspend_account'
  | 'reactivate_account'
  | 'assign_role'
  | 'revoke_role'
  | 'update_permissions';

export interface CustomerConversionApproval {
  approved: true;
  approvalReference: string;
  acknowledgement: 'CONVERT_CUSTOMER_TO_INTERNAL_STAFF';
}

export interface ProvisionStaffAccessRequest {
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

export interface StaffAccessSummary {
  uid: string;
  email: string;
  displayName: string;
  role: ErpRole;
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

export interface RoleAuditLogEntry {
  auditId: string;
  operation:
    | 'provision_staff'
    | 'assign_role'
    | 'revoke_access'
    | 'suspend_account'
    | 'reactivate_account'
    | 'list_staff_access'
    | 'list_role_audit_logs'
    | 'bootstrap_owner';
  outcome: 'succeeded' | 'denied' | 'failed';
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

export interface StaffAccessMutationResult {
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

export interface StaffAccessListResult {
  items: readonly StaffAccessSummary[];
  total: number;
}

export interface RoleAuditLogListResult {
  items: readonly RoleAuditLogEntry[];
  total: number;
}

export type StaffAccessBackendErrorCode =
  | 'backend-unavailable'
  | 'unauthenticated'
  | 'permission-denied'
  | 'validation'
  | 'not-found'
  | 'precondition-failed'
  | 'already-exists'
  | 'unknown';

export class StaffAccessBackendError extends Error {
  readonly code: StaffAccessBackendErrorCode;
  readonly reasonCode?: string;

  constructor(code: StaffAccessBackendErrorCode, message: string, reasonCode?: string) {
    super(message);
    this.name = 'StaffAccessBackendError';
    this.code = code;
    this.reasonCode = reasonCode;
  }
}

// ---------------------------------------------------------------------------
// Phase 2.5.2 Backward-Compatible Contract Exports
// ---------------------------------------------------------------------------

export interface AssignRoleRequest {
  targetUid: string;
  role: ErpRole;
  reason: string;
}

export interface RevokeRoleRequest {
  targetUid: string;
  reason: string;
}

export interface UpdatePermissionsRequest {
  targetUid: string;
  permissions: readonly ErpPermission[];
  reason: string;
}

export interface RoleAssignmentAuditRecord {
  auditId: string;
  action: TrustedRoleAssignmentAction;
  actorUid: string;
  actorRole: ErpRole;
  targetUid: string;
  previousRole: ErpRole | null;
  nextRole: ErpRole | null;
  previousPermissions: readonly ErpPermission[];
  nextPermissions: readonly ErpPermission[];
  reason: string;
  recordedAtIso: string;
}

export interface TrustedRoleAssignmentResult {
  targetUid: string;
  assignedRole: ErpRole | null;
  effectivePermissions: readonly ErpPermission[];
  claimsVersion: number;
  auditId: string;
  /** Signals that the target user's client must refresh its Firebase ID token (`getIdTokenResult(true)`). */
  requiresTokenRefresh: true;
}

export interface TrustedRoleAssignmentService {
  readonly isDeployed: boolean;
  assignRole(request: AssignRoleRequest): Promise<TrustedRoleAssignmentResult>;
  revokeRole(request: RevokeRoleRequest): Promise<TrustedRoleAssignmentResult>;
  updatePermissions(
    request: UpdatePermissionsRequest
  ): Promise<TrustedRoleAssignmentResult>;
}

export class TrustedBackendUnavailableError extends Error {
  readonly code = 'TRUSTED_BACKEND_REQUIRED' as const;

  constructor(operation: string) {
    super(
      `Cannot execute "${operation}" from the browser client. Trusted role assignment requires a deployed server-side backend (Firebase Cloud Functions + Firebase Admin SDK).`
    );
    this.name = 'TrustedBackendUnavailableError';
  }
}

/**
 * Default fail-closed service placeholder retained for Phase 2.5.2 callers until
 * the Cloud Functions backend in `functions/` is deployed to Firebase.
 * Live callable invocations go through `src/services/staffAccessService.ts`.
 */
export const trustedRoleAssignmentService: TrustedRoleAssignmentService = {
  isDeployed: TRUSTED_ROLE_BACKEND_STATUS.deployed,
  async assignRole() {
    throw new TrustedBackendUnavailableError('assignRole');
  },
  async revokeRole() {
    throw new TrustedBackendUnavailableError('revokeRole');
  },
  async updatePermissions() {
    throw new TrustedBackendUnavailableError('updatePermissions');
  },
};
