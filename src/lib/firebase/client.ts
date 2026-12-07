import { FirebaseApp, getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
  initializeAppCheck,
  type AppCheck,
  type AppCheckOptions,
} from 'firebase/app-check';
import { Auth, connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  Firestore,
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type FirestoreSettings,
} from 'firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
  type Functions,
} from 'firebase/functions';
import {
  isDemoProjectId,
  isLocalEmulatorHost,
  resolvedFirebaseConfig,
  type AppCheckConfigErrorCode,
  type AppCheckProviderType,
  type ResolvedFirebaseConfig,
} from './config';

const DEFAULT_FUNCTIONS_REGION = 'asia-south1';

export interface AppCheckRuntimeStatus {
  required: boolean;
  initialized: boolean;
  provider: AppCheckProviderType | null;
  errorCode: AppCheckConfigErrorCode | 'INITIALIZATION_FAILED' | null;
  error: string | null;
}

export interface FirebaseClientSdkPorts {
  getApps: () => FirebaseApp[];
  getApp: () => FirebaseApp;
  initializeApp: (options: FirebaseOptions) => FirebaseApp;
  getAuth: (app: FirebaseApp) => Auth;
  connectAuthEmulator: (auth: Auth, url: string, options?: { disableWarnings: boolean }) => void;
  initializeFirestore: (
    app: FirebaseApp,
    settings: FirestoreSettings,
    databaseId?: string
  ) => Firestore;
  getFirestore: (app: FirebaseApp, databaseId?: string) => Firestore;
  connectFirestoreEmulator: (db: Firestore, host: string, port: number) => void;
  getFunctions: (app: FirebaseApp, regionOrCustomDomain?: string) => Functions;
  connectFunctionsEmulator: (functions: Functions, host: string, port: number) => void;
  createAppCheckProvider: (
    providerType: AppCheckProviderType,
    siteKey: string
  ) => AppCheckOptions['provider'];
  initializeAppCheck: (app: FirebaseApp, options: AppCheckOptions) => AppCheck;
  getBrowserGlobal: () => Record<string, unknown> | null;
  onErrorLog: (message: string) => void;
}

export interface FirebaseClientManager {
  getFirebaseApp: () => FirebaseApp | null;
  getFirestoreDb: () => Firestore | null;
  getFirebaseAuth: () => Auth | null;
  getFirebaseFunctions: () => Functions | null;
  getFirebaseAppCheck: () => AppCheck | null;
  getAppCheckStatus: () => AppCheckRuntimeStatus;
  isFirebaseReady: () => boolean;
  getConfiguredFunctionsRegion: () => string;
}

const defaultSdkPorts: FirebaseClientSdkPorts = {
  getApps,
  getApp,
  initializeApp,
  getAuth,
  connectAuthEmulator,
  initializeFirestore: (app, settings, databaseId) =>
    databaseId
      ? initializeFirestore(app, settings, databaseId)
      : initializeFirestore(app, settings),
  getFirestore: (app, databaseId) =>
    databaseId ? getFirestore(app, databaseId) : getFirestore(app),
  connectFirestoreEmulator,
  getFunctions,
  connectFunctionsEmulator,
  createAppCheckProvider: (providerType, siteKey) =>
    providerType === 'recaptcha-enterprise'
      ? new ReCaptchaEnterpriseProvider(siteKey)
      : new ReCaptchaV3Provider(siteKey),
  initializeAppCheck,
  getBrowserGlobal: () =>
    typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : null,
  onErrorLog: (message) => {
    console.error(message);
  },
};

export function getConfiguredFunctionsRegion(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION ?? '').trim()
      : '';
  return configured || DEFAULT_FUNCTIONS_REGION;
}

/**
 * Creates an isolated, singleton-enforcing Firebase client manager bound to a resolved
 * configuration. Prevents duplicate SDK initialization, blocks cross-project app reuse,
 * wires all three emulators (Auth, Firestore, Functions) together in emulator mode, and
 * enforces production App Check safeguards without exposing secrets or raw config values.
 */
export function createFirebaseClientManager(
  resolved: ResolvedFirebaseConfig,
  options?: {
    functionsRegion?: string;
    sdk?: Partial<FirebaseClientSdkPorts>;
  }
): FirebaseClientManager {
  const sdk: FirebaseClientSdkPorts = {
    ...defaultSdkPorts,
    ...(options?.sdk ?? {}),
  };

  const functionsRegion =
    (options?.functionsRegion ?? '').trim() || getConfiguredFunctionsRegion();

  let cachedApp: FirebaseApp | null = null;
  let cachedAppCheck: AppCheck | null = null;
  let appCheckInitAttempted = false;
  let appCheckInitFailed = false;
  let cachedDb: Firestore | null = null;
  let cachedAuth: Auth | null = null;
  let cachedFunctions: Functions | null = null;
  let authEmulatorConnected = false;
  let firestoreEmulatorConnected = false;
  let functionsEmulatorConnected = false;
  let configErrorLogged = false;
  let appCheckErrorLogged = false;

  function logConfigFailureOnce(message: string): void {
    if (configErrorLogged) return;
    configErrorLogged = true;
    sdk.onErrorLog(message);
  }

  function logAppCheckFailureOnce(message: string): void {
    if (appCheckErrorLogged) return;
    appCheckErrorLogged = true;
    sdk.onErrorLog(message);
  }

  function canConnectEmulators(): boolean {
    if (!resolved.emulator.enabled || !resolved.config) {
      return false;
    }
    // Defense-in-depth: emulator wiring is structurally impossible outside explicit local emulator mode.
    if (resolved.environment !== 'emulator') {
      return false;
    }
    if (!isLocalEmulatorHost(resolved.emulator.host)) {
      return false;
    }
    if (!isDemoProjectId(resolved.config.projectId)) {
      return false;
    }
    return true;
  }

  function getFirebaseApp(): FirebaseApp | null {
    if (!resolved.isConfigured || !resolved.config) {
      if (
        (resolved.environment === 'production' || resolved.environment === 'preview') &&
        resolved.error
      ) {
        logConfigFailureOnce(
          `[FirebaseConfig] Failed closed in ${resolved.environment} (${resolved.errorCode ?? 'UNCONFIGURED'}): ${resolved.error}`
        );
      }
      return null;
    }

    if (cachedApp) {
      return cachedApp;
    }

    const existingApps = sdk.getApps();
    if (existingApps.length > 0) {
      const existingDefaultApp = sdk.getApp();
      const existingProjectId = String(existingDefaultApp.options?.projectId ?? '').trim();
      if (existingProjectId !== resolved.config.projectId) {
        logConfigFailureOnce(
          `[FirebaseConfig] Refusing to reuse an existing Firebase app with missing or mismatched projectId in ${resolved.environment}.`
        );
        return null;
      }
      cachedApp = existingDefaultApp;
      return cachedApp;
    }

    cachedApp = sdk.initializeApp(resolved.config);
    return cachedApp;
  }

  function getFirebaseAppCheck(): AppCheck | null {
    const browserGlobal = sdk.getBrowserGlobal();
    if (!browserGlobal) {
      return null;
    }
    if (cachedAppCheck) {
      return cachedAppCheck;
    }
    if (appCheckInitAttempted) {
      return null;
    }

    const app = getFirebaseApp();
    if (!app) {
      return null;
    }

    const appCheckConfig = resolved.appCheck;

    if (appCheckConfig.error) {
      appCheckInitAttempted = true;
      logAppCheckFailureOnce(
        `[FirebaseAppCheck] App Check configuration error (${appCheckConfig.errorCode ?? 'INVALID'}): ${appCheckConfig.error}`
      );
      return null;
    }

    if (!appCheckConfig.isConfigured || !appCheckConfig.siteKey || !appCheckConfig.provider) {
      return null;
    }

    appCheckInitAttempted = true;
    try {
      // Security safeguard: debug tokens are NEVER attached in production or preview builds.
      if (
        appCheckConfig.debugToken !== null &&
        resolved.environment !== 'production' &&
        resolved.environment !== 'preview'
      ) {
        browserGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN = appCheckConfig.debugToken;
      }

      const provider = sdk.createAppCheckProvider(appCheckConfig.provider, appCheckConfig.siteKey);
      const initializedAppCheck = sdk.initializeAppCheck(app, {
        provider,
        isTokenAutoRefreshEnabled: true,
      });
      if (!initializedAppCheck) {
        throw new Error('App Check SDK returned an empty instance.');
      }
      cachedAppCheck = initializedAppCheck;
    } catch {
      appCheckInitFailed = true;
      cachedAppCheck = null;
      if (resolved.environment === 'production' || resolved.environment === 'preview') {
        logAppCheckFailureOnce(
          `[FirebaseAppCheck] Failed to initialize Firebase App Check in ${resolved.environment}.`
        );
      }
    }

    return cachedAppCheck;
  }

  function getAppCheckStatus(): AppCheckRuntimeStatus {
    const cfg = resolved.appCheck;
    if (appCheckInitFailed) {
      return {
        required: cfg.required,
        initialized: false,
        provider: cfg.provider,
        errorCode: 'INITIALIZATION_FAILED',
        error: 'Firebase App Check failed to initialize.',
      };
    }

    return {
      required: cfg.required,
      initialized: cachedAppCheck !== null,
      provider: cfg.provider,
      errorCode: cfg.errorCode,
      error: cfg.error,
    };
  }

  function getFirestoreDb(): Firestore | null {
    const app = getFirebaseApp();
    if (!app || !resolved.config) {
      return null;
    }

    if (!cachedDb) {
      const databaseId = canConnectEmulators()
        ? undefined
        : resolved.config.firestoreDatabaseId;
      try {
        // Auto-detect long polling improves reliability inside preview iframes,
        // strict corporate networks, and mobile proxies where raw WebChannel streams abort.
        cachedDb = sdk.initializeFirestore(
          app,
          { experimentalAutoDetectLongPolling: true },
          databaseId
        );
      } catch {
        cachedDb = sdk.getFirestore(app, databaseId);
      }
    }

    if (canConnectEmulators() && !firestoreEmulatorConnected) {
      firestoreEmulatorConnected = true;
      sdk.connectFirestoreEmulator(
        cachedDb,
        resolved.emulator.host,
        resolved.emulator.firestorePort
      );
    }

    return cachedDb;
  }

  function getFirebaseAuth(): Auth | null {
    const app = getFirebaseApp();
    if (!app) {
      return null;
    }

    if (!cachedAuth) {
      cachedAuth = sdk.getAuth(app);
    }

    if (canConnectEmulators() && !authEmulatorConnected) {
      authEmulatorConnected = true;
      const hostForUrl =
        resolved.emulator.host === '::1' ? '[::1]' : resolved.emulator.host;
      sdk.connectAuthEmulator(
        cachedAuth,
        `http://${hostForUrl}:${resolved.emulator.authPort}`,
        { disableWarnings: true }
      );
    }

    return cachedAuth;
  }

  function getFirebaseFunctions(): Functions | null {
    const app = getFirebaseApp();
    if (!app) {
      return null;
    }

    // Ensure App Check is initialized prior to callable invocation so Firebase SDK
    // automatically attaches the `X-Firebase-AppCheck` header on supported endpoints.
    // Fail closed in environments where App Check is required (production and preview).
    const appCheck = getFirebaseAppCheck();
    if (resolved.appCheck.required && !appCheck) {
      logAppCheckFailureOnce(
        `[FirebaseAppCheck] Blocking Firebase Functions initialization in ${resolved.environment} because required App Check is unavailable (${getAppCheckStatus().errorCode ?? 'UNINITIALIZED'}).`
      );
      return null;
    }

    if (!cachedFunctions) {
      cachedFunctions = sdk.getFunctions(app, functionsRegion);
    }

    if (canConnectEmulators() && !functionsEmulatorConnected) {
      functionsEmulatorConnected = true;
      sdk.connectFunctionsEmulator(
        cachedFunctions,
        resolved.emulator.host,
        resolved.emulator.functionsPort
      );
    }

    return cachedFunctions;
  }

  function isFirebaseReady(): boolean {
    return getFirestoreDb() !== null;
  }

  return {
    getFirebaseApp,
    getFirestoreDb,
    getFirebaseAuth,
    getFirebaseFunctions,
    getFirebaseAppCheck,
    getAppCheckStatus,
    isFirebaseReady,
    getConfiguredFunctionsRegion: () => functionsRegion,
  };
}

const defaultClientManager = createFirebaseClientManager(resolvedFirebaseConfig);

export function getFirebaseApp(): FirebaseApp | null {
  return defaultClientManager.getFirebaseApp();
}

export function getFirebaseAppCheck(): AppCheck | null {
  return defaultClientManager.getFirebaseAppCheck();
}

export function getAppCheckStatus(): AppCheckRuntimeStatus {
  return defaultClientManager.getAppCheckStatus();
}

export function getFirestoreDb(): Firestore | null {
  return defaultClientManager.getFirestoreDb();
}

export function getFirebaseAuth(): Auth | null {
  return defaultClientManager.getFirebaseAuth();
}

export function getFirebaseFunctions(): Functions | null {
  return defaultClientManager.getFirebaseFunctions();
}

export function isFirebaseReady(): boolean {
  return defaultClientManager.isFirebaseReady();
}

let connectionTested = false;

/**
 * Lightweight startup check verifying Firestore reachability when Firebase is configured.
 * A permission-denied response on /test/connection confirms the client reached Firestore
 * online; retries once on transient iframe/transport hiccups before reporting an offline
 * configuration error.
 */
export async function verifyFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  getFirebaseAppCheck();

  const db = getFirestoreDb();
  if (!db) return;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return;
    } catch (error) {
      const isOfflineErr =
        error instanceof Error && error.message.includes('the client is offline');
      if (!isOfflineErr) {
        // Permission-denied or not-found confirms Firestore backend is reachable.
        return;
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      console.error('Please check your Firebase configuration.');
    }
  }
}
