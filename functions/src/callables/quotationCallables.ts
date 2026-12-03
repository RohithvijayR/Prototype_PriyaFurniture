import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore, getFunctionsRegion } from '../config/firebase';
import {
  LocalRateLimitBlockCache,
  QuotationSubmissionError,
  QuotationSubmissionService,
  createFirestoreQuotationStorePort,
  loadQuotationRateLimitConfig,
  type QuotationOperationalLogEvent,
} from '../services/quotationRateLimiter';

const PUBLIC_QUOTATION_CALLABLE_OPTIONS = {
  region: getFunctionsRegion(),
  maxInstances: 10,
  invoker: 'public' as const,
  // SEC-02: Enforce Firebase App Check exclusively on the public quotation submission callable
  // to block automated bots while keeping legitimate anonymous storefront submissions functional.
  enforceAppCheck: true,
};

const runtimeConfig = loadQuotationRateLimitConfig();
const runtimeLocalBlockCache = new LocalRateLimitBlockCache(runtimeConfig.maxLocalTrackedKeys);

function runtimeOperationalLogger(event: QuotationOperationalLogEvent): void {
  logger.warn(event.event, event);
}

function createRuntimeService(): QuotationSubmissionService {
  const store = createFirestoreQuotationStorePort(getAdminFirestore());
  return new QuotationSubmissionService({
    store,
    config: runtimeConfig,
    localBlockCache: runtimeLocalBlockCache,
    logger: runtimeOperationalLogger,
  });
}

function toQuotationHttpsError(error: unknown): HttpsError {
  if (error instanceof HttpsError) {
    return error;
  }
  if (error instanceof QuotationSubmissionError) {
    switch (error.code) {
      case 'RATE_LIMITED':
        return new HttpsError('resource-exhausted', error.message);
      case 'ALREADY_EXISTS':
        return new HttpsError('already-exists', error.message);
      case 'PERMISSION_DENIED':
        return new HttpsError(
          'permission-denied',
          error.message,
          error.reasonCode ? { reasonCode: error.reasonCode } : undefined
        );
      case 'INVALID_ARGUMENT':
        return new HttpsError(
          'invalid-argument',
          error.message,
          error.reasonCode ? { reasonCode: error.reasonCode } : undefined
        );
      case 'INTERNAL':
      default:
        return new HttpsError('internal', error.message);
    }
  }
  return new HttpsError(
    'internal',
    'Unable to persist the quotation request right now. Please try again shortly.'
  );
}

/**
 * Trusted server-side entry point for creating `/quotationRequests/{quotationRequestId}`.
 *
 * - Supports both anonymous storefront visitors (`request.auth == undefined` -> `userId = null`)
 *   and authenticated customers (`userId = request.auth.uid`).
 * - Enforces Firebase App Check (`enforceAppCheck: true`) before handler execution.
 * - Enforces payload size bounds, strict 18-key + 1..10 product validation, atomic
 *   Firestore transactional rate limiting (keyed on hashed UID / server-observed IP),
 *   and atomic `create()` duplicate-ID protection.
 */
export const submitQuotationRequest = onCall(
  PUBLIC_QUOTATION_CALLABLE_OPTIONS,
  async (request) => {
    const service = createRuntimeService();
    try {
      return await service.submit(
        {
          authenticatedUid: request.auth?.uid ?? null,
          hasAppCheck: Boolean(request.app),
          rawRequest: request.rawRequest,
        },
        request.data
      );
    } catch (error) {
      throw toQuotationHttpsError(error);
    }
  }
);
