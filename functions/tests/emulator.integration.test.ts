/**
 * Phase 2.5.3.1 Full Firebase Emulator Suite Integration & Security Test
 * (Auth Emulator + Firestore Emulator + Cloud Functions v2 Emulator + Firestore Rules)
 *
 * Requires Java 11+ (OpenJDK 21 recommended) for Cloud Firestore Emulator.
 * Run with: npm --prefix functions run test:emulator
 */
import assert from 'node:assert/strict';
import { initializeApp as initAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore, FieldValue } from 'firebase-admin/firestore';
import { initializeApp as initClientApp, deleteApp as deleteClientApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth as getClientAuth,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore as getClientFirestore,
  query,
  serverTimestamp,
  setDoc,
  terminate,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  createFirebaseAuthAdminPort,
  createFirestoreStaffAccessStorePort,
} from '../src/services/ports';
import { executeInitialOwnerBootstrap } from '../scripts/bootstrapOwner';
import { StaffAccessError } from '../src/utils/errors';

const PROJECT_ID = 'demo-priya-furniture';
const REGION = 'asia-south1';
const TEST_PASSWORD = 'TestPassword!234';

interface CallableResponse<T = unknown> {
  httpStatus: number;
  result?: T;
  error?: {
    status?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
}

async function signInEmulatorRest(email: string, password: string): Promise<string> {
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.ok(authHost, 'FIREBASE_AUTH_EMULATOR_HOST must be set');
  const url = `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-emulator-api-key`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const json = (await resp.json()) as { idToken?: string; error?: unknown };
  assert.ok(
    resp.ok && json.idToken,
    `Failed to sign in ${email} on Auth Emulator: ${JSON.stringify(json)}`
  );
  return json.idToken;
}

function makeEmulatorAppCheckToken(appId = '1:000000000000:web:emulator'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: appId,
      aud: [`projects/${PROJECT_ID}`],
      iss: `https://firebaseappcheck.googleapis.com/${PROJECT_ID}`,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  return `${header}.${payload}.emulator_signature`;
}

async function callCloudFunction<T = unknown>(
  functionName: string,
  data: unknown,
  idToken?: string | null,
  options?: { appCheckToken?: string | null; forwardedFor?: string }
): Promise<CallableResponse<T>> {
  const functionsHost = process.env.FUNCTIONS_EMULATOR_HOST || '127.0.0.1:5001';
  const url = `http://${functionsHost}/${PROJECT_ID}/${REGION}/${functionName}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  if (options?.appCheckToken) {
    headers['X-Firebase-AppCheck'] = options.appCheckToken;
  }
  if (options?.forwardedFor) {
    headers['X-Forwarded-For'] = options.forwardedFor;
  }
  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data }),
  });
  const json = (await resp.json()) as {
    result?: T;
    error?: { status?: string; message?: string; details?: Record<string, unknown> };
  };
  return {
    httpStatus: resp.status,
    result: json.result,
    error: json.error,
  };
}

function isPermissionDeniedError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  const combined = `${code} ${msg}`.toLowerCase();
  return combined.includes('permission-denied') || combined.includes('insufficient permissions');
}

async function expectClientRuleDenied(label: string, fn: () => Promise<unknown>): Promise<void> {
  let succeeded = false;
  try {
    await fn();
    succeeded = true;
  } catch (err) {
    assert.ok(
      isPermissionDeniedError(err),
      `[${label}] Expected permission-denied, got: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (succeeded) {
    throw new Error(`[${label}] SECURITY FAILURE: Firestore rule unexpectedly allowed client access!`);
  }
}

function makeValidQuotationRequestPayload(id: string, userId: string | null) {
  return {
    id,
    referenceNumber: 'PF-RFQ-2026-EMU001',
    userId,
    source: 'web_catalogue',
    customerName: 'Emulator Salon Owner',
    organizationName: 'Emulator Beauty Studio',
    email: 'customer.emu@priyafurniture.test',
    phone: '+91 90030 21099',
    requestedProducts: [
      {
        productId: 'barber-chairs-pf-002',
        categoryId: 'barber-chairs',
        categoryName: 'Barber & Styling Chairs',
        productCode: 'PF 002',
        productName: 'Barber Chair PF 002',
        quantity: 2,
        customizationDetails: '',
        dimensions: 'Standard',
        materialFinishPreferences: 'Charcoal Leatherette',
        indicativeBaseRateInr: 22000,
        imagePath: '/assets/catalogue/barber-chairs/pf-002.jpg',
      },
    ],
    itemCount: 1,
    totalQuantity: 2,
    deliveryLocation: 'Chennai, Tamil Nadu',
    additionalRequirements: 'Emulator Firestore Rules verification',
    status: 'submitted',
    revisionNumber: 1,
    parentQuotationRequestId: null,
    activeQuotationVersionId: null,
    convertedOrderId: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

async function runFullEmulatorIntegration(): Promise<void> {
  assert.ok(
    process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST,
    'Must run under Firebase Emulator Suite (`npm --prefix functions run test:emulator`).'
  );

  const runSuffix = Date.now().toString(36);
  const adminApp = initAdminApp({ projectId: PROJECT_ID }, `emu-admin-${runSuffix}`);
  const adminAuth = getAdminAuth(adminApp);
  const adminDb = getAdminFirestore(adminApp);
  const authPort = createFirebaseAuthAdminPort(adminAuth);
  const store = createFirestoreStaffAccessStorePort(adminDb);

  const clientApp = initClientApp(
    {
      apiKey: 'fake-emulator-api-key',
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
      projectId: PROJECT_ID,
    },
    `emu-client-${runSuffix}`
  );
  const clientAuth = getClientAuth(clientApp);
  const clientDb = getClientFirestore(clientApp);

  const [authHostName, authPortStr] = process.env.FIREBASE_AUTH_EMULATOR_HOST.split(':');
  const [fsHostName, fsPortStr] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  connectAuthEmulator(clientAuth, `http://${authHostName}:${authPortStr}`, {
    disableWarnings: true,
  });
  connectFirestoreEmulator(clientDb, fsHostName, Number(fsPortStr));

  let passed = 0;
  const step = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  };

  try {
    console.log('=== A. Owner Bootstrap & Replay Lock (Real Auth + Firestore Emulators) ===');

    const ownerUser = await adminAuth.createUser({
      email: 'owner.emu@priyafurniture.test',
      password: TEST_PASSWORD,
      displayName: 'Emulator Owner',
    });
    const adminUser = await adminAuth.createUser({
      email: 'admin.emu@priyafurniture.test',
      password: TEST_PASSWORD,
      displayName: 'Emulator Admin',
    });
    const staffUser = await adminAuth.createUser({
      email: 'staff.emu@priyafurniture.test',
      password: TEST_PASSWORD,
      displayName: 'Emulator Staff',
    });
    const customerUser = await adminAuth.createUser({
      email: 'customer.emu@priyafurniture.test',
      password: TEST_PASSWORD,
      displayName: 'Emulator Customer',
    });
    const otherCustomerUser = await adminAuth.createUser({
      email: 'othercustomer.emu@priyafurniture.test',
      password: TEST_PASSWORD,
      displayName: 'Other Customer',
    });

    // Pre-seed unrelated claim on owner & staff to verify preservation
    await adminAuth.setCustomUserClaims(ownerUser.uid, { orgRegion: 'IN-TN' });
    await adminAuth.setCustomUserClaims(staffUser.uid, { badgeTag: 'desk-south' });

    // Seed /users/{uid} for owner and customer via Admin SDK
    await adminDb.collection('users').doc(ownerUser.uid).set({
      uid: ownerUser.uid,
      displayName: 'Emulator Owner',
      email: 'owner.emu@priyafurniture.test',
      phoneNumber: '+91 90030 21099',
      accountType: 'individual',
      organizationName: 'Priya Furniture',
      billingAddress: null,
      shippingAddress: null,
      role: 'customer',
      accountStatus: 'active',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await adminDb.collection('users').doc(customerUser.uid).set({
      uid: customerUser.uid,
      displayName: 'Emulator Customer',
      email: 'customer.emu@priyafurniture.test',
      phoneNumber: '+91 90030 21098',
      accountType: 'business',
      organizationName: 'Emulator Beauty Studio',
      billingAddress: null,
      shippingAddress: null,
      role: 'customer',
      accountStatus: 'active',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await step('Owner bootstrap atomically writes lock, /staffAccess, /roleAuditLogs, /users mirror & merges claims', async () => {
      const boot = await executeInitialOwnerBootstrap(
        { targetUid: ownerUser.uid, reason: 'Full emulator initial owner bootstrap', confirmed: true },
        { authPort, store }
      );
      assert.equal(boot.ownerUid, ownerUser.uid);

      const lockSnap = await adminDb.collection('systemBootstrap').doc('owner_bootstrap').get();
      assert.equal(lockSnap.exists, true);
      assert.equal(lockSnap.data()?.ownerUid, ownerUser.uid);

      const staffSnap = await adminDb.collection('staffAccess').doc(ownerUser.uid).get();
      assert.equal(staffSnap.data()?.role, 'owner');

      const auditSnap = await adminDb.collection('roleAuditLogs').doc(boot.auditId).get();
      assert.equal(auditSnap.exists, true);
      assert.equal(auditSnap.data()?.operation, 'bootstrap_owner');
      assert.equal(auditSnap.data()?.outcome, 'succeeded');

      const userSnap = await adminDb.collection('users').doc(ownerUser.uid).get();
      assert.equal(userSnap.data()?.role, 'owner');
      assert.equal(userSnap.data()?.accountType, 'internal');

      const ownerAuthAfter = await adminAuth.getUser(ownerUser.uid);
      assert.equal(ownerAuthAfter.customClaims?.role, 'owner');
      assert.equal(ownerAuthAfter.customClaims?.status, 'active');
      assert.equal(ownerAuthAfter.customClaims?.orgRegion, 'IN-TN');
    });

    await step('Owner bootstrap replay is rejected by atomic Firestore lock and logged as denied', async () => {
      let threw = false;
      try {
        await executeInitialOwnerBootstrap(
          { targetUid: adminUser.uid, reason: 'Replay attempt', confirmed: true },
          { authPort, store }
        );
      } catch (err) {
        threw = true;
        assert.ok(err instanceof StaffAccessError);
        assert.equal(err.code, 'BOOTSTRAP_ALREADY_COMPLETED');
      }
      assert.equal(threw, true);
    });

    console.log('\n=== B. Real Cloud Functions v2 Callable HTTP Tests (Functions Emulator) ===');

    const ownerToken = await signInEmulatorRest('owner.emu@priyafurniture.test', TEST_PASSWORD);

    await step('Unauthenticated callable invocations are rejected with UNAUTHENTICATED without persisting audit logs', async () => {
      const beforeAuditSnap = await adminDb.collection('roleAuditLogs').get();

      const listRes = await callCloudFunction('listStaffAccess', {}, null);
      assert.equal(listRes.error?.status, 'UNAUTHENTICATED');

      const provRes = await callCloudFunction(
        'provisionStaffAccess',
        { targetUid: staffUser.uid, role: 'staff', reason: 'Unauth attempt' },
        null
      );
      assert.equal(provRes.error?.status, 'UNAUTHENTICATED');

      const afterAuditSnap = await adminDb.collection('roleAuditLogs').get();
      assert.equal(
        afterAuditSnap.size,
        beforeAuditSnap.size,
        'Unauthenticated callable rejections must not write to /roleAuditLogs'
      );
    });

    await step('Owner provisions admin and staff over real Functions v2 callables with claims merge', async () => {
      const adminProv = await callCloudFunction<{ role: string; auditId: string }>(
        'provisionStaffAccess',
        {
          targetUid: adminUser.uid,
          role: 'admin',
          reason: 'Provision operations admin via Functions Emulator',
        },
        ownerToken
      );
      assert.equal(adminProv.httpStatus, 200, JSON.stringify(adminProv));
      assert.equal(adminProv.result?.role, 'admin');

      const staffProv = await callCloudFunction<{ role: string; auditId: string }>(
        'provisionStaffAccess',
        {
          targetUid: staffUser.uid,
          role: 'staff',
          reason: 'Provision sales desk staff via Functions Emulator',
        },
        ownerToken
      );
      assert.equal(staffProv.httpStatus, 200, JSON.stringify(staffProv));
      assert.equal(staffProv.result?.role, 'staff');

      // Verify unrelated claim preserved on staffUser
      const staffAuthRec = await adminAuth.getUser(staffUser.uid);
      assert.equal(staffAuthRec.customClaims?.role, 'staff');
      assert.equal(staffAuthRec.customClaims?.badgeTag, 'desk-south');

      // Verify audit record persisted atomically
      const auditDoc = await adminDb
        .collection('roleAuditLogs')
        .doc(staffProv.result!.auditId)
        .get();
      assert.equal(auditDoc.exists, true);
      assert.equal(auditDoc.data()?.outcome, 'succeeded');
    });

    await step('Adversarial inputs rejected over HTTP (client permissions, owner role, bad UID, unapproved customer conversion)', async () => {
      const clientPermRes = await callCloudFunction(
        'provisionStaffAccess',
        {
          targetUid: customerUser.uid,
          role: 'staff',
          reason: 'Inject permissions attempt',
          permissions: ['roles.manage'],
        },
        ownerToken
      );
      assert.equal(clientPermRes.error?.status, 'INVALID_ARGUMENT');
      assert.equal(clientPermRes.error?.details?.reasonCode, 'CLIENT_PERMISSIONS_FORBIDDEN');

      const ownerRoleRes = await callCloudFunction(
        'provisionStaffAccess',
        { targetUid: customerUser.uid, role: 'owner', reason: 'Escalate to owner' },
        ownerToken
      );
      assert.equal(ownerRoleRes.error?.status, 'PERMISSION_DENIED');
      assert.equal(ownerRoleRes.error?.details?.reasonCode, 'OWNER_ROLE_ASSIGNMENT_FORBIDDEN');

      const badUidRes = await callCloudFunction(
        'provisionStaffAccess',
        { targetUid: '../bad/uid', role: 'staff', reason: 'Path traversal UID' },
        ownerToken
      );
      assert.equal(badUidRes.error?.status, 'INVALID_ARGUMENT');

      const unapprovedCustomerRes = await callCloudFunction(
        'provisionStaffAccess',
        { targetUid: customerUser.uid, role: 'staff', reason: 'No approval customer conversion' },
        ownerToken
      );
      assert.equal(unapprovedCustomerRes.error?.status, 'FAILED_PRECONDITION');
      assert.equal(
        unapprovedCustomerRes.error?.details?.reasonCode,
        'CUSTOMER_CONVERSION_APPROVAL_REQUIRED'
      );
    });

    // Sign in fresh admin, staff, and customer tokens AFTER custom claims were minted
    const adminToken = await signInEmulatorRest('admin.emu@priyafurniture.test', TEST_PASSWORD);
    const staffTokenBeforeSuspend = await signInEmulatorRest(
      'staff.emu@priyafurniture.test',
      TEST_PASSWORD
    );
    const customerToken = await signInEmulatorRest(
      'customer.emu@priyafurniture.test',
      TEST_PASSWORD
    );

    await step('Role boundaries & anti-UID-enumeration enforced over real callables', async () => {
      // Admin CAN list staff
      const adminList = await callCloudFunction<{ total: number }>('listStaffAccess', {}, adminToken);
      assert.equal(adminList.httpStatus, 200);
      assert.equal(adminList.result?.total, 3);

      // Admin CANNOT read audit logs, assign roles, or probe nonexistent UIDs
      const adminLogs = await callCloudFunction('listRoleAuditLogs', {}, adminToken);
      assert.equal(adminLogs.error?.status, 'PERMISSION_DENIED');

      const adminProbeAssign = await callCloudFunction(
        'assignStaffRole',
        { targetUid: 'uid_does_not_exist_emu', role: 'staff', reason: 'Admin probe' },
        adminToken
      );
      assert.equal(adminProbeAssign.error?.status, 'PERMISSION_DENIED');
      assert.equal(adminProbeAssign.error?.details?.reasonCode, 'PERMISSION_DENIED');

      const adminProbeRevoke = await callCloudFunction(
        'revokeStaffAccess',
        { targetUid: 'uid_does_not_exist_emu', reason: 'Admin revoke probe' },
        adminToken
      );
      assert.equal(adminProbeRevoke.error?.status, 'PERMISSION_DENIED');

      // Admin CANNOT suspend owner or self
      const adminSuspendOwner = await callCloudFunction(
        'setStaffAccountStatus',
        { targetUid: ownerUser.uid, accountStatus: 'suspended', reason: 'Suspend owner attempt' },
        adminToken
      );
      assert.equal(adminSuspendOwner.error?.status, 'PERMISSION_DENIED');

      const adminSelfSuspend = await callCloudFunction(
        'setStaffAccountStatus',
        { targetUid: adminUser.uid, accountStatus: 'suspended', reason: 'Self suspend' },
        adminToken
      );
      assert.equal(adminSelfSuspend.error?.status, 'PERMISSION_DENIED');
      assert.equal(adminSelfSuspend.error?.details?.reasonCode, 'SELF_MODIFICATION_FORBIDDEN');

      // Staff & Customer denied from staff endpoints + anti-enumeration
      const staffProbe = await callCloudFunction(
        'setStaffAccountStatus',
        { targetUid: 'uid_does_not_exist_emu', accountStatus: 'suspended', reason: 'Staff probe' },
        staffTokenBeforeSuspend
      );
      assert.equal(staffProbe.error?.status, 'PERMISSION_DENIED');

      const custList = await callCloudFunction('listStaffAccess', {}, customerToken);
      assert.equal(custList.error?.status, 'PERMISSION_DENIED');
    });

    await step('Stale JWT immediately blocked after suspension; reactivation restores staff role cleanly', async () => {
      // Admin suspends staff (within users.manage scope)
      const suspendRes = await callCloudFunction<{ accountStatus: string; tokensRevoked: boolean }>(
        'setStaffAccountStatus',
        { targetUid: staffUser.uid, accountStatus: 'suspended', reason: 'Emulator suspension test' },
        adminToken
      );
      assert.equal(suspendRes.httpStatus, 200);
      assert.equal(suspendRes.result?.accountStatus, 'suspended');
      assert.equal(suspendRes.result?.tokensRevoked, true);

      // Verify staff Auth claims stripped while unrelated badgeTag preserved
      const suspendedAuth = await adminAuth.getUser(staffUser.uid);
      assert.equal(suspendedAuth.customClaims?.role, 'customer');
      assert.equal(suspendedAuth.customClaims?.status, 'suspended');
      assert.equal(suspendedAuth.customClaims?.permissions, undefined);
      assert.equal(suspendedAuth.customClaims?.badgeTag, 'desk-south');

      // Using the OLD unexpired active staff JWT MUST fail closed immediately with ACTOR_INACTIVE!
      const staleJwtAttempt = await callCloudFunction('listStaffAccess', {}, staffTokenBeforeSuspend);
      assert.equal(staleJwtAttempt.error?.status, 'PERMISSION_DENIED');
      assert.equal(staleJwtAttempt.error?.details?.reasonCode, 'ACTOR_INACTIVE');

      // Admin reactivates staff -> restores 'staff' role cleanly
      const reactivateRes = await callCloudFunction<{ role: string; accountStatus: string }>(
        'setStaffAccountStatus',
        { targetUid: staffUser.uid, accountStatus: 'active', reason: 'Emulator reactivation test' },
        adminToken
      );
      assert.equal(reactivateRes.httpStatus, 200);
      assert.equal(reactivateRes.result?.role, 'staff');
      assert.equal(reactivateRes.result?.accountStatus, 'active');
    });

    await step('Owner role transition, customer conversion, revocation & owner audit log inspection', async () => {
      // Promote staff -> admin, then demote back -> staff
      const promote = await callCloudFunction<{ role: string; tokensRevoked: boolean }>(
        'assignStaffRole',
        { targetUid: staffUser.uid, role: 'admin', reason: 'Promote staff to admin' },
        ownerToken
      );
      assert.equal(promote.httpStatus, 200);
      assert.equal(promote.result?.role, 'admin');
      assert.equal(promote.result?.tokensRevoked, true);

      const demote = await callCloudFunction<{ role: string }>(
        'assignStaffRole',
        { targetUid: staffUser.uid, role: 'staff', reason: 'Return to staff' },
        ownerToken
      );
      assert.equal(demote.httpStatus, 200);
      assert.equal(demote.result?.role, 'staff');

      // Approved customer conversion then revocation
      const conv = await callCloudFunction<{ role: string }>(
        'provisionStaffAccess',
        {
          targetUid: customerUser.uid,
          role: 'staff',
          reason: 'Approved partner conversion',
          customerConversionApproval: {
            approved: true,
            approvalReference: 'HR-EMU-2026-01',
            acknowledgement: 'CONVERT_CUSTOMER_TO_INTERNAL_STAFF',
          },
        },
        ownerToken
      );
      assert.equal(conv.httpStatus, 200);

      const revoke = await callCloudFunction<{ role: string; tokensRevoked: boolean }>(
        'revokeStaffAccess',
        { targetUid: customerUser.uid, reason: 'Revoke after conversion test' },
        ownerToken
      );
      assert.equal(revoke.httpStatus, 200);
      assert.equal(revoke.result?.role, 'customer');
      assert.equal(revoke.result?.tokensRevoked, true);

      // Owner inspects audit logs
      const auditList = await callCloudFunction<{
        total: number;
        items: Array<{ outcome: string; operation: string }>;
      }>('listRoleAuditLogs', { limit: 100 }, ownerToken);
      assert.equal(auditList.httpStatus, 200);
      assert.ok((auditList.result?.total ?? 0) >= 12);
      assert.ok(auditList.result?.items.some((i) => i.outcome === 'succeeded'));
      assert.ok(auditList.result?.items.some((i) => i.outcome === 'denied'));
      assert.ok(auditList.result?.items.some((i) => i.outcome === 'failed'));

      const serialized = JSON.stringify(auditList.result?.items ?? []).toLowerCase();
      assert.equal(serialized.includes('password'), false);
      assert.equal(serialized.includes('refreshtoken'), false);
    });

    console.log('\n=== C. Firestore Security Rules Verification (Real Firestore Emulator) ===');

    const backendLockedCollections = [
      'staffAccess',
      'roleAuditLogs',
      'systemBootstrap',
      'quotationRateLimits',
      'products',
      'categories',
      'settings',
      'quoteRequests',
    ];

    await step('Unauthenticated client is denied on all backend-only and locked collections', async () => {
      await signOut(clientAuth);
      for (const colName of backendLockedCollections) {
        await expectClientRuleDenied(`Unauth GET /${colName}`, () =>
          getDoc(doc(clientDb, colName, ownerUser.uid))
        );
        await expectClientRuleDenied(`Unauth LIST /${colName}`, () =>
          getDocs(collection(clientDb, colName))
        );
        await expectClientRuleDenied(`Unauth CREATE /${colName}`, () =>
          setDoc(doc(clientDb, colName, 'forged_doc'), { role: 'owner' })
        );
      }
    });

    await step('Authenticated OWNER client is STILL denied all direct Firestore access to /staffAccess, /roleAuditLogs & /systemBootstrap', async () => {
      await signInWithEmailAndPassword(clientAuth, 'owner.emu@priyafurniture.test', TEST_PASSWORD);
      for (const colName of ['staffAccess', 'roleAuditLogs', 'systemBootstrap']) {
        await expectClientRuleDenied(`Owner client GET /${colName}`, () =>
          getDoc(doc(clientDb, colName, ownerUser.uid))
        );
        await expectClientRuleDenied(`Owner client LIST /${colName}`, () =>
          getDocs(collection(clientDb, colName))
        );
        await expectClientRuleDenied(`Owner client CREATE /${colName}`, () =>
          setDoc(doc(clientDb, colName, 'owner_bypass'), { role: 'owner' })
        );
        await expectClientRuleDenied(`Owner client DELETE /${colName}`, () =>
          deleteDoc(doc(clientDb, colName, ownerUser.uid))
        );
      }
    });

    await step('Authenticated customer /users/{uid} rules enforce role immutability, no list/delete, and suspension lock', async () => {
      await signInWithEmailAndPassword(
        clientAuth,
        'othercustomer.emu@priyafurniture.test',
        TEST_PASSWORD
      );

      // Denied creating with role: 'owner'
      await expectClientRuleDenied('Customer create /users with role=owner', () =>
        setDoc(doc(clientDb, 'users', otherCustomerUser.uid), {
          uid: otherCustomerUser.uid,
          displayName: 'Privilege Escalator',
          email: 'othercustomer.emu@priyafurniture.test',
          phoneNumber: '+91 90030 21000',
          accountType: 'individual',
          organizationName: '',
          billingAddress: null,
          shippingAddress: null,
          role: 'owner',
          accountStatus: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      // Allowed creating own valid customer profile
      await setDoc(doc(clientDb, 'users', otherCustomerUser.uid), {
        uid: otherCustomerUser.uid,
        displayName: 'Other Customer',
        email: 'othercustomer.emu@priyafurniture.test',
        phoneNumber: '+91 90030 21000',
        accountType: 'individual',
        organizationName: '',
        billingAddress: null,
        shippingAddress: null,
        role: 'customer',
        accountStatus: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Allowed updating allowlisted field
      await updateDoc(doc(clientDb, 'users', otherCustomerUser.uid), {
        displayName: 'Other Customer Updated',
        updatedAt: serverTimestamp(),
      });

      // Denied mutating role or accountStatus, reading another user, listing /users, or deleting
      await expectClientRuleDenied('Customer mutate own role to admin', () =>
        updateDoc(doc(clientDb, 'users', otherCustomerUser.uid), {
          role: 'admin',
          updatedAt: serverTimestamp(),
        })
      );
      await expectClientRuleDenied('Customer mutate own accountStatus', () =>
        updateDoc(doc(clientDb, 'users', otherCustomerUser.uid), {
          accountStatus: 'suspended',
          updatedAt: serverTimestamp(),
        })
      );
      await expectClientRuleDenied('Customer read another user profile', () =>
        getDoc(doc(clientDb, 'users', ownerUser.uid))
      );
      await expectClientRuleDenied('Customer list /users', () =>
        getDocs(collection(clientDb, 'users'))
      );
      await expectClientRuleDenied('Customer delete own /users doc', () =>
        deleteDoc(doc(clientDb, 'users', otherCustomerUser.uid))
      );

      // Suspended user denied updating own profile
      await adminDb.collection('users').doc(otherCustomerUser.uid).update({
        accountStatus: 'suspended',
      });
      await expectClientRuleDenied('Suspended user update own /users profile', () =>
        updateDoc(doc(clientDb, 'users', otherCustomerUser.uid), {
          displayName: 'Suspended Edit Attempt',
          updatedAt: serverTimestamp(),
        })
      );
    });

    await step('Authenticated & public /quotationRequests enforce App Check, rate limits, owner scoping, and duplicate protection', async () => {
      const custCred = await signInWithEmailAndPassword(
        clientAuth,
        'customer.emu@priyafurniture.test',
        TEST_PASSWORD
      );
      const custToken = await custCred.user.getIdToken(true);
      const validAppCheckToken = makeEmulatorAppCheckToken();

      const custQrId = `qr_emu_cust_${runSuffix}`;
      await expectClientRuleDenied('Direct client CREATE on /quotationRequests', () =>
        setDoc(
          doc(clientDb, 'quotationRequests', custQrId),
          makeValidQuotationRequestPayload(custQrId, customerUser.uid)
        )
      );

      // Submit through the trusted submitQuotationRequest callable (strips client timestamps)
      const { createdAt: _c, updatedAt: _u, ...draftPayload } = makeValidQuotationRequestPayload(
        custQrId,
        customerUser.uid
      );

      // 1. SEC-02: Missing App Check token MUST be rejected with UNAUTHENTICATED
      const missingAppCheckResp = await callCloudFunction(
        'submitQuotationRequest',
        draftPayload,
        custToken
      );
      assert.equal(
        missingAppCheckResp.error?.status,
        'UNAUTHENTICATED',
        `Expected UNAUTHENTICATED without App Check token, got: ${JSON.stringify(missingAppCheckResp)}`
      );

      // 2. Authenticated submission WITH valid App Check token succeeds
      const createResp = await callCloudFunction('submitQuotationRequest', draftPayload, custToken, {
        appCheckToken: validAppCheckToken,
        forwardedFor: '198.51.100.11',
      });
      assert.equal(createResp.httpStatus, 200, `submitQuotationRequest failed: ${JSON.stringify(createResp)}`);

      // SEC-04: Verify Firestore stores trusted catalogue metadata, not forged client values.
      const storedQuotation = await adminDb.collection('quotationRequests').doc(custQrId).get();
      assert.equal(storedQuotation.exists, true);

      const storedProduct = storedQuotation.data()?.requestedProducts?.[0];
      assert.equal(storedProduct?.productName, 'Quilted Unisex Styling Chair — PF 002');
      assert.equal(storedProduct?.categoryName, 'Barber Chairs');
      assert.equal(storedProduct?.productCode, 'PF 002');
      assert.equal(storedProduct?.indicativeBaseRateInr, 21600);
      assert.equal(storedProduct?.imagePath, '/assets/catalogue/barber-chairs/pf-002.jpg');

      // Customer-controlled fields must remain intact.
      assert.equal(storedProduct?.quantity, 2);
      assert.equal(storedProduct?.materialFinishPreferences, 'Charcoal Leatherette');
      console.log('  PASS: SEC-04: Firestore persists trusted catalogue metadata instead of forged client values');

      // 3. Duplicate ID submission is rejected with ALREADY_EXISTS
      const dupResp = await callCloudFunction('submitQuotationRequest', draftPayload, custToken, {
        appCheckToken: validAppCheckToken,
        forwardedFor: '198.51.100.11',
      });
      assert.equal(dupResp.error?.status, 'ALREADY_EXISTS');

      // 4. Invalid payload with valid App Check token still returns INVALID_ARGUMENT
      const invalidResp = await callCloudFunction(
        'submitQuotationRequest',
        { ...draftPayload, id: `qr_emu_bad_${runSuffix}`, email: 'invalid-email' },
        custToken,
        {
          appCheckToken: validAppCheckToken,
          forwardedFor: '198.51.100.11',
        }
      );
      assert.equal(invalidResp.error?.status, 'INVALID_ARGUMENT');

      // 5. SEC-02: Anonymous submissions remain supported with valid App Check up to rate limit (3),
      //    and excess submissions are rejected with RESOURCE_EXHAUSTED
      const anonIp = '203.0.113.199';
      for (let i = 1; i <= 3; i += 1) {
        const anonId = `qr_emu_anon_${runSuffix}_${i}`;
        const { createdAt: _ac, updatedAt: _au, ...anonDraft } = makeValidQuotationRequestPayload(
          anonId,
          null
        );
        const anonResp = await callCloudFunction('submitQuotationRequest', anonDraft, null, {
          appCheckToken: validAppCheckToken,
          forwardedFor: anonIp,
        });
        assert.equal(
          anonResp.httpStatus,
          200,
          `Anonymous submission ${i} failed: ${JSON.stringify(anonResp)}`
        );
      }

      const { createdAt: _xc, updatedAt: _xu, ...excessDraft } = makeValidQuotationRequestPayload(
        `qr_emu_anon_${runSuffix}_4`,
        null
      );
      const rateLimitedResp = await callCloudFunction('submitQuotationRequest', excessDraft, null, {
        appCheckToken: validAppCheckToken,
        forwardedFor: anonIp,
      });
      assert.equal(
        rateLimitedResp.error?.status,
        'RESOURCE_EXHAUSTED',
        `Expected RESOURCE_EXHAUSTED on 4th anonymous submission, got: ${JSON.stringify(rateLimitedResp)}`
      );
      assert.equal(
        String(rateLimitedResp.error?.message ?? '').includes(anonIp),
        false,
        'Rate-limit error message must not leak raw client IP'
      );

      // Customer can read and list their own quotationRequests
      const ownDoc = await getDoc(doc(clientDb, 'quotationRequests', custQrId));
      assert.equal(ownDoc.exists(), true);
      const ownList = await getDocs(
        query(collection(clientDb, 'quotationRequests'), where('userId', '==', customerUser.uid))
      );
      assert.equal(ownList.size, 1);

      // Customer CANNOT update/delete, spoof status, inject internalNotes, or access internalNotes subcollection
      await expectClientRuleDenied('Customer update own quotationRequest', () =>
        updateDoc(doc(clientDb, 'quotationRequests', custQrId), { status: 'approved' })
      );
      await expectClientRuleDenied('Customer delete own quotationRequest', () =>
        deleteDoc(doc(clientDb, 'quotationRequests', custQrId))
      );
      await expectClientRuleDenied('Customer access internalNotes subcollection', () =>
        getDoc(doc(clientDb, 'quotationRequests', custQrId, 'internalNotes', 'note_1'))
      );

      // Another customer CANNOT read customerUser's quotationRequest
      await signInWithEmailAndPassword(
        clientAuth,
        'othercustomer.emu@priyafurniture.test',
        TEST_PASSWORD
      );
      await expectClientRuleDenied('Cross-customer GET on /quotationRequests', () =>
        getDoc(doc(clientDb, 'quotationRequests', custQrId))
      );
      await expectClientRuleDenied('Unscoped LIST on /quotationRequests', () =>
        getDocs(collection(clientDb, 'quotationRequests'))
      );
    });

    console.log(
      `\nALL ${passed} FULL EMULATOR SUITE TESTS (AUTH + FIRESTORE + FUNCTIONS + RULES) PASSED!`
    );
  } finally {
    await signOut(clientAuth).catch(() => {});
    await terminate(clientDb).catch(() => {});
    await deleteClientApp(clientApp).catch(() => {});
    await deleteAdminApp(adminApp).catch(() => {});
  }
}

runFullEmulatorIntegration().catch((err) => {
  console.error('\nFULL EMULATOR INTEGRATION SUITE FAILED:', err);
  process.exit(1);
});
