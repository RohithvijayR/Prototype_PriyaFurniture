/**
 * Centralized ERP Role Architecture (Phase 2.5.2)
 *
 * All role identifiers, hierarchy metadata, and type guards live here so role
 * strings are never scattered across components or routes.
 *
 * Adding a future role requires only extending `ERP_ROLES`, `ROLE_METADATA`,
 * and the explicit permission mapping in `src/auth/permissions.ts`.
 */

export const ERP_ROLES = ['owner', 'admin', 'staff', 'customer'] as const;

export type ErpRole = (typeof ERP_ROLES)[number];

export type InternalErpRole = Exclude<ErpRole, 'customer'>;

export const INTERNAL_ERP_ROLES: readonly InternalErpRole[] = [
  'owner',
  'admin',
  'staff',
] as const;

export interface ErpRoleMetadata {
  role: ErpRole;
  label: string;
  description: string;
  /** Numeric authority rank strictly for comparison; never used to implicitly grant permissions. */
  authorityRank: number;
  /** True only for roles permitted to enter the internal ERP workspace shell. */
  isInternalWorkspaceRole: boolean;
}

export const ROLE_METADATA: Readonly<Record<ErpRole, ErpRoleMetadata>> = {
  owner: {
    role: 'owner',
    label: 'Owner',
    description:
      'Highest organizational authority with full operational, financial, and role governance permissions.',
    authorityRank: 100,
    isInternalWorkspaceRole: true,
  },
  admin: {
    role: 'admin',
    label: 'Administrator',
    description:
      'Internal operations and user administration role with explicit management permissions.',
    authorityRank: 70,
    isInternalWorkspaceRole: true,
  },
  staff: {
    role: 'staff',
    label: 'Staff',
    description:
      'Day-to-day sales desk, inventory, and manufacturing workshop operations role.',
    authorityRank: 40,
    isInternalWorkspaceRole: true,
  },
  customer: {
    role: 'customer',
    label: 'Customer',
    description:
      'Public storefront and self-service quotation portal user; strictly isolated from internal ERP administration.',
    authorityRank: 10,
    isInternalWorkspaceRole: false,
  },
} as const;

const ERP_ROLE_SET: ReadonlySet<string> = new Set<string>(ERP_ROLES);
const INTERNAL_ROLE_SET: ReadonlySet<string> = new Set<string>(INTERNAL_ERP_ROLES);

export function isErpRole(value: unknown): value is ErpRole {
  return typeof value === 'string' && ERP_ROLE_SET.has(value);
}

export function isInternalErpRole(role: unknown): role is InternalErpRole {
  return typeof role === 'string' && INTERNAL_ROLE_SET.has(role);
}

export function getRoleLabel(role: ErpRole | null | undefined): string {
  if (!role || !isErpRole(role)) return 'Unverified';
  return ROLE_METADATA[role].label;
}

/**
 * Formats the authoritative role label strictly from verified Firebase ID token
 * claims state. Never falls back to unverified Firestore `/users/{uid}.role` or
 * defaults missing/invalid claims to `'Customer'`.
 */
export function getVerifiedRoleDisplayLabel(
  claimsStatus: 'unauthenticated' | 'loading' | 'verified' | 'missing' | 'invalid' | 'error',
  role: ErpRole | null | undefined
): string {
  if (claimsStatus === 'loading') return 'Verifying...';
  if (claimsStatus === 'verified') return getRoleLabel(role);
  return 'Unverified';
}
