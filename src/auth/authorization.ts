import type { ClaimsResolutionStatus } from './claims';
import { isErpPermission, type ErpPermission } from './permissions';
import { isInternalErpRole, type ErpRole, type InternalErpRole } from './roles';

/**
 * Normalized authorization subject derived strictly from verified Firebase Auth
 * ID token custom claims. Firestore user profile fields (`users/{uid}.role`)
 * are NEVER accepted as authorization proof.
 */
export interface AuthorizedSubject {
  isAuthenticated: boolean;
  claimsStatus: ClaimsResolutionStatus;
  role: ErpRole | null;
  permissions: readonly ErpPermission[];
}

export type AdminWorkspaceDenialReason =
  | 'missing_claims'
  | 'invalid_claims'
  | 'claims_error'
  | 'insufficient_role'
  | 'missing_permission';

export type AdminWorkspaceAccessDecision =
  | { status: 'unauthenticated' }
  | { status: 'loading' }
  | { status: 'denied'; reason: AdminWorkspaceDenialReason }
  | { status: 'allowed'; role: InternalErpRole };

export const UNAUTHENTICATED_SUBJECT: AuthorizedSubject = {
  isAuthenticated: false,
  claimsStatus: 'unauthenticated',
  role: null,
  permissions: [],
};

export function isClaimsVerified(subject: AuthorizedSubject | null | undefined): boolean {
  return Boolean(
    subject &&
      subject.isAuthenticated &&
      subject.claimsStatus === 'verified' &&
      subject.role !== null
  );
}

export function hasRole(
  subject: AuthorizedSubject | null | undefined,
  expectedRole: ErpRole
): boolean {
  return isClaimsVerified(subject) && subject?.role === expectedRole;
}

export function hasAnyRole(
  subject: AuthorizedSubject | null | undefined,
  allowedRoles: readonly ErpRole[]
): boolean {
  if (!isClaimsVerified(subject) || !subject?.role || allowedRoles.length === 0) {
    return false;
  }
  return allowedRoles.includes(subject.role);
}

export function isOwner(subject: AuthorizedSubject | null | undefined): boolean {
  return hasRole(subject, 'owner');
}

export function isAdmin(subject: AuthorizedSubject | null | undefined): boolean {
  return hasRole(subject, 'admin');
}

export function isAdminOrOwner(subject: AuthorizedSubject | null | undefined): boolean {
  return hasAnyRole(subject, ['owner', 'admin']);
}

export function isStaff(subject: AuthorizedSubject | null | undefined): boolean {
  return hasRole(subject, 'staff');
}

export function isInternalErpUser(
  subject: AuthorizedSubject | null | undefined
): boolean {
  return isClaimsVerified(subject) && isInternalErpRole(subject?.role);
}

export function hasPermission(
  subject: AuthorizedSubject | null | undefined,
  permission: ErpPermission
): boolean {
  if (!isClaimsVerified(subject) || !isErpPermission(permission)) {
    return false;
  }
  return Boolean(subject?.permissions.includes(permission));
}

export function hasAllPermissions(
  subject: AuthorizedSubject | null | undefined,
  requiredPermissions: readonly ErpPermission[]
): boolean {
  if (!isClaimsVerified(subject) || requiredPermissions.length === 0) {
    return false;
  }
  return requiredPermissions.every((perm) => hasPermission(subject, perm));
}

export function hasAnyPermission(
  subject: AuthorizedSubject | null | undefined,
  requiredPermissions: readonly ErpPermission[]
): boolean {
  if (!isClaimsVerified(subject) || requiredPermissions.length === 0) {
    return false;
  }
  return requiredPermissions.some((perm) => hasPermission(subject, perm));
}

/**
 * Evaluates whether a subject may access the internal ERP Admin workspace
 * (and optionally a specific module requiring one or more permissions).
 *
 * Strictly fails closed when unauthenticated, loading, missing claims,
 * invalid/revoked claims, token error, customer role, or missing permission.
 */
export function evaluateAdminWorkspaceAccess(
  subject: AuthorizedSubject | null | undefined,
  requiredPermissions?: readonly ErpPermission[]
): AdminWorkspaceAccessDecision {
  if (!subject || !subject.isAuthenticated) {
    return { status: 'unauthenticated' };
  }

  if (subject.claimsStatus === 'loading') {
    return { status: 'loading' };
  }

  if (subject.claimsStatus === 'missing') {
    return { status: 'denied', reason: 'missing_claims' };
  }

  if (subject.claimsStatus === 'invalid') {
    return { status: 'denied', reason: 'invalid_claims' };
  }

  if (subject.claimsStatus === 'error') {
    return { status: 'denied', reason: 'claims_error' };
  }

  if (!isInternalErpRole(subject.role)) {
    return { status: 'denied', reason: 'insufficient_role' };
  }

  if (requiredPermissions && requiredPermissions.length > 0) {
    const allowed = hasAnyPermission(subject, requiredPermissions);
    if (!allowed) {
      return { status: 'denied', reason: 'missing_permission' };
    }
  }

  return { status: 'allowed', role: subject.role };
}

/**
 * UI helper for determining whether a navigation item or action requiring
 * specific permissions is available to the verified subject.
 *
 * Note: UI visibility checks are strictly presentational and never replace
 * Firestore Security Rules or server-side authorization enforcement.
 */
export function canAccessAdminModule(
  subject: AuthorizedSubject | null | undefined,
  requiredPermissions?: readonly ErpPermission[]
): boolean {
  const decision = evaluateAdminWorkspaceAccess(subject, requiredPermissions);
  return decision.status === 'allowed';
}
