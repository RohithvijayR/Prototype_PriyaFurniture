import { isErpRole, type ErpRole } from './roles';

/**
 * Centralized ERP Permission Catalogue (Phase 2.5.2)
 *
 * Permission identifiers define fine-grained capabilities across planned ERP
 * domains. Declaring these identifiers establishes the authorization contract
 * without enabling unfinished operational modules.
 */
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

const ERP_PERMISSION_SET: ReadonlySet<string> = new Set<string>(ERP_PERMISSIONS);

export function isErpPermission(value: unknown): value is ErpPermission {
  return typeof value === 'string' && ERP_PERMISSION_SET.has(value);
}

/**
 * Explicit, centralized Role-to-Permission mapping.
 *
 * Design rules:
 * - `owner` holds the highest authority across all operational, financial, and
 *   governance permissions (including `roles.manage` and `accounting.manage`).
 * - `admin` holds explicit operational and user/settings management permissions
 *   but does NOT automatically inherit owner-exclusive governance (`roles.manage`)
 *   or full ledger control (`accounting.manage`).
 * - `staff` holds explicit day-to-day operational permissions without approval,
 *   billing, accounting, or administrative privileges.
 * - `customer` holds ZERO internal ERP permissions; customer self-service access
 *   to own profiles and quotations is governed strictly by UID ownership.
 */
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

export function getPermissionsForRole(
  role: ErpRole | null | undefined
): readonly ErpPermission[] {
  if (!role || !isErpRole(role)) {
    return [];
  }
  return ROLE_PERMISSIONS[role];
}
