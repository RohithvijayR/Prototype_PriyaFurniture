/**
 * Authoritative Server-Side RBAC Policy (Phase 2.5.3)
 *
 * Synchronized 1-to-1 with `src/auth/roles.ts` and `src/auth/permissions.ts`.
 * Kept self-contained inside `functions/` so Cloud Functions deploys independently
 * without bundling frontend code. Automated drift tests in `functions/tests/staffAccess.test.ts`
 * verify exact parity against `src/auth/`.
 */

export const ERP_ROLES = ['owner', 'admin', 'staff', 'customer'] as const;

export type ErpRole = (typeof ERP_ROLES)[number];

export type InternalErpRole = Exclude<ErpRole, 'customer'>;

export const INTERNAL_ERP_ROLES: readonly InternalErpRole[] = [
  'owner',
  'admin',
  'staff',
] as const;

/**
 * Internal roles assignable via normal staff management callable functions.
 * `owner` is intentionally excluded: owner privileges can NEVER be granted
 * through callable admin/staff workflows (must use the single-use out-of-band bootstrap).
 */
export const ASSIGNABLE_STAFF_ROLES = ['admin', 'staff'] as const;

export type AssignableStaffRole = (typeof ASSIGNABLE_STAFF_ROLES)[number];

export const ACCOUNT_STATUSES = ['active', 'suspended'] as const;

export type ManagedAccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const CLAIMS_SCHEMA_VERSION = 1 as const;

export const ERP_PERMISSIONS_BY_DOMAIN = {
  customers: ['customers.read', 'customers.manage'],
  quotations: [
    'quotations.read',
    'quotations.create',
    'quotations.update',
    'quotations.approve',
  ],
  products: ['products.read', 'products.create', 'products.update'],
  inventory: ['inventory.read', 'inventory.adjust'],
  manufacturing: ['manufacturing.read', 'manufacturing.manage'],
  billing: ['billing.read', 'billing.create'],
  accounting: ['accounting.read', 'accounting.manage'],
  administration: ['users.manage', 'roles.manage', 'settings.manage'],
} as const;

export const ERP_PERMISSIONS = [
  ...ERP_PERMISSIONS_BY_DOMAIN.customers,
  ...ERP_PERMISSIONS_BY_DOMAIN.quotations,
  ...ERP_PERMISSIONS_BY_DOMAIN.products,
  ...ERP_PERMISSIONS_BY_DOMAIN.inventory,
  ...ERP_PERMISSIONS_BY_DOMAIN.manufacturing,
  ...ERP_PERMISSIONS_BY_DOMAIN.billing,
  ...ERP_PERMISSIONS_BY_DOMAIN.accounting,
  ...ERP_PERMISSIONS_BY_DOMAIN.administration,
] as const;

export type ErpPermission = (typeof ERP_PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Readonly<Record<ErpRole, readonly ErpPermission[]>> = {
  owner: [
    'customers.read',
    'customers.manage',
    'quotations.read',
    'quotations.create',
    'quotations.update',
    'quotations.approve',
    'products.read',
    'products.create',
    'products.update',
    'inventory.read',
    'inventory.adjust',
    'manufacturing.read',
    'manufacturing.manage',
    'billing.read',
    'billing.create',
    'accounting.read',
    'accounting.manage',
    'users.manage',
    'roles.manage',
    'settings.manage',
  ],
  admin: [
    'customers.read',
    'customers.manage',
    'quotations.read',
    'quotations.create',
    'quotations.update',
    'quotations.approve',
    'products.read',
    'products.create',
    'products.update',
    'inventory.read',
    'inventory.adjust',
    'manufacturing.read',
    'manufacturing.manage',
    'billing.read',
    'billing.create',
    'accounting.read',
    'users.manage',
    'settings.manage',
  ],
  staff: [
    'customers.read',
    'quotations.read',
    'quotations.create',
    'quotations.update',
    'products.read',
    'inventory.read',
    'inventory.adjust',
    'manufacturing.read',
    'manufacturing.manage',
  ],
  customer: [],
} as const;

const ERP_ROLE_SET: ReadonlySet<string> = new Set<string>(ERP_ROLES);
const INTERNAL_ROLE_SET: ReadonlySet<string> = new Set<string>(INTERNAL_ERP_ROLES);
const ASSIGNABLE_ROLE_SET: ReadonlySet<string> = new Set<string>(ASSIGNABLE_STAFF_ROLES);
const ERP_PERMISSION_SET: ReadonlySet<string> = new Set<string>(ERP_PERMISSIONS);

export function isErpRole(value: unknown): value is ErpRole {
  return typeof value === 'string' && ERP_ROLE_SET.has(value);
}

export function isInternalErpRole(value: unknown): value is InternalErpRole {
  return typeof value === 'string' && INTERNAL_ROLE_SET.has(value);
}

export function isAssignableStaffRole(value: unknown): value is AssignableStaffRole {
  return typeof value === 'string' && ASSIGNABLE_ROLE_SET.has(value);
}

export function isErpPermission(value: unknown): value is ErpPermission {
  return typeof value === 'string' && ERP_PERMISSION_SET.has(value);
}

export function getPermissionsForRole(role: ErpRole | null | undefined): readonly ErpPermission[] {
  if (!role || !isErpRole(role)) {
    return [];
  }
  return ROLE_PERMISSIONS[role];
}

export function roleHasPermission(role: ErpRole, permission: ErpPermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
