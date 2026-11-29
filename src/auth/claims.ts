import type { User } from 'firebase/auth';
import {
  getPermissionsForRole,
  isErpPermission,
  type ErpPermission,
} from './permissions';
import { isErpRole, type ErpRole } from './roles';

/**
 * Canonical Firebase Custom Claims shape assigned exclusively by a trusted
 * server via Firebase Admin SDK (`admin.auth().setCustomUserClaims`).
 *
 * The client SDK can ONLY read verified claims from the signed ID token; it
 * cannot create or modify custom claims.
 */
export interface ErpCustomClaimsPayload {
  role: ErpRole;
  /** Optional explicit server-signed permission grants for fine-grained internal roles. */
  permissions?: readonly ErpPermission[];
  /** Optional account status mirrored by trusted backend ('active' required when present). */
  status?: 'active' | 'suspended' | 'inactive';
  /** Optional schema version integer (>= 1) for future claim rotations. */
  claimsVersion?: number;
}

export type ClaimsResolutionStatus =
  | 'unauthenticated'
  | 'loading'
  | 'verified'
  | 'missing'
  | 'invalid'
  | 'error';

export interface ParsedClaimsResult {
  status: Extract<ClaimsResolutionStatus, 'verified' | 'missing' | 'invalid'>;
  role: ErpRole | null;
  permissions: readonly ErpPermission[];
  claimsVersion: number | null;
  reason?: string;
}

/**
 * Strictly parses and validates Firebase Custom Claims from a signed ID token.
 *
 * Fail-closed guarantees:
 * - Missing `role` claim returns `status: 'missing'` with empty permissions.
 * - Unknown or non-string `role` returns `status: 'invalid'` with empty permissions.
 * - Any `status` claim present with a value other than `'active'` (e.g. `'suspended'`,
 *   `'inactive'`, or malformed type) fails closed as `status: 'invalid'`.
 * - Non-array or malformed `permissions` claim fails closed as `status: 'invalid'`.
 * - `'customer'` claims can NEVER hold internal ERP permissions; any attempt to attach
 *   internal permissions to a customer claim fails closed as `status: 'invalid'`.
 * - Raw token strings and unrelated JWT fields are never retained or returned.
 */
export function parseVerifiedCustomClaims(
  rawClaims: Record<string, unknown> | null | undefined
): ParsedClaimsResult {
  if (!rawClaims || typeof rawClaims !== 'object') {
    return {
      status: 'missing',
      role: null,
      permissions: [],
      claimsVersion: null,
      reason: 'No custom claims present on ID token.',
    };
  }

  const rawRole = rawClaims.role;
  if (rawRole === undefined || rawRole === null) {
    return {
      status: 'missing',
      role: null,
      permissions: [],
      claimsVersion: null,
      reason: 'Verified ERP role claim is not assigned to this account.',
    };
  }

  if (!isErpRole(rawRole)) {
    return {
      status: 'invalid',
      role: null,
      permissions: [],
      claimsVersion: null,
      reason: 'ID token contains an unrecognized or malformed role claim.',
    };
  }

  const rawStatus = rawClaims.status;
  if (rawStatus !== undefined && rawStatus !== 'active') {
    return {
      status: 'invalid',
      role: null,
      permissions: [],
      claimsVersion: null,
      reason: 'Account authorization claim is not active.',
    };
  }

  let claimsVersion: number | null = null;
  if (rawClaims.claimsVersion !== undefined) {
    if (
      typeof rawClaims.claimsVersion !== 'number' ||
      !Number.isInteger(rawClaims.claimsVersion) ||
      rawClaims.claimsVersion < 1
    ) {
      return {
        status: 'invalid',
        role: null,
        permissions: [],
        claimsVersion: null,
        reason: 'ID token contains a malformed claims version.',
      };
    }
    claimsVersion = rawClaims.claimsVersion;
  }

  const basePermissions = getPermissionsForRole(rawRole);
  const resolvedSet = new Set<ErpPermission>(basePermissions);

  if (rawClaims.permissions !== undefined) {
    if (!Array.isArray(rawClaims.permissions)) {
      return {
        status: 'invalid',
        role: null,
        permissions: [],
        claimsVersion: null,
        reason: 'ID token contains a malformed permissions claim.',
      };
    }

    for (const entry of rawClaims.permissions) {
      if (typeof entry !== 'string') {
        return {
          status: 'invalid',
          role: null,
          permissions: [],
          claimsVersion: null,
          reason: 'ID token permissions claim contains a non-string entry.',
        };
      }
      if (rawRole === 'customer') {
        return {
          status: 'invalid',
          role: null,
          permissions: [],
          claimsVersion: null,
          reason: 'Customer claims cannot carry internal ERP permissions.',
        };
      }
      // Ignore unknown future permission identifiers safely rather than crashing or escalating.
      if (isErpPermission(entry)) {
        resolvedSet.add(entry);
      }
    }
  }

  return {
    status: 'verified',
    role: rawRole,
    permissions: Array.from(resolvedSet),
    claimsVersion,
  };
}

/**
 * Reads verified Firebase Custom Claims from the authenticated user's signed
 * ID token via `user.getIdTokenResult(forceRefresh)`.
 *
 * Never exposes or logs raw JWT strings (`tokenResult.token`).
 */
export async function fetchVerifiedUserClaims(
  user: User,
  forceRefresh = false
): Promise<ParsedClaimsResult> {
  const tokenResult = await user.getIdTokenResult(forceRefresh);
  return parseVerifiedCustomClaims(tokenResult.claims as Record<string, unknown>);
}
