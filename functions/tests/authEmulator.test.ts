/**
 * Real Firebase Auth Emulator Integration Test (Phase 2.5.3)
 *
 * Exercises the real `firebase-admin/auth` SDK (`createUser`, `getUser`,
 * `setCustomUserClaims`, `revokeRefreshTokens`) through `createFirebaseAuthAdminPort`,
 * `executeInitialOwnerBootstrap`, and `StaffAccessService` against the local
 * Firebase Auth Emulator (no Java required).
 *
 * Run with: cd functions && npm run test:auth-emulator
 */
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { parseVerifiedCustomClaims as frontendParseClaims } from '../../src/auth/claims';
import {
  createFirebaseAuthAdminPort,
  type StaffAccessStorePort,
  type UserProfileSnapshot,
} from '../src/services/ports';
import { StaffAccessService } from '../src/services/staffAccessService';
import { executeInitialOwnerBootstrap } from '../scripts/bootstrapOwner';
import type {
  OwnerBootstrapLockRecord,
  RoleAuditLogRecord,
  StaffAccessRecord,
} from '../src/types/staffAccess';
import { StaffAccessError } from '../src/utils/errors';

function createMemoryStore(): {
  store: StaffAccessStorePort;
  auditLogs: RoleAuditLogRecord[];
} {
  const staff = new Map<string, StaffAccessRecord>();
  const profiles = new Map<string, UserProfileSnapshot>();
  const auditLogs: RoleAuditLogRecord[] = [];
  let lock: OwnerBootstrapLockRecord | null = null;

  const store: StaffAccessStorePort = {
    getStaffAccess: async (uid) => (staff.has(uid) ? { ...staff.get(uid)! } : null),
    saveStaffAccess: async (rec) => {
      staff.set(rec.uid, { ...rec });
    },
    commitStaffAccessMutation: async (mutation) => {
      staff.set(mutation.staffRecord.uid, { ...mutation.staffRecord });
      auditLogs.push(mutation.auditRecord);
    },
    listStaffAccess: async (limit) => Array.from(staff.values()).slice(0, limit),
    getUserProfile: async (uid) => (profiles.has(uid) ? { ...profiles.get(uid)! } : null),
    hasCustomerQuotationRequests: async () => false,
    syncUserProfileMirror: async () => {},
    writeAuditLog: async (rec) => {
      auditLogs.push(rec);
    },
    listAuditLogs: async (limit) => auditLogs.slice(0, limit),
    claimOwnerBootstrapLock: async (lockRec, staffRec, auditRec) => {
      if (lock) {
        throw new StaffAccessError('BOOTSTRAP_ALREADY_COMPLETED', 'Already bootstrapped.');
      }
      lock = { ...lockRec };
      staff.set(staffRec.uid, { ...staffRec });
      auditLogs.push(auditRec);
    },
    getOwnerBootstrapLock: async () => (lock ? { ...lock } : null),
  };

  return { store, auditLogs };
}

async function runAuthEmulatorTest(): Promise<void> {
  assert.ok(
    process.env.FIREBASE_AUTH_EMULATOR_HOST,
    'FIREBASE_AUTH_EMULATOR_HOST must be set. Run via `npm run test:auth-emulator`.'
  );

  const app = initializeApp({ projectId: 'demo-priya-furniture' }, `auth-emu-${Date.now()}`);
  const auth = getAuth(app);
  const authPort = createFirebaseAuthAdminPort(auth);
  const { store, auditLogs } = createMemoryStore();
  const service = new StaffAccessService({ authPort, store });

  try {
    // 1. Create real Firebase Auth users in Auth Emulator
    const ownerUser = await auth.createUser({
      email: 'owner.emulator@priyafurniture.test',
      password: 'TestPassword!234',
      displayName: 'Emulator Owner',
    });
    const staffUser = await auth.createUser({
      email: 'staff.emulator@priyafurniture.test',
      password: 'TestPassword!234',
      displayName: 'Emulator Staff',
    });

    // Seed an unrelated non-ERP custom claim on staffUser to verify preservation across ERP syncs
    await auth.setCustomUserClaims(staffUser.uid, { externalSyncTag: 'preserve-me-v1' });

    // 2. Bootstrap Owner via real Firebase Admin Auth SDK
    await executeInitialOwnerBootstrap(
      {
        targetUid: ownerUser.uid,
        reason: 'Auth emulator bootstrap verification',
        confirmed: true,
      },
      { authPort, store }
    );

    const ownerAfterBootstrap = await auth.getUser(ownerUser.uid);
    assert.equal(ownerAfterBootstrap.customClaims?.role, 'owner');
    assert.equal(ownerAfterBootstrap.customClaims?.status, 'active');

    const frontendParsedOwner = frontendParseClaims(
      ownerAfterBootstrap.customClaims as Record<string, unknown>
    );
    assert.equal(frontendParsedOwner.status, 'verified');
    assert.equal(frontendParsedOwner.role, 'owner');

    // 3. Owner provisions Staff via real Admin SDK setCustomUserClaims
    const ownerContext = {
      uid: ownerUser.uid,
      token: {
        uid: ownerUser.uid,
        ...(ownerAfterBootstrap.customClaims as Record<string, unknown>),
      },
    };

    const provisioned = await service.provisionStaffAccess(ownerContext, {
      targetUid: staffUser.uid,
      role: 'staff',
      reason: 'Auth emulator staff provisioning',
    });
    assert.equal(provisioned.role, 'staff');

    const staffAfterProvision = await auth.getUser(staffUser.uid);
    assert.equal(staffAfterProvision.customClaims?.role, 'staff');
    assert.equal(staffAfterProvision.customClaims?.status, 'active');
    assert.equal(staffAfterProvision.customClaims?.externalSyncTag, 'preserve-me-v1');

    // 4. Suspend Staff -> verify real claims stripped, unrelated claim preserved, AND tokensValidAfterTime advanced
    const beforeRevokeValidAfter = staffAfterProvision.tokensValidAfterTime;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const suspended = await service.setStaffAccountStatus(ownerContext, {
      targetUid: staffUser.uid,
      accountStatus: 'suspended',
      reason: 'Auth emulator suspension verification',
    });
    assert.equal(suspended.tokensRevoked, true);

    const staffAfterSuspend = await auth.getUser(staffUser.uid);
    assert.equal(staffAfterSuspend.customClaims?.role, 'customer');
    assert.equal(staffAfterSuspend.customClaims?.status, 'suspended');
    assert.equal(staffAfterSuspend.customClaims?.permissions, undefined);
    assert.equal(staffAfterSuspend.customClaims?.externalSyncTag, 'preserve-me-v1');
    assert.ok(
      staffAfterSuspend.tokensValidAfterTime &&
        staffAfterSuspend.tokensValidAfterTime !== beforeRevokeValidAfter,
      `Expected revokeRefreshTokens() to advance tokensValidAfterTime (before=${beforeRevokeValidAfter}, after=${staffAfterSuspend.tokensValidAfterTime})`
    );

    const frontendParsedSuspended = frontendParseClaims(
      staffAfterSuspend.customClaims as Record<string, unknown>
    );
    assert.equal(frontendParsedSuspended.status, 'invalid');

    // 5. Revoke Staff completely -> verify claims become customer/active with 0 permissions & unrelated claim preserved
    await service.revokeStaffAccess(ownerContext, {
      targetUid: staffUser.uid,
      reason: 'Auth emulator revocation verification',
    });
    const staffAfterRevoke = await auth.getUser(staffUser.uid);
    assert.equal(staffAfterRevoke.customClaims?.role, 'customer');
    assert.equal(staffAfterRevoke.customClaims?.status, 'active');
    assert.equal(staffAfterRevoke.customClaims?.permissions, undefined);
    assert.equal(staffAfterRevoke.customClaims?.externalSyncTag, 'preserve-me-v1');

    assert.ok(auditLogs.length >= 4, 'Expected audit log entries for all Auth emulator mutations');
    console.log('PASS: Firebase Auth Emulator Admin SDK claims sync, preservation & token revocation verified!');
  } finally {
    await deleteApp(app);
  }
}

runAuthEmulatorTest().catch((err) => {
  console.error('AUTH EMULATOR TEST FAILED:', err);
  process.exit(1);
});
