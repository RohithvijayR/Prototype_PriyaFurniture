import {
  CLAIMS_SCHEMA_VERSION,
  getPermissionsForRole,
  isErpPermission,
  isErpRole,
  isInternalErpRole,
  type ErpPermission,
  type ErpRole,
  type ManagedAccountStatus,
} from './policy';

import { StaffAccessError } from '../utils/errors';

/**
 * Firebase Auth hard limit for serialized custom claims JSON payload (bytes).
 */
export const MAX_CUSTOM_CLAIMS_BYTES = 1000;

/**
 * Standard OIDC / Firebase reserved JWT claim keys that must never be written
 * into `setCustomUserClaims(...)`.
 */
export const FIREBASE_RESERVED_CLAIM_KEYS: ReadonlySet<string> = new Set([
  'acr',
  'amr',
  'at_hash',
  'aud',
  'auth_time',
  'azp',
  'c_hash',
  'cnf',
  'email',
  'email_verified',
  'exp',
  'firebase',
  'iat',
  'identities',
  'iss',
  'jti',
  'name',
  'nbf',
  'nonce',
  'phone_number',
  'picture',
  'sub',
  'user_id',
]);

/**
 * ERP-owned custom claim keys managed exclusively by this backend.
 */
export const ERP_MANAGED_CLAIM_KEYS: ReadonlySet<string> = new Set([
  'role',
  'permissions',
  'status',
  'claimsVersion',
]);

const FORBIDDEN_PROTOTYPE_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

/**
 * Canonical Firebase Custom Claims payload written by Firebase Admin SDK
 * (`admin.auth().setCustomUserClaims`) and verified by frontend `src/auth/claims.ts`.
 */
export interface ErpCustomClaimsPayload {
  role: ErpRole;
  permissions?: readonly ErpPermission[];
  status: 'active' | 'suspended' | 'inactive';
  claimsVersion: number;
}

export interface ParsedActorClaims {
  valid: boolean;
  role: ErpRole | null;
  status: 'active' | 'suspended' | 'inactive' | null;
  permissions: readonly ErpPermission[];
  claimsVersion: number | null;
  reason?: string;
}

/**
 * Builds authoritative custom claims strictly from server-verified role and
 * account status. Never accepts or merges client-supplied permission lists.
 *
 * Security invariants:
 * - Active internal roles (`owner`, `admin`, `staff`) receive their exact
 *   authoritative permissions from `ROLE_PERMISSIONS[role]` and `status: 'active'`.
 * - Suspended accounts are stripped of ALL internal roles and permissions
 *   (`role: 'customer'`, `status: 'suspended'`, no `permissions` field), so both
 *   frontend `parseVerifiedCustomClaims` and backend guards fail closed immediately.
 * - Revoked / customer accounts receive `{ role: 'customer', status: 'active' }`
 *   with zero internal permissions.
 */
export function buildAuthoritativeCustomClaims(
  role: ErpRole,
  status: ManagedAccountStatus,
  claimsVersion: number = CLAIMS_SCHEMA_VERSION
): ErpCustomClaimsPayload {
  if (status === 'suspended') {
    return {
      role: 'customer',
      status: 'suspended',
      claimsVersion,
    };
  }

  if (role === 'customer' || !isInternalErpRole(role)) {
    return {
      role: 'customer',
      status: 'active',
      claimsVersion,
    };
  }

  return {
    role,
    permissions: [...getPermissionsForRole(role)],
    status: 'active',
    claimsVersion,
  };
}

/**
 * Merges authoritative ERP custom claims with any existing unrelated, non-reserved
 * custom claims on the target Firebase Auth user.
 *
 * Firebase Admin `setCustomUserClaims()` replaces the full custom claims object
 * rather than merging. This helper guarantees:
 * 1. Unrelated non-ERP custom claims are preserved intact.
 * 2. Reserved OIDC/Firebase JWT keys and prototype-polluting keys are never copied.
 * 3. All ERP-managed keys (`role`, `permissions`, `status`, `claimsVersion`) are
 *    overwritten exclusively from `erpClaims` — explicitly omitting `permissions`
 *    for `customer` and `suspended` payloads so stale permissions cannot linger.
 * 4. Serialized UTF-8 JSON size is verified against Firebase Auth's 1000-byte limit.
 */
export function mergeAuthoritativeCustomClaims(
  existingClaims: Record<string, unknown> | null | undefined,
  erpClaims: ErpCustomClaimsPayload
): Record<string, unknown> {
  const merged: Record<string, unknown> = {};

  if (existingClaims && typeof existingClaims === 'object' && !Array.isArray(existingClaims)) {
    for (const [key, value] of Object.entries(existingClaims)) {
      if (
        FORBIDDEN_PROTOTYPE_KEYS.has(key) ||
        FIREBASE_RESERVED_CLAIM_KEYS.has(key) ||
        ERP_MANAGED_CLAIM_KEYS.has(key) ||
        value === undefined
      ) {
        continue;
      }
      merged[key] = value;
    }
  }

  merged.role = erpClaims.role;
  merged.status = erpClaims.status;
  merged.claimsVersion = erpClaims.claimsVersion;
  if (erpClaims.permissions !== undefined) {
    merged.permissions = [...erpClaims.permissions];
  }

  const serializedBytes = Buffer.byteLength(JSON.stringify(merged), 'utf8');
  if (serializedBytes > MAX_CUSTOM_CLAIMS_BYTES) {
    throw new StaffAccessError(
      'INTERNAL_ERROR',
      `Merged Firebase custom claims payload (${serializedBytes} bytes) exceeds the ${MAX_CUSTOM_CLAIMS_BYTES}-byte Firebase Auth limit.`
    );
  }

  return merged;
}

/**
 * Strictly parses decoded Firebase ID token claims on the backend.
 * Mirrors frontend `src/auth/claims.ts` fail-closed semantics.
 */
export function parseDecodedTokenClaims(
  rawClaims: Record<string, unknown> | null | undefined
): ParsedActorClaims {
  if (!rawClaims || typeof rawClaims !== 'object') {
    return {
      valid: false,
      role: null,
      status: null,
      permissions: [],
      claimsVersion: null,
      reason: 'Missing custom claims on ID token.',
    };
  }

  const rawRole = rawClaims.role;
  if (!isErpRole(rawRole)) {
    return {
      valid: false,
      role: null,
      status: null,
      permissions: [],
      claimsVersion: null,
      reason: 'Missing or unrecognized role claim on ID token.',
    };
  }

  const rawStatus = rawClaims.status;
  if (rawStatus !== undefined && rawStatus !== 'active') {
    return {
      valid: false,
      role: null,
      status:
        rawStatus === 'suspended' || rawStatus === 'inactive' ? rawStatus : null,
      permissions: [],
      claimsVersion: null,
      reason: 'Account authorization claim is suspended or inactive.',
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
        valid: false,
        role: null,
        status: null,
        permissions: [],
        claimsVersion: null,
        reason: 'Malformed claimsVersion on ID token.',
      };
    }
    claimsVersion = rawClaims.claimsVersion;
  }

  if (rawClaims.permissions !== undefined) {
    if (!Array.isArray(rawClaims.permissions)) {
      return {
        valid: false,
        role: null,
        status: null,
        permissions: [],
        claimsVersion: null,
        reason: 'Malformed permissions claim on ID token.',
      };
    }
    for (const entry of rawClaims.permissions) {
      if (typeof entry !== 'string' || !isErpPermission(entry)) {
        return {
          valid: false,
          role: null,
          status: null,
          permissions: [],
          claimsVersion: null,
          reason: 'Invalid permission entry in ID token claims.',
        };
      }
      if (rawRole === 'customer') {
        return {
          valid: false,
          role: null,
          status: null,
          permissions: [],
          claimsVersion: null,
          reason: 'Customer claim cannot carry internal ERP permissions.',
        };
      }
    }
  }

  // Authoritative permissions are derived strictly from the verified role policy
  // (never trusting arbitrary extra permissions even if present).
  const authoritativePermissions = getPermissionsForRole(rawRole);

  return {
    valid: true,
    role: rawRole,
    status: 'active',
    permissions: authoritativePermissions,
    claimsVersion,
  };
}
