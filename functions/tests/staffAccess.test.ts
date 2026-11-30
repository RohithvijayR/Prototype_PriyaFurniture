/**
 * Phase 2.5.3 Comprehensive Automated Backend Authorization, Provisioning,
 * Claims Sync, Owner Bootstrap & Audit Logging Verification Suite.
 *
 * Run with: cd functions && npm test
 */
import assert from 'node:assert/strict';
import {
  ERP_ROLES as FRONTEND_ROLES,
  INTERNAL_ERP_ROLES as FRONTEND_INTERNAL_ROLES,
} from '../../src/auth/roles';
import {
  ERP_PERMISSIONS as FRONTEND_PERMISSIONS,
  ROLE_PERMISSIONS as FRONTEND_ROLE_PERMISSIONS,
} from '../../src/auth/permissions';
import { parseVerifiedCustomClaims as frontendParseClaims } from '../../src/auth/claims';
import { evaluateAdminWorkspaceAccess as frontendEvaluateAdminAccess } from '../../src/auth/authorization';

import {
  ERP_PERMISSIONS as BACKEND_PERMISSIONS,
  ERP_ROLES as BACKEND_ROLES,
  INTERNAL_ERP_ROLES as BACKEND_INTERNAL_ROLES,
  ROLE_PERMISSIONS as BACKEND_ROLE_PERMISSIONS,
  type ErpRole,
  type ManagedAccountStatus,
} from '../src/rbac/policy';
import {
  buildAuthoritativeCustomClaims,
  mergeAuthoritativeCustomClaims,
} from '../src/rbac/claimsSync';
import type {
  AtomicStaffAccessMutation,
  AuthAdminPort,
  AuthUserSnapshot,
  StaffAccessStorePort,
  UserProfileMirrorUpdate,
  UserProfileSnapshot,
} from '../src/services/ports';
import {
  StaffAccessService,
  UnverifiedAuditRateLimiter,
  type SecurityAuditSuppressionEvent,
} from '../src/services/staffAccessService';
import type { CallableAuthContext } from '../src/services/authVerifier';
import { executeInitialOwnerBootstrap } from '../scripts/bootstrapOwner';
import type {
  OwnerBootstrapLockRecord,
  RoleAuditLogRecord,
  StaffAccessRecord,
} from '../src/types/staffAccess';
import { StaffAccessError } from '../src/utils/errors';

class InMemoryBackendHarness {
  readonly authUsers = new Map<string, AuthUserSnapshot>();
  readonly staffAccess = new Map<string, StaffAccessRecord>();
  readonly userProfiles = new Map<string, UserProfileSnapshot>();
  readonly customerQuotes = new Set<string>();
  readonly auditLogs: RoleAuditLogRecord[] = [];
  readonly revokedTokens: string[] = [];
  bootstrapLock: OwnerBootstrapLockRecord | null = null;
  failNextAtomicCommit = false;
  private clockMs = Date.parse('2026-11-28T10:00:00.000Z');

  nextNow = (): Date => {
    this.clockMs += 1000;
    return new Date(this.clockMs);
  };

  seedAuthUser(user: Partial<AuthUserSnapshot> & { uid: string }): void {
    this.authUsers.set(user.uid, {
      uid: user.uid,
      email: user.email ?? `${user.uid}@priyafurniture.test`,
      displayName: user.displayName ?? user.uid,
      disabled: user.disabled ?? false,
      customClaims: user.customClaims ?? null,
      tokensValidAfterTime: user.tokensValidAfterTime ?? null,
    });
  }

  seedUserProfile(profile: UserProfileSnapshot): void {
    this.userProfiles.set(profile.uid, { ...profile });
  }

  makeAuthContext(uid: string, customTokenOverride?: Record<string, unknown>): CallableAuthContext {
    const user = this.authUsers.get(uid);
    const claims = customTokenOverride ?? user?.customClaims ?? {};
    return {
      uid,
      token: {
        uid,
        email: user?.email ?? `${uid}@priyafurniture.test`,
        ...claims,
      },
    };
  }

  createPorts(): { authPort: AuthAdminPort; store: StaffAccessStorePort } {
    const authPort: AuthAdminPort = {
      getUser: async (uid) => {
        const u = this.authUsers.get(uid);
        return u ? { ...u, customClaims: u.customClaims ? { ...u.customClaims } : null } : null;
      },
      setCustomUserClaims: async (uid, claims: Record<string, unknown>) => {
        const u = this.authUsers.get(uid);
        if (!u) throw new Error('auth/user-not-found');
        u.customClaims = { ...claims };
      },
      revokeRefreshTokens: async (uid) => {
        const u = this.authUsers.get(uid);
        if (!u) throw new Error('auth/user-not-found');
        u.tokensValidAfterTime = this.nextNow().toISOString();
        this.revokedTokens.push(uid);
      },
    };

    const store: StaffAccessStorePort = {
      getStaffAccess: async (uid) => {
        const rec = this.staffAccess.get(uid);
        return rec ? { ...rec } : null;
      },
      saveStaffAccess: async (record) => {
        this.staffAccess.set(record.uid, { ...record });
      },
      commitStaffAccessMutation: async (mutation: AtomicStaffAccessMutation) => {
        if (this.failNextAtomicCommit) {
          this.failNextAtomicCommit = false;
          throw new Error('Simulated Firestore transaction failure');
        }
        this.staffAccess.set(mutation.staffRecord.uid, { ...mutation.staffRecord });
        this.auditLogs.push({
          ...mutation.auditRecord,
          metadata: { ...mutation.auditRecord.metadata },
        });
        if (mutation.userProfileMirror) {
          const existing = this.userProfiles.get(mutation.staffRecord.uid);
          if (existing) {
            this.userProfiles.set(mutation.staffRecord.uid, {
              ...existing,
              role: mutation.userProfileMirror.role,
              accountStatus: mutation.userProfileMirror.accountStatus,
              ...(mutation.userProfileMirror.accountType
                ? { accountType: mutation.userProfileMirror.accountType }
                : {}),
            });
          }
        }
      },
      listStaffAccess: async (limit) =>
        Array.from(this.staffAccess.values())
          .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))
          .slice(0, limit),
      getUserProfile: async (uid) => {
        const p = this.userProfiles.get(uid);
        return p ? { ...p } : null;
      },
      hasCustomerQuotationRequests: async (uid) => this.customerQuotes.has(uid),
      syncUserProfileMirror: async (uid, updates: UserProfileMirrorUpdate) => {
        const existing = this.userProfiles.get(uid);
        if (!existing) return;
        this.userProfiles.set(uid, {
          ...existing,
          role: updates.role,
          accountStatus: updates.accountStatus,
          ...(updates.accountType ? { accountType: updates.accountType } : {}),
        });
      },
      writeAuditLog: async (record) => {
        this.auditLogs.push({ ...record, metadata: { ...record.metadata } });
      },
      listAuditLogs: async (limit, targetUid) =>
        this.auditLogs
          .filter((entry) => (!targetUid ? true : entry.targetUid === targetUid))
          .slice()
          .sort((a, b) => b.timestampIso.localeCompare(a.timestampIso))
          .slice(0, limit),
      claimOwnerBootstrapLock: async (
        lockRecord,
        staffRecord,
        auditRecord,
        userProfileMirror
      ) => {
        if (this.bootstrapLock) {
          throw new StaffAccessError(
            'BOOTSTRAP_ALREADY_COMPLETED',
            'Initial owner bootstrap has already been completed and cannot be executed again.'
          );
        }
        this.bootstrapLock = { ...lockRecord };
        this.staffAccess.set(staffRecord.uid, { ...staffRecord });
        this.auditLogs.push({ ...auditRecord, metadata: { ...auditRecord.metadata } });
        if (userProfileMirror) {
          const existing = this.userProfiles.get(staffRecord.uid);
          if (existing) {
            this.userProfiles.set(staffRecord.uid, {
              ...existing,
              role: userProfileMirror.role,
              accountStatus: userProfileMirror.accountStatus,
              ...(userProfileMirror.accountType
                ? { accountType: userProfileMirror.accountType }
                : {}),
            });
          }
        }
      },
      getOwnerBootstrapLock: async () => (this.bootstrapLock ? { ...this.bootstrapLock } : null),
    };

    return { authPort, store };
  }
}

async function expectErrorCode(
  label: string,
  expectedCode: string,
  fn: () => Promise<unknown>
): Promise<void> {
  let threw = false;
  try {
    await fn();
  } catch (err) {
    threw = true;
    assert.ok(
      err instanceof StaffAccessError,
      `[${label}] Expected StaffAccessError, got: ${String(err)}`
    );
    assert.equal(
      err.code,
      expectedCode,
      `[${label}] Expected code "${expectedCode}", got "${err.code}" (${err.message})`
    );
  }
  assert.ok(threw, `[${label}] Expected operation to fail with ${expectedCode}, but it succeeded!`);
}

async function runTests(): Promise<void> {
  let passed = 0;
  const run = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  };

  console.log('=== 1. Cross-Project RBAC Parity & Frontend Claims Compatibility ===');

  await run('Backend RBAC policy matches frontend src/auth/roles.ts & permissions.ts 1-to-1', () => {
    assert.deepEqual([...BACKEND_ROLES], [...FRONTEND_ROLES]);
    assert.deepEqual([...BACKEND_INTERNAL_ROLES], [...FRONTEND_INTERNAL_ROLES]);
    assert.deepEqual([...BACKEND_PERMISSIONS], [...FRONTEND_PERMISSIONS]);
    for (const role of FRONTEND_ROLES) {
      assert.deepEqual(
        [...BACKEND_ROLE_PERMISSIONS[role as ErpRole]],
        [...FRONTEND_ROLE_PERMISSIONS[role]]
      );
    }
  });

  await run('Backend-generated claims parse cleanly in frontend parseVerifiedCustomClaims & workspace guard', () => {
    const ownerClaims = buildAuthoritativeCustomClaims('owner', 'active');
    const parsedOwner = frontendParseClaims(ownerClaims as unknown as Record<string, unknown>);
    assert.equal(parsedOwner.status, 'verified');
    assert.equal(parsedOwner.role, 'owner');
    assert.equal(parsedOwner.permissions.length, 20);
    assert.equal(
      frontendEvaluateAdminAccess(
        {
          isAuthenticated: true,
          claimsStatus: parsedOwner.status,
          role: parsedOwner.role,
          permissions: parsedOwner.permissions,
        },
        ['roles.manage']
      ).status,
      'allowed'
    );

    const suspendedClaims = buildAuthoritativeCustomClaims('staff', 'suspended');
    const parsedSuspended = frontendParseClaims(
      suspendedClaims as unknown as Record<string, unknown>
    );
    assert.equal(parsedSuspended.status, 'invalid');
    assert.equal(parsedSuspended.role, null);
    assert.deepEqual(parsedSuspended.permissions, []);
    assert.equal(
      frontendEvaluateAdminAccess({
        isAuthenticated: true,
        claimsStatus: parsedSuspended.status,
        role: parsedSuspended.role,
        permissions: parsedSuspended.permissions,
      }).status,
      'denied'
    );

    const revokedClaims = buildAuthoritativeCustomClaims('customer', 'active');
    const parsedRevoked = frontendParseClaims(revokedClaims as unknown as Record<string, unknown>);
    assert.equal(parsedRevoked.status, 'verified');
    assert.equal(parsedRevoked.role, 'customer');
    assert.deepEqual(parsedRevoked.permissions, []);
    const customerDecision = frontendEvaluateAdminAccess({
      isAuthenticated: true,
      claimsStatus: parsedRevoked.status,
      role: parsedRevoked.role,
      permissions: parsedRevoked.permissions,
    });
    assert.deepEqual(customerDecision, { status: 'denied', reason: 'insufficient_role' });
  });

  console.log('\n=== 2. Owner Bootstrap Tests ===');

  const harness = new InMemoryBackendHarness();
  const { authPort, store } = harness.createPorts();
  const service = new StaffAccessService({ authPort, store, now: harness.nextNow });

  harness.seedAuthUser({ uid: 'uid_owner_01', email: 'owner@priyafurniture.in', displayName: 'Priya Owner' });
  harness.seedUserProfile({ uid: 'uid_owner_01', role: 'customer', accountType: 'individual', accountStatus: 'active' });
  harness.seedAuthUser({ uid: 'uid_admin_01', email: 'admin@priyafurniture.in', displayName: 'Operations Admin' });
  harness.seedAuthUser({ uid: 'uid_staff_01', email: 'staff@priyafurniture.in', displayName: 'Sales Coordinator' });
  harness.seedAuthUser({ uid: 'uid_customer_01', email: 'salon@example.com', displayName: 'Salon Buyer' });
  harness.seedUserProfile({ uid: 'uid_customer_01', role: 'customer', accountType: 'business', accountStatus: 'active' });
  harness.customerQuotes.add('uid_customer_01');
  harness.seedAuthUser({ uid: 'uid_disabled_01', email: 'disabled@priyafurniture.in', disabled: true });

  await run('Owner bootstrap requires explicit confirmation flag', async () => {
    await expectErrorCode('bootstrap without confirmation', 'INVALID_ARGUMENT', () =>
      executeInitialOwnerBootstrap(
        { targetUid: 'uid_owner_01', reason: 'Initial bootstrap', confirmed: false },
        { authPort, store, now: harness.nextNow }
      )
    );
  });

  await run('Owner bootstrap succeeds once, sets owner claims, mirrors profile, and locks replay', async () => {
    const result = await executeInitialOwnerBootstrap(
      { targetUid: 'uid_owner_01', reason: 'Initial owner setup', confirmed: true },
      { authPort, store, now: harness.nextNow }
    );
    assert.equal(result.ownerUid, 'uid_owner_01');
    assert.equal(harness.authUsers.get('uid_owner_01')?.customClaims?.role, 'owner');
    assert.equal(harness.staffAccess.get('uid_owner_01')?.role, 'owner');
    assert.equal(harness.userProfiles.get('uid_owner_01')?.role, 'owner');
    assert.ok(harness.bootstrapLock);

    // Second bootstrap attempt MUST fail closed
    await expectErrorCode('bootstrap replay rejected', 'BOOTSTRAP_ALREADY_COMPLETED', () =>
      executeInitialOwnerBootstrap(
        { targetUid: 'uid_admin_01', reason: 'Second bootstrap attempt', confirmed: true },
        { authPort, store, now: harness.nextNow }
      )
    );
  });

  console.log('\n=== 3. Provisioning & Role Assignment Tests ===');

  await run('Owner can provision staff and admin accounts', async () => {
    const staffRes = await service.provisionStaffAccess(harness.makeAuthContext('uid_owner_01'), {
      targetUid: 'uid_staff_01',
      role: 'staff',
      reason: 'Provision sales desk staff account',
    });
    assert.equal(staffRes.role, 'staff');
    assert.equal(staffRes.accountStatus, 'active');
    assert.equal(harness.authUsers.get('uid_staff_01')?.customClaims?.role, 'staff');

    const adminRes = await service.provisionStaffAccess(harness.makeAuthContext('uid_owner_01'), {
      targetUid: 'uid_admin_01',
      role: 'admin',
      reason: 'Provision operations administrator',
    });
    assert.equal(adminRes.role, 'admin');
    assert.equal(harness.authUsers.get('uid_admin_01')?.customClaims?.role, 'admin');
  });

  await run('Customer account cannot be provisioned as staff without explicit approved conversion workflow', async () => {
    await expectErrorCode(
      'customer conversion without approval rejected',
      'CUSTOMER_CONVERSION_APPROVAL_REQUIRED',
      () =>
        service.provisionStaffAccess(harness.makeAuthContext('uid_owner_01'), {
          targetUid: 'uid_customer_01',
          role: 'staff',
          reason: 'Attempting unapproved conversion',
        })
    );
    assert.equal(harness.staffAccess.get('uid_customer_01'), undefined);
  });

  await run('Customer account CAN be converted only with explicit owner approval reference', async () => {
    const res = await service.provisionStaffAccess(harness.makeAuthContext('uid_owner_01'), {
      targetUid: 'uid_customer_01',
      role: 'staff',
      reason: 'Approved transfer from partner account to internal sales desk',
      customerConversionApproval: {
        approved: true,
        approvalReference: 'HR-CONV-2026-004',
        acknowledgement: 'CONVERT_CUSTOMER_TO_INTERNAL_STAFF',
      },
    });
    assert.equal(res.role, 'staff');
    assert.equal(harness.staffAccess.get('uid_customer_01')?.convertedFromCustomer, true);
    assert.equal(
      harness.staffAccess.get('uid_customer_01')?.conversionApprovalReference,
      'HR-CONV-2026-004'
    );
  });

  await run('Owner can change staff role (staff -> admin -> staff) and tokens are revoked on role change', async () => {
    const revokeCountBefore = harness.revokedTokens.length;
    const promoted = await service.assignStaffRole(harness.makeAuthContext('uid_owner_01'), {
      targetUid: 'uid_staff_01',
      role: 'admin',
      reason: 'Temporary promotion to operations admin',
    });
    assert.equal(promoted.role, 'admin');
    assert.equal(promoted.tokensRevoked, true);
    assert.equal(harness.revokedTokens.length, revokeCountBefore + 1);

    const demoted = await service.assignStaffRole(harness.makeAuthContext('uid_owner_01'), {
      targetUid: 'uid_staff_01',
      role: 'staff',
      reason: 'Return to standard staff role',
    });
    assert.equal(demoted.role, 'staff');
    assert.equal(demoted.tokensRevoked, true);
    assert.equal(harness.authUsers.get('uid_staff_01')?.customClaims?.role, 'staff');
  });

  await run('Owner can suspend and reactivate accounts; suspension strips claims and revokes tokens', async () => {
    const suspended = await service.setStaffAccountStatus(
      harness.makeAuthContext('uid_owner_01'),
      {
        targetUid: 'uid_staff_01',
        accountStatus: 'suspended',
        reason: 'Temporary leave suspension',
      }
    );
    assert.equal(suspended.accountStatus, 'suspended');
    assert.equal(suspended.role, 'customer');
    assert.equal(suspended.tokensRevoked, true);
    assert.deepEqual(suspended.effectivePermissions, []);
    assert.equal(harness.authUsers.get('uid_staff_01')?.customClaims?.status, 'suspended');
    assert.equal(harness.authUsers.get('uid_staff_01')?.customClaims?.role, 'customer');

    // Also confirm /users/{uid} mirror updates on a converted user with an existing profile
    const suspendedConverted = await service.setStaffAccountStatus(
      harness.makeAuthContext('uid_owner_01'),
      {
        targetUid: 'uid_customer_01',
        accountStatus: 'suspended',
        reason: 'Verify /users/{uid} accountStatus mirror sync on suspension',
      }
    );
    assert.equal(suspendedConverted.accountStatus, 'suspended');
    assert.equal(harness.userProfiles.get('uid_customer_01')?.accountStatus, 'suspended');
    await service.setStaffAccountStatus(harness.makeAuthContext('uid_owner_01'), {
      targetUid: 'uid_customer_01',
      accountStatus: 'active',
      reason: 'Restore converted staff before revocation test',
    });
    assert.equal(harness.userProfiles.get('uid_customer_01')?.accountStatus, 'active');

    // Suspended user with a STALE cached staff JWT is immediately rejected by backend
    await expectErrorCode('suspended actor with stale JWT rejected', 'ACTOR_INACTIVE', () =>
      service.listStaffAccess(
        harness.makeAuthContext('uid_staff_01', {
          role: 'staff',
          status: 'active',
          claimsVersion: 1,
        }),
        {}
      )
    );

    // Reactivate restores previous staff role (never elevates)
    const reactivated = await service.setStaffAccountStatus(
      harness.makeAuthContext('uid_owner_01'),
      {
        targetUid: 'uid_staff_01',
        accountStatus: 'active',
        reason: 'Returned from leave',
      }
    );
    assert.equal(reactivated.accountStatus, 'active');
    assert.equal(reactivated.role, 'staff');
    assert.equal(harness.authUsers.get('uid_staff_01')?.customClaims?.role, 'staff');
    assert.equal(harness.authUsers.get('uid_staff_01')?.customClaims?.status, 'active');
  });

  await run('Owner can revoke internal access completely', async () => {
    const revoked = await service.revokeStaffAccess(harness.makeAuthContext('uid_owner_01'), {
      targetUid: 'uid_customer_01',
      reason: 'Contract ended',
    });
    assert.equal(revoked.role, 'customer');
    assert.equal(revoked.tokensRevoked, true);
    assert.deepEqual(revoked.effectivePermissions, []);
    assert.equal(harness.authUsers.get('uid_customer_01')?.customClaims?.role, 'customer');
    assert.equal(harness.staffAccess.get('uid_customer_01')?.assignedInternalRole, null);
  });

  console.log('\n=== 4. Authorization Boundary & Escalation Prevention Tests ===');

  await run('Admin CANNOT assign owner, provision staff, change roles, revoke roles, or read audit logs', async () => {
    const adminCtx = harness.makeAuthContext('uid_admin_01');

    await expectErrorCode('admin assign owner blocked', 'OWNER_ROLE_ASSIGNMENT_FORBIDDEN', () =>
      service.assignStaffRole(adminCtx, {
        targetUid: 'uid_staff_01',
        role: 'owner',
        reason: 'Escalation attempt',
      })
    );

    await expectErrorCode('admin provision staff blocked', 'PERMISSION_DENIED', () =>
      service.provisionStaffAccess(adminCtx, {
        targetUid: 'uid_customer_01',
        role: 'staff',
        reason: 'Unauthorized provisioning',
      })
    );

    await expectErrorCode('admin change role blocked', 'PERMISSION_DENIED', () =>
      service.assignStaffRole(adminCtx, {
        targetUid: 'uid_staff_01',
        role: 'admin',
        reason: 'Unauthorized promotion',
      })
    );

    await expectErrorCode('admin revoke access blocked', 'PERMISSION_DENIED', () =>
      service.revokeStaffAccess(adminCtx, {
        targetUid: 'uid_staff_01',
        reason: 'Unauthorized revocation',
      })
    );

    await expectErrorCode('admin cannot suspend owner', 'OWNER_ROLE_ASSIGNMENT_FORBIDDEN', () =>
      service.setStaffAccountStatus(adminCtx, {
        targetUid: 'uid_owner_01',
        accountStatus: 'suspended',
        reason: 'Attempt to suspend owner',
      })
    );

    await expectErrorCode('admin cannot read owner audit logs', 'PERMISSION_DENIED', () =>
      service.listRoleAuditLogs(adminCtx, { limit: 10 })
    );

    // Admin CAN view staff list and suspend/reactivate staff (within users.manage scope)
    const dir = await service.listStaffAccess(adminCtx, { limit: 20 });
    assert.ok(dir.total >= 3);
    const adminSuspendedStaff = await service.setStaffAccountStatus(adminCtx, {
      targetUid: 'uid_staff_01',
      accountStatus: 'suspended',
      reason: 'Operational suspension by admin',
    });
    assert.equal(adminSuspendedStaff.accountStatus, 'suspended');
    await service.setStaffAccountStatus(adminCtx, {
      targetUid: 'uid_staff_01',
      accountStatus: 'active',
      reason: 'Operational reactivation by admin',
    });
  });

  await run('Owner CANNOT grant owner role via callables or modify/suspend/revoke self', async () => {
    const ownerCtx = harness.makeAuthContext('uid_owner_01');
    await expectErrorCode('owner cannot assign owner via callable', 'OWNER_ROLE_ASSIGNMENT_FORBIDDEN', () =>
      service.assignStaffRole(ownerCtx, {
        targetUid: 'uid_admin_01',
        role: 'owner',
        reason: 'Attempted owner grant via callable',
      })
    );
    await expectErrorCode('owner cannot self-suspend', 'SELF_MODIFICATION_FORBIDDEN', () =>
      service.setStaffAccountStatus(ownerCtx, {
        targetUid: 'uid_owner_01',
        accountStatus: 'suspended',
        reason: 'Self lockout attempt',
      })
    );
    await expectErrorCode('owner cannot self-revoke', 'SELF_MODIFICATION_FORBIDDEN', () =>
      service.revokeStaffAccess(ownerCtx, {
        targetUid: 'uid_owner_01',
        reason: 'Self revoke attempt',
      })
    );
  });

  await run('Staff, Customer, Unauthenticated, Unknown Role & Invalid Claims are all rejected', async () => {
    const staffCtx = harness.makeAuthContext('uid_staff_01');
    const customerCtx = harness.makeAuthContext('uid_customer_01');

    await expectErrorCode('staff cannot list staff', 'PERMISSION_DENIED', () =>
      service.listStaffAccess(staffCtx, {})
    );
    await expectErrorCode('staff cannot self-escalate', 'SELF_MODIFICATION_FORBIDDEN', () =>
      service.assignStaffRole(staffCtx, {
        targetUid: 'uid_staff_01',
        role: 'admin',
        reason: 'Self-elevation attempt',
      })
    );
    await expectErrorCode('customer cannot access staff management', 'PERMISSION_DENIED', () =>
      service.listStaffAccess(customerCtx, {})
    );
    await expectErrorCode('unauthenticated caller rejected', 'UNAUTHENTICATED', () =>
      service.listStaffAccess(null, {})
    );
    await expectErrorCode('forged unknown role claim rejected', 'INVALID_CLAIMS', () =>
      service.listStaffAccess(
        { uid: 'uid_owner_01', token: { role: 'superadmin', status: 'active' } },
        {}
      )
    );
    await expectErrorCode('customer token carrying internal permissions rejected', 'INVALID_CLAIMS', () =>
      service.listStaffAccess(
        {
          uid: 'uid_customer_01',
          token: { role: 'customer', permissions: ['roles.manage'], status: 'active' },
        },
        {}
      )
    );
  });

  console.log('\n=== 5. Validation, Malformed Payload & Edge Case Tests ===');

  await run('Rejects client-supplied permissions, unknown roles, invalid UIDs, nonexistent & disabled users', async () => {
    const ownerCtx = harness.makeAuthContext('uid_owner_01');

    await expectErrorCode('client-supplied permissions rejected', 'CLIENT_PERMISSIONS_FORBIDDEN', () =>
      service.provisionStaffAccess(ownerCtx, {
        targetUid: 'uid_customer_01',
        role: 'staff',
        reason: 'Injected permissions test',
        permissions: ['roles.manage', 'accounting.manage'],
      })
    );
    await expectErrorCode('unknown role rejected', 'INVALID_ARGUMENT', () =>
      service.provisionStaffAccess(ownerCtx, {
        targetUid: 'uid_customer_01',
        role: 'superadmin',
        reason: 'Invalid role name',
      })
    );
    await expectErrorCode('invalid UID rejected', 'INVALID_ARGUMENT', () =>
      service.provisionStaffAccess(ownerCtx, {
        targetUid: '../evil/path',
        role: 'staff',
        reason: 'Path injection attempt',
      })
    );
    await expectErrorCode('nonexistent user rejected', 'TARGET_NOT_FOUND', () =>
      service.provisionStaffAccess(ownerCtx, {
        targetUid: 'uid_does_not_exist_999',
        role: 'staff',
        reason: 'Nonexistent UID',
      })
    );
    await expectErrorCode('disabled user rejected', 'TARGET_DISABLED', () =>
      service.provisionStaffAccess(ownerCtx, {
        targetUid: 'uid_disabled_01',
        role: 'staff',
        reason: 'Disabled Auth user',
      })
    );
    await expectErrorCode('malformed payload rejected', 'INVALID_ARGUMENT', () =>
      service.provisionStaffAccess(ownerCtx, 'not-an-object')
    );
  });

  console.log('\n=== 6. Audit Logging & Credential Scrubbing Tests ===');

  await run('Audit logs record both succeeded and denied/failed operations without sensitive credentials', async () => {
    const logs = await service.listRoleAuditLogs(harness.makeAuthContext('uid_owner_01'), {
      limit: 100,
    });
    assert.ok(logs.total >= 15, `Expected at least 15 audit log entries, got ${logs.total}`);

    const succeededOps = logs.items.filter((l) => l.outcome === 'succeeded');
    const deniedOps = logs.items.filter((l) => l.outcome === 'denied');
    const failedOps = logs.items.filter((l) => l.outcome === 'failed');

    assert.ok(succeededOps.length >= 8, 'Expected succeeded audit entries');
    assert.ok(deniedOps.length >= 6, 'Expected denied audit entries');
    assert.ok(failedOps.length >= 4, 'Expected failed validation/precondition audit entries');

    const serialized = JSON.stringify(logs.items).toLowerCase();
    assert.equal(serialized.includes('password'), false);
    assert.equal(serialized.includes('refreshtoken'), false);
    assert.equal(serialized.includes('privatekey'), false);

    // Every audit entry has timestamp, operation, outcome, and auditId
    for (const entry of logs.items) {
      assert.match(entry.auditId, /^aud_[0-9]{14}_[a-f0-9]{10}$/);
      assert.ok(entry.timestampIso.endsWith('Z'));
      assert.ok(
        entry.previousAccountStatus === null ||
          (['active', 'suspended'] as ManagedAccountStatus[]).includes(
            entry.previousAccountStatus
          )
      );
    }
  });

  console.log('\n=== 7. Phase 2.5.3.1 Hardening Tests (Claims Merging, Anti-Enumeration, Atomicity) ===');

  await run('mergeAuthoritativeCustomClaims preserves unrelated claims, strips reserved/permissions keys, and enforces 1000-byte limit', () => {
    const existing = {
      tenant: 'chennai-showroom',
      betaFeature: true,
      iss: 'https://evil.example',
      sub: 'spoofed-sub',
      firebase: { sign_in_provider: 'password' },
      role: 'owner',
      permissions: ['roles.manage', 'accounting.manage'],
    };

    const suspendedMerged = mergeAuthoritativeCustomClaims(
      existing,
      buildAuthoritativeCustomClaims('customer', 'suspended')
    );
    assert.equal(suspendedMerged.tenant, 'chennai-showroom');
    assert.equal(suspendedMerged.betaFeature, true);
    assert.equal(suspendedMerged.role, 'customer');
    assert.equal(suspendedMerged.status, 'suspended');
    assert.equal('permissions' in suspendedMerged, false);
    assert.equal('iss' in suspendedMerged, false);
    assert.equal('sub' in suspendedMerged, false);
    assert.equal('firebase' in suspendedMerged, false);

    // Enforce 1000-byte Firebase Auth limit
    assert.throws(
      () =>
        mergeAuthoritativeCustomClaims(
          { hugeUnrelatedPayload: 'x'.repeat(1050) },
          buildAuthoritativeCustomClaims('owner', 'active')
        ),
      (err: unknown) => err instanceof StaffAccessError && err.code === 'INTERNAL_ERROR'
    );
  });

  await run('Pre-lookup authorization guards prevent target UID enumeration by admin and staff', async () => {
    const adminCtx = harness.makeAuthContext('uid_admin_01');
    const staffCtx = harness.makeAuthContext('uid_staff_01');

    // Nonexistent UID must return PERMISSION_DENIED (NOT TARGET_NOT_FOUND)
    await expectErrorCode('admin assignStaffRole on nonexistent UID denied before lookup', 'PERMISSION_DENIED', () =>
      service.assignStaffRole(adminCtx, {
        targetUid: 'uid_nonexistent_probe_001',
        role: 'staff',
        reason: 'Probing UID existence via assignStaffRole',
      })
    );
    await expectErrorCode('admin revokeStaffAccess on nonexistent UID denied before lookup', 'PERMISSION_DENIED', () =>
      service.revokeStaffAccess(adminCtx, {
        targetUid: 'uid_nonexistent_probe_002',
        reason: 'Probing UID existence via revokeStaffAccess',
      })
    );
    await expectErrorCode('staff setStaffAccountStatus on nonexistent UID denied before lookup', 'PERMISSION_DENIED', () =>
      service.setStaffAccountStatus(staffCtx, {
        targetUid: 'uid_nonexistent_probe_003',
        accountStatus: 'suspended',
        reason: 'Probing UID existence via setStaffAccountStatus',
      })
    );
    await expectErrorCode('staff assignStaffRole on nonexistent UID denied before lookup', 'PERMISSION_DENIED', () =>
      service.assignStaffRole(staffCtx, {
        targetUid: 'uid_nonexistent_probe_004',
        role: 'admin',
        reason: 'Probing UID existence via assignStaffRole',
      })
    );
  });

  await run('Atomic Firestore commit failure rolls back Auth claims on grant and fails closed on revocation', async () => {
    const ownerCtx = harness.makeAuthContext('uid_owner_01');
    harness.seedAuthUser({
      uid: 'uid_rollback_01',
      email: 'rollback@priyafurniture.in',
      customClaims: { unrelatedTag: 'keep-me' },
    });

    // Simulate Firestore transaction failure during grant -> Auth claims must roll back!
    harness.failNextAtomicCommit = true;
    await assert.rejects(
      () =>
        service.provisionStaffAccess(ownerCtx, {
          targetUid: 'uid_rollback_01',
          role: 'staff',
          reason: 'Test rollback on store commit failure',
        }),
      /Simulated Firestore transaction failure/
    );
    assert.equal(harness.staffAccess.get('uid_rollback_01'), undefined);
    assert.deepEqual(harness.authUsers.get('uid_rollback_01')?.customClaims, {
      unrelatedTag: 'keep-me',
    });
    const lastFailure = harness.auditLogs[harness.auditLogs.length - 1];
    assert.equal(lastFailure.outcome, 'failed');
    assert.equal(lastFailure.metadata.atomicStoreCommitFailed, true);
    assert.equal(lastFailure.metadata.authClaimsRolledBack, true);

    // Provision normally -> verify unrelated claim is preserved alongside ERP claims
    await service.provisionStaffAccess(ownerCtx, {
      targetUid: 'uid_rollback_01',
      role: 'staff',
      reason: 'Provision after transient failure',
    });
    assert.equal(harness.authUsers.get('uid_rollback_01')?.customClaims?.unrelatedTag, 'keep-me');
    assert.equal(harness.authUsers.get('uid_rollback_01')?.customClaims?.role, 'staff');

    // Simulate Firestore transaction failure during revocation -> Auth stays stripped (fail closed)!
    harness.failNextAtomicCommit = true;
    await assert.rejects(
      () =>
        service.revokeStaffAccess(ownerCtx, {
          targetUid: 'uid_rollback_01',
          reason: 'Test fail-closed revocation on store commit failure',
        }),
      /Simulated Firestore transaction failure/
    );
    assert.equal(harness.authUsers.get('uid_rollback_01')?.customClaims?.role, 'customer');
    assert.equal(harness.authUsers.get('uid_rollback_01')?.customClaims?.permissions, undefined);
    assert.equal(harness.authUsers.get('uid_rollback_01')?.customClaims?.unrelatedTag, 'keep-me');
    const lastRevokeFailure = harness.auditLogs[harness.auditLogs.length - 1];
    assert.equal(lastRevokeFailure.metadata.authClaimsStrippedFailClosed, true);
  });

  await run('Owner bootstrap logs failed attempts for nonexistent and disabled target accounts', async () => {
    const freshHarness = new InMemoryBackendHarness();
    freshHarness.seedAuthUser({ uid: 'uid_disabled_boot', disabled: true });
    const ports = freshHarness.createPorts();

    await expectErrorCode('bootstrap nonexistent UID fails and logs', 'TARGET_NOT_FOUND', () =>
      executeInitialOwnerBootstrap(
        { targetUid: 'uid_missing_boot', reason: 'Missing target test', confirmed: true },
        { authPort: ports.authPort, store: ports.store, now: freshHarness.nextNow }
      )
    );
    await expectErrorCode('bootstrap disabled UID fails and logs', 'TARGET_DISABLED', () =>
      executeInitialOwnerBootstrap(
        { targetUid: 'uid_disabled_boot', reason: 'Disabled target test', confirmed: true },
        { authPort: ports.authPort, store: ports.store, now: freshHarness.nextNow }
      )
    );

    assert.equal(freshHarness.auditLogs.length, 2);
    assert.equal(freshHarness.auditLogs[0].errorCode, 'TARGET_NOT_FOUND');
    assert.equal(freshHarness.auditLogs[1].errorCode, 'TARGET_DISABLED');
  });

  console.log('\n=== 8. SEC-01 Audit Log Flooding Prevention & Observability Tests ===');

  await run('SEC-01: Unauthenticated calls across all 6 operations write zero persistent audit logs and emit structured warnings', async () => {
    const secHarness = new InMemoryBackendHarness();
    const secPorts = secHarness.createPorts();
    const suppressedEvents: SecurityAuditSuppressionEvent[] = [];
    const secService = new StaffAccessService({
      authPort: secPorts.authPort,
      store: secPorts.store,
      now: secHarness.nextNow,
      securityLogger: (event) => suppressedEvents.push(event),
    });

    const hostileReason = `UNAUTH_FLOOD_${'X'.repeat(480)}`;
    const hostileTargetUid = 'uid_victim_probe_12345';

    // Exercise all 6 callables and repeated burst attempts without auth
    for (let i = 0; i < 4; i++) {
      await expectErrorCode('unauth provisionStaffAccess', 'UNAUTHENTICATED', () =>
        secService.provisionStaffAccess(null, {
          targetUid: hostileTargetUid,
          role: 'admin',
          reason: hostileReason,
        })
      );
      await expectErrorCode('unauth assignStaffRole', 'UNAUTHENTICATED', () =>
        secService.assignStaffRole(undefined, {
          targetUid: hostileTargetUid,
          role: 'admin',
          reason: hostileReason,
        })
      );
      await expectErrorCode('unauth revokeStaffAccess', 'UNAUTHENTICATED', () =>
        secService.revokeStaffAccess({ uid: '', token: {} }, {
          targetUid: hostileTargetUid,
          reason: hostileReason,
        })
      );
      await expectErrorCode('unauth setStaffAccountStatus', 'UNAUTHENTICATED', () =>
        secService.setStaffAccountStatus(null, {
          targetUid: hostileTargetUid,
          accountStatus: 'suspended',
          reason: hostileReason,
        })
      );
      await expectErrorCode('unauth listStaffAccess', 'UNAUTHENTICATED', () =>
        secService.listStaffAccess(null, {})
      );
      await expectErrorCode('unauth listRoleAuditLogs', 'UNAUTHENTICATED', () =>
        secService.listRoleAuditLogs(null, { targetUid: hostileTargetUid })
      );
    }

    assert.equal(
      secHarness.auditLogs.length,
      0,
      `Unauthenticated calls must produce 0 persistent audit logs, got ${secHarness.auditLogs.length}`
    );
    assert.equal(suppressedEvents.length, 24, 'Expected 24 structured suppression warnings');
    for (const evt of suppressedEvents) {
      assert.equal(evt.event, 'staff_access_failure_audit_suppressed');
      assert.equal(evt.suppressionReason, 'unauthenticated_caller');
      assert.equal(evt.errorCode, 'UNAUTHENTICATED');
      assert.equal(evt.outcome, 'denied');
      assert.equal(evt.actorUid, null);
      assert.equal(evt.actorRoleHint, null);
      assert.equal(JSON.stringify(evt).includes(hostileReason), false);
      assert.equal(JSON.stringify(evt).includes(hostileTargetUid), false);
    }
  });

  await run('SEC-01: Unverified authenticated callers are rate-limited, payload-sanitized, and overflow to structured logs', async () => {
    const secHarness = new InMemoryBackendHarness();
    secHarness.seedAuthUser({
      uid: 'uid_self_reg_customer_1',
      email: 'flood1@example.com',
      customClaims: { role: 'customer', status: 'active' },
    });
    secHarness.seedAuthUser({
      uid: 'uid_self_reg_customer_2',
      email: 'flood2@example.com',
      customClaims: {},
    });
    secHarness.seedAuthUser({
      uid: 'uid_self_reg_customer_3',
      email: 'flood3@example.com',
      customClaims: { role: 'customer', status: 'active' },
    });

    let currentMs = Date.parse('2026-06-01T12:00:00.000Z');
    const clock = () => {
      currentMs += 100;
      return new Date(currentMs);
    };

    const suppressedEvents: SecurityAuditSuppressionEvent[] = [];
    const limiter = new UnverifiedAuditRateLimiter({
      maxEntriesPerActorPerWindow: 2,
      maxGlobalEntriesPerWindow: 4,
      windowMs: 60_000,
    });

    const secPorts = secHarness.createPorts();
    const secService = new StaffAccessService({
      authPort: secPorts.authPort,
      store: secPorts.store,
      now: clock,
      securityLogger: (event) => suppressedEvents.push(event),
      unverifiedAuditRateLimiter: limiter,
    });

    const customer1Ctx = secHarness.makeAuthContext('uid_self_reg_customer_1');
    const customer2Ctx = secHarness.makeAuthContext('uid_self_reg_customer_2');
    const customer3Ctx = secHarness.makeAuthContext('uid_self_reg_customer_3');

    // Customer 1 fires 5 unauthorized attempts within window -> only 2 persisted, 3 suppressed
    for (let i = 0; i < 5; i++) {
      await expectErrorCode('customer1 unauthorized attempt', 'PERMISSION_DENIED', () =>
        secService.provisionStaffAccess(customer1Ctx, {
          targetUid: 'uid_attacker_fake_target',
          role: 'admin',
          reason: `ATTACKER_INJECTED_PAYLOAD_${i}`,
        })
      );
    }

    assert.equal(secHarness.auditLogs.length, 2, 'Per-UID cap should allow only 2 persisted logs');
    assert.equal(suppressedEvents.length, 3, 'Remaining 3 attempts should emit suppression warnings');
    for (const record of secHarness.auditLogs) {
      assert.equal(record.actorUid, 'uid_self_reg_customer_1');
      assert.equal(record.outcome, 'denied');
      assert.equal(record.errorCode, 'PERMISSION_DENIED');
      assert.equal(record.targetUid, null, 'Unverified failure must not persist untrusted targetUid');
      assert.equal(record.reason, 'Rejected prior to actor verification');
      assert.equal(record.metadata.actorVerified, false);
    }
    for (const evt of suppressedEvents) {
      assert.equal(evt.suppressionReason, 'unverified_actor_rate_limited');
      assert.equal(evt.actorUid, 'uid_self_reg_customer_1');
    }

    // Customer 2 (no claims -> INVALID_CLAIMS) fires 2 attempts -> reaches global cap (4 total)
    for (let i = 0; i < 2; i++) {
      await expectErrorCode('customer2 missing claims', 'INVALID_CLAIMS', () =>
        secService.listStaffAccess(customer2Ctx, {})
      );
    }
    assert.equal(secHarness.auditLogs.length, 4);

    // Customer 3 fires 2 attempts -> blocked by global Sybil cap (4/min)
    for (let i = 0; i < 2; i++) {
      await expectErrorCode('customer3 blocked by global cap', 'PERMISSION_DENIED', () =>
        secService.listRoleAuditLogs(customer3Ctx, {})
      );
    }
    assert.equal(secHarness.auditLogs.length, 4, 'Global cap must bound multi-account unverified floods');
    assert.equal(suppressedEvents.length, 5);

    // Advance past 60s window -> budget resets for legitimate new audit capture
    currentMs += 61_000;
    await expectErrorCode('customer3 logged after window expiry', 'PERMISSION_DENIED', () =>
      secService.listStaffAccess(customer3Ctx, {})
    );
    assert.equal(secHarness.auditLogs.length, 5);
  });

  await run('SEC-01: Verified internal actors still persist permission-denied, operational failures, and successful mutations', async () => {
    const secHarness = new InMemoryBackendHarness();
    secHarness.seedAuthUser({ uid: 'uid_owner_sec', email: 'owner@priya.test' });
    secHarness.seedAuthUser({ uid: 'uid_admin_sec', email: 'admin@priya.test' });
    secHarness.seedAuthUser({ uid: 'uid_staff_sec', email: 'staff@priya.test' });

    const secPorts = secHarness.createPorts();
    await executeInitialOwnerBootstrap(
      { targetUid: 'uid_owner_sec', reason: 'Bootstrap for SEC-01 verification', confirmed: true },
      { authPort: secPorts.authPort, store: secPorts.store, now: secHarness.nextNow }
    );

    const suppressedEvents: SecurityAuditSuppressionEvent[] = [];
    const secService = new StaffAccessService({
      authPort: secPorts.authPort,
      store: secPorts.store,
      now: secHarness.nextNow,
      securityLogger: (event) => suppressedEvents.push(event),
    });

    const ownerCtx = secHarness.makeAuthContext('uid_owner_sec');

    // 1. Successful mutations still produce atomic succeeded audit records
    const provAdmin = await secService.provisionStaffAccess(ownerCtx, {
      targetUid: 'uid_admin_sec',
      role: 'admin',
      reason: 'Provision admin for SEC-01 test',
    });
    assert.ok(provAdmin.auditId);
    const provStaff = await secService.provisionStaffAccess(ownerCtx, {
      targetUid: 'uid_staff_sec',
      role: 'staff',
      reason: 'Provision staff for SEC-01 test',
    });
    assert.ok(provStaff.auditId);

    const adminCtx = secHarness.makeAuthContext('uid_admin_sec');
    const staffCtx = secHarness.makeAuthContext('uid_staff_sec');

    // 2. Verified internal actor permission-denied attempts (even > 3) are NEVER suppressed
    const beforeDeniedCount = secHarness.auditLogs.length;
    for (let i = 0; i < 5; i++) {
      await expectErrorCode('admin cannot list audit logs', 'PERMISSION_DENIED', () =>
        secService.listRoleAuditLogs(adminCtx, {})
      );
    }
    await expectErrorCode('staff cannot list staff access', 'PERMISSION_DENIED', () =>
      secService.listStaffAccess(staffCtx, {})
    );
    const addedDenied = secHarness.auditLogs.slice(beforeDeniedCount);
    assert.equal(addedDenied.length, 6, 'All verified internal actor denials must be persisted');
    assert.equal(addedDenied.every((r) => r.outcome === 'denied' && r.errorCode === 'PERMISSION_DENIED'), true);

    // 3. Authenticated operational & validation failures are still persisted
    const beforeFailedCount = secHarness.auditLogs.length;
    await expectErrorCode('owner invalid argument', 'INVALID_ARGUMENT', () =>
      secService.provisionStaffAccess(ownerCtx, { targetUid: '../bad', role: 'staff', reason: 'Bad UID' })
    );
    await expectErrorCode('owner target not found', 'TARGET_NOT_FOUND', () =>
      secService.provisionStaffAccess(ownerCtx, {
        targetUid: 'uid_nonexistent_sec',
        role: 'staff',
        reason: 'Missing target user',
      })
    );
    secHarness.failNextAtomicCommit = true;
    await assert.rejects(
      () =>
        secService.assignStaffRole(ownerCtx, {
          targetUid: 'uid_staff_sec',
          role: 'admin',
          reason: 'Simulated commit failure test',
        }),
      /Simulated Firestore transaction failure/
    );

    const addedFailed = secHarness.auditLogs.slice(beforeFailedCount);
    assert.equal(addedFailed.length, 3, 'All verified internal operational/validation failures must be persisted');
    assert.equal(addedFailed[0].outcome, 'failed');
    assert.equal(addedFailed[0].errorCode, 'INVALID_ARGUMENT');
    assert.equal(addedFailed[1].outcome, 'failed');
    assert.equal(addedFailed[1].errorCode, 'TARGET_NOT_FOUND');
    assert.equal(addedFailed[2].outcome, 'failed');
    assert.equal(addedFailed[2].metadata.atomicStoreCommitFailed, true);

    // Zero suppressed events should have been emitted for verified internal actors
    assert.equal(suppressedEvents.length, 0);
  });

  console.log(`\nALL ${passed} PHASE 2.5.3.1 BACKEND AUTHORIZATION, PROVISIONING & AUDIT TESTS PASSED!`);
}

runTests().catch((err) => {
  console.error('\nPHASE 2.5.3.1 BACKEND TEST SUITE FAILED:', err);
  process.exit(1);
});
