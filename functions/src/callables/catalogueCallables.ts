import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore, getBaseCallableOptions } from '../config/firebase';
import { extractSafeStoreErrorDiagnostics } from '../services/quotationRateLimiter';

import {
  VALID_PRODUCT_CATEGORIES as VALID_PUBLIC_CATEGORIES,
  sanitizePublicProductDoc,
  type ProductCategoryId as PublicProductCategoryId,
  type PublicCatalogueOverrideRecord,
} from '../services/productCatalogueValidation';

export {
  VALID_PUBLIC_CATEGORIES,
  sanitizePublicProductDoc,
  type PublicCatalogueOverrideRecord,
  type PublicProductCategoryId,
};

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
