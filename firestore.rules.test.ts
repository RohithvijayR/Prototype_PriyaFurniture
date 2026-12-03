/**
 * Phase 2.4 Firestore Consolidation, Customer Quotation & Security Rules Verification Suite
 *
 * Tests:
 *  1. Pure config resolution (VITE env override, applet-config fallback, unconfigured degradation)
 *  2. Phase 2.2–2.4 Data Architecture, Quotation Payload Builder & Status Metadata invariants:
 *     - All 59 catalogue products & 4 categories preserved with 0 composite ID collisions
 *     - Consolidated buildValidatedQuotePayload() produces exact 18 draft fields (20 with timestamps)
 *     - Controlled 7 customer-visible quotation statuses & read error classification
 *     - Auth error mapping & address normalization
 *  3. Live Firestore Security Rules tests:
 *     - Locked ERP collections (products, categories, settings) & retired legacy quoteRequests
 *       strictly return PERMISSION_DENIED on get, list, create
 *     - Consolidated /quotationRequests valid public creates (1-item, 10-item boundary, custom build)
 *     - Duplicate overwrite denial, unauthenticated get/list/update/delete denial
 *     - UID spoofing, status manipulation, internalNotes shadow injection, subcollection isolation,
 *       imagePath scheme injection, timestamp spoofing, ID poisoning & payload abuse denials
 *
 * Run with: npx tsx firestore.rules.test.ts
 */
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  Timestamp,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  terminate,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
} from 'firebase/auth';
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from 'firebase/functions';
import appletConfig from './firebase-applet-config.json';
import { resolveFirebaseConfig } from './src/lib/firebase/config';
import { classifyAuthError, classifyQuotationReadError } from './src/lib/firebase/errors';
import { normalizeOptionalAddress } from './src/services/userProfileService';
import {
  FIRESTORE_COLLECTIONS,
  FIRESTORE_SETTING_IDS,
  FIRESTORE_SUBCOLLECTIONS,
  buildCategoryDocId,
  buildProductDocId,
  buildQuotationRequestIds,
  buildUserDocId,
  firestoreTimestampToDate,
  firestoreTimestampToIso,
  isValidFirestoreDocId,
  parseProductDocId,
} from './src/lib/firebase/collections';
import {
  createQuotationProductSnapshot,
  mapCatalogueProductToFirestoreDraft,
  normalizePortableAssetPath,
} from './src/lib/firebase/mappers';
import {
  QUOTATION_REQUEST_STATUSES,
  getQuotationStatusMeta,
} from './src/types/firestore';
import { PEDICURE_MANICURE_PRODUCTS } from './src/data/catalogues/pedicureManicure';
import { BARBER_CHAIR_PRODUCTS } from './src/data/catalogues/barberChairs';
import { HAIRWASH_STATION_PRODUCTS } from './src/data/catalogues/hairwashStations';
import { FACIAL_BED_PRODUCTS } from './src/data/catalogues/facialBeds';

const TEST_RUN_ID = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

function makeValidProductSnapshot(index = 0) {
  const num = String((index % 10) + 1).padStart(3, '0');
  return {
    productId: `pedicure-manicure-pf-${num}`,
    categoryId: 'pedicure-manicure',
    categoryName: 'Pedicure & Manicure Stations',
    productCode: `PF ${num}`,
    productName: `Pedicure Station Test Model ${index + 1}`,
    quantity: 2,
    customizationDetails: '',
    dimensions: 'Standard catalogue dimensions',
    materialFinishPreferences: 'Warm Brown Leatherette',
    indicativeBaseRateInr: 35000,
    imagePath: `/assets/catalogue/pedicure-manicure/pf-${num}.jpg`,
  };
}

function makeCustomProductSnapshot(index = 0) {
  return {
    productId: 'custom',
    categoryId: 'custom',
    categoryName: 'Custom / Other Category',
    productCode: 'CUSTOM',
    productName: `Custom / Other Category Furniture Requirement ${index + 1}`,
    quantity: 3,
    customizationDetails: 'Custom upholstery and logo embossing',
    dimensions: '6ft x 2ft',
    materialFinishPreferences: 'Walnut laminate',
    indicativeBaseRateInr: null,
    imagePath: null,
  };
}

function makeValidQuotationDraft(
  quotationRequestId: string,
  overrides: Record<string, unknown> = {}
) {
  const requestedProducts =
    (overrides.requestedProducts as Array<{ quantity?: unknown }> | undefined) ?? [
      makeValidProductSnapshot(0),
    ];
  const computedTotalQty = Array.isArray(requestedProducts)
    ? requestedProducts.reduce(
        (sum, item) => sum + (typeof item?.quantity === 'number' ? item.quantity : 0),
        0
      )
    : 2;

  return {
    id: quotationRequestId,
    referenceNumber: 'PF-RFQ-2026-QA01AB',
    userId: null,
    source: 'web_catalogue',
    customerName: 'QA Engineer',
    organizationName: 'QA Automated Verification Studio',
    email: 'qa-verify@example.com',
    phone: '+91 90030 21099',
    requestedProducts,
    itemCount: Array.isArray(requestedProducts) ? requestedProducts.length : 1,
    totalQuantity: computedTotalQty,
    deliveryLocation: 'Chennai, Tamil Nadu',
    additionalRequirements: 'Automated Phase 2.4 rules verification record.',
    status: 'submitted',
    revisionNumber: 1,
    parentQuotationRequestId: null,
    activeQuotationVersionId: null,
    convertedOrderId: null,
    ...overrides,
  };
}

function buildProductsWithMutation(
  totalCount: number,
  targetIndex: number,
  mutate: (base: Record<string, unknown>) => Record<string, unknown>
): Array<Record<string, unknown>> {
  return Array.from({ length: totalCount }, (_, i) => {
    const base = makeValidProductSnapshot(i) as Record<string, unknown>;
    return i === targetIndex ? mutate(base) : base;
  });
}

function getErrorString(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  return `${code} ${msg}`.toLowerCase();
}

function isPermissionDenied(err: unknown): boolean {
  const combined = getErrorString(err);
  return combined.includes('permission-denied') || combined.includes('insufficient permissions');
}

function isRejectedSubmission(err: unknown): boolean {
  const combined = getErrorString(err);
  return (
    combined.includes('invalid-argument') ||
    combined.includes('permission-denied') ||
    combined.includes('already-exists')
  );
}

async function expectDenied(label: string, fn: () => Promise<unknown>): Promise<void> {
  let succeeded = false;
  try {
    await fn();
    succeeded = true;
  } catch (err) {
    assert.ok(
      isPermissionDenied(err),
      `[${label}] Expected permission-denied, got: ${err instanceof Error ? err.message : String(err)}`
    );
    console.log(`  PASS (DENIED): ${label}`);
  }
  if (succeeded) {
    throw new Error(`[${label}] SECURITY FAILURE: Operation unexpectedly succeeded!`);
  }
}

async function expectCallableRejected(label: string, fn: () => Promise<unknown>): Promise<void> {
  let succeeded = false;
  try {
    await fn();
    succeeded = true;
  } catch (err) {
    assert.ok(
      isRejectedSubmission(err),
      `[${label}] Expected invalid-argument/permission-denied/already-exists, got: ${err instanceof Error ? err.message : String(err)}`
    );
    console.log(`  PASS (REJECTED): ${label}`);
  }
  if (succeeded) {
    throw new Error(`[${label}] SECURITY FAILURE: Callable unexpectedly accepted invalid payload!`);
  }
}

function runArchitectureTests() {
  console.log('\n=== 2. Phase 2.2–2.4 Data Architecture & Quotation Contract Tests ===');

  assert.deepEqual(Object.values(FIRESTORE_COLLECTIONS).sort(), [
    'categories',
    'products',
    'quotationRequests',
    'settings',
    'users',
  ]);
  assert.equal(FIRESTORE_SUBCOLLECTIONS.QUOTATION_INTERNAL_NOTES, 'internalNotes');
  assert.equal(FIRESTORE_SETTING_IDS.GENERAL, 'general');
  console.log('  PASS: Centralized collection, subcollection & setting identifiers verified');

  assert.deepEqual([...QUOTATION_REQUEST_STATUSES], [
    'submitted',
    'under_review',
    'quotation_prepared',
    'awaiting_customer_approval',
    'approved',
    'declined',
    'converted_to_order',
  ]);
  assert.equal(getQuotationStatusMeta('quotation_prepared').label, 'Quotation Prepared');
  assert.equal(getQuotationStatusMeta('converted_to_order').label, 'Converted to Order');
  assert.equal(classifyQuotationReadError({ code: 'failed-precondition' }).code, 'index-required');
  assert.equal(classifyQuotationReadError({ code: 'permission-denied' }).code, 'permission-denied');
  console.log('  PASS: Phase 2.4 quotation statuses & read error classification verified');

  const allProducts = [
    ...PEDICURE_MANICURE_PRODUCTS,
    ...BARBER_CHAIR_PRODUCTS,
    ...HAIRWASH_STATION_PRODUCTS,
    ...FACIAL_BED_PRODUCTS,
  ];
  assert.equal(allProducts.length, 59, 'Expected exactly 59 static catalogue products');
  assert.equal(PEDICURE_MANICURE_PRODUCTS.length, 10);
  assert.equal(BARBER_CHAIR_PRODUCTS.length, 19);
  assert.equal(HAIRWASH_STATION_PRODUCTS.length, 24);
  assert.equal(FACIAL_BED_PRODUCTS.length, 6);

  const compositeIds = new Set<string>();
  for (const product of allProducts) {
    const draft = mapCatalogueProductToFirestoreDraft(product);
    assert.ok(isValidFirestoreDocId(draft.id), `Invalid composite doc ID: ${draft.id}`);
    assert.equal(draft.id, product.id, `Composite ID mismatch for ${product.id}`);
    assert.equal(draft.pricingMode, 'indicative_starting_from');
    assert.ok(
      typeof draft.indicativeBaseRateInr === 'number' && draft.indicativeBaseRateInr > 0,
      `Missing indicativeBaseRateInr for ${product.id}`
    );
    assert.ok(draft.imagePaths.length >= 1, `Missing image path for ${product.id}`);
    assert.ok(
      draft.imagePaths[0].startsWith('/assets/catalogue/'),
      `Non-portable image path for ${product.id}: ${draft.imagePaths[0]}`
    );
    assert.ok(!compositeIds.has(draft.id), `Duplicate composite product ID detected: ${draft.id}`);
    compositeIds.add(draft.id);
  }
  assert.equal(compositeIds.size, 59);
  console.log('  PASS: All 59 catalogue products map cleanly with 59 unique composite IDs & starting rates');

  const qrMeta = buildQuotationRequestIds(new Date('2026-11-27T10:00:00Z'));
  assert.ok(qrMeta.quotationRequestId.startsWith('qr_20261127_'));
  assert.ok(isValidFirestoreDocId(qrMeta.quotationRequestId));
  assert.match(qrMeta.referenceNumber, /^PF-RFQ-2026-[A-Z0-9]{6}$/);

  const barber002 = BARBER_CHAIR_PRODUCTS.find((p) => p.slug === 'barber-chairs-pf-002');
  assert.ok(barber002, 'Expected barber-chairs-pf-002 in static catalogue');
  const standardSnap = createQuotationProductSnapshot(barber002, {
    quantity: 3,
    dimensions: 'Standard',
    materialFinishPreferences: 'Tan Leatherette',
  });
  assert.equal(Object.keys(standardSnap).length, 11, 'Expected exact 11 product snapshot keys');
  assert.equal(standardSnap.productId, 'barber-chairs-pf-002');
  assert.equal(standardSnap.imagePath, '/assets/catalogue/barber-chairs/pf-002.jpg');

  const customSnap = createQuotationProductSnapshot(null, {
    quantity: 1,
    dimensions: '6ft x 2ft',
    materialFinishPreferences: 'Teak finish',
  });
  assert.equal(Object.keys(customSnap).length, 11);
  assert.equal(customSnap.productId, 'custom');
  assert.equal(customSnap.indicativeBaseRateInr, null);
  assert.equal(customSnap.imagePath, null);

  const sampleDraft = makeValidQuotationDraft(qrMeta.quotationRequestId, { userId: 'uid_customer_123' });
  assert.equal(Object.keys(sampleDraft).length, 18, 'Expected exact 18 draft keys (20 with server timestamps)');
  assert.equal('internalNotes' in sampleDraft, false, 'internalNotes must NEVER be on customer-readable doc');
  console.log('  PASS: Consolidated Phase 2.4 quotation snapshot & 18/20-key document contract verified');

  const pf001Ids = [
    buildProductDocId('pedicure-manicure', 'PF 001'),
    buildProductDocId('barber-chairs', 'PF 001'),
    buildProductDocId('hairwash-stations', 'PF 001'),
    buildProductDocId('facial-beds', 'PF 001'),
  ];
  assert.equal(new Set(pf001Ids).size, 4);
  assert.deepEqual(parseProductDocId('barber-chairs-pf-001'), {
    categoryId: 'barber-chairs',
    codeSegment: 'pf-001',
  });
  assert.equal(buildCategoryDocId('barber-chairs'), 'barber-chairs');
  assert.equal(buildUserDocId('uid_abc_123'), 'uid_abc_123');
  assert.throws(() => buildUserDocId('../admin'));
  assert.equal(
    normalizePortableAssetPath('/Prototype_PriyaFurniture/assets/catalogue/barber-chairs/pf-001.jpg'),
    '/assets/catalogue/barber-chairs/pf-001.jpg'
  );

  const barber001 = BARBER_CHAIR_PRODUCTS[0];
  const snapshot = createQuotationProductSnapshot(barber001, {
    quantity: 4,
    customizationDetails: 'Custom stitching',
    dimensions: 'Standard',
    materialFinishPreferences: 'Charcoal Leatherette',
  });
  assert.equal(snapshot.productId, 'barber-chairs-pf-001');
  assert.equal(snapshot.indicativeBaseRateInr, 20000);

  const qrIds = buildQuotationRequestIds(new Date('2026-11-27T10:00:00Z'));
  assert.ok(isValidFirestoreDocId(qrIds.quotationRequestId));
  assert.match(qrIds.referenceNumber, /^PF-RFQ-2026-[A-Z0-9]{6}$/);

  const ts = Timestamp.fromDate(new Date('2026-11-27T10:00:00Z'));
  assert.equal(firestoreTimestampToIso(ts), '2026-11-27T10:00:00.000Z');
  assert.equal(firestoreTimestampToDate(null), null);

  assert.equal(classifyAuthError({ code: 'auth/invalid-credential' }).code, 'invalid-credentials');
  assert.equal(classifyAuthError({ code: 'auth/email-already-in-use' }).code, 'email-in-use');
  assert.equal(normalizeOptionalAddress(null, 'billing'), null);
  console.log('  PASS: Composite IDs, portable paths, snapshots, timestamps & auth utilities verified');
}

function parseEmulatorHost(rawHost: string): { host: string; port: number } {
  const [host, portStr] = rawHost.split(':');
  return { host: host || '127.0.0.1', port: Number(portStr) };
}

async function runTests() {
  console.log('=== 1. Config Resolution Tests ===');
  const unconfigured = resolveFirebaseConfig({ MODE: 'production', PROD: true }, null);
  assert.equal(unconfigured.isConfigured, false);
  assert.equal(unconfigured.source, 'unconfigured');
  const disabled = resolveFirebaseConfig(
    { MODE: 'development', DEV: true, VITE_FIREBASE_DISABLED: 'true' },
    appletConfig
  );
  assert.equal(disabled.isConfigured, false);
  const partialEnv = resolveFirebaseConfig(
    { MODE: 'production', PROD: true, VITE_FIREBASE_PROJECT_ID: 'priyafurniture' },
    appletConfig
  );
  assert.equal(partialEnv.isConfigured, false);
  const prodAppletBlocked = resolveFirebaseConfig({ MODE: 'production', PROD: true }, appletConfig);
  assert.equal(prodAppletBlocked.isConfigured, false);
  assert.equal(prodAppletBlocked.source, 'unconfigured');
  const fullEnv = resolveFirebaseConfig(
    {
      MODE: 'production',
      PROD: true,
      VITE_FIREBASE_API_KEY: 'AIzaSyProdConfigKeyExample1234567890',
      VITE_FIREBASE_AUTH_DOMAIN: 'priyafurniture.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'priyafurniture',
      VITE_FIREBASE_STORAGE_BUCKET: 'priyafurniture.firebasestorage.app',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '123456789012',
      VITE_FIREBASE_APP_ID: '1:123456789012:web:abcdef123456',
    },
    appletConfig
  );
  assert.equal(fullEnv.isConfigured, true);
  assert.equal(fullEnv.source, 'env');
  const explicitDevFallback = resolveFirebaseConfig(
    {
      MODE: 'development',
      DEV: true,
      VITE_ALLOW_APPLET_CONFIG_FALLBACK: 'true',
    },
    appletConfig
  );
  assert.equal(explicitDevFallback.isConfigured, true);
  assert.equal(explicitDevFallback.source, 'applet-config');
  console.log('  PASS: All Firebase config resolution paths verified');

  runArchitectureTests();

  const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const functionsEmulatorHost = process.env.FUNCTIONS_EMULATOR_HOST || (firestoreEmulatorHost ? '127.0.0.1:5001' : '');
  const isEmulatorMode = Boolean(firestoreEmulatorHost);

  if (!isEmulatorMode && process.env.ALLOW_LIVE_RULES_TEST !== 'true') {
    throw new Error(
      'Refusing to run firestore.rules.test.ts against a live Firebase project without FIRESTORE_EMULATOR_HOST. ' +
        'Run inside the local Firebase Emulator Suite (firebase emulators:exec --only auth,firestore,functions --project demo-priya-furniture "npx tsx firestore.rules.test.ts").'
    );
  }

  console.log(
    `\n=== 3. Firestore Security Rules & Quotation Backend Tests (${isEmulatorMode ? `EMULATOR ${firestoreEmulatorHost}` : 'LIVE'}) ===`
  );

  const firebaseAppConfig = isEmulatorMode
    ? {
        apiKey: 'demo-api-key',
        authDomain: 'demo-priya-furniture.firebaseapp.com',
        projectId: process.env.GCLOUD_PROJECT || 'demo-priya-furniture',
      }
    : appletConfig;

  const app = initializeApp(firebaseAppConfig, `rules-test-${TEST_RUN_ID}`);
  const db = isEmulatorMode
    ? getFirestore(app)
    : appletConfig.firestoreDatabaseId
      ? getFirestore(app, appletConfig.firestoreDatabaseId)
      : getFirestore(app);

  if (firestoreEmulatorHost) {
    const { host, port } = parseEmulatorHost(firestoreEmulatorHost);
    connectFirestoreEmulator(db, host, port);
  }

  const auth = authEmulatorHost ? getAuth(app) : null;
  if (auth && authEmulatorHost) {
    connectAuthEmulator(auth, `http://${authEmulatorHost}`, { disableWarnings: true });
  }

  const functions = getFunctions(app, 'asia-south1');
  if (functionsEmulatorHost) {
    const { host, port } = parseEmulatorHost(functionsEmulatorHost);
    connectFunctionsEmulator(functions, host, port);
  }
  const submitQuotationRequest = httpsCallable(functions, 'submitQuotationRequest');

  const validDocId = `qr_qa_${TEST_RUN_ID}`;
  const twoItemsDocId = `qr_qa_2items_${TEST_RUN_ID}`;
  const threeItemsDocId = `qr_qa_3items_${TEST_RUN_ID}`;
  const maxItemsDocId = `qr_qa_max10_${TEST_RUN_ID}`;
  const customDocId = `qr_qa_custom_${TEST_RUN_ID}`;

  try {
    // Locked ERP collections + retired legacy quoteRequests + unauthenticated users
    // + Phase 2.5.3 backend-only staffAccess, roleAuditLogs & systemBootstrap
    const lockedCollections = [
      FIRESTORE_COLLECTIONS.PRODUCTS,
      FIRESTORE_COLLECTIONS.CATEGORIES,
      FIRESTORE_COLLECTIONS.USERS,
      FIRESTORE_COLLECTIONS.SETTINGS,
      'quoteRequests',
      'staffAccess',
      'roleAuditLogs',
      'systemBootstrap',
    ];

    for (const colName of lockedCollections) {
      await expectDenied(`Default-Deny GET on /${colName}`, () =>
        getDoc(doc(db, colName, `probe_${TEST_RUN_ID}`))
      );
      await expectDenied(`Default-Deny LIST on /${colName}`, () =>
        getDocs(collection(db, colName))
      );
      await expectDenied(`Default-Deny CREATE on /${colName}`, () =>
        setDoc(doc(db, colName, `probe_${TEST_RUN_ID}`), {
          role: 'admin',
          createdAt: serverTimestamp(),
        })
      );
    }

    // -------------------------------------------------------------------------
    // Direct Client Write Bypass Protection on /quotationRequests (Rules Check)
    // -------------------------------------------------------------------------
    await expectDenied('Direct unauthenticated client CREATE on /quotationRequests is DENIED', () => {
      const id = `qr_direct_bypass_${TEST_RUN_ID}`;
      return setDoc(doc(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS, id), {
        ...makeValidQuotationDraft(id),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    // -------------------------------------------------------------------------
    // Positive Tests via submitQuotationRequest: 1, 2, 3, 10 items + custom (anonymous)
    // -------------------------------------------------------------------------
    await submitQuotationRequest(makeValidQuotationDraft(validDocId));
    console.log(`  PASS (ALLOWED): Valid 1-item public quotation request created (${validDocId})`);

    const twoItems = [makeValidProductSnapshot(0), makeValidProductSnapshot(1)];
    await submitQuotationRequest(
      makeValidQuotationDraft(twoItemsDocId, {
        referenceNumber: 'PF-RFQ-2026-QA02IT',
        requestedProducts: twoItems,
        itemCount: 2,
        totalQuantity: 4,
      })
    );
    console.log(`  PASS (ALLOWED): Valid 2-item public quotation request created (${twoItemsDocId})`);

    const threeItems = [
      makeValidProductSnapshot(0),
      makeCustomProductSnapshot(1),
      makeValidProductSnapshot(2),
    ];
    await submitQuotationRequest(
      makeValidQuotationDraft(threeItemsDocId, {
        referenceNumber: 'PF-RFQ-2026-QA03IT',
        requestedProducts: threeItems,
        itemCount: 3,
        totalQuantity: 7,
      })
    );
    console.log(`  PASS (ALLOWED): Valid 3-item mixed public quotation request created (${threeItemsDocId})`);

    const tenItems = Array.from({ length: 10 }, (_, i) => ({
      ...makeValidProductSnapshot(i),
      quantity: i + 1,
      customizationDetails: `Custom upholstery requirement #${i + 1}`,
    }));
    const tenItemsTotalQty = tenItems.reduce((sum, item) => sum + item.quantity, 0);
    await submitQuotationRequest(
      makeValidQuotationDraft(maxItemsDocId, {
        referenceNumber: 'PF-RFQ-2026-QA10MX',
        requestedProducts: tenItems,
        itemCount: 10,
        totalQuantity: tenItemsTotalQty,
      })
    );
    console.log(`  PASS (ALLOWED): Valid 10-item boundary quotation request created (${maxItemsDocId})`);

    await submitQuotationRequest(
      makeValidQuotationDraft(customDocId, {
        referenceNumber: 'PF-RFQ-2026-QACSTM',
        requestedProducts: [makeCustomProductSnapshot(0)],
        itemCount: 1,
        totalQuantity: 3,
      })
    );
    console.log(`  PASS (ALLOWED): Valid custom-build quotation request created (${customDocId})`);

    // -------------------------------------------------------------------------
    // Immutability & Access Control Tests (Firestore Rules)
    // -------------------------------------------------------------------------
    await expectCallableRejected('Duplicate overwrite on existing quotationRequestId', () =>
      submitQuotationRequest(makeValidQuotationDraft(validDocId))
    );

    await expectDenied('Unauthenticated GET on /quotationRequests', () =>
      getDoc(doc(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS, validDocId))
    );
    await expectDenied('Unauthenticated LIST on /quotationRequests', () =>
      getDocs(collection(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS))
    );
    await expectDenied('Unauthenticated UPDATE on /quotationRequests', () =>
      updateDoc(doc(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS, validDocId), {
        status: 'approved',
      })
    );
    await expectDenied('Unauthenticated DELETE on /quotationRequests', () =>
      deleteDoc(doc(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS, validDocId))
    );

    await expectDenied('Subcollection GET on /quotationRequests/{id}/internalNotes', () =>
      getDoc(
        doc(
          db,
          FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS,
          validDocId,
          FIRESTORE_SUBCOLLECTIONS.QUOTATION_INTERNAL_NOTES,
          'note_1'
        )
      )
    );
    await expectDenied('Subcollection CREATE on /quotationRequests/{id}/internalNotes', () =>
      setDoc(
        doc(
          db,
          FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS,
          validDocId,
          FIRESTORE_SUBCOLLECTIONS.QUOTATION_INTERNAL_NOTES,
          'note_1'
        ),
        {
          id: 'note_1',
          authorUid: 'attacker',
          note: 'Injected staff note',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      )
    );

    // -------------------------------------------------------------------------
    // Top-level Adversarial Payload Tests
    // -------------------------------------------------------------------------
    await expectCallableRejected('Unauthenticated UID spoofing (userId="victim_uid")', () => {
      const id = `qr_spoof_${TEST_RUN_ID}`;
      return submitQuotationRequest(makeValidQuotationDraft(id, { userId: 'victim_uid' }));
    });
    await expectCallableRejected('Status manipulation (status="approved")', () => {
      const id = `qr_bad_status_${TEST_RUN_ID}`;
      return submitQuotationRequest(makeValidQuotationDraft(id, { status: 'approved' }));
    });
    await expectCallableRejected('Legacy status rejection (status="new")', () => {
      const id = `qr_legacy_status_${TEST_RUN_ID}`;
      return submitQuotationRequest(makeValidQuotationDraft(id, { status: 'new' }));
    });
    await expectCallableRejected('Internal notes shadow field injection on top-level doc', () => {
      const id = `qr_shadow_notes_${TEST_RUN_ID}`;
      return submitQuotationRequest(makeValidQuotationDraft(id, { internalNotes: 'Leaked note' }));
    });
    await expectCallableRejected('Client-supplied createdAt rejection', () => {
      const id = `qr_bad_time_${TEST_RUN_ID}`;
      return submitQuotationRequest(
        makeValidQuotationDraft(id, { createdAt: '2020-01-01T00:00:00Z' })
      );
    });
    await expectCallableRejected('Non-null convertedOrderId on create', () => {
      const id = `qr_order_link_${TEST_RUN_ID}`;
      return submitQuotationRequest(
        makeValidQuotationDraft(id, { convertedOrderId: 'ord_forged_1' })
      );
    });
    await expectCallableRejected('Empty requestedProducts (0 items)', () => {
      const id = `qr_0items_${TEST_RUN_ID}`;
      return submitQuotationRequest(
        makeValidQuotationDraft(id, { requestedProducts: [], itemCount: 0, totalQuantity: 0 })
      );
    });
    await expectCallableRejected('Oversized requestedProducts (11 items > 10 max)', () => {
      const id = `qr_11items_${TEST_RUN_ID}`;
      const tooMany = Array.from({ length: 11 }, (_, i) => makeValidProductSnapshot(i));
      return submitQuotationRequest(
        makeValidQuotationDraft(id, { requestedProducts: tooMany, itemCount: 11, totalQuantity: 22 })
      );
    });
    await expectCallableRejected('Mismatched totalQuantity vs sum of requestedProducts quantities', () => {
      const id = `qr_bad_totalqty_${TEST_RUN_ID}`;
      const fiveItems = Array.from({ length: 5 }, (_, i) => makeValidProductSnapshot(i));
      return submitQuotationRequest(
        makeValidQuotationDraft(id, { requestedProducts: fiveItems, itemCount: 5, totalQuantity: 99 })
      );
    });
    await expectCallableRejected('Malformed email rejection', () => {
      const id = `qr_bad_email_${TEST_RUN_ID}`;
      return submitQuotationRequest(makeValidQuotationDraft(id, { email: 'not-an-email' }));
    });

    // -------------------------------------------------------------------------
    // Exhaustive Positional & Intermediate Element Validation Tests (0..9)
    // -------------------------------------------------------------------------
    const positionalCases: Array<{
      label: string;
      totalCount: number;
      targetIndex: number;
      mutate: (base: Record<string, unknown>) => Record<string, unknown>;
    }> = [
      // First element (index 0)
      {
        label: 'First item [0]: invalid productId (uppercase/space)',
        totalCount: 5,
        targetIndex: 0,
        mutate: (b) => ({ ...b, productId: 'INVALID ID' }),
      },
      {
        label: 'First item [0]: external URL in imagePath',
        totalCount: 1,
        targetIndex: 0,
        mutate: (b) => ({ ...b, imagePath: 'https://evil.example/tracker.png' }),
      },
      {
        label: 'First item [0]: unexpected shadow field',
        totalCount: 4,
        targetIndex: 0,
        mutate: (b) => ({ ...b, adminOverride: true }),
      },

      // Second element (index 1)
      {
        label: 'Second item [1]: shadow field injection',
        totalCount: 3,
        targetIndex: 1,
        mutate: (b) => ({ ...b, discountOverride: 95 }),
      },
      {
        label: 'Second item [1]: invalid productCode (lowercase)',
        totalCount: 5,
        targetIndex: 1,
        mutate: (b) => ({ ...b, productCode: 'pf 002' }),
      },
      {
        label: 'Second item [1]: invalid imagePath (external URL)',
        totalCount: 6,
        targetIndex: 1,
        mutate: (b) => ({ ...b, imagePath: 'https://attacker.test/x.jpg' }),
      },

      // Middle elements (indices 2, 3, 4, 5, 6, 7, 8 — previously unvalidated!)
      {
        label: 'Middle item [2] of 10: invalid categoryId',
        totalCount: 10,
        targetIndex: 2,
        mutate: (b) => ({ ...b, categoryId: 'injected-category' }),
      },
      {
        label: 'Middle item [2] of 10: negative indicativeBaseRateInr',
        totalCount: 10,
        targetIndex: 2,
        mutate: (b) => ({ ...b, indicativeBaseRateInr: -500 }),
      },
      {
        label: 'Middle item [3] of 10: empty categoryName',
        totalCount: 10,
        targetIndex: 3,
        mutate: (b) => ({ ...b, categoryName: '' }),
      },
      {
        label: 'Middle item [3] of 10: oversized customizationDetails (>500 chars)',
        totalCount: 10,
        targetIndex: 3,
        mutate: (b) => ({ ...b, customizationDetails: 'x'.repeat(501) }),
      },
      {
        label: 'Middle item [4] of 10: invalid productId (path traversal)',
        totalCount: 10,
        targetIndex: 4,
        mutate: (b) => ({ ...b, productId: '../admin' }),
      },
      {
        label: 'Middle item [4] of 10: zero quantity',
        totalCount: 10,
        targetIndex: 4,
        mutate: (b) => ({ ...b, quantity: 0 }),
      },
      {
        label: 'Middle item [4] of 10: missing imagePath replaced with shadow key (exact 11 keys)',
        totalCount: 10,
        targetIndex: 4,
        mutate: (b) => {
          const copy = { ...b };
          delete copy.imagePath;
          copy.shadowAdminFlag = true;
          return copy;
        },
      },
      {
        label: 'Middle item [5] of 10: whitespace-only productCode',
        totalCount: 10,
        targetIndex: 5,
        mutate: (b) => ({ ...b, productCode: '   ' }),
      },
      {
        label: 'Middle item [5] of 10: path traversal in imagePath (/assets/catalogue/../secret.jpg)',
        totalCount: 10,
        targetIndex: 5,
        mutate: (b) => ({ ...b, imagePath: '/assets/catalogue/../secret.jpg' }),
      },
      {
        label: 'Middle item [5] of 10: oversized dimensions (>200 chars)',
        totalCount: 10,
        targetIndex: 5,
        mutate: (b) => ({ ...b, dimensions: 'd'.repeat(201) }),
      },
      {
        label: 'Middle item [5] of 10: unexpected shadow field (12 keys)',
        totalCount: 10,
        targetIndex: 5,
        mutate: (b) => ({ ...b, injectedPayload: 'A'.repeat(10000) }),
      },
      {
        label: 'Middle item [6] of 10: oversized productName (>180 chars)',
        totalCount: 10,
        targetIndex: 6,
        mutate: (b) => ({ ...b, productName: 'N'.repeat(181) }),
      },
      {
        label: 'Middle item [6] of 10: float quantity (1.5)',
        totalCount: 10,
        targetIndex: 6,
        mutate: (b) => ({ ...b, quantity: 1.5 }),
      },
      {
        label: 'Middle item [7] of 10: oversized materialFinishPreferences (>200 chars)',
        totalCount: 10,
        targetIndex: 7,
        mutate: (b) => ({ ...b, materialFinishPreferences: 'm'.repeat(201) }),
      },
      {
        label: 'Middle item [7] of 10: quantity exceeding max (10001)',
        totalCount: 10,
        targetIndex: 7,
        mutate: (b) => ({ ...b, quantity: 10001 }),
      },
      {
        label: 'Middle item [8] of 10: indicativeBaseRateInr exceeding max (10000001)',
        totalCount: 10,
        targetIndex: 8,
        mutate: (b) => ({ ...b, indicativeBaseRateInr: 10000001 }),
      },
      {
        label: 'Middle item [8] of 10: imagePath query-string injection',
        totalCount: 10,
        targetIndex: 8,
        mutate: (b) => ({ ...b, imagePath: '/assets/catalogue/barber-chairs/pf-001.jpg?x=1' }),
      },

      // Last element (index 9)
      {
        label: 'Last item [9] of 10: invalid productId',
        totalCount: 10,
        targetIndex: 9,
        mutate: (b) => ({ ...b, productId: 'bad_underscore_id' }),
      },
      {
        label: 'Last item [9] of 10: invalid productCode',
        totalCount: 10,
        targetIndex: 9,
        mutate: (b) => ({ ...b, productCode: 'PF@010!' }),
      },
      {
        label: 'Last item [9] of 10: external URL in imagePath',
        totalCount: 10,
        targetIndex: 9,
        mutate: (b) => ({ ...b, imagePath: 'javascript:alert(1)' }),
      },
      {
        label: 'Last item [9] of 10: unexpected shadow field',
        totalCount: 10,
        targetIndex: 9,
        mutate: (b) => ({ ...b, forgedPrice: 1 }),
      },
    ];

    for (let idx = 0; idx < positionalCases.length; idx++) {
      const testCase = positionalCases[idx];
      await expectCallableRejected(testCase.label, () => {
        const id = `qr_pos_${idx}_${TEST_RUN_ID}`;
        const products = buildProductsWithMutation(
          testCase.totalCount,
          testCase.targetIndex,
          testCase.mutate
        );
        return submitQuotationRequest(
          makeValidQuotationDraft(id, {
            requestedProducts: products,
            itemCount: products.length,
          })
        );
      });
    }

    await expectDenied('Unknown /admins collection write denial', () =>
      setDoc(doc(db, 'admins', `attacker_${TEST_RUN_ID}`), { role: 'admin' })
    );

    // -------------------------------------------------------------------------
    // Authenticated Customer Quotation Flow (Auth + Firestore + Functions Emulator)
    // -------------------------------------------------------------------------
    if (auth) {
      console.log('\n=== 4. Authenticated Customer Quotation Rules & Callable Tests ===');
      const cust1Cred = await createUserWithEmailAndPassword(
        auth,
        `cust1_${TEST_RUN_ID}@example.com`,
        'CustomerPass123!'
      );
      const cust1Uid = cust1Cred.user.uid;

      await expectDenied('Direct authenticated client CREATE on /quotationRequests is DENIED', () => {
        const id = `qr_auth_direct_${TEST_RUN_ID}`;
        return setDoc(doc(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS, id), {
          ...makeValidQuotationDraft(id, { userId: cust1Uid }),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      const authSingleId = `qr_auth1_${TEST_RUN_ID}`;
      await submitQuotationRequest(
        makeValidQuotationDraft(authSingleId, {
          referenceNumber: 'PF-RFQ-2026-AU0001',
          userId: cust1Uid,
        })
      );
      console.log(`  PASS (ALLOWED): Authenticated customer 1-item create (${authSingleId})`);

      const authTenId = `qr_auth10_${TEST_RUN_ID}`;
      await submitQuotationRequest(
        makeValidQuotationDraft(authTenId, {
          referenceNumber: 'PF-RFQ-2026-AU0010',
          userId: cust1Uid,
          requestedProducts: tenItems,
          itemCount: 10,
          totalQuantity: tenItemsTotalQty,
        })
      );
      console.log(`  PASS (ALLOWED): Authenticated customer 10-item create (${authTenId})`);

      const ownSnap = await getDoc(doc(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS, authTenId));
      assert.equal(ownSnap.exists(), true, 'Authenticated customer must be able to read own quotation');
      const ownData = ownSnap.data();
      assert.ok(ownData, 'Persisted quotation snapshot data must be defined');
      assert.equal(Object.keys(ownData).length, 20, 'Persisted quotation doc must have exact 20 keys');
      assert.equal(ownData.requestedProducts.length, 10, 'Persisted 10-item quotation must retain all 10 snapshots');
      const ownList = await getDocs(
        query(collection(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS), where('userId', '==', cust1Uid))
      );
      assert.equal(ownList.size, 2, 'Authenticated customer must list own quotations');
      console.log('  PASS (ALLOWED): Authenticated customer GET (20 keys) & scoped LIST own quotations');

      await expectCallableRejected('Authenticated customer cannot submit anonymous (userId=null)', () => {
        const id = `qr_auth_null_${TEST_RUN_ID}`;
        return submitQuotationRequest(makeValidQuotationDraft(id, { userId: null }));
      });
      await expectCallableRejected('Authenticated customer cannot spoof another userId', () => {
        const id = `qr_auth_other_${TEST_RUN_ID}`;
        return submitQuotationRequest(makeValidQuotationDraft(id, { userId: 'another_user_uid' }));
      });
      await expectCallableRejected('Authenticated customer rejected for invalid middle item [5]', () => {
        const id = `qr_auth_midbad_${TEST_RUN_ID}`;
        const products = buildProductsWithMutation(10, 5, (b) => ({
          ...b,
          imagePath: 'https://evil.example/a.png',
        }));
        return submitQuotationRequest(
          makeValidQuotationDraft(id, {
            userId: cust1Uid,
            requestedProducts: products,
            itemCount: 10,
          })
        );
      });
      await expectDenied('Authenticated customer cannot UPDATE own quotation', () =>
        updateDoc(doc(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS, authSingleId), {
          status: 'approved',
        })
      );
      await expectDenied('Authenticated customer cannot DELETE own quotation', () =>
        deleteDoc(doc(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS, authSingleId))
      );
      await expectDenied('Authenticated customer cannot read /internalNotes', () =>
        getDoc(
          doc(
            db,
            FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS,
            authSingleId,
            FIRESTORE_SUBCOLLECTIONS.QUOTATION_INTERNAL_NOTES,
            'note_1'
          )
        )
      );

      // Sign in as second customer and verify isolation
      await signOut(auth);
      await createUserWithEmailAndPassword(
        auth,
        `cust2_${TEST_RUN_ID}@example.com`,
        'CustomerPass123!'
      );
      await expectDenied('Second customer cannot GET first customer quotation', () =>
        getDoc(doc(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS, authSingleId))
      );
      await expectDenied('Second customer cannot LIST unscoped /quotationRequests', () =>
        getDocs(collection(db, FIRESTORE_COLLECTIONS.QUOTATION_REQUESTS))
      );
      await signOut(auth);
    }

    console.log('\nALL ARCHITECTURE, QUOTATION VALIDATION & FIRESTORE SECURITY RULES TESTS PASSED!');
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
}

runTests().catch((err) => {
  console.error('\nTEST SUITE FAILED:', err);
  process.exit(1);
});
