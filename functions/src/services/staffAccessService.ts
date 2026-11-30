import {
  buildAuthoritativeCustomClaims,
  mergeAuthoritativeCustomClaims,
} from '../rbac/claimsSync';
import {
  CLAIMS_SCHEMA_VERSION,
  getPermissionsForRole,
  isInternalErpRole,
  type ErpRole,
  type ManagedAccountStatus,
} from '../rbac/policy';
import type {
  RoleAuditLogListResponse,
  StaffAccessListResponse,
  StaffAccessMutationResponse,
  StaffAccessOperation,
  StaffAccessRecord,
} from '../types/staffAccess';
import { StaffAccessError } from '../utils/errors';
import {
  validateAssignStaffRoleRequest,
  validateListRoleAuditLogsRequest,
  validateListStaffAccessRequest,
  validateProvisionStaffRequest,
  validateRevokeStaffAccessRequest,
  validateSetStaffAccountStatusRequest,
} from '../utils/validation';
import { AuditLogger, buildAuditLogRecord } from './auditLogger';
import {
  verifyInternalActor,
  type CallableAuthContext,
  type VerifiedActor,
} from './authVerifier';
import {
  assertActorCanAssignRole,
  assertActorCanChangeAccountStatus,
  assertActorCanRevokeAccess,
  assertCanAssignRole,
  assertCanChangeAccountStatus,
  assertCanListAuditLogs,
  assertCanListStaffAccess,
  assertCanProvisionStaff,
  assertCanRevokeAccess,
} from './authorizationGuard';
import type { AuthAdminPort, StaffAccessStorePort } from './ports';

export interface SecurityAuditSuppressionEvent {
  event: 'staff_access_failure_audit_suppressed';
  operation: StaffAccessOperation;
  outcome: 'denied' | 'failed';
  suppressionReason: 'unauthenticated_caller' | 'unverified_actor_rate_limited';
  errorCode: string;
  actorUid: string | null;
  actorRoleHint: ErpRole | null;
  timestampIso: string;
}

export type SecurityAuditLogger = (event: SecurityAuditSuppressionEvent) => void;

export interface UnverifiedAuditRateLimitOptions {
  maxEntriesPerActorPerWindow?: number;
  maxGlobalEntriesPerWindow?: number;
  windowMs?: number;
  maxTrackedActors?: number;
}

const DEFAULT_UNVERIFIED_MAX_PER_ACTOR = 3;
const DEFAULT_UNVERIFIED_MAX_GLOBAL = 30;
const DEFAULT_UNVERIFIED_WINDOW_MS = 60_000;
const DEFAULT_UNVERIFIED_MAX_TRACKED_ACTORS = 500;

/**
 * Bounded in-memory sliding-window limiter used exclusively to cap persistent
 * Firestore `/roleAuditLogs` writes from authenticated callers who fail
 * internal-actor verification (e.g., self-registered customers or accounts
 * with invalid claims). Verified internal actors are never throttled.
 */
export class UnverifiedAuditRateLimiter {
  private readonly maxEntriesPerActorPerWindow: number;
  private readonly maxGlobalEntriesPerWindow: number;
  private readonly windowMs: number;
  private readonly maxTrackedActors: number;
  private readonly actorTimestamps = new Map<string, number[]>();
  private globalTimestamps: number[] = [];

  constructor(options: UnverifiedAuditRateLimitOptions = {}) {
    this.maxEntriesPerActorPerWindow =
      options.maxEntriesPerActorPerWindow ?? DEFAULT_UNVERIFIED_MAX_PER_ACTOR;
    this.maxGlobalEntriesPerWindow =
      options.maxGlobalEntriesPerWindow ?? DEFAULT_UNVERIFIED_MAX_GLOBAL;
    this.windowMs = options.windowMs ?? DEFAULT_UNVERIFIED_WINDOW_MS;
    this.maxTrackedActors =
      options.maxTrackedActors ?? DEFAULT_UNVERIFIED_MAX_TRACKED_ACTORS;
  }

  allow(actorUid: string, now: Date): boolean {
    const nowMs = now.getTime();
    const cutoffMs = nowMs - this.windowMs;

    this.globalTimestamps = this.globalTimestamps.filter((ts) => ts > cutoffMs);
    if (this.globalTimestamps.length >= this.maxGlobalEntriesPerWindow) {
      return false;
    }

    const existing = this.actorTimestamps.get(actorUid);
    const activeForActor = existing ? existing.filter((ts) => ts > cutoffMs) : [];

    if (activeForActor.length >= this.maxEntriesPerActorPerWindow) {
      this.actorTimestamps.set(actorUid, activeForActor);
      return false;
    }

    if (!existing && this.actorTimestamps.size >= this.maxTrackedActors) {
      this.pruneExpiredActors(cutoffMs);
      if (this.actorTimestamps.size >= this.maxTrackedActors) {
        const oldestKey = this.actorTimestamps.keys().next().value;
        if (oldestKey !== undefined) {
          this.actorTimestamps.delete(oldestKey);
        }
      }
    }

    activeForActor.push(nowMs);
    this.actorTimestamps.set(actorUid, activeForActor);
    this.globalTimestamps.push(nowMs);
    return true;
  }

  private pruneExpiredActors(cutoffMs: number): void {
    for (const [uid, timestamps] of this.actorTimestamps.entries()) {
      const remaining = timestamps.filter((ts) => ts > cutoffMs);
      if (remaining.length === 0) {
        this.actorTimestamps.delete(uid);
      } else {
        this.actorTimestamps.set(uid, remaining);
      }
    }
  }
}

export interface StaffAccessServiceDeps {
  authPort: AuthAdminPort;
  store: StaffAccessStorePort;
  now?: () => Date;
  securityLogger?: SecurityAuditLogger;
  unverifiedAuditRateLimiter?: UnverifiedAuditRateLimiter;
}

function extractRawTargetUid(raw: unknown): string | null {
  if (raw && typeof raw === 'object' && 'targetUid' in raw) {
    const val = (raw as { targetUid?: unknown }).targetUid;
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim().slice(0, 128);
    }
  }
  return null;
}

function extractRawReason(raw: unknown): string {
  if (raw && typeof raw === 'object' && 'reason' in raw) {
    const val = (raw as { reason?: unknown }).reason;
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim().slice(0, 500);
    }
  }
  return 'Invalid or omitted reason';
}

function extractActorRoleHint(authContext: CallableAuthContext | null | undefined): ErpRole | null {
  const role = authContext?.token?.role;
  if (role === 'owner' || role === 'admin' || role === 'staff' || role === 'customer') {
    return role;
  }
  return null;
}

function extractAuthUid(authContext: CallableAuthContext | null | undefined): string | null {
  if (typeof authContext?.uid === 'string' && authContext.uid.trim().length > 0) {
    return authContext.uid.trim();
  }
  return null;
}

export class StaffAccessService {
  private readonly auditLogger: AuditLogger;
  private readonly now: () => Date;
  private readonly securityLogger?: SecurityAuditLogger;
  private readonly unverifiedAuditRateLimiter: UnverifiedAuditRateLimiter;

  constructor(private readonly deps: StaffAccessServiceDeps) {
    this.auditLogger = new AuditLogger(deps.store);
    this.now = deps.now ?? (() => new Date());
    this.securityLogger = deps.securityLogger;
    this.unverifiedAuditRateLimiter =
      deps.unverifiedAuditRateLimiter ?? new UnverifiedAuditRateLimiter();
  }

  private emitSuppressedAuditLog(event: SecurityAuditSuppressionEvent): void {
    if (!this.securityLogger) {
      return;
    }
    try {
      this.securityLogger(event);
    } catch {
      // Never allow operational logging failures to mask the primary security error.
    }
  }

  private async rollbackAuthClaimsBestEffort(
    targetUid: string,
    priorClaims: Record<string, unknown> | null
  ): Promise<boolean> {
    try {
      await this.deps.authPort.setCustomUserClaims(targetUid, priorClaims ? { ...priorClaims } : {});
      return true;
    } catch {
      return false;
    }
  }

  private async logErrorOutcome(
    operation: StaffAccessOperation,
    error: unknown,
    context: {
      authContext: CallableAuthContext | null | undefined;
      actor?: VerifiedActor | null;
      targetUid: string | null;
      previousRole?: ErpRole | null;
      newRole?: ErpRole | null;
      previousAccountStatus?: ManagedAccountStatus | null;
      newAccountStatus?: ManagedAccountStatus | null;
      reason: string;
      metadata?: Record<string, unknown>;
    }
  ): Promise<void> {
    const now = this.now();
    const isDenied =
      error instanceof StaffAccessError &&
      (error.httpsCode === 'permission-denied' || error.httpsCode === 'unauthenticated');
    const outcome = isDenied ? 'denied' : 'failed';
    const errorCode = error instanceof StaffAccessError ? error.code : 'INTERNAL_ERROR';
    const actorUid = context.actor?.uid ?? extractAuthUid(context.authContext);
    const actorRoleHint = context.actor?.role ?? extractActorRoleHint(context.authContext);

    // SEC-01: Never persist Firestore audit log documents for unauthenticated callers.
    // Route to structured operational logging to preserve security visibility without write amplification.
    if (!context.actor && (!actorUid || errorCode === 'UNAUTHENTICATED')) {
      this.emitSuppressedAuditLog({
        event: 'staff_access_failure_audit_suppressed',
        operation,
        outcome,
        suppressionReason: 'unauthenticated_caller',
        errorCode,
        actorUid: null,
        actorRoleHint: null,
        timestampIso: now.toISOString(),
      });
      return;
    }

    // SEC-01: For authenticated callers who failed internal-actor verification (e.g., self-registered
    // customers, invalid claims, or inactive/revoked accounts), enforce a bounded rate cap on
    // persistent Firestore writes and never persist raw unvalidated request payload strings.
    if (!context.actor && actorUid) {
      if (!this.unverifiedAuditRateLimiter.allow(actorUid, now)) {
        this.emitSuppressedAuditLog({
          event: 'staff_access_failure_audit_suppressed',
          operation,
          outcome,
          suppressionReason: 'unverified_actor_rate_limited',
          errorCode,
          actorUid,
          actorRoleHint,
          timestampIso: now.toISOString(),
        });
        return;
      }

      await this.auditLogger.recordFailureSafe(
        {
          operation,
          outcome,
          actorUid,
          actorRole: actorRoleHint,
          targetUid: null,
          previousRole: null,
          newRole: null,
          previousAccountStatus: null,
          newAccountStatus: null,
          reason: 'Rejected prior to actor verification',
          errorCode,
          metadata: {
            ...(context.metadata ?? {}),
            actorVerified: false,
          },
        },
        now
      );
      return;
    }

    // Verified internal actor (owner/admin/staff): preserve full persistent governance audit trail.
    await this.auditLogger.recordFailureSafe(
      {
        operation,
        outcome,
        actorUid,
        actorRole: actorRoleHint,
        targetUid: context.targetUid,
        previousRole: context.previousRole ?? null,
        newRole: context.newRole ?? null,
        previousAccountStatus: context.previousAccountStatus ?? null,
        newAccountStatus: context.newAccountStatus ?? null,
        reason: context.reason,
        errorCode,
        metadata: context.metadata,
      },
      now
    );
  }

  /**
   * Provisions internal staff access (`admin` or `staff`) for an existing Firebase Auth account.
   * Enforces explicit customer-conversion approval whenever the target account is an existing
   * customer account.
   */
  async provisionStaffAccess(
    authContext: CallableAuthContext | null | undefined,
    rawRequest: unknown
  ): Promise<StaffAccessMutationResponse> {
    let actor: VerifiedActor | null = null;
    let targetUid: string | null = extractRawTargetUid(rawRequest);
    let reason = extractRawReason(rawRequest);
    let previousRole: ErpRole | null = null;
    let previousStatus: ManagedAccountStatus | null = null;
    let failureMetadata: Record<string, unknown> | undefined;

    try {
      actor = await verifyInternalActor(authContext, this.deps.authPort, this.deps.store);
      const req = validateProvisionStaffRequest(rawRequest);
      targetUid = req.targetUid;
      reason = req.reason;

      // Pre-lookup actor check prevents unauthorized UID probing.
      assertCanProvisionStaff(actor, req.targetUid, req.role);

      const [targetAuthUser, existingStaffRecord, existingUserProfile, hasCustomerQuotes] =
        await Promise.all([
          this.deps.authPort.getUser(req.targetUid),
          this.deps.store.getStaffAccess(req.targetUid),
          this.deps.store.getUserProfile(req.targetUid),
          this.deps.store.hasCustomerQuotationRequests(req.targetUid),
        ]);

      if (!targetAuthUser) {
        throw new StaffAccessError(
          'TARGET_NOT_FOUND',
          'Target Firebase Authentication user was not found.'
        );
      }

      if (targetAuthUser.disabled) {
        throw new StaffAccessError(
          'TARGET_DISABLED',
          'Cannot provision internal staff access for a disabled Firebase Authentication account.'
        );
      }

      previousRole =
        existingStaffRecord?.role ?? (existingUserProfile?.role === 'customer' ? 'customer' : null);
      previousStatus = existingStaffRecord?.accountStatus ?? null;

      if (
        existingStaffRecord &&
        isInternalErpRole(existingStaffRecord.role) &&
        existingStaffRecord.accountStatus === 'active'
      ) {
        throw new StaffAccessError(
          'ALREADY_PROVISIONED',
          'Target account already has active internal staff access. Use assignStaffRole to change roles.'
        );
      }

      if (existingStaffRecord?.assignedInternalRole === 'owner') {
        throw new StaffAccessError(
          'OWNER_ROLE_ASSIGNMENT_FORBIDDEN',
          'Owner accounts cannot be re-provisioned via standard staff management.'
        );
      }

      const isCustomerAccount =
        !existingStaffRecord &&
        (existingUserProfile?.role === 'customer' ||
          existingUserProfile?.accountType === 'individual' ||
          existingUserProfile?.accountType === 'business' ||
          hasCustomerQuotes ||
          targetAuthUser.customClaims?.role === 'customer');

      if (isCustomerAccount && !req.customerConversionApproval) {
        throw new StaffAccessError(
          'CUSTOMER_CONVERSION_APPROVAL_REQUIRED',
          'Target account is an existing customer account. Explicit customerConversionApproval is required to convert a customer account to internal staff.'
        );
      }

      const now = this.now();
      const nowIso = now.toISOString();
      const erpClaims = buildAuthoritativeCustomClaims(req.role, 'active', CLAIMS_SCHEMA_VERSION);
      const mergedClaims = mergeAuthoritativeCustomClaims(targetAuthUser.customClaims, erpClaims);

      const nextRecord: StaffAccessRecord = {
        uid: req.targetUid,
        email: targetAuthUser.email ?? '',
        displayName: targetAuthUser.displayName ?? targetAuthUser.email ?? req.targetUid,
        role: req.role,
        assignedInternalRole: req.role,
        accountStatus: 'active',
        claimsVersion: CLAIMS_SCHEMA_VERSION,
        convertedFromCustomer:
          existingStaffRecord?.convertedFromCustomer || isCustomerAccount,
        conversionApprovalReference:
          req.customerConversionApproval?.approvalReference ??
          existingStaffRecord?.conversionApprovalReference ??
          null,
        provisionedAtIso: existingStaffRecord?.provisionedAtIso ?? nowIso,
        provisionedByUid: existingStaffRecord?.provisionedByUid ?? actor.uid,
        updatedAtIso: nowIso,
        updatedByUid: actor.uid,
        lastSyncedAtIso: nowIso,
        lastRevokedAtIso: existingStaffRecord?.lastRevokedAtIso ?? null,
        lastSuspendedAtIso: existingStaffRecord?.lastSuspendedAtIso ?? null,
        lastReason: req.reason,
      };

      const auditRecord = buildAuditLogRecord(
        {
          operation: 'provision_staff',
          outcome: 'succeeded',
          actorUid: actor.uid,
          actorRole: actor.role,
          targetUid: req.targetUid,
          previousRole,
          newRole: req.role,
          previousAccountStatus: previousStatus,
          newAccountStatus: 'active',
          reason: req.reason,
          metadata: {
            convertedFromCustomer: isCustomerAccount,
            conversionApprovalReference:
              req.customerConversionApproval?.approvalReference ?? null,
            claimsVersion: CLAIMS_SCHEMA_VERSION,
          },
        },
        now
      );

      await this.deps.authPort.setCustomUserClaims(req.targetUid, mergedClaims);
      try {
        await this.deps.store.commitStaffAccessMutation({
          staffRecord: nextRecord,
          auditRecord,
          userProfileMirror: {
            role: req.role,
            accountStatus: 'active',
            accountType: 'internal',
          },
        });
      } catch (storeError) {
        const authRolledBack = await this.rollbackAuthClaimsBestEffort(
          req.targetUid,
          targetAuthUser.customClaims
        );
        failureMetadata = {
          atomicStoreCommitFailed: true,
          authClaimsRolledBack: authRolledBack,
        };
        throw storeError;
      }

      return {
        targetUid: req.targetUid,
        role: req.role,
        accountStatus: 'active',
        effectivePermissions: getPermissionsForRole(req.role),
        claimsVersion: CLAIMS_SCHEMA_VERSION,
        tokensRevoked: false,
        requiresTokenRefresh: true,
        auditId: auditRecord.auditId,
        updatedAtIso: nowIso,
      };
    } catch (error) {
      await this.logErrorOutcome('provision_staff', error, {
        authContext,
        actor,
        targetUid,
        previousRole,
        newRole: null,
        previousAccountStatus: previousStatus,
        newAccountStatus: null,
        reason,
        metadata: failureMetadata,
      });
      throw error;
    }
  }

  /**
   * Changes the role of an existing active staff member (`admin` <-> `staff`).
   */
  async assignStaffRole(
    authContext: CallableAuthContext | null | undefined,
    rawRequest: unknown
  ): Promise<StaffAccessMutationResponse> {
    let actor: VerifiedActor | null = null;
    let targetUid: string | null = extractRawTargetUid(rawRequest);
    let reason = extractRawReason(rawRequest);
    let previousRole: ErpRole | null = null;
    let previousStatus: ManagedAccountStatus | null = null;
    let failureMetadata: Record<string, unknown> | undefined;

    try {
      actor = await verifyInternalActor(authContext, this.deps.authPort, this.deps.store);
      const req = validateAssignStaffRoleRequest(rawRequest);
      targetUid = req.targetUid;
      reason = req.reason;

      // Pre-lookup actor check prevents unauthorized UID probing before Auth/Firestore lookups.
      assertActorCanAssignRole(actor, req.targetUid, req.role);

      const [targetAuthUser, existingStaffRecord] = await Promise.all([
        this.deps.authPort.getUser(req.targetUid),
        this.deps.store.getStaffAccess(req.targetUid),
      ]);

      if (!targetAuthUser) {
        throw new StaffAccessError(
          'TARGET_NOT_FOUND',
          'Target Firebase Authentication user was not found.'
        );
      }

      if (!existingStaffRecord || !existingStaffRecord.assignedInternalRole) {
        throw new StaffAccessError(
          'TARGET_NOT_PROVISIONED',
          'Target account is not provisioned as internal staff. Use provisionStaffAccess first.'
        );
      }

      previousRole = existingStaffRecord.role;
      previousStatus = existingStaffRecord.accountStatus;

      assertCanAssignRole(actor, req.targetUid, existingStaffRecord.assignedInternalRole, req.role);

      if (existingStaffRecord.accountStatus === 'suspended') {
        throw new StaffAccessError(
          'TARGET_SUSPENDED',
          'Suspended accounts cannot receive role updates until reactivated or revoked.'
        );
      }

      const now = this.now();
      const nowIso = now.toISOString();
      const erpClaims = buildAuthoritativeCustomClaims(req.role, 'active', CLAIMS_SCHEMA_VERSION);
      const mergedClaims = mergeAuthoritativeCustomClaims(targetAuthUser.customClaims, erpClaims);
      const isRoleChange = existingStaffRecord.role !== req.role;

      const nextRecord: StaffAccessRecord = {
        ...existingStaffRecord,
        email: targetAuthUser.email ?? existingStaffRecord.email,
        displayName: targetAuthUser.displayName ?? existingStaffRecord.displayName,
        role: req.role,
        assignedInternalRole: req.role,
        accountStatus: 'active',
        claimsVersion: CLAIMS_SCHEMA_VERSION,
        updatedAtIso: nowIso,
        updatedByUid: actor.uid,
        lastSyncedAtIso: nowIso,
        lastReason: req.reason,
      };

      const auditRecord = buildAuditLogRecord(
        {
          operation: 'assign_role',
          outcome: 'succeeded',
          actorUid: actor.uid,
          actorRole: actor.role,
          targetUid: req.targetUid,
          previousRole,
          newRole: req.role,
          previousAccountStatus: previousStatus,
          newAccountStatus: 'active',
          reason: req.reason,
          metadata: {
            tokensRevoked: isRoleChange,
            claimsVersion: CLAIMS_SCHEMA_VERSION,
          },
        },
        now
      );

      await this.deps.authPort.setCustomUserClaims(req.targetUid, mergedClaims);
      if (isRoleChange) {
        await this.deps.authPort.revokeRefreshTokens(req.targetUid);
      }

      try {
        await this.deps.store.commitStaffAccessMutation({
          staffRecord: nextRecord,
          auditRecord,
          userProfileMirror: {
            role: req.role,
            accountStatus: 'active',
          },
        });
      } catch (storeError) {
        const authRolledBack = await this.rollbackAuthClaimsBestEffort(
          req.targetUid,
          targetAuthUser.customClaims
        );
        failureMetadata = {
          atomicStoreCommitFailed: true,
          authClaimsRolledBack: authRolledBack,
        };
        throw storeError;
      }

      return {
        targetUid: req.targetUid,
        role: req.role,
        accountStatus: 'active',
        effectivePermissions: getPermissionsForRole(req.role),
        claimsVersion: CLAIMS_SCHEMA_VERSION,
        tokensRevoked: isRoleChange,
        requiresTokenRefresh: true,
        auditId: auditRecord.auditId,
        updatedAtIso: nowIso,
      };
    } catch (error) {
      await this.logErrorOutcome('assign_role', error, {
        authContext,
        actor,
        targetUid,
        previousRole,
        newRole: null,
        previousAccountStatus: previousStatus,
        newAccountStatus: null,
        reason,
        metadata: failureMetadata,
      });
      throw error;
    }
  }

  /**
   * Revokes all internal ERP access for a staff/admin user and strips internal claims.
   */
  async revokeStaffAccess(
    authContext: CallableAuthContext | null | undefined,
    rawRequest: unknown
  ): Promise<StaffAccessMutationResponse> {
    let actor: VerifiedActor | null = null;
    let targetUid: string | null = extractRawTargetUid(rawRequest);
    let reason = extractRawReason(rawRequest);
    let previousRole: ErpRole | null = null;
    let previousStatus: ManagedAccountStatus | null = null;
    let failureMetadata: Record<string, unknown> | undefined;

    try {
      actor = await verifyInternalActor(authContext, this.deps.authPort, this.deps.store);
      const req = validateRevokeStaffAccessRequest(rawRequest);
      targetUid = req.targetUid;
      reason = req.reason;

      // Pre-lookup actor check prevents unauthorized UID probing before Auth/Firestore lookups.
      assertActorCanRevokeAccess(actor, req.targetUid);

      const [targetAuthUser, existingStaffRecord] = await Promise.all([
        this.deps.authPort.getUser(req.targetUid),
        this.deps.store.getStaffAccess(req.targetUid),
      ]);

      if (!targetAuthUser) {
        throw new StaffAccessError(
          'TARGET_NOT_FOUND',
          'Target Firebase Authentication user was not found.'
        );
      }

      if (!existingStaffRecord || !existingStaffRecord.assignedInternalRole) {
        throw new StaffAccessError(
          'TARGET_NOT_PROVISIONED',
          'Target account does not have active or suspended internal ERP access to revoke.'
        );
      }

      previousRole = existingStaffRecord.role;
      previousStatus = existingStaffRecord.accountStatus;

      assertCanRevokeAccess(actor, req.targetUid, existingStaffRecord.assignedInternalRole);

      const now = this.now();
      const nowIso = now.toISOString();
      const revokedClaims = buildAuthoritativeCustomClaims(
        'customer',
        'active',
        CLAIMS_SCHEMA_VERSION
      );
      const mergedClaims = mergeAuthoritativeCustomClaims(
        targetAuthUser.customClaims,
        revokedClaims
      );

      const nextRecord: StaffAccessRecord = {
        ...existingStaffRecord,
        email: targetAuthUser.email ?? existingStaffRecord.email,
        displayName: targetAuthUser.displayName ?? existingStaffRecord.displayName,
        role: 'customer',
        assignedInternalRole: null,
        accountStatus: 'active',
        claimsVersion: CLAIMS_SCHEMA_VERSION,
        updatedAtIso: nowIso,
        updatedByUid: actor.uid,
        lastSyncedAtIso: nowIso,
        lastRevokedAtIso: nowIso,
        lastReason: req.reason,
      };

      const auditRecord = buildAuditLogRecord(
        {
          operation: 'revoke_access',
          outcome: 'succeeded',
          actorUid: actor.uid,
          actorRole: actor.role,
          targetUid: req.targetUid,
          previousRole,
          newRole: 'customer',
          previousAccountStatus: previousStatus,
          newAccountStatus: 'active',
          reason: req.reason,
          metadata: {
            tokensRevoked: true,
            claimsVersion: CLAIMS_SCHEMA_VERSION,
          },
        },
        now
      );

      // Privilege removal fails closed toward least privilege: strip Auth claims and revoke
      // refresh tokens first, and never re-grant elevated privileges if the store commit fails.
      await this.deps.authPort.setCustomUserClaims(req.targetUid, mergedClaims);
      await this.deps.authPort.revokeRefreshTokens(req.targetUid);

      try {
        await this.deps.store.commitStaffAccessMutation({
          staffRecord: nextRecord,
          auditRecord,
          userProfileMirror: {
            role: 'customer',
            accountStatus: 'active',
          },
        });
      } catch (storeError) {
        failureMetadata = {
          atomicStoreCommitFailed: true,
          authClaimsStrippedFailClosed: true,
        };
        throw storeError;
      }

      return {
        targetUid: req.targetUid,
        role: 'customer',
        accountStatus: 'active',
        effectivePermissions: [],
        claimsVersion: CLAIMS_SCHEMA_VERSION,
        tokensRevoked: true,
        requiresTokenRefresh: true,
        auditId: auditRecord.auditId,
        updatedAtIso: nowIso,
      };
    } catch (error) {
      await this.logErrorOutcome('revoke_access', error, {
        authContext,
        actor,
        targetUid,
        previousRole,
        newRole: null,
        previousAccountStatus: previousStatus,
        newAccountStatus: null,
        reason,
        metadata: failureMetadata,
      });
      throw error;
    }
  }

  /**
   * Transitions a staff account between `'active'` and `'suspended'`.
   * Suspension strips internal claims, revokes refresh tokens, and blocks backend access.
   * Reactivation restores only the previously assigned internal role (`admin` or `staff`).
   */
  async setStaffAccountStatus(
    authContext: CallableAuthContext | null | undefined,
    rawRequest: unknown
  ): Promise<StaffAccessMutationResponse> {
    let actor: VerifiedActor | null = null;
    let targetUid: string | null = extractRawTargetUid(rawRequest);
    let reason = extractRawReason(rawRequest);
    let previousRole: ErpRole | null = null;
    let previousStatus: ManagedAccountStatus | null = null;
    let failureMetadata: Record<string, unknown> | undefined;

    const requestedStatusHint =
      rawRequest &&
      typeof rawRequest === 'object' &&
      'accountStatus' in rawRequest &&
      (rawRequest as { accountStatus?: unknown }).accountStatus === 'active'
        ? 'reactivate_account'
        : 'suspend_account';

    try {
      actor = await verifyInternalActor(authContext, this.deps.authPort, this.deps.store);
      const req = validateSetStaffAccountStatusRequest(rawRequest);
      targetUid = req.targetUid;
      reason = req.reason;

      // Pre-lookup actor check prevents unauthorized UID probing before Auth/Firestore lookups.
      assertActorCanChangeAccountStatus(actor, req.targetUid);

      const operation: StaffAccessOperation =
        req.accountStatus === 'suspended' ? 'suspend_account' : 'reactivate_account';

      const [targetAuthUser, existingStaffRecord] = await Promise.all([
        this.deps.authPort.getUser(req.targetUid),
        this.deps.store.getStaffAccess(req.targetUid),
      ]);

      if (!targetAuthUser) {
        throw new StaffAccessError(
          'TARGET_NOT_FOUND',
          'Target Firebase Authentication user was not found.'
        );
      }

      if (!existingStaffRecord || !existingStaffRecord.assignedInternalRole) {
        throw new StaffAccessError(
          'TARGET_NOT_PROVISIONED',
          'Target account does not have a managed internal staff assignment.'
        );
      }

      previousRole = existingStaffRecord.role;
      previousStatus = existingStaffRecord.accountStatus;

      assertCanChangeAccountStatus(
        actor,
        req.targetUid,
        existingStaffRecord.assignedInternalRole
      );

      if (existingStaffRecord.accountStatus === req.accountStatus) {
        throw new StaffAccessError(
          'INVALID_STATUS_TRANSITION',
          `Target account is already "${req.accountStatus}".`
        );
      }

      const now = this.now();
      const nowIso = now.toISOString();

      let nextRole: ErpRole;
      let tokensRevoked = false;
      let mergedClaims: Record<string, unknown>;

      if (req.accountStatus === 'suspended') {
        nextRole = 'customer';
        const suspendedClaims = buildAuthoritativeCustomClaims(
          'customer',
          'suspended',
          CLAIMS_SCHEMA_VERSION
        );
        mergedClaims = mergeAuthoritativeCustomClaims(targetAuthUser.customClaims, suspendedClaims);
        tokensRevoked = true;
      } else {
        if (targetAuthUser.disabled) {
          throw new StaffAccessError(
            'TARGET_DISABLED',
            'Cannot reactivate an account that is disabled in Firebase Authentication.'
          );
        }
        nextRole = existingStaffRecord.assignedInternalRole;
        const activeClaims = buildAuthoritativeCustomClaims(
          nextRole,
          'active',
          CLAIMS_SCHEMA_VERSION
        );
        mergedClaims = mergeAuthoritativeCustomClaims(targetAuthUser.customClaims, activeClaims);
      }

      const nextRecord: StaffAccessRecord = {
        ...existingStaffRecord,
        email: targetAuthUser.email ?? existingStaffRecord.email,
        displayName: targetAuthUser.displayName ?? existingStaffRecord.displayName,
        role: nextRole,
        accountStatus: req.accountStatus,
        claimsVersion: CLAIMS_SCHEMA_VERSION,
        updatedAtIso: nowIso,
        updatedByUid: actor.uid,
        lastSyncedAtIso: nowIso,
        lastSuspendedAtIso:
          req.accountStatus === 'suspended' ? nowIso : existingStaffRecord.lastSuspendedAtIso,
        lastReason: req.reason,
      };

      const auditRecord = buildAuditLogRecord(
        {
          operation,
          outcome: 'succeeded',
          actorUid: actor.uid,
          actorRole: actor.role,
          targetUid: req.targetUid,
          previousRole,
          newRole: nextRole,
          previousAccountStatus: previousStatus,
          newAccountStatus: req.accountStatus,
          reason: req.reason,
          metadata: {
            tokensRevoked,
            assignedInternalRole: existingStaffRecord.assignedInternalRole,
            claimsVersion: CLAIMS_SCHEMA_VERSION,
          },
        },
        now
      );

      await this.deps.authPort.setCustomUserClaims(req.targetUid, mergedClaims);
      if (tokensRevoked) {
        await this.deps.authPort.revokeRefreshTokens(req.targetUid);
      }

      try {
        await this.deps.store.commitStaffAccessMutation({
          staffRecord: nextRecord,
          auditRecord,
          userProfileMirror: {
            role: nextRole,
            accountStatus: req.accountStatus,
          },
        });
      } catch (storeError) {
        if (req.accountStatus === 'active') {
          // Reactivation grants privileges: roll back Auth claims on Firestore failure.
          const authRolledBack = await this.rollbackAuthClaimsBestEffort(
            req.targetUid,
            targetAuthUser.customClaims
          );
          failureMetadata = {
            atomicStoreCommitFailed: true,
            authClaimsRolledBack: authRolledBack,
          };
        } else {
          // Suspension removes privileges: fail closed toward least privilege.
          failureMetadata = {
            atomicStoreCommitFailed: true,
            authClaimsStrippedFailClosed: true,
          };
        }
        throw storeError;
      }

      return {
        targetUid: req.targetUid,
        role: nextRole,
        accountStatus: req.accountStatus,
        effectivePermissions:
          req.accountStatus === 'active' ? getPermissionsForRole(nextRole) : [],
        claimsVersion: CLAIMS_SCHEMA_VERSION,
        tokensRevoked,
        requiresTokenRefresh: true,
        auditId: auditRecord.auditId,
        updatedAtIso: nowIso,
      };
    } catch (error) {
      await this.logErrorOutcome(requestedStatusHint, error, {
        authContext,
        actor,
        targetUid,
        previousRole,
        newRole: null,
        previousAccountStatus: previousStatus,
        newAccountStatus: null,
        reason,
        metadata: failureMetadata,
      });
      throw error;
    }
  }

  /**
   * Lists internal staff access records exclusively through the trusted backend.
   */
  async listStaffAccess(
    authContext: CallableAuthContext | null | undefined,
    rawRequest: unknown
  ): Promise<StaffAccessListResponse> {
    let actor: VerifiedActor | null = null;
    try {
      actor = await verifyInternalActor(authContext, this.deps.authPort, this.deps.store);
      assertCanListStaffAccess(actor);
      const req = validateListStaffAccessRequest(rawRequest);
      const items = await this.deps.store.listStaffAccess(req.limit ?? 50);
      return { items, total: items.length };
    } catch (error) {
      await this.logErrorOutcome('list_staff_access', error, {
        authContext,
        actor,
        targetUid: null,
        reason: 'Staff access directory read attempt',
      });
      throw error;
    }
  }

  /**
   * Lists immutable role/access audit logs exclusively for verified owners.
   */
  async listRoleAuditLogs(
    authContext: CallableAuthContext | null | undefined,
    rawRequest: unknown
  ): Promise<RoleAuditLogListResponse> {
    let actor: VerifiedActor | null = null;
    try {
      actor = await verifyInternalActor(authContext, this.deps.authPort, this.deps.store);
      assertCanListAuditLogs(actor);
      const req = validateListRoleAuditLogsRequest(rawRequest);
      const items = await this.deps.store.listAuditLogs(req.limit ?? 50, req.targetUid);
      return { items, total: items.length };
    } catch (error) {
      await this.logErrorOutcome('list_role_audit_logs', error, {
        authContext,
        actor,
        targetUid: extractRawTargetUid(rawRequest),
        reason: 'Role audit log read attempt',
      });
      throw error;
    }
  }
}
