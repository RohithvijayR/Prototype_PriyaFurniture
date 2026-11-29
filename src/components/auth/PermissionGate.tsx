import type { ReactNode } from 'react';
import type { ErpPermission, ErpRole } from '../../auth';
import { useAuthorization } from '../../contexts/AuthorizationContext';

export interface PermissionGateProps {
  /** Single required permission. */
  permission?: ErpPermission;
  /** User must possess ALL permissions in this array. */
  allOf?: readonly ErpPermission[];
  /** User must possess AT LEAST ONE permission in this array. */
  anyOf?: readonly ErpPermission[];
  /** Optional explicit role allowlist check. */
  roles?: readonly ErpRole[];
  /** Optional fallback UI rendered when the user lacks the required authorization. */
  fallback?: ReactNode;
  children: ReactNode;
}

/**
 * Reusable declarative UI helper for conditionally rendering actions or sections
 * based on verified Firebase Custom Claims.
 *
 * SECURITY REMINDER:
 * UI gating is strictly for user experience and NEVER substitutes for Firestore
 * Security Rules or trusted server-side enforcement.
 */
export function PermissionGate({
  permission,
  allOf,
  anyOf,
  roles,
  fallback = null,
  children,
}: PermissionGateProps) {
  const authz = useAuthorization();

  if (authz.claimsLoading || authz.claimsStatus !== 'verified') {
    return <>{fallback}</>;
  }

  if (roles && roles.length > 0 && !authz.hasAnyRole(roles)) {
    return <>{fallback}</>;
  }

  if (permission && !authz.hasPermission(permission)) {
    return <>{fallback}</>;
  }

  if (allOf && allOf.length > 0 && !authz.hasAllPermissions(allOf)) {
    return <>{fallback}</>;
  }

  if (anyOf && anyOf.length > 0 && !authz.hasAnyPermission(anyOf)) {
    return <>{fallback}</>;
  }

  // Fail closed if no constraint was provided at all (prevents accidental open gates).
  if (
    !permission &&
    (!allOf || allOf.length === 0) &&
    (!anyOf || anyOf.length === 0) &&
    (!roles || roles.length === 0)
  ) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}
