/**
 * Phase 2.5.2 — ERP Role, Permission & Custom Claims Security Verification Suite
 *
 * Tests:
 *  - Role registry & unknown role rejection
 *  - Missing, malformed, non-string, revoked, and invalid-version custom claims
 *  - Customer isolation (0 internal ERP permissions, denied admin workspace, cannot carry spoofed permissions)
 *  - Staff, Admin, and Owner explicit least-privilege permission matrices
 *  - Admin vs Owner separation (`roles.manage` and `accounting.manage` restricted to Owner)
 *  - Authorization helper fail-closed behavior (`hasPermission`, `hasAllPermissions`, `hasAnyPermission`,
 *    `evaluateAdminWorkspaceAccess`, `canAccessAdminModule`)
 *  - Trusted backend role assignment fail-closed guard (`TrustedBackendUnavailableError`)
 *
 * Run with: npx tsx src/auth/authorization.test.ts
 */
import assert from 'node:assert/strict';
import {
  ERP_PERMISSIONS,
  ERP_ROLES,
  ROLE_PERMISSIONS,
  TRUSTED_ROLE_BACKEND_STATUS,
  TrustedBackendUnavailableError,
  UNAUTHENTICATED_SUBJECT,
  canAccessAdminModule,
  evaluateAdminWorkspaceAccess,
  getPermissionsForRole,
  getVerifiedRoleDisplayLabel,
  hasAllPermissions,
  hasAnyPermission,
  hasAnyRole,
  hasPermission,
  hasRole,
  isAdmin,
  isAdminOrOwner,
  isErpPermission,
  isErpRole,
  isInternalErpUser,
  isOwner,
  isStaff,
  parseVerifiedCustomClaims,
  trustedRoleAssignmentService,
  type AuthorizedSubject,
  type ErpPermission,
} from './index';

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function subjectFromClaims(rawClaims: Record<string, unknown> | null | undefined): AuthorizedSubject {
  const parsed = parseVerifiedCustomClaims(rawClaims);
  return {
    isAuthenticated: true,
    claimsStatus: parsed.status,
    role: parsed.role,
    permissions: parsed.permissions,
  };
}

await test('Role registry exposes owner, admin, staff, customer and rejects unknown roles', () => {
  assert.deepEqual([...ERP_ROLES], ['owner', 'admin', 'staff', 'customer']);
  assert.equal(isErpRole('owner'), true);
  assert.equal(isErpRole('admin'), true);
  assert.equal(isErpRole('staff'), true);
  assert.equal(isErpRole('customer'), true);

  for (const invalid of ['superadmin', 'root', 'sales', '', 'ADMIN', null, undefined, 42, {}]) {
    assert.equal(isErpRole(invalid), false, `Expected ${String(invalid)} to be rejected`);
  }
});

await test('Permission catalogue contains all 20 required domain permissions and rejects unknown strings', () => {
  assert.equal(ERP_PERMISSIONS.length, 20);
  const expected: ErpPermission[] = [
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
  ];
  assert.deepEqual([...ERP_PERMISSIONS], expected);
  assert.equal(isErpPermission('quotations.approve'), true);
  assert.equal(isErpPermission('admin.*'), false);
  assert.equal(isErpPermission(''), false);
});

await test('Missing claims fail closed with empty permissions and denied workspace access', () => {
  for (const raw of [undefined, null, {}, { email: 'user@example.com' }, { role: null }]) {
    const parsed = parseVerifiedCustomClaims(raw as Record<string, unknown> | null | undefined);
    assert.equal(parsed.status, 'missing');
    assert.equal(parsed.role, null);
    assert.deepEqual(parsed.permissions, []);

    const subject = subjectFromClaims(raw as Record<string, unknown> | null | undefined);
    assert.deepEqual(evaluateAdminWorkspaceAccess(subject), {
      status: 'denied',
      reason: 'missing_claims',
    });
    assert.equal(isInternalErpUser(subject), false);
    assert.equal(hasPermission(subject, 'quotations.read'), false);
  }
});

await test('Invalid, unknown, revoked, or malformed claims strictly fail closed', () => {
  const invalidPayloads: Array<Record<string, unknown>> = [
    { role: 'superadmin' },
    { role: 'ADMIN' },
    { role: 123 },
    { role: '' },
    { role: 'owner', status: 'suspended' },
    { role: 'admin', status: 'inactive' },
    { role: 'admin', status: true },
    { role: 'admin', claimsVersion: 0 },
    { role: 'admin', claimsVersion: '1' },
    { role: 'admin', permissions: 'roles.manage' },
    { role: 'admin', permissions: [123] },
    // Customer cannot hold internal ERP permissions even if attached
    { role: 'customer', permissions: ['quotations.read'] },
  ];

  for (const payload of invalidPayloads) {
    const parsed = parseVerifiedCustomClaims(payload);
    assert.equal(parsed.status, 'invalid', `Expected invalid for ${JSON.stringify(payload)}`);
    assert.equal(parsed.role, null);
    assert.deepEqual(parsed.permissions, []);

    const subject = subjectFromClaims(payload);
    assert.deepEqual(evaluateAdminWorkspaceAccess(subject), {
      status: 'denied',
      reason: 'invalid_claims',
    });
    assert.equal(isOwner(subject), false);
    assert.equal(isAdmin(subject), false);
    assert.equal(isStaff(subject), false);
    assert.equal(hasPermission(subject, 'quotations.read'), false);
  }
});

await test('Customer authorization is strictly isolated from internal ERP workspace and permissions', () => {
  const subject = subjectFromClaims({ role: 'customer', status: 'active' });
  assert.equal(subject.claimsStatus, 'verified');
  assert.equal(hasRole(subject, 'customer'), true);
  assert.equal(isInternalErpUser(subject), false);
  assert.equal(isOwner(subject), false);
  assert.equal(isAdmin(subject), false);
  assert.equal(isStaff(subject), false);
  assert.deepEqual(subject.permissions, []);
  assert.deepEqual(ROLE_PERMISSIONS.customer, []);

  for (const perm of ERP_PERMISSIONS) {
    assert.equal(hasPermission(subject, perm), false, `Customer must not hold ${perm}`);
  }

  assert.deepEqual(evaluateAdminWorkspaceAccess(subject), {
    status: 'denied',
    reason: 'insufficient_role',
  });
  assert.equal(canAccessAdminModule(subject), false);
});

await test('Staff authorization grants explicit operational subset only (no approvals, billing, accounting, admin)', () => {
  const subject = subjectFromClaims({ role: 'staff', status: 'active', claimsVersion: 1 });
  assert.equal(isStaff(subject), true);
  assert.equal(isAdmin(subject), false);
  assert.equal(isAdminOrOwner(subject), false);
  assert.equal(isOwner(subject), false);
  assert.equal(isInternalErpUser(subject), true);

  const allowed: ErpPermission[] = [
    'customers.read',
    'quotations.read',
    'quotations.create',
    'quotations.update',
    'products.read',
    'inventory.read',
    'inventory.adjust',
    'manufacturing.read',
    'manufacturing.manage',
  ];
  const denied: ErpPermission[] = [
    'customers.manage',
    'quotations.approve',
    'products.create',
    'products.update',
    'billing.read',
    'billing.create',
    'accounting.read',
    'accounting.manage',
    'users.manage',
    'roles.manage',
    'settings.manage',
  ];

  for (const perm of allowed) {
    assert.equal(hasPermission(subject, perm), true, `Staff should hold ${perm}`);
  }
  for (const perm of denied) {
    assert.equal(hasPermission(subject, perm), false, `Staff must NOT hold ${perm}`);
  }

  assert.deepEqual(evaluateAdminWorkspaceAccess(subject), {
    status: 'allowed',
    role: 'staff',
  });
  assert.deepEqual(evaluateAdminWorkspaceAccess(subject, ['quotations.read']), {
    status: 'allowed',
    role: 'staff',
  });
  assert.deepEqual(evaluateAdminWorkspaceAccess(subject, ['roles.manage']), {
    status: 'denied',
    reason: 'missing_permission',
  });
  assert.deepEqual(evaluateAdminWorkspaceAccess(subject, ['billing.read']), {
    status: 'denied',
    reason: 'missing_permission',
  });
});

await test('Admin authorization holds explicit management permissions but NOT owner-exclusive governance', () => {
  const subject = subjectFromClaims({ role: 'admin' });
  assert.equal(isAdmin(subject), true);
  assert.equal(isAdminOrOwner(subject), true);
  assert.equal(isOwner(subject), false);
  assert.equal(isStaff(subject), false);

  assert.equal(hasPermission(subject, 'quotations.approve'), true);
  assert.equal(hasPermission(subject, 'users.manage'), true);
  assert.equal(hasPermission(subject, 'settings.manage'), true);
  assert.equal(hasPermission(subject, 'billing.create'), true);
  assert.equal(hasPermission(subject, 'accounting.read'), true);

  // Explicitly withheld from admin (owner-only authority)
  assert.equal(hasPermission(subject, 'roles.manage'), false);
  assert.equal(hasPermission(subject, 'accounting.manage'), false);

  assert.deepEqual(evaluateAdminWorkspaceAccess(subject, ['users.manage']), {
    status: 'allowed',
    role: 'admin',
  });
  assert.deepEqual(evaluateAdminWorkspaceAccess(subject, ['roles.manage']), {
    status: 'denied',
    reason: 'missing_permission',
  });
});

await test('Owner authorization holds highest authority across all 20 ERP permissions', () => {
  const subject = subjectFromClaims({ role: 'owner', status: 'active', claimsVersion: 1 });
  assert.equal(isOwner(subject), true);
  assert.equal(isAdminOrOwner(subject), true);
  assert.equal(isAdmin(subject), false);
  assert.equal(hasAnyRole(subject, ['owner', 'admin']), true);
  assert.equal(hasAllPermissions(subject, ERP_PERMISSIONS), true);

  for (const perm of ERP_PERMISSIONS) {
    assert.equal(hasPermission(subject, perm), true, `Owner should hold ${perm}`);
  }
  assert.deepEqual(evaluateAdminWorkspaceAccess(subject, ['roles.manage']), {
    status: 'allowed',
    role: 'owner',
  });
});

await test('Fine-grained server-signed permission grants merge safely while ignoring unknown permission IDs', () => {
  const subject = subjectFromClaims({
    role: 'staff',
    permissions: ['billing.read', 'future.unknown.perm'],
  });
  assert.equal(subject.claimsStatus, 'verified');
  assert.equal(hasPermission(subject, 'billing.read'), true);
  assert.equal(hasPermission(subject, 'billing.create'), false);
  assert.equal(subject.permissions.includes('future.unknown.perm' as ErpPermission), false);
});

await test('Fail-closed behavior for unauthenticated, loading, error, and empty permission lists', () => {
  assert.deepEqual(evaluateAdminWorkspaceAccess(UNAUTHENTICATED_SUBJECT), {
    status: 'unauthenticated',
  });
  assert.deepEqual(evaluateAdminWorkspaceAccess(null), {
    status: 'unauthenticated',
  });

  const loadingSubject: AuthorizedSubject = {
    isAuthenticated: true,
    claimsStatus: 'loading',
    role: null,
    permissions: [],
  };
  assert.deepEqual(evaluateAdminWorkspaceAccess(loadingSubject), { status: 'loading' });
  assert.equal(canAccessAdminModule(loadingSubject), false);

  const errorSubject: AuthorizedSubject = {
    isAuthenticated: true,
    claimsStatus: 'error',
    role: null,
    permissions: [],
  };
  assert.deepEqual(evaluateAdminWorkspaceAccess(errorSubject), {
    status: 'denied',
    reason: 'claims_error',
  });
  assert.equal(hasPermission(errorSubject, 'quotations.read'), false);

  const ownerSubject = subjectFromClaims({ role: 'owner' });
  assert.equal(hasAllPermissions(ownerSubject, []), false);
  assert.equal(hasAnyPermission(ownerSubject, []), false);
  assert.deepEqual(getPermissionsForRole(null), []);
});

await test('Trusted role assignment service reports undeployed and refuses client-side execution', async () => {
  assert.equal(TRUSTED_ROLE_BACKEND_STATUS.deployed, false);
  assert.equal(trustedRoleAssignmentService.isDeployed, false);

  await assert.rejects(
    () =>
      trustedRoleAssignmentService.assignRole({
        targetUid: 'uid-1',
        role: 'admin',
        reason: 'test',
      }),
    (err: unknown) =>
      err instanceof TrustedBackendUnavailableError && err.code === 'TRUSTED_BACKEND_REQUIRED'
  );

  await assert.rejects(
    () => trustedRoleAssignmentService.revokeRole({ targetUid: 'uid-1', reason: 'test' }),
    TrustedBackendUnavailableError
  );

  await assert.rejects(
    () =>
      trustedRoleAssignmentService.updatePermissions({
        targetUid: 'uid-1',
        permissions: ['quotations.read'],
        reason: 'test',
      }),
    TrustedBackendUnavailableError
  );
});

await test('Verified role display label strictly reflects ID token claims state', () => {
  assert.equal(getVerifiedRoleDisplayLabel('loading', null), 'Verifying...');
  assert.equal(getVerifiedRoleDisplayLabel('verified', 'owner'), 'Owner');
  assert.equal(getVerifiedRoleDisplayLabel('verified', 'admin'), 'Administrator');
  assert.equal(getVerifiedRoleDisplayLabel('verified', 'staff'), 'Staff');
  assert.equal(getVerifiedRoleDisplayLabel('verified', 'customer'), 'Customer');
  assert.equal(getVerifiedRoleDisplayLabel('verified', null), 'Unverified');
  assert.equal(getVerifiedRoleDisplayLabel('missing', null), 'Unverified');
  assert.equal(getVerifiedRoleDisplayLabel('invalid', null), 'Unverified');
  assert.equal(getVerifiedRoleDisplayLabel('error', null), 'Unverified');
  assert.equal(getVerifiedRoleDisplayLabel('unauthenticated', null), 'Unverified');
});

console.log(`\nAll ${passed} Phase 2.5.2 authorization security tests passed.`);
