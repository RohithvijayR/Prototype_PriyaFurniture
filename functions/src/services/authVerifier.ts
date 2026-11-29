import { parseDecodedTokenClaims } from '../rbac/claimsSync';
import {
  isInternalErpRole,
  type ErpPermission,
  type InternalErpRole,
} from '../rbac/policy';
import { StaffAccessError } from '../utils/errors';
import type { AuthAdminPort, StaffAccessStorePort } from './ports';

export interface CallableAuthContext {
  uid: string;
  token: Record<string, unknown>;
}

export interface VerifiedActor {
  uid: string;
  email: string;
  role: InternalErpRole;
  permissions: readonly ErpPermission[];
  claimsVersion: number | null;
}

/**
 * Verifies that the caller is authenticated, holds valid active internal ERP
 * custom claims, AND is still active in both Firebase Auth and the authoritative
 * `/staffAccess/{uid}` store (mitigating stale cached ID tokens after suspension
 * or revocation).
 */
export async function verifyInternalActor(
  authContext: CallableAuthContext | null | undefined,
  authPort: AuthAdminPort,
  store: StaffAccessStorePort
): Promise<VerifiedActor> {
  if (!authContext || !authContext.uid || !authContext.token) {
    throw new StaffAccessError(
      'UNAUTHENTICATED',
      'Authentication is required to access internal staff management operations.'
    );
  }

  const parsedClaims = parseDecodedTokenClaims(authContext.token);
  if (!parsedClaims.valid || !parsedClaims.role) {
    throw new StaffAccessError(
      'INVALID_CLAIMS',
      parsedClaims.reason ?? 'Caller ID token does not carry valid ERP authorization claims.'
    );
  }

  if (!isInternalErpRole(parsedClaims.role)) {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      'Customer accounts are not permitted to access internal staff management.'
    );
  }

  // Live backend checks: mitigate cached ID tokens after revocation/suspension.
  const [liveAuthUser, liveStaffRecord] = await Promise.all([
    authPort.getUser(authContext.uid),
    store.getStaffAccess(authContext.uid),
  ]);

  if (!liveAuthUser || liveAuthUser.disabled) {
    throw new StaffAccessError(
      'ACTOR_INACTIVE',
      'Your authentication account is disabled or no longer active.'
    );
  }

  if (
    !liveStaffRecord ||
    liveStaffRecord.accountStatus !== 'active' ||
    liveStaffRecord.role !== parsedClaims.role
  ) {
    throw new StaffAccessError(
      'ACTOR_INACTIVE',
      'Your internal staff access is suspended, revoked, or out of sync. Please refresh your access token or contact an owner.'
    );
  }

  return {
    uid: authContext.uid,
    email: liveAuthUser.email ?? liveStaffRecord.email ?? '',
    role: parsedClaims.role,
    permissions: parsedClaims.permissions,
    claimsVersion: parsedClaims.claimsVersion,
  };
}
