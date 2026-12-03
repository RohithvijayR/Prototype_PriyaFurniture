import * as logger from 'firebase-functions/logger';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore, getFunctionsRegion } from '../config/firebase';
import {
  LocalRateLimitBlockCache,
  QuotationConfigurationError,
  QuotationSubmissionError,
  QuotationSubmissionService,
  createFirestoreQuotationStorePort,
  loadQuotationRateLimitConfig,
  type QuotationOperationalLogEvent,
  type QuotationRateLimitConfig,
} from '../services/quotationRateLimiter';

const QUOTATION_RATE_LIMIT_SALT_SECRET = defineSecret('QUOTATION_RATE_LIMIT_SALT');

const PUBLIC_QUOTATION_CALLABLE_OPTIONS = {
  region: getFunctionsRegion(),
  maxInstances: 10,
  invoker: 'public' as const,
  // SEC-02: Enforce Firebase App Check exclusively on the public quotation submission callable
  // to block automated bots while keeping legitimate anonymous storefront submissions functional.
  enforceAppCheck: true,
  // Bind Cloud Secret Manager secret strictly to this callable (least privilege).
  secrets: [QUOTATION_RATE_LIMIT_SALT_SECRET],
};

interface QuotationRuntimeState {
  config: QuotationRateLimitConfig;
  localBlockCache: LocalRateLimitBlockCache;
}

let cachedRuntimeState: QuotationRuntimeState | null = null;

function readRuntimeSalt(): string | undefined {
  if (process.env.FUNCTIONS_CONTROL_API === 'true') {
    return undefined;
  }
  const secretValue = QUOTATION_RATE_LIMIT_SALT_SECRET.value();
  if (typeof secretValue === 'string' && secretValue.trim().length > 0) {
    return secretValue;
  }
  return process.env.QUOTATION_RATE_LIMIT_SALT;
}

function getOrInitQuotationRuntime(): QuotationRuntimeState {
  if (cachedRuntimeState) {
    return cachedRuntimeState;
  }
  const config = loadQuotationRateLimitConfig({
    ...process.env,
    QUOTATION_RATE_LIMIT_SALT: readRuntimeSalt(),
  });
  cachedRuntimeState = {
    config,
    localBlockCache: new LocalRateLimitBlockCache(config.maxLocalTrackedKeys),
  };
  return cachedRuntimeState;
}

// Fail closed during container initialization specifically when this container hosts
// `submitQuotationRequest` (skipped during Firebase CLI deploy manifest discovery and
// unrelated Cloud Functions containers that do not mount QUOTATION_RATE_LIMIT_SALT).
if (
  process.env.FUNCTIONS_CONTROL_API !== 'true' &&
  process.env.FUNCTION_TARGET === 'submitQuotationRequest'
) {
  try {
    getOrInitQuotationRuntime();
  } catch (error) {
    logger.error('quotation_rate_limit_initialization_failed', {
      message: error instanceof Error ? error.message : 'Invalid quotation rate-limit configuration.',
    });
    throw error;
  }
}

function runtimeOperationalLogger(event: QuotationOperationalLogEvent): void {
  logger.warn(event.event, event);
}

function createRuntimeService(): QuotationSubmissionService {
  const runtime = getOrInitQuotationRuntime();
  const store = createFirestoreQuotationStorePort(getAdminFirestore());
  return new QuotationSubmissionService({
    store,
    config: runtime.config,
    localBlockCache: runtime.localBlockCache,
    logger: runtimeOperationalLogger,
  });
}

function toQuotationHttpsError(error: unknown): HttpsError {
  if (error instanceof HttpsError) {
    return error;
  }
  if (error instanceof QuotationConfigurationError) {
    // Log configuration error name/message only — QuotationConfigurationError never contains secrets.
    logger.error('quotation_rate_limit_configuration_error', {
      message: error.message,
    });
    return new HttpsError(
      'internal',
      'Quotation submission is temporarily unavailable. Please try again shortly.'
    );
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
 * - Requires high-entropy `QUOTATION_RATE_LIMIT_SALT` via Cloud Secret Manager in production.
 * - Enforces payload size bounds, strict 18-key + 1..10 product validation, atomic
 *   Firestore transactional rate limiting (keyed on hashed UID / server-observed IP),
 *   and atomic `create()` duplicate-ID protection.
 */
export const submitQuotationRequest = onCall(
  PUBLIC_QUOTATION_CALLABLE_OPTIONS,
  async (request) => {
    try {
      const service = createRuntimeService();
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
