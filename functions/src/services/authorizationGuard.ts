import {
  roleHasPermission,
  type AssignableStaffRole,
  type ErpRole,
  type InternalErpRole,
} from '../rbac/policy';
import { StaffAccessError } from '../utils/errors';
import type { VerifiedActor } from './authVerifier';

function assertNotSelf(actor: VerifiedActor, targetUid: string, actionLabel: string): void {
  if (actor.uid === targetUid) {
    throw new StaffAccessError(
      'SELF_MODIFICATION_FORBIDDEN',
      `You cannot ${actionLabel} on your own account.`
    );
  }
}

/**
 * Only active verified owners holding `roles.manage` + `users.manage` may
 * provision new internal staff (`admin` or `staff`).
 */
export function assertCanProvisionStaff(
  actor: VerifiedActor,
  targetUid: string,
  targetRole: AssignableStaffRole
): void {
  assertNotSelf(actor, targetUid, 'provision internal access');

  if (
    actor.role !== 'owner' ||
    !roleHasPermission(actor.role, 'roles.manage') ||
    !roleHasPermission(actor.role, 'users.manage')
  ) {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      'Only an active Owner with role management authority may provision internal staff accounts.'
    );
  }

  if (targetRole !== 'admin' && targetRole !== 'staff') {
    throw new StaffAccessError(
      'OWNER_ROLE_ASSIGNMENT_FORBIDDEN',
      'Only "admin" or "staff" roles may be provisioned through staff management.'
    );
  }
}

/**
 * Pre-lookup actor guard for `assignStaffRole` — rejects self-targeting and
 * non-owner callers strictly BEFORE any target UID lookup (preventing UID enumeration).
 */
export function assertActorCanAssignRole(
  actor: VerifiedActor,
  targetUid: string,
  newRole: AssignableStaffRole
): void {
  assertNotSelf(actor, targetUid, 'change role assignments');

  if (actor.role !== 'owner' || !roleHasPermission(actor.role, 'roles.manage')) {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      'Only an active Owner with role management authority may assign or change internal roles.'
    );
  }

  if (newRole !== 'admin' && newRole !== 'staff') {
    throw new StaffAccessError(
      'OWNER_ROLE_ASSIGNMENT_FORBIDDEN',
      'Owner role cannot be assigned through staff management operations.'
    );
  }
}

/**
 * Only active verified owners holding `roles.manage` may assign or change roles.
 * Owners cannot be modified or created via this operation.
 */
export function assertCanAssignRole(
  actor: VerifiedActor,
  targetUid: string,
  currentTargetRole: ErpRole,
  newRole: AssignableStaffRole
): void {
  assertActorCanAssignRole(actor, targetUid, newRole);

  if (currentTargetRole === 'owner') {
    throw new StaffAccessError(
      'OWNER_ROLE_ASSIGNMENT_FORBIDDEN',
      'Owner accounts cannot be modified through standard role assignment operations.'
    );
  }
}

/**
 * Pre-lookup actor guard for `revokeStaffAccess` — rejects self-targeting and
 * non-owner callers strictly BEFORE any target UID lookup (preventing UID enumeration).
 */
export function assertActorCanRevokeAccess(actor: VerifiedActor, targetUid: string): void {
  assertNotSelf(actor, targetUid, 'revoke internal access');

  if (actor.role !== 'owner' || !roleHasPermission(actor.role, 'roles.manage')) {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      'Only an active Owner with role management authority may revoke internal staff access.'
    );
  }
}

/**
 * Only active verified owners holding `roles.manage` may revoke internal access.
 */
export function assertCanRevokeAccess(
  actor: VerifiedActor,
  targetUid: string,
  currentTargetRole: ErpRole
): void {
  assertActorCanRevokeAccess(actor, targetUid);

  if (currentTargetRole === 'owner') {
    throw new StaffAccessError(
      'OWNER_ROLE_ASSIGNMENT_FORBIDDEN',
      'Owner access cannot be revoked through standard staff management operations.'
    );
  }
}

/**
 * Pre-lookup actor guard for `setStaffAccountStatus` — rejects self-targeting and
 * callers lacking `users.manage` strictly BEFORE any target UID lookup.
 */
export function assertActorCanChangeAccountStatus(actor: VerifiedActor, targetUid: string): void {
  assertNotSelf(actor, targetUid, 'change account status');

  if (!roleHasPermission(actor.role, 'users.manage')) {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      'Your role does not have permission to manage staff account status.'
    );
  }
}

/**
 * Controlled account status transitions (`active` <-> `suspended`):
 * - Requires `users.manage` (`owner` or `admin`).
 * - No user may suspend or reactivate themselves.
 * - No user may suspend or reactivate an `owner`.
 * - `admin` may ONLY suspend or reactivate `staff` accounts (never another `admin`
 *   or `owner`, and never escalate roles).
 * - `owner` may suspend or reactivate `admin` and `staff` accounts.
 */
export function assertCanChangeAccountStatus(
  actor: VerifiedActor,
  targetUid: string,
  targetAssignedInternalRole: InternalErpRole | null
): void {
  assertActorCanChangeAccountStatus(actor, targetUid);

  if (!targetAssignedInternalRole) {
    throw new StaffAccessError(
      'TARGET_NOT_PROVISIONED',
      'Target account does not hold an internal ERP staff assignment.'
    );
  }

  if (targetAssignedInternalRole === 'owner') {
    throw new StaffAccessError(
      'OWNER_ROLE_ASSIGNMENT_FORBIDDEN',
      'Owner account status cannot be modified through standard staff management operations.'
    );
  }

  if (actor.role === 'admin' && targetAssignedInternalRole !== 'staff') {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      'Administrators may only suspend or reactivate Staff accounts, not peer Administrators or Owners.'
    );
  }
}

export function assertCanListStaffAccess(actor: VerifiedActor): void {
  if (!roleHasPermission(actor.role, 'users.manage')) {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      'You do not have permission to view the internal staff access directory.'
    );
  }
}

export function assertCanListAuditLogs(actor: VerifiedActor): void {
  if (actor.role !== 'owner' || !roleHasPermission(actor.role, 'roles.manage')) {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      'Only an active Owner may inspect privileged role and access audit logs.'
    );
  }
}
