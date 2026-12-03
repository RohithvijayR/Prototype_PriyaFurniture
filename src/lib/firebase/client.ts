import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
  initializeAppCheck,
  type AppCheck,
} from 'firebase/app-check';
import { Auth, getAuth } from 'firebase/auth';
import {
  Firestore,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
  type Functions,
} from 'firebase/functions';
import { resolvedFirebaseConfig } from './config';

const DEFAULT_FUNCTIONS_REGION = 'asia-south1';
const APP_CHECK_PLACEHOLDER_MARKERS = new Set([
  'your_recaptcha_site_key',
  'your_app_check_site_key',
  'placeholder',
]);

let cachedApp: FirebaseApp | null = null;
let cachedAppCheck: AppCheck | null = null;
let appCheckInitAttempted = false;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;
let cachedFunctions: Functions | null = null;
let connectionTested = false;

export function getConfiguredFunctionsRegion(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION ?? '').trim()
      : '';
  return configured || DEFAULT_FUNCTIONS_REGION;
}

function getConfiguredAppCheckSiteKey(): string {
  if (typeof import.meta === 'undefined' || !import.meta.env) {
    return '';
  }
  const raw = String(import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY ?? '').trim();
  if (!raw || APP_CHECK_PLACEHOLDER_MARKERS.has(raw.toLowerCase())) {
    return '';
  }
  return raw;
}

function getConfiguredAppCheckProvider(): 'recaptcha-v3' | 'recaptcha-enterprise' {
  if (typeof import.meta === 'undefined' || !import.meta.env) {
    return 'recaptcha-v3';
  }
  const raw = String(import.meta.env.VITE_FIREBASE_APP_CHECK_PROVIDER ?? '')
    .trim()
    .toLowerCase();
  return raw === 'recaptcha-enterprise' ? 'recaptcha-enterprise' : 'recaptcha-v3';
}

function configureDevAppCheckDebugTokenIfAllowed(): void {
  if (typeof window === 'undefined' || typeof import.meta === 'undefined' || !import.meta.env) {
    return;
  }
  // Security safeguard: debug tokens are NEVER enabled in production builds.
  if (!import.meta.env.DEV) {
    return;
  }
  const rawDebugToken = String(import.meta.env.VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN ?? '').trim();
  if (!rawDebugToken || rawDebugToken.toLowerCase() === 'false') {
    return;
  }
  const globalScope = window as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean };
  globalScope.FIREBASE_APPCHECK_DEBUG_TOKEN =
    rawDebugToken.toLowerCase() === 'true' ? true : rawDebugToken;
}

/**
 * Safely initializes Firebase App Check once in browser contexts when
 * `VITE_FIREBASE_APP_CHECK_SITE_KEY` is configured. Supports both reCAPTCHA v3
 * (default) and reCAPTCHA Enterprise providers with automatic token refresh.
 */
export function getFirebaseAppCheck(): AppCheck | null {
  if (typeof window === 'undefined') {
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

  const siteKey = getConfiguredAppCheckSiteKey();
  if (!siteKey) {
    return null;
  }

  appCheckInitAttempted = true;
  try {
    configureDevAppCheckDebugTokenIfAllowed();
    const providerType = getConfiguredAppCheckProvider();
    const provider =
      providerType === 'recaptcha-enterprise'
        ? new ReCaptchaEnterpriseProvider(siteKey)
        : new ReCaptchaV3Provider(siteKey);

    cachedAppCheck = initializeAppCheck(app, {
      provider,
      isTokenAutoRefreshEnabled: true,
    });
  } catch {
    // Degrade safely without breaking storefront rendering; backend App Check enforcement
    // remains the authoritative security boundary.
    cachedAppCheck = null;
  }

  return cachedAppCheck;
}

export function getFirebaseApp(): FirebaseApp | null {
  if (!resolvedFirebaseConfig.isConfigured || !resolvedFirebaseConfig.config) {
    return null;
  }

  if (!cachedApp) {
    cachedApp =
      getApps().length > 0 ? getApp() : initializeApp(resolvedFirebaseConfig.config);
  }

  return cachedApp;
}

export function getFirestoreDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app || !resolvedFirebaseConfig.config) {
    return null;
  }

  if (!cachedDb) {
    const databaseId = resolvedFirebaseConfig.config.firestoreDatabaseId;
    try {
      // Auto-detect long polling improves reliability inside preview iframes,
      // strict corporate networks, and mobile proxies where raw WebChannel streams abort.
      cachedDb = databaseId
        ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, databaseId)
        : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
    } catch {
      cachedDb = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    }
  }

  return cachedDb;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) {
    return null;
  }

  if (!cachedAuth) {
    cachedAuth = getAuth(app);
  }

  return cachedAuth;
}

export function getFirebaseFunctions(): Functions | null {
  const app = getFirebaseApp();
  if (!app) {
    return null;
  }

  // Ensure App Check is initialized prior to callable invocation so Firebase SDK
  // automatically attaches the `X-Firebase-AppCheck` header on supported endpoints.
  getFirebaseAppCheck();

  if (!cachedFunctions) {
    cachedFunctions = getFunctions(app, getConfiguredFunctionsRegion());
    const useEmulators =
      typeof import.meta !== 'undefined' &&
      import.meta.env &&
      String(import.meta.env.VITE_USE_FIREBASE_EMULATORS ?? '').toLowerCase() === 'true';
    if (useEmulators) {
      const rawPort = Number(import.meta.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT ?? 5001);
      const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 5001;
      connectFunctionsEmulator(cachedFunctions, '127.0.0.1', port);
    }
  }

  return cachedFunctions;
}

export function isFirebaseReady(): boolean {
  return getFirestoreDb() !== null;
}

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
