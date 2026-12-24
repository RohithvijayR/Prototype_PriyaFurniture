/**
 * Phase 2.5.1 / 2.5.2 — ERP Admin Navigation & Verified-Claims Guard Verification Suite
 *
 * Run with: npx tsx src/utils/adminNavigation.test.ts
 */
import assert from 'node:assert/strict';
import {
  ROLE_PERMISSIONS,
  UNAUTHENTICATED_SUBJECT,
  canAccessAdminModule,
  type AuthorizedSubject,
} from '../auth';
import {
  ADMIN_MODULES,
  ADMIN_NAV_GROUPS,
  ADMIN_NAV_ITEMS,
  evaluateAdminWorkspaceAccess,
  formatAdminTodayDate,
  getAdminBreadcrumbs,
  resolveAdminNavItem,
} from './adminNavigation';

let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('Sidebar structure contains all 6 groups and 15 ERP navigation items', () => {
  assert.equal(ADMIN_NAV_GROUPS.length, 6);
  assert.equal(ADMIN_NAV_ITEMS.length, 15);

  const expectedLabels = [
    'Dashboard',
    'Enquiries',
    'Quotations',
    'Orders',
    'Customers',
    'Products',
    'Categories',
    'Inventory',
    'Manufacturing',
    'Reports & Analytics',
    'Billing',
    'Accounting',
    'Staff & Users',
    'Roles & Permissions',
    'Settings',
  ];
  assert.deepEqual(
    ADMIN_NAV_ITEMS.map((item) => item.label),
    expectedLabels
  );
  for (const item of ADMIN_NAV_ITEMS) {
    assert.equal(
      item.isPlaceholder,
      false,
      `ERP module ${item.id} should be active and not a placeholder`
    );
  }
});

test('Route resolver maps exact paths, trailing slashes, and fallback routes accurately', () => {
  assert.equal(resolveAdminNavItem('/admin').id, 'dashboard');
  assert.equal(resolveAdminNavItem('/admin/').id, 'dashboard');
  assert.equal(resolveAdminNavItem('/admin/enquiries').id, 'enquiries');
  assert.equal(resolveAdminNavItem('/admin/orders').id, 'orders');
  assert.equal(resolveAdminNavItem('/admin/inventory').id, 'inventory');
  assert.equal(resolveAdminNavItem('/admin/manufacturing').id, 'manufacturing');
  assert.equal(resolveAdminNavItem('/admin/billing').id, 'billing');
  assert.equal(resolveAdminNavItem('/admin/accounting').id, 'accounting');
  assert.equal(resolveAdminNavItem('/admin/reports').id, 'reports');
  assert.equal(resolveAdminNavItem('/admin/users').id, 'users');
  assert.equal(resolveAdminNavItem('/admin/roles').id, 'roles');
  assert.equal(resolveAdminNavItem('/admin/quotations/').id, 'quotations');
  assert.equal(resolveAdminNavItem('/admin/unknown').id, 'dashboard');
});

test('Breadcrumbs build hierarchical trails for dashboard and module pages', () => {
  const dashCrumbs = getAdminBreadcrumbs(resolveAdminNavItem('/admin'));
  assert.deepEqual(dashCrumbs, [
    { label: 'ERP Admin', to: '/admin' },
    { label: 'Dashboard' },
  ]);

  const rolesCrumbs = getAdminBreadcrumbs(resolveAdminNavItem('/admin/roles'));
  assert.deepEqual(rolesCrumbs, [
    { label: 'ERP Admin', to: '/admin' },
    { label: 'Administration' },
    { label: 'Roles & Permissions' },
  ]);
});

test('Admin workspace and module access rely strictly on verified custom claims', () => {
  assert.deepEqual(evaluateAdminWorkspaceAccess(UNAUTHENTICATED_SUBJECT), {
    status: 'unauthenticated',
  });

  const missingClaimsSubject: AuthorizedSubject = {
    isAuthenticated: true,
    claimsStatus: 'missing',
    role: null,
    permissions: [],
  };
  assert.deepEqual(evaluateAdminWorkspaceAccess(missingClaimsSubject), {
    status: 'denied',
    reason: 'missing_claims',
  });

  const customerSubject: AuthorizedSubject = {
    isAuthenticated: true,
    claimsStatus: 'verified',
    role: 'customer',
    permissions: ROLE_PERMISSIONS.customer,
  };
  assert.deepEqual(evaluateAdminWorkspaceAccess(customerSubject), {
    status: 'denied',
    reason: 'insufficient_role',
  });

  const staffSubject: AuthorizedSubject = {
    isAuthenticated: true,
    claimsStatus: 'verified',
    role: 'staff',
    permissions: ROLE_PERMISSIONS.staff,
  };
  assert.equal(canAccessAdminModule(staffSubject, ADMIN_MODULES.quotations.requiredPermissions), true);
  assert.equal(canAccessAdminModule(staffSubject, ADMIN_MODULES.billing.requiredPermissions), false);
  assert.equal(canAccessAdminModule(staffSubject, ADMIN_MODULES.roles.requiredPermissions), false);

  const adminSubject: AuthorizedSubject = {
    isAuthenticated: true,
    claimsStatus: 'verified',
    role: 'admin',
    permissions: ROLE_PERMISSIONS.admin,
  };
  assert.equal(canAccessAdminModule(adminSubject, ADMIN_MODULES.users.requiredPermissions), true);
  assert.equal(canAccessAdminModule(adminSubject, ADMIN_MODULES.roles.requiredPermissions), false);

  const ownerSubject: AuthorizedSubject = {
    isAuthenticated: true,
    claimsStatus: 'verified',
    role: 'owner',
    permissions: ROLE_PERMISSIONS.owner,
  };
  for (const item of ADMIN_NAV_ITEMS) {
    assert.equal(
      canAccessAdminModule(ownerSubject, item.requiredPermissions),
      true,
      `Owner must be able to access ${item.id}`
    );
  }
});

test('Date formatter returns non-empty formatted date string', () => {
  const formatted = formatAdminTodayDate(new Date('2026-11-28T10:00:00Z'));
  assert.ok(formatted.includes('2026'));
  assert.ok(formatted.includes('November'));
});

console.log(`\nAll ${passed} adminNavigation unit tests passed.`);
