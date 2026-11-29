import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export const DEFAULT_FUNCTIONS_REGION = 'asia-south1';

/**
 * Resolves the configured Cloud Functions deployment region.
 */
export function getFunctionsRegion(): string {
  const configured = process.env.FUNCTIONS_REGION?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_FUNCTIONS_REGION;
}

/**
 * Resolves the configured Firestore database ID.
 * Returns `undefined` when targeting the standard `(default)` database.
 */
export function getConfiguredFirestoreDatabaseId(): string | undefined {
  const raw = process.env.FIRESTORE_DATABASE_ID?.trim();
  if (!raw || raw === '(default)') {
    return undefined;
  }
  return raw;
}

/**
 * Initializes Firebase Admin SDK once using Application Default Credentials (ADC).
 * Never loads or requires committed service account key files.
 */
export function getAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }
  return initializeApp();
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminFirestore(): Firestore {
  const app = getAdminApp();
  const databaseId = getConfiguredFirestoreDatabaseId();
  return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
}
