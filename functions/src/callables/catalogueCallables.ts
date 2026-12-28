import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore, getBaseCallableOptions } from '../config/firebase';
import { extractSafeStoreErrorDiagnostics } from '../services/quotationRateLimiter';

export interface PublicCatalogueOverrideRecord {
  id: string;
  slug: string;
  productCode: string;
  categoryId: 'pedicure-manicure' | 'barber-chairs' | 'hairwash-stations' | 'facial-beds';
  categoryLabel: string;
  name: string;
  description: string;
  features: string[];
  specifications: Array<{ label: string; value: string }>;
  imagePaths: string[];
  indicativeBaseRateInr: number | null;
  pricingMode: 'indicative_starting_from' | 'quote_only';
  isCustomizable: boolean;
  customizationOptions: string[];
  isActive: boolean;
  featured: boolean;
}

const VALID_CATEGORIES = new Set<PublicCatalogueOverrideRecord['categoryId']>([
  'pedicure-manicure',
  'barber-chairs',
  'hairwash-stations',
  'facial-beds',
]);

function cleanStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizePublicProductDoc(
  docId: string,
  raw: Record<string, unknown>
): PublicCatalogueOverrideRecord | null {
  const categoryId = cleanStr(raw.categoryId, 40) as PublicCatalogueOverrideRecord['categoryId'];
  const productCode = cleanStr(raw.productCode, 32).toUpperCase();
  const name = cleanStr(raw.name, 180);
  if (!VALID_CATEGORIES.has(categoryId) || !productCode || !name) {
    return null;
  }

  const rate =
    typeof raw.indicativeBaseRateInr === 'number' &&
    Number.isFinite(raw.indicativeBaseRateInr) &&
    raw.indicativeBaseRateInr >= 0
      ? Math.round(raw.indicativeBaseRateInr)
      : null;

  const features = Array.isArray(raw.features)
    ? raw.features.map((f) => cleanStr(f, 240)).filter(Boolean).slice(0, 20)
    : [];
  const specifications = Array.isArray(raw.specifications)
    ? raw.specifications
        .map((s) => {
          const obj = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
          return {
            label: cleanStr(obj.label, 80),
            value: cleanStr(obj.value, 160),
          };
        })
        .filter((s) => s.label && s.value)
        .slice(0, 20)
    : [];
  const customizationOptions = Array.isArray(raw.customizationOptions)
    ? raw.customizationOptions.map((o) => cleanStr(o, 160)).filter(Boolean).slice(0, 20)
    : [];
  const imagePaths = Array.isArray(raw.imagePaths)
    ? raw.imagePaths
        .map((p) => cleanStr(p, 300))
        .filter((p) => p.startsWith('/assets/catalogue/'))
        .slice(0, 12)
    : [];

  return {
    id: docId,
    slug: cleanStr(raw.slug, 128) || docId,
    productCode,
    categoryId,
    categoryLabel: cleanStr(raw.categoryLabel, 120) || categoryId,
    name,
    description: cleanStr(raw.description, 2000),
    features,
    specifications,
    imagePaths,
    indicativeBaseRateInr: rate,
    pricingMode: rate === null ? 'quote_only' : 'indicative_starting_from',
    isCustomizable: raw.isCustomizable !== false,
    customizationOptions,
    isActive: raw.isActive !== false,
    featured: Boolean(raw.featured),
  };
}

export type PublicCatalogueErrorStage =
  | 'admin_firestore_init'
  | 'firestore_query'
  | 'sanitize_docs';

export function toPublicCatalogueHttpsError(
  error: unknown,
  logError: (eventName: string, payload: Record<string, unknown>) => void = logger.error,
  stage?: PublicCatalogueErrorStage
): HttpsError {
  if (error instanceof HttpsError) {
    return error;
  }
  logError('public_catalogue_callable_error', {
    source: 'list_public_catalogue_overrides',
    ...(stage ? { stage } : {}),
    ...extractSafeStoreErrorDiagnostics(error),
  });
  return new HttpsError(
    'internal',
    'Unable to load live catalogue updates right now.'
  );
}

/**
 * Public read-only callable returning sanitized Admin-managed product overrides
 * and additions from `/products` so the storefront reflects Admin catalogue edits
 * while keeping direct Firestore client SDK access strictly default-deny.
 */
export const listPublicCatalogueOverrides = onCall(
  {
    ...getBaseCallableOptions(),
    invoker: 'public' as const,
  },
  async (): Promise<{ items: PublicCatalogueOverrideRecord[] }> => {
    let stage: PublicCatalogueErrorStage = 'admin_firestore_init';
    try {
      const db = getAdminFirestore();
      stage = 'firestore_query';
      const snap = await db.collection('products').limit(500).get();
      stage = 'sanitize_docs';
      const items: PublicCatalogueOverrideRecord[] = [];
      for (const docSnap of snap.docs) {
        const sanitized = sanitizePublicProductDoc(
          docSnap.id,
          (docSnap.data() ?? {}) as Record<string, unknown>
        );
        if (sanitized) {
          items.push(sanitized);
        }
      }
      return { items };
    } catch (error) {
      throw toPublicCatalogueHttpsError(error, logger.error, stage);
    }
  }
);
