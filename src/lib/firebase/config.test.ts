/**
 * SEC-03 — Firebase Environment Isolation, Sandbox Fallback & Client Initialization Test Suite
 *
 * Covers:
 *  1. Production with missing configuration (fail closed)
 *  2. Production with partial or placeholder configuration (fail closed, no mixed config)
 *  3. Production with applet config present (sandbox fallback strictly blocked)
 *  4. Production with demo/sandbox/applet project ID or ai-studio database ID (rejected)
 *  5. Development with valid explicit configuration (and no silent applet fallback)
 *  6. Emulator with explicitly configured demo project (all 3 emulators wired locally; real projects & remote hosts blocked)
 *  7. Emulator mode disabled (zero emulator connectors invoked)
 *  8. Invalid environment combinations (fail closed)
 *  9. Duplicate initialization behavior & cross-project app mismatch protection
 * 10. App Check production initialization behavior (required site key, provider validation, debug token forbidden)
 * 11. Preview environment project/host/database validation and App Check enforcement
 * 12. Vite production and preview bundle stripping of sandbox applet-config identifiers
 * 13. Fail-closed Functions initialization when required App Check throws, is missing, or is invalid
 *
 * Run with: npx tsx src/lib/firebase/config.test.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import type { AppCheck } from 'firebase/app-check';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { Functions } from 'firebase/functions';
import { build as viteBuild } from 'vite';
import appletConfig from '../../../firebase-applet-config.json';
import {
  FirebaseConfigurationError,
  assertValidFirebaseConfig,
  resolveAppCheckConfig,
  resolveFirebaseConfig,
  type RawFirebaseEnv,
} from './config';
import { createFirebaseClientManager, type FirebaseClientSdkPorts } from './client';

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

const VALID_PROD_ENV: RawFirebaseEnv = {
  MODE: 'production',
  PROD: true,
  DEV: false,
  VITE_FIREBASE_API_KEY: 'AIzaSyProdTestIdentifierKey1234567890',
  VITE_FIREBASE_AUTH_DOMAIN: 'priyafurniture.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'priyafurniture',
  VITE_FIREBASE_STORAGE_BUCKET: 'priyafurniture.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '868807945658',
  VITE_FIREBASE_APP_ID: '1:868807945658:web:abcdef0123456789',
  VITE_FIREBASE_APP_CHECK_PROVIDER: 'recaptcha-v3',
  VITE_FIREBASE_APP_CHECK_SITE_KEY: '6LcProductionSiteKeyExample1234567890',
};

const VALID_DEV_ENV: RawFirebaseEnv = {
  MODE: 'development',
  PROD: false,
  DEV: true,
  VITE_FIREBASE_API_KEY: 'AIzaSyDevTestIdentifierKey1234567890',
  VITE_FIREBASE_AUTH_DOMAIN: 'priyafurniture-dev.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'priyafurniture-dev',
  VITE_FIREBASE_STORAGE_BUCKET: 'priyafurniture-dev.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123456789012',
  VITE_FIREBASE_APP_ID: '1:123456789012:web:fedcba9876543210',
};

function createMockSdkHarness(initialApps: FirebaseApp[] = []) {
  const apps: FirebaseApp[] = [...initialApps];
  const calls = {
    initializeApp: 0,
    getAuth: 0,
    connectAuthEmulator: [] as Array<{ url: string }>,
    initializeFirestore: 0,
    getFirestore: 0,
    connectFirestoreEmulator: [] as Array<{ host: string; port: number }>,
    getFunctions: 0,
    connectFunctionsEmulator: [] as Array<{ host: string; port: number }>,
    initializeAppCheck: [] as Array<{ providerType: string; siteKey: string; autoRefresh: boolean }>,
    errorLogs: [] as string[],
  };
  const browserGlobal: Record<string, unknown> = {};

  const sdk: FirebaseClientSdkPorts = {
    getApps: () => [...apps],
    getApp: () => {
      if (apps.length === 0) throw new Error('No default Firebase app');
      return apps[0];
    },
    initializeApp: (options) => {
      calls.initializeApp += 1;
      const app = { name: '[DEFAULT]', options } as unknown as FirebaseApp;
      apps.push(app);
      return app;
    },
    getAuth: (app) => {
      calls.getAuth += 1;
      return { app, kind: 'auth' } as unknown as Auth;
    },
    connectAuthEmulator: (_auth, url) => {
      calls.connectAuthEmulator.push({ url });
    },
    initializeFirestore: (app, _settings, databaseId) => {
      calls.initializeFirestore += 1;
      return { app, databaseId, kind: 'firestore' } as unknown as Firestore;
    },
    getFirestore: (app, databaseId) => {
      calls.getFirestore += 1;
      return { app, databaseId, kind: 'firestore' } as unknown as Firestore;
    },
    connectFirestoreEmulator: (_db, host, port) => {
      calls.connectFirestoreEmulator.push({ host, port });
    },
    getFunctions: (app, region) => {
      calls.getFunctions += 1;
      return { app, region, kind: 'functions' } as unknown as Functions;
    },
    connectFunctionsEmulator: (_fns, host, port) => {
      calls.connectFunctionsEmulator.push({ host, port });
    },
    createAppCheckProvider: (providerType, siteKey) =>
      ({ providerType, siteKey }) as unknown as Parameters<
        FirebaseClientSdkPorts['initializeAppCheck']
      >[1]['provider'],
    initializeAppCheck: (_app, options) => {
      const provider = options.provider as unknown as { providerType: string; siteKey: string };
      calls.initializeAppCheck.push({
        providerType: provider.providerType,
        siteKey: provider.siteKey,
        autoRefresh: Boolean(options.isTokenAutoRefreshEnabled),
      });
      return { kind: 'app-check' } as unknown as AppCheck;
    },
    getBrowserGlobal: () => browserGlobal,
    onErrorLog: (message) => {
      calls.errorLogs.push(message);
    },
  };

  return { sdk, calls, browserGlobal, apps };
}

async function runTests(): Promise<void> {
  console.log('=== SEC-03 Firebase Environment Isolation & Sandbox Fallback Tests ===');

  await test('1. Production with missing configuration fails closed with clear non-sensitive error', () => {
    const resolved = resolveFirebaseConfig({ MODE: 'production', PROD: true }, null);
    assert.equal(resolved.isConfigured, false);
    assert.equal(resolved.environment, 'production');
    assert.equal(resolved.source, 'unconfigured');
    assert.equal(resolved.config, null);
    assert.equal(resolved.errorCode, 'MISSING_PRODUCTION_CONFIG');
    assert.equal(resolved.missingKeys.length, 6);
    assert.throws(
      () => assertValidFirebaseConfig(resolved),
      (err: unknown) =>
        err instanceof FirebaseConfigurationError &&
        err.code === 'MISSING_PRODUCTION_CONFIG' &&
        err.environment === 'production'
    );

    // Unspecified build mode also fails closed as production.
    const unspecified = resolveFirebaseConfig({}, appletConfig);
    assert.equal(unspecified.isConfigured, false);
    assert.equal(unspecified.environment, 'production');
    assert.equal(unspecified.source, 'unconfigured');
    assert.equal(unspecified.errorCode, 'MISSING_PRODUCTION_CONFIG');
  });

  await test('2. Production with partial or placeholder configuration fails closed and never mixes fallback', () => {
    const partial = resolveFirebaseConfig(
      {
        MODE: 'production',
        PROD: true,
        VITE_FIREBASE_PROJECT_ID: 'priyafurniture',
        VITE_FIREBASE_API_KEY: 'AIzaSyPartialKeyOnly1234567890',
      },
      appletConfig
    );
    assert.equal(partial.isConfigured, false);
    assert.equal(partial.source, 'unconfigured');
    assert.equal(partial.config, null);
    assert.equal(partial.errorCode, 'PARTIAL_ENV_CONFIG');
    assert.deepEqual(partial.missingKeys, [
      'VITE_FIREBASE_AUTH_DOMAIN',
      'VITE_FIREBASE_STORAGE_BUCKET',
      'VITE_FIREBASE_MESSAGING_SENDER_ID',
      'VITE_FIREBASE_APP_ID',
    ]);
    assert.ok(!partial.error?.includes('AIzaSyPartialKeyOnly1234567890'));

    // Copied .env.example placeholders must never validate or fall through to appletConfig.
    const examplePlaceholders = resolveFirebaseConfig(
      {
        MODE: 'production',
        PROD: true,
        VITE_FIREBASE_API_KEY: 'YOUR_FIREBASE_API_KEY',
        VITE_FIREBASE_AUTH_DOMAIN: 'your-project-id.firebaseapp.com',
        VITE_FIREBASE_PROJECT_ID: 'your-project-id',
        VITE_FIREBASE_STORAGE_BUCKET: 'your-project-id.firebasestorage.app',
        VITE_FIREBASE_MESSAGING_SENDER_ID: 'YOUR_MESSAGING_SENDER_ID',
        VITE_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000',
      },
      appletConfig
    );
    assert.equal(examplePlaceholders.isConfigured, false);
    assert.equal(examplePlaceholders.source, 'unconfigured');
    assert.equal(examplePlaceholders.errorCode, 'PARTIAL_ENV_CONFIG');
    assert.equal(examplePlaceholders.missingKeys.length, 6);
  });

  await test('3. Production with applet config present NEVER falls back to gen-lang-client sandbox', () => {
    assert.equal(appletConfig.projectId, 'gen-lang-client-0056807889');

    const prodWithApplet = resolveFirebaseConfig({ MODE: 'production', PROD: true }, appletConfig);
    assert.equal(prodWithApplet.isConfigured, false);
    assert.equal(prodWithApplet.source, 'unconfigured');
    assert.equal(prodWithApplet.config, null);
    assert.equal(prodWithApplet.errorCode, 'MISSING_PRODUCTION_CONFIG');

    const prodExplicitFallbackAttempt = resolveFirebaseConfig(
      {
        MODE: 'production',
        PROD: true,
        VITE_ALLOW_APPLET_CONFIG_FALLBACK: 'true',
      },
      appletConfig
    );
    assert.equal(prodExplicitFallbackAttempt.isConfigured, false);
    assert.equal(prodExplicitFallbackAttempt.source, 'unconfigured');
    assert.equal(prodExplicitFallbackAttempt.errorCode, 'APPLET_FALLBACK_FORBIDDEN_IN_PRODUCTION');

    const harness = createMockSdkHarness();
    const client = createFirebaseClientManager(prodWithApplet, { sdk: harness.sdk });
    assert.equal(client.getFirebaseApp(), null);
    assert.equal(client.getFirestoreDb(), null);
    assert.equal(client.getFirebaseAuth(), null);
    assert.equal(client.getFirebaseFunctions(), null);
    assert.equal(harness.calls.initializeApp, 0);
    assert.equal(harness.calls.errorLogs.length, 1);
  });

  await test('4. Production rejects demo, sandbox, applet project IDs, and ai-studio database IDs', () => {
    const disallowedProjectIds = [
      'demo-priya-furniture',
      'gen-lang-client-0056807889',
      'sandbox-priya-erp',
      'priyafurniture-sandbox',
      'local-priya-erp',
      'test-priya-erp',
      'priyafurniture-dev',
    ];

    for (const projectId of disallowedProjectIds) {
      const res = resolveFirebaseConfig(
        {
          ...VALID_PROD_ENV,
          VITE_FIREBASE_PROJECT_ID: projectId,
          VITE_FIREBASE_AUTH_DOMAIN: `${projectId}.firebaseapp.com`,
          VITE_FIREBASE_STORAGE_BUCKET: `${projectId}.firebasestorage.app`,
        },
        appletConfig
      );
      assert.equal(res.isConfigured, false, `Expected ${projectId} to be rejected in production`);
      assert.equal(res.errorCode, 'DISALLOWED_PRODUCTION_PROJECT');
    }

    // Valid project ID paired with AI Studio sandbox named database ID must also be rejected.
    const sandboxDb = resolveFirebaseConfig(
      {
        ...VALID_PROD_ENV,
        VITE_FIREBASE_DATABASE_ID: 'ai-studio-priyafurniture-5a0f27c4-078c-4755-a724-20af7d1a49c5',
      },
      appletConfig
    );
    assert.equal(sandboxDb.isConfigured, false);
    assert.equal(sandboxDb.errorCode, 'DISALLOWED_PRODUCTION_PROJECT');

    // Valid project ID paired with gen-lang-client authDomain must also be rejected.
    const mixedDomain = resolveFirebaseConfig(
      {
        ...VALID_PROD_ENV,
        VITE_FIREBASE_AUTH_DOMAIN: 'gen-lang-client-0056807889.firebaseapp.com',
      },
      appletConfig
    );
    assert.equal(mixedDomain.isConfigured, false);
    assert.equal(mixedDomain.errorCode, 'DISALLOWED_PRODUCTION_PROJECT');

    // Genuine production configuration succeeds cleanly.
    const validProd = resolveFirebaseConfig(VALID_PROD_ENV, appletConfig);
    assert.equal(validProd.isConfigured, true);
    assert.equal(validProd.environment, 'production');
    assert.equal(validProd.source, 'env');
    assert.equal(validProd.config?.projectId, 'priyafurniture');
    assert.equal(validProd.emulator.enabled, false);
  });

  await test('5. Development with valid explicit configuration resolves cleanly without silent fallback', () => {
    const validDev = resolveFirebaseConfig(VALID_DEV_ENV, appletConfig);
    assert.equal(validDev.isConfigured, true);
    assert.equal(validDev.environment, 'development');
    assert.equal(validDev.source, 'env');
    assert.equal(validDev.config?.projectId, 'priyafurniture-dev');
    assert.equal(validDev.emulator.enabled, false);

    // Development with NO env vars does NOT silently select appletConfig.
    const silentDev = resolveFirebaseConfig({ MODE: 'development', DEV: true }, appletConfig);
    assert.equal(silentDev.isConfigured, false);
    assert.equal(silentDev.source, 'unconfigured');
    assert.equal(silentDev.errorCode, 'MISSING_CONFIG');

    // Explicit opt-in in development permits appletConfig only when no env vars are set.
    const explicitOptIn = resolveFirebaseConfig(
      {
        MODE: 'development',
        DEV: true,
        VITE_ALLOW_APPLET_CONFIG_FALLBACK: 'true',
      },
      appletConfig
    );
    assert.equal(explicitOptIn.isConfigured, true);
    assert.equal(explicitOptIn.source, 'applet-config');
    assert.equal(explicitOptIn.config?.projectId, 'gen-lang-client-0056807889');
  });

  await test('6. Emulator mode requires explicit demo-* project and wires Auth + Firestore + Functions locally', () => {
    const validEmulator = resolveFirebaseConfig(
      {
        MODE: 'development',
        DEV: true,
        VITE_USE_FIREBASE_EMULATORS: 'true',
        VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
      },
      appletConfig
    );
    assert.equal(validEmulator.isConfigured, true);
    assert.equal(validEmulator.environment, 'emulator');
    assert.equal(validEmulator.source, 'emulator');
    assert.equal(validEmulator.config?.projectId, 'demo-priya-furniture');
    assert.deepEqual(validEmulator.emulator, {
      enabled: true,
      host: '127.0.0.1',
      authPort: 9099,
      firestorePort: 8080,
      functionsPort: 5001,
    });

    const harness = createMockSdkHarness();
    const client = createFirebaseClientManager(validEmulator, { sdk: harness.sdk });
    assert.ok(client.getFirebaseAuth());
    assert.ok(client.getFirestoreDb());
    assert.ok(client.getFirebaseFunctions());
    assert.deepEqual(harness.calls.connectAuthEmulator, [{ url: 'http://127.0.0.1:9099' }]);
    assert.deepEqual(harness.calls.connectFirestoreEmulator, [{ host: '127.0.0.1', port: 8080 }]);
    assert.deepEqual(harness.calls.connectFunctionsEmulator, [{ host: '127.0.0.1', port: 5001 }]);

    // Emulator mode MUST reject production project IDs so accidental live connectivity is impossible.
    const prodInEmulator = resolveFirebaseConfig(
      {
        MODE: 'development',
        DEV: true,
        VITE_USE_FIREBASE_EMULATORS: 'true',
        VITE_FIREBASE_PROJECT_ID: 'priyafurniture',
      },
      appletConfig
    );
    assert.equal(prodInEmulator.isConfigured, false);
    assert.equal(prodInEmulator.errorCode, 'EMULATOR_REQUIRES_DEMO_PROJECT');

    // Emulator mode MUST reject missing project ID.
    const missingProjectInEmulator = resolveFirebaseConfig(
      {
        MODE: 'development',
        DEV: true,
        VITE_USE_FIREBASE_EMULATORS: 'true',
      },
      appletConfig
    );
    assert.equal(missingProjectInEmulator.isConfigured, false);
    assert.equal(missingProjectInEmulator.errorCode, 'EMULATOR_REQUIRES_DEMO_PROJECT');

    // Emulator mode MUST reject remote/non-loopback hosts and invalid ports.
    const remoteHost = resolveFirebaseConfig(
      {
        MODE: 'development',
        DEV: true,
        VITE_USE_FIREBASE_EMULATORS: 'true',
        VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
        VITE_FIREBASE_EMULATOR_HOST: '10.0.0.5',
      },
      appletConfig
    );
    assert.equal(remoteHost.isConfigured, false);
    assert.equal(remoteHost.errorCode, 'INVALID_EMULATOR_CONFIG');

    const badPort = resolveFirebaseConfig(
      {
        MODE: 'development',
        DEV: true,
        VITE_USE_FIREBASE_EMULATORS: 'true',
        VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
        VITE_FIREBASE_FIRESTORE_EMULATOR_PORT: '99999',
      },
      appletConfig
    );
    assert.equal(badPort.isConfigured, false);
    assert.equal(badPort.errorCode, 'INVALID_EMULATOR_CONFIG');

    // Emulator mode rejects cross-project authDomain/storageBucket pointing to production.
    const mismatchedDomain = resolveFirebaseConfig(
      {
        MODE: 'development',
        DEV: true,
        VITE_USE_FIREBASE_EMULATORS: 'true',
        VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
        VITE_FIREBASE_AUTH_DOMAIN: 'priyafurniture.firebaseapp.com',
      },
      appletConfig
    );
    assert.equal(mismatchedDomain.isConfigured, false);
    assert.equal(mismatchedDomain.errorCode, 'INVALID_EMULATOR_CONFIG');
  });

  await test('7. Emulator mode disabled never invokes emulator connectors', () => {
    const resolved = resolveFirebaseConfig(
      {
        ...VALID_DEV_ENV,
        VITE_USE_FIREBASE_EMULATORS: 'false',
      },
      appletConfig
    );
    assert.equal(resolved.isConfigured, true);
    assert.equal(resolved.environment, 'development');
    assert.equal(resolved.emulator.enabled, false);

    const harness = createMockSdkHarness();
    const client = createFirebaseClientManager(resolved, { sdk: harness.sdk });
    assert.ok(client.getFirebaseAuth());
    assert.ok(client.getFirestoreDb());
    assert.ok(client.getFirebaseFunctions());
    assert.equal(harness.calls.connectAuthEmulator.length, 0);
    assert.equal(harness.calls.connectFirestoreEmulator.length, 0);
    assert.equal(harness.calls.connectFunctionsEmulator.length, 0);
  });

  await test('8. Invalid environment combinations fail closed deterministically', () => {
    const cases: Array<{ label: string; env: RawFirebaseEnv; expectedCode: string }> = [
      {
        label: 'Production + emulators enabled',
        env: { ...VALID_PROD_ENV, VITE_USE_FIREBASE_EMULATORS: 'true' },
        expectedCode: 'EMULATOR_FORBIDDEN_IN_PRODUCTION',
      },
      {
        label: 'Production build downgraded via VITE_APP_ENV=development',
        env: { ...VALID_PROD_ENV, VITE_APP_ENV: 'development' },
        expectedCode: 'INVALID_ENVIRONMENT_COMBINATION',
      },
      {
        label: 'Production + applet fallback flag',
        env: { ...VALID_PROD_ENV, VITE_ALLOW_APPLET_CONFIG_FALLBACK: 'true' },
        expectedCode: 'APPLET_FALLBACK_FORBIDDEN_IN_PRODUCTION',
      },
      {
        label: 'Preview + emulators enabled',
        env: {
          MODE: 'preview',
          PROD: true,
          VITE_APP_ENV: 'preview',
          VITE_USE_FIREBASE_EMULATORS: 'true',
          VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
        },
        expectedCode: 'EMULATOR_FORBIDDEN_IN_PRODUCTION',
      },
      {
        label: 'VITE_APP_ENV=emulator + VITE_USE_FIREBASE_EMULATORS=false',
        env: {
          MODE: 'development',
          DEV: true,
          VITE_APP_ENV: 'emulator',
          VITE_USE_FIREBASE_EMULATORS: 'false',
          VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
        },
        expectedCode: 'INVALID_ENVIRONMENT_COMBINATION',
      },
      {
        label: 'Emulator + applet fallback flag',
        env: {
          MODE: 'development',
          DEV: true,
          VITE_USE_FIREBASE_EMULATORS: 'true',
          VITE_ALLOW_APPLET_CONFIG_FALLBACK: 'true',
          VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
        },
        expectedCode: 'INVALID_ENVIRONMENT_COMBINATION',
      },
      {
        label: 'Unknown VITE_APP_ENV value',
        env: { MODE: 'development', DEV: true, VITE_APP_ENV: 'staging-typo' },
        expectedCode: 'INVALID_ENVIRONMENT',
      },
      {
        label: 'Invalid boolean in VITE_USE_FIREBASE_EMULATORS',
        env: { MODE: 'development', DEV: true, VITE_USE_FIREBASE_EMULATORS: 'yes' },
        expectedCode: 'INVALID_EMULATOR_CONFIG',
      },
    ];

    for (const tc of cases) {
      const res = resolveFirebaseConfig(tc.env, appletConfig);
      assert.equal(res.isConfigured, false, `Expected failure for: ${tc.label}`);
      assert.equal(res.errorCode, tc.expectedCode, `Wrong errorCode for: ${tc.label}`);
      assert.equal(res.config, null, `Config must be null for: ${tc.label}`);
    }
  });

  await test('9. Duplicate initialization is prevented and mismatched pre-existing default apps fail closed', async () => {
    const emulatorResolved = resolveFirebaseConfig(
      {
        MODE: 'development',
        DEV: true,
        VITE_USE_FIREBASE_EMULATORS: 'true',
        VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
      },
      appletConfig
    );

    const harness = createMockSdkHarness();
    const client = createFirebaseClientManager(emulatorResolved, { sdk: harness.sdk });

    const app1 = client.getFirebaseApp();
    const app2 = client.getFirebaseApp();
    assert.strictEqual(app1, app2);
    assert.equal(harness.calls.initializeApp, 1);

    const auth1 = client.getFirebaseAuth();
    const auth2 = client.getFirebaseAuth();
    assert.strictEqual(auth1, auth2);
    assert.equal(harness.calls.getAuth, 1);
    assert.equal(harness.calls.connectAuthEmulator.length, 1);

    const db1 = client.getFirestoreDb();
    const db2 = client.getFirestoreDb();
    assert.strictEqual(db1, db2);
    assert.equal(harness.calls.initializeFirestore, 1);
    assert.equal(harness.calls.connectFirestoreEmulator.length, 1);

    const fn1 = client.getFirebaseFunctions();
    const fn2 = client.getFirebaseFunctions();
    assert.strictEqual(fn1, fn2);
    assert.equal(harness.calls.getFunctions, 1);
    assert.equal(harness.calls.connectFunctionsEmulator.length, 1);

    // Pre-existing default app with SAME projectId is safely reused without calling initializeApp.
    const prodResolved = resolveFirebaseConfig(VALID_PROD_ENV, appletConfig);
    const matchingExistingApp = {
      name: '[DEFAULT]',
      options: { projectId: 'priyafurniture' },
    } as unknown as FirebaseApp;
    const reuseHarness = createMockSdkHarness([matchingExistingApp]);
    const reuseClient = createFirebaseClientManager(prodResolved, { sdk: reuseHarness.sdk });
    assert.strictEqual(reuseClient.getFirebaseApp(), matchingExistingApp);
    assert.equal(reuseHarness.calls.initializeApp, 0);

    // Pre-existing default app with DIFFERENT projectId (sandbox vs prod) MUST fail closed!
    const mismatchedExistingApp = {
      name: '[DEFAULT]',
      options: { projectId: 'gen-lang-client-0056807889' },
    } as unknown as FirebaseApp;
    const mismatchHarness = createMockSdkHarness([mismatchedExistingApp]);
    const mismatchClient = createFirebaseClientManager(prodResolved, { sdk: mismatchHarness.sdk });
    assert.equal(mismatchClient.getFirebaseApp(), null);
    assert.equal(mismatchClient.getFirestoreDb(), null);
    assert.equal(mismatchHarness.calls.initializeApp, 0);
    assert.equal(mismatchHarness.calls.errorLogs.length, 1);

    // Pre-existing default app with MISSING or empty projectId MUST fail closed!
    const missingProjectIdApps = [
      { name: '[DEFAULT]', options: {} },
      { name: '[DEFAULT]', options: { projectId: '' } },
      { name: '[DEFAULT]', options: { projectId: '   ' } },
      { name: '[DEFAULT]' },
    ] as unknown as FirebaseApp[];
    for (const missingProjectApp of missingProjectIdApps) {
      const missingProjHarness = createMockSdkHarness([missingProjectApp]);
      const missingProjClient = createFirebaseClientManager(prodResolved, {
        sdk: missingProjHarness.sdk,
      });
      assert.equal(missingProjClient.getFirebaseApp(), null);
      assert.equal(missingProjClient.getFirestoreDb(), null);
      assert.equal(missingProjClient.getFirebaseAuth(), null);
      assert.equal(missingProjClient.getFirebaseFunctions(), null);
      assert.equal(missingProjHarness.calls.initializeApp, 0);
      assert.equal(missingProjHarness.calls.errorLogs.length, 1);
    }

    // Real Firebase JS SDK idempotency check (cleans up immediately).
    const preCount = getApps().length;
    const realApp = initializeApp(prodResolved.config!);
    try {
      const realManager = createFirebaseClientManager(prodResolved);
      assert.strictEqual(realManager.getFirebaseApp(), realApp);
      assert.equal(getApps().length, preCount + 1);
    } finally {
      await deleteApp(realApp);
    }
  });

  await test('10. App Check production initialization enforces site key, provider validity, and forbids debug tokens', () => {
    // 10a. Missing site key in production fails closed with explicit error and zero init calls.
    const missingAppCheck = resolveFirebaseConfig(
      {
        ...VALID_PROD_ENV,
        VITE_FIREBASE_APP_CHECK_SITE_KEY: '',
      },
      appletConfig
    );
    assert.equal(missingAppCheck.appCheck.required, true);
    assert.equal(missingAppCheck.appCheck.isConfigured, false);
    assert.equal(missingAppCheck.appCheck.errorCode, 'MISSING_PRODUCTION_APP_CHECK_SITE_KEY');

    const missingHarness = createMockSdkHarness();
    const missingClient = createFirebaseClientManager(missingAppCheck, { sdk: missingHarness.sdk });
    assert.equal(missingClient.getFirebaseAppCheck(), null);
    assert.equal(missingClient.getAppCheckStatus().initialized, false);
    assert.equal(
      missingClient.getAppCheckStatus().errorCode,
      'MISSING_PRODUCTION_APP_CHECK_SITE_KEY'
    );
    assert.equal(missingHarness.calls.initializeAppCheck.length, 0);
    assert.equal(missingHarness.calls.errorLogs.length, 1);

    // 10b. Debug token in production is strictly forbidden and never attached to window.
    const debugInProd = resolveFirebaseConfig(
      {
        ...VALID_PROD_ENV,
        VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN: 'true',
      },
      appletConfig
    );
    assert.equal(debugInProd.appCheck.isConfigured, false);
    assert.equal(debugInProd.appCheck.errorCode, 'APP_CHECK_DEBUG_FORBIDDEN_IN_PRODUCTION');
    assert.equal(debugInProd.appCheck.debugToken, null);

    const debugHarness = createMockSdkHarness();
    const debugClient = createFirebaseClientManager(debugInProd, { sdk: debugHarness.sdk });
    assert.equal(debugClient.getFirebaseAppCheck(), null);
    assert.equal(debugHarness.browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN, undefined);
    assert.equal(debugHarness.calls.initializeAppCheck.length, 0);

    // 10c. Invalid App Check provider fails closed.
    const invalidProvider = resolveAppCheckConfig(
      {
        ...VALID_PROD_ENV,
        VITE_FIREBASE_APP_CHECK_PROVIDER: 'recaptcha-v2',
      },
      'production'
    );
    assert.equal(invalidProvider.isConfigured, false);
    assert.equal(invalidProvider.errorCode, 'INVALID_APP_CHECK_PROVIDER');

    // 10d. Valid production App Check initializes strictly once (with auto-refresh and zero debug token).
    const validProdEnterprise = resolveFirebaseConfig(
      {
        ...VALID_PROD_ENV,
        VITE_FIREBASE_APP_CHECK_PROVIDER: 'recaptcha-enterprise',
      },
      appletConfig
    );
    const validHarness = createMockSdkHarness();
    const validClient = createFirebaseClientManager(validProdEnterprise, { sdk: validHarness.sdk });
    const ac1 = validClient.getFirebaseAppCheck();
    const ac2 = validClient.getFirebaseAppCheck();
    assert.ok(ac1);
    assert.strictEqual(ac1, ac2);
    assert.equal(validHarness.calls.initializeAppCheck.length, 1);
    assert.deepEqual(validHarness.calls.initializeAppCheck[0], {
      providerType: 'recaptcha-enterprise',
      siteKey: VALID_PROD_ENV.VITE_FIREBASE_APP_CHECK_SITE_KEY,
      autoRefresh: true,
    });
    assert.equal(validHarness.browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN, undefined);
    assert.equal(validClient.getAppCheckStatus().initialized, true);
    assert.equal(validClient.getAppCheckStatus().required, true);

    // 10e. Non-production development allows debug token explicitly.
    const devWithDebug = resolveFirebaseConfig(
      {
        ...VALID_DEV_ENV,
        VITE_FIREBASE_APP_CHECK_SITE_KEY: '6LcDevSiteKeyExample1234567890',
        VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN: 'true',
      },
      appletConfig
    );
    const devHarness = createMockSdkHarness();
    const devClient = createFirebaseClientManager(devWithDebug, { sdk: devHarness.sdk });
    assert.ok(devClient.getFirebaseAppCheck());
    assert.equal(devHarness.browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN, true);
    assert.equal(devHarness.calls.initializeAppCheck.length, 1);
  });

  await test('11. Preview environment rejects demo/sandbox/applet/test/dev identifiers and enforces App Check', () => {
    const validPreviewEnv: RawFirebaseEnv = {
      ...VALID_PROD_ENV,
      MODE: 'preview',
      PROD: true,
      DEV: false,
      VITE_APP_ENV: 'preview',
    };

    // 11a. Preview with demo-priya-furniture is rejected.
    const previewDemo = resolveFirebaseConfig(
      {
        ...validPreviewEnv,
        VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
        VITE_FIREBASE_AUTH_DOMAIN: 'demo-priya-furniture.firebaseapp.com',
        VITE_FIREBASE_STORAGE_BUCKET: 'demo-priya-furniture.firebasestorage.app',
      },
      appletConfig
    );
    assert.equal(previewDemo.isConfigured, false);
    assert.equal(previewDemo.environment, 'preview');
    assert.equal(previewDemo.errorCode, 'DISALLOWED_PRODUCTION_PROJECT');

    // 11b. Preview with gen-lang-client applet project ID is rejected.
    const previewAppletId = resolveFirebaseConfig(
      {
        ...validPreviewEnv,
        VITE_FIREBASE_PROJECT_ID: 'gen-lang-client-0056807889',
        VITE_FIREBASE_AUTH_DOMAIN: 'gen-lang-client-0056807889.firebaseapp.com',
        VITE_FIREBASE_STORAGE_BUCKET: 'gen-lang-client-0056807889.firebasestorage.app',
      },
      appletConfig
    );
    assert.equal(previewAppletId.isConfigured, false);
    assert.equal(previewAppletId.environment, 'preview');
    assert.equal(previewAppletId.errorCode, 'DISALLOWED_PRODUCTION_PROJECT');

    // 11c. Preview with sandbox/test/dev project IDs or disallowed domains/buckets is rejected.
    for (const badId of ['sandbox-priya-erp', 'test-priya-erp', 'dev-priya-erp', 'priyafurniture-dev']) {
      const badPreview = resolveFirebaseConfig(
        {
          ...validPreviewEnv,
          VITE_FIREBASE_PROJECT_ID: badId,
          VITE_FIREBASE_AUTH_DOMAIN: `${badId}.firebaseapp.com`,
          VITE_FIREBASE_STORAGE_BUCKET: `${badId}.firebasestorage.app`,
        },
        appletConfig
      );
      assert.equal(badPreview.isConfigured, false, `Expected preview to reject ${badId}`);
      assert.equal(badPreview.errorCode, 'DISALLOWED_PRODUCTION_PROJECT');
    }

    const previewBadDomain = resolveFirebaseConfig(
      {
        ...validPreviewEnv,
        VITE_FIREBASE_AUTH_DOMAIN: 'test-priya.firebaseapp.com',
      },
      appletConfig
    );
    assert.equal(previewBadDomain.isConfigured, false);
    assert.equal(previewBadDomain.errorCode, 'DISALLOWED_PRODUCTION_PROJECT');

    const previewBadBucket = resolveFirebaseConfig(
      {
        ...validPreviewEnv,
        VITE_FIREBASE_STORAGE_BUCKET: 'priyafurniture-dev.firebasestorage.app',
      },
      appletConfig
    );
    assert.equal(previewBadBucket.isConfigured, false);
    assert.equal(previewBadBucket.errorCode, 'DISALLOWED_PRODUCTION_PROJECT');

    // 11d. Preview with AI Studio or sandbox/demo/test/dev database IDs is rejected.
    for (const badDbId of [
      'ai-studio-priyafurniture-5a0f27c4-078c-4755-a724-20af7d1a49c5',
      'sandbox-priya-db',
      'demo-priya-db',
    ]) {
      const previewSandboxDb = resolveFirebaseConfig(
        {
          ...validPreviewEnv,
          VITE_FIREBASE_DATABASE_ID: badDbId,
        },
        appletConfig
      );
      assert.equal(
        previewSandboxDb.isConfigured,
        false,
        `Expected preview to reject database ID ${badDbId}`
      );
      assert.equal(previewSandboxDb.environment, 'preview');
      assert.equal(previewSandboxDb.errorCode, 'DISALLOWED_PRODUCTION_PROJECT');
    }

    // 11e. Preview with valid permitted project configuration succeeds and enforces App Check.
    const validPreview = resolveFirebaseConfig(validPreviewEnv, appletConfig);
    assert.equal(validPreview.isConfigured, true);
    assert.equal(validPreview.environment, 'preview');
    assert.equal(validPreview.source, 'env');
    assert.equal(validPreview.config?.projectId, 'priyafurniture');
    assert.equal(validPreview.emulator.enabled, false);
    assert.equal(validPreview.appCheck.required, true);
    assert.equal(validPreview.appCheck.isConfigured, true);

    // 11f. Preview missing App Check site key fails closed on App Check.
    const previewMissingAppCheck = resolveFirebaseConfig(
      {
        ...validPreviewEnv,
        VITE_FIREBASE_APP_CHECK_SITE_KEY: '',
      },
      appletConfig
    );
    assert.equal(previewMissingAppCheck.appCheck.required, true);
    assert.equal(previewMissingAppCheck.appCheck.isConfigured, false);
    assert.equal(previewMissingAppCheck.appCheck.errorCode, 'MISSING_PRODUCTION_APP_CHECK_SITE_KEY');

    const previewMissingHarness = createMockSdkHarness();
    const previewMissingClient = createFirebaseClientManager(previewMissingAppCheck, {
      sdk: previewMissingHarness.sdk,
    });
    assert.equal(previewMissingClient.getFirebaseAppCheck(), null);
    assert.equal(
      previewMissingClient.getAppCheckStatus().errorCode,
      'MISSING_PRODUCTION_APP_CHECK_SITE_KEY'
    );
    assert.equal(previewMissingHarness.calls.initializeAppCheck.length, 0);
    assert.equal(previewMissingHarness.calls.errorLogs.length, 1);

    // 11g. Preview forbids App Check debug tokens.
    const previewDebugAppCheck = resolveFirebaseConfig(
      {
        ...validPreviewEnv,
        VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN: 'true',
      },
      appletConfig
    );
    assert.equal(previewDebugAppCheck.appCheck.isConfigured, false);
    assert.equal(
      previewDebugAppCheck.appCheck.errorCode,
      'APP_CHECK_DEBUG_FORBIDDEN_IN_PRODUCTION'
    );
  });

  await test('12. Vite production and preview builds strip all sandbox applet-config identifiers from bundles', async () => {
    const sandboxMarkers = [
      appletConfig.projectId,
      appletConfig.firestoreDatabaseId,
      appletConfig.apiKey,
      appletConfig.authDomain,
      appletConfig.storageBucket,
      appletConfig.oAuthClientId,
    ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
    assert.ok(sandboxMarkers.length >= 4, 'Expected sandbox markers from firebase-applet-config.json');

    function collectBundleFiles(dir: string): string[] {
      const files: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...collectBundleFiles(fullPath));
        } else if (/\.(?:js|mjs|cjs|html|css|json)$/i.test(entry.name)) {
          files.push(fullPath);
        }
      }
      return files;
    }

    const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
    const configFile = path.join(repoRoot, 'vite.config.ts');

    for (const buildMode of ['production', 'preview'] as const) {
      const tmpOutDir = fs.mkdtempSync(path.join(os.tmpdir(), `priya-sec03-${buildMode}-`));
      try {
        await viteBuild({
          configFile,
          root: repoRoot,
          mode: buildMode,
          logLevel: 'silent',
          build: {
            outDir: tmpOutDir,
            emptyOutDir: true,
            minify: false,
            sourcemap: false,
          },
        });

        const emittedFiles = collectBundleFiles(tmpOutDir);
        assert.ok(emittedFiles.length > 0, `Expected emitted bundle files for mode=${buildMode}`);

        for (const filePath of emittedFiles) {
          const content = fs.readFileSync(filePath, 'utf8');
          for (const marker of sandboxMarkers) {
            assert.ok(
              !content.includes(marker),
              `Sandbox marker leaked into ${buildMode} bundle file ${path.relative(tmpOutDir, filePath)}`
            );
          }
        }
      } finally {
        fs.rmSync(tmpOutDir, { recursive: true, force: true });
      }
    }
  });

  await test('13. Required App Check failure, missing config, or invalid config blocks Functions access fail-closed', () => {
    const validPreviewEnv: RawFirebaseEnv = {
      ...VALID_PROD_ENV,
      MODE: 'preview',
      PROD: true,
      DEV: false,
      VITE_APP_ENV: 'preview',
    };

    const assertLogsSanitized = (logs: string[], forbiddenValues: string[]) => {
      assert.ok(logs.length >= 1, 'Expected at least one sanitized App Check error log');
      for (const line of logs) {
        for (const forbidden of forbiddenValues) {
          assert.ok(
            !line.includes(forbidden),
            `Sanitized error log must not expose sensitive value "${forbidden}": ${line}`
          );
        }
      }
    };

    // 13a. Production initializeAppCheck() throws -> Functions blocked fail-closed, no retry, Auth/Firestore preserved, no debug token.
    const validProd = resolveFirebaseConfig(VALID_PROD_ENV, appletConfig);
    assert.equal(validProd.appCheck.required, true);
    const prodThrowSecret = 'secret-token-value-prod-999';
    let prodInitAttempts = 0;
    const prodThrowHarness = createMockSdkHarness();
    const prodThrowClient = createFirebaseClientManager(validProd, {
      sdk: {
        ...prodThrowHarness.sdk,
        initializeAppCheck: () => {
          prodInitAttempts += 1;
          throw new Error(
            `App Check SDK boom siteKey=${VALID_PROD_ENV.VITE_FIREBASE_APP_CHECK_SITE_KEY} token=${prodThrowSecret}`
          );
        },
      },
    });
    assert.equal(prodThrowClient.getFirebaseFunctions(), null);
    assert.equal(prodThrowClient.getFirebaseFunctions(), null);
    assert.equal(prodThrowClient.getFirebaseAppCheck(), null);
    assert.equal(prodInitAttempts, 1, 'Failed App Check initialization must not be retried in production');
    assert.equal(prodThrowHarness.calls.getFunctions, 0);
    assert.equal(prodThrowHarness.browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN, undefined);
    assert.equal(prodThrowClient.getAppCheckStatus().initialized, false);
    assert.equal(prodThrowClient.getAppCheckStatus().errorCode, 'INITIALIZATION_FAILED');
    assert.equal(prodThrowHarness.calls.errorLogs.length, 1);
    assert.ok(prodThrowClient.getFirebaseAuth(), 'Auth must remain available when Functions fail closed');
    assert.ok(prodThrowClient.getFirestoreDb(), 'Firestore must remain available when Functions fail closed');
    assertLogsSanitized(prodThrowHarness.calls.errorLogs, [
      VALID_PROD_ENV.VITE_FIREBASE_APP_CHECK_SITE_KEY!,
      VALID_PROD_ENV.VITE_FIREBASE_API_KEY!,
      prodThrowSecret,
    ]);

    // 13b. Preview initializeAppCheck() throws -> Functions blocked fail-closed, no retry, Auth/Firestore preserved, no debug token.
    const validPreview = resolveFirebaseConfig(validPreviewEnv, appletConfig);
    assert.equal(validPreview.appCheck.required, true);
    const previewThrowSecret = 'secret-token-value-preview-888';
    let previewInitAttempts = 0;
    const previewThrowHarness = createMockSdkHarness();
    const previewThrowClient = createFirebaseClientManager(validPreview, {
      sdk: {
        ...previewThrowHarness.sdk,
        initializeAppCheck: () => {
          previewInitAttempts += 1;
          throw new Error(
            `Preview App Check boom siteKey=${validPreviewEnv.VITE_FIREBASE_APP_CHECK_SITE_KEY} token=${previewThrowSecret}`
          );
        },
      },
    });
    assert.equal(previewThrowClient.getFirebaseFunctions(), null);
    assert.equal(previewThrowClient.getFirebaseFunctions(), null);
    assert.equal(previewThrowClient.getFirebaseAppCheck(), null);
    assert.equal(previewInitAttempts, 1, 'Failed App Check initialization must not be retried in preview');
    assert.equal(previewThrowHarness.calls.getFunctions, 0);
    assert.equal(previewThrowHarness.browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN, undefined);
    assert.equal(previewThrowClient.getAppCheckStatus().initialized, false);
    assert.equal(previewThrowClient.getAppCheckStatus().errorCode, 'INITIALIZATION_FAILED');
    assert.equal(previewThrowHarness.calls.errorLogs.length, 1);
    assert.ok(previewThrowClient.getFirebaseAuth(), 'Auth must remain available in preview when Functions fail closed');
    assert.ok(previewThrowClient.getFirestoreDb(), 'Firestore must remain available in preview when Functions fail closed');
    assertLogsSanitized(previewThrowHarness.calls.errorLogs, [
      validPreviewEnv.VITE_FIREBASE_APP_CHECK_SITE_KEY!,
      validPreviewEnv.VITE_FIREBASE_API_KEY!,
      previewThrowSecret,
    ]);

    // 13c. Missing or invalid required App Check configuration blocks Functions access in production and preview.
    const secretDebugToken = 'debug-secret-uuid-1234567890';
    const invalidRequiredCases: Array<{ label: string; env: RawFirebaseEnv }> = [
      {
        label: 'Production missing App Check site key',
        env: { ...VALID_PROD_ENV, VITE_FIREBASE_APP_CHECK_SITE_KEY: '' },
      },
      {
        label: 'Production invalid App Check provider',
        env: { ...VALID_PROD_ENV, VITE_FIREBASE_APP_CHECK_PROVIDER: 'recaptcha-v2' },
      },
      {
        label: 'Production forbidden debug token',
        env: { ...VALID_PROD_ENV, VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN: secretDebugToken },
      },
      {
        label: 'Preview missing App Check site key',
        env: { ...validPreviewEnv, VITE_FIREBASE_APP_CHECK_SITE_KEY: '' },
      },
      {
        label: 'Preview invalid App Check provider',
        env: { ...validPreviewEnv, VITE_FIREBASE_APP_CHECK_PROVIDER: 'unsupported-provider' },
      },
      {
        label: 'Preview forbidden debug token',
        env: { ...validPreviewEnv, VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN: secretDebugToken },
      },
    ];

    for (const tc of invalidRequiredCases) {
      const resolved = resolveFirebaseConfig(tc.env, appletConfig);
      assert.equal(resolved.isConfigured, true, `Base Firebase config should resolve for: ${tc.label}`);
      assert.equal(resolved.appCheck.required, true, `App Check must be required for: ${tc.label}`);
      assert.equal(resolved.appCheck.isConfigured, false, `App Check must be unconfigured for: ${tc.label}`);

      const harness = createMockSdkHarness();
      const client = createFirebaseClientManager(resolved, { sdk: harness.sdk });
      assert.equal(client.getFirebaseFunctions(), null, `Functions must fail closed for: ${tc.label}`);
      assert.equal(client.getFirebaseFunctions(), null, `Repeated Functions call must remain blocked for: ${tc.label}`);
      assert.equal(harness.calls.getFunctions, 0, `getFunctions must not be invoked for: ${tc.label}`);
      assert.equal(harness.calls.initializeAppCheck.length, 0);
      assert.equal(harness.browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN, undefined);
      assert.equal(harness.calls.errorLogs.length, 1);
      assertLogsSanitized(harness.calls.errorLogs, [
        VALID_PROD_ENV.VITE_FIREBASE_APP_CHECK_SITE_KEY!,
        VALID_PROD_ENV.VITE_FIREBASE_API_KEY!,
        secretDebugToken,
      ]);
    }

    // 13d. Non-browser runtime where required App Check cannot initialize also blocks Functions fail-closed.
    const noBrowserHarness = createMockSdkHarness();
    const noBrowserClient = createFirebaseClientManager(validProd, {
      sdk: {
        ...noBrowserHarness.sdk,
        getBrowserGlobal: () => null,
      },
    });
    assert.equal(noBrowserClient.getFirebaseFunctions(), null);
    assert.equal(noBrowserHarness.calls.getFunctions, 0);
    assert.equal(noBrowserHarness.calls.errorLogs.length, 1);
    assertLogsSanitized(noBrowserHarness.calls.errorLogs, [
      VALID_PROD_ENV.VITE_FIREBASE_APP_CHECK_SITE_KEY!,
      VALID_PROD_ENV.VITE_FIREBASE_API_KEY!,
    ]);

    // 13e. Valid production and preview App Check still permit Functions initialization with zero debug tokens.
    const validProdHarness = createMockSdkHarness();
    const validProdClient = createFirebaseClientManager(validProd, { sdk: validProdHarness.sdk });
    const prodFn1 = validProdClient.getFirebaseFunctions();
    const prodFn2 = validProdClient.getFirebaseFunctions();
    assert.ok(prodFn1);
    assert.strictEqual(prodFn1, prodFn2);
    assert.equal(validProdHarness.calls.initializeAppCheck.length, 1);
    assert.equal(validProdHarness.calls.getFunctions, 1);
    assert.equal(validProdHarness.browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN, undefined);
    assert.equal(validProdClient.getAppCheckStatus().initialized, true);
    assert.equal(validProdHarness.calls.errorLogs.length, 0);

    const validPreviewHarness = createMockSdkHarness();
    const validPreviewClient = createFirebaseClientManager(validPreview, {
      sdk: validPreviewHarness.sdk,
    });
    const previewFn = validPreviewClient.getFirebaseFunctions();
    assert.ok(previewFn);
    assert.equal(validPreviewHarness.calls.initializeAppCheck.length, 1);
    assert.equal(validPreviewHarness.calls.getFunctions, 1);
    assert.equal(validPreviewHarness.browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN, undefined);
    assert.equal(validPreviewClient.getAppCheckStatus().initialized, true);
    assert.equal(validPreviewHarness.calls.errorLogs.length, 0);

    // 13f. Development, test, and emulator behavior remains unchanged (App Check optional).
    const devResolved = resolveFirebaseConfig(VALID_DEV_ENV, appletConfig);
    assert.equal(devResolved.appCheck.required, false);
    const devHarness = createMockSdkHarness();
    const devClient = createFirebaseClientManager(devResolved, { sdk: devHarness.sdk });
    assert.equal(devClient.getFirebaseAppCheck(), null);
    assert.ok(devClient.getFirebaseFunctions());
    assert.equal(devHarness.calls.getFunctions, 1);
    assert.equal(devHarness.calls.connectFunctionsEmulator.length, 0);

    const testEnvResolved = resolveFirebaseConfig(
      {
        ...VALID_DEV_ENV,
        MODE: 'test',
        DEV: false,
        PROD: false,
        VITE_APP_ENV: 'test',
      },
      appletConfig
    );
    assert.equal(testEnvResolved.environment, 'test');
    assert.equal(testEnvResolved.appCheck.required, false);
    const testEnvHarness = createMockSdkHarness();
    const testEnvClient = createFirebaseClientManager(testEnvResolved, { sdk: testEnvHarness.sdk });
    assert.equal(testEnvClient.getFirebaseAppCheck(), null);
    assert.ok(testEnvClient.getFirebaseFunctions());
    assert.equal(testEnvHarness.calls.getFunctions, 1);
    assert.equal(testEnvHarness.calls.connectFunctionsEmulator.length, 0);

    const emulatorResolved = resolveFirebaseConfig(
      {
        MODE: 'development',
        DEV: true,
        VITE_USE_FIREBASE_EMULATORS: 'true',
        VITE_FIREBASE_PROJECT_ID: 'demo-priya-furniture',
      },
      appletConfig
    );
    assert.equal(emulatorResolved.appCheck.required, false);
    const emulatorHarness = createMockSdkHarness();
    const emulatorClient = createFirebaseClientManager(emulatorResolved, {
      sdk: emulatorHarness.sdk,
    });
    assert.equal(emulatorClient.getFirebaseAppCheck(), null);
    assert.ok(emulatorClient.getFirebaseFunctions());
    assert.equal(emulatorHarness.calls.getFunctions, 1);
    assert.deepEqual(emulatorHarness.calls.connectFunctionsEmulator, [
      { host: '127.0.0.1', port: 5001 },
    ]);
  });

  console.log(`\nALL ${passed} SEC-03 FIREBASE ENVIRONMENT ISOLATION & APP CHECK TESTS PASSED!`);
}

runTests().catch((error) => {
  console.error('\nSEC-03 TEST SUITE FAILED:', error);
  process.exit(1);
});
