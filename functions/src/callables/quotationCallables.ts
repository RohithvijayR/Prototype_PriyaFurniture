import * as logger from 'firebase-functions/logger';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore, getBaseCallableOptions } from '../config/firebase';
import {
  LocalRateLimitBlockCache,
  QuotationConfigurationError,
  QuotationSubmissionError,
  QuotationSubmissionService,
  createFirestoreQuotationStorePort,
  extractSafeStoreErrorDiagnostics,
  loadQuotationRateLimitConfig,
  type QuotationOperationalLogEvent,
  type QuotationRateLimitConfig,
} from '../services/quotationRateLimiter';

const QUOTATION_RATE_LIMIT_SALT_SECRET = defineSecret('QUOTATION_RATE_LIMIT_SALT');

const PUBLIC_QUOTATION_CALLABLE_OPTIONS = {
  ...getBaseCallableOptions(),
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
      source: 'quotation_runtime_init',
      ...extractSafeStoreErrorDiagnostics(error),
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

export function toQuotationHttpsError(
  error: unknown,
  logError: (eventName: string, payload: Record<string, unknown>) => void = logger.error
): HttpsError {
  if (error instanceof HttpsError) {
    return error;
  }
  if (error instanceof QuotationConfigurationError) {
    logError('quotation_rate_limit_configuration_error', {
      source: 'quotation_runtime_config',
      ...extractSafeStoreErrorDiagnostics(error),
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
  logError('quotation_submission_callable_error', {
    source: 'submit_quotation_callable',
    ...extractSafeStoreErrorDiagnostics(error),
  });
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

const AUTHENTICATED_CUSTOMER_CALLABLE_OPTIONS = getBaseCallableOptions();

function toIsoString(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

function cleanCustomerText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

/**
 * Authenticated customer-only callable returning the sanitized formal quotation
 * pricing version, revision history, and linked sales order status for a quotation
 * owned by `request.auth.uid`. Strictly never exposes `internalNotes`.
 */
export const getCustomerQuotationSummary = onCall(
  AUTHENTICATED_CUSTOMER_CALLABLE_OPTIONS,
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Sign in to view your quotation details.');
    }
    const uid = request.auth.uid;
    const raw = (request.data && typeof request.data === 'object' ? request.data : {}) as {
      quotationRequestId?: unknown;
    };
    const quotationRequestId = cleanCustomerText(raw.quotationRequestId, 128);
    if (!quotationRequestId || quotationRequestId.includes('/')) {
      throw new HttpsError('invalid-argument', 'A valid quotationRequestId is required.');
    }

    const db = getAdminFirestore();
    const quoteRef = db.collection('quotationRequests').doc(quotationRequestId);
    const quoteSnap = await quoteRef.get();
    if (!quoteSnap.exists) {
      throw new HttpsError('not-found', 'Quotation request was not found.');
    }
    const qData = quoteSnap.data() ?? {};
    if (cleanCustomerText(qData.userId, 128) !== uid) {
      throw new HttpsError(
        'permission-denied',
        'You are not authorized to access this quotation.'
      );
    }

    const versionsSnap = await quoteRef
      .collection('versions')
      .orderBy('versionNumber', 'desc')
      .limit(10)
      .get();

    const activeVersionId = cleanCustomerText(qData.activeQuotationVersionId, 128) || null;
    const mappedVersions = versionsSnap.docs.map((docSnap) => {
      const vd = docSnap.data();
      const rawItems = Array.isArray(vd.lineItems) ? vd.lineItems : [];
      return {
        id: docSnap.id,
        versionNumber: Number(vd.versionNumber ?? 1),
        lineItems: rawItems.map((rawItem) => {
          const item = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<
            string,
            unknown
          >;
          return {
            productCode: cleanCustomerText(item.productCode, 40) || 'CUSTOM',
            productName: cleanCustomerText(item.productName, 180) || 'Custom Furniture',
            categoryName: cleanCustomerText(item.categoryName, 120) || 'Custom',
            quantity: Number(item.quantity ?? 1),
            customizationDetails: cleanCustomerText(item.customizationDetails, 500),
            unitPriceInr: Number(item.unitPriceInr ?? 0),
            lineTotalInr: Number(item.lineTotalInr ?? 0),
          };
        }),
        subtotalInr: Number(vd.subtotalInr ?? 0),
        discountPercent: Number(vd.discountPercent ?? 0),
        discountAmountInr: Number(vd.discountAmountInr ?? 0),
        freightAndPackingInr: Number(vd.freightAndPackingInr ?? 0),
        taxableAmountInr: Number(vd.taxableAmountInr ?? 0),
        gstPercent: Number(vd.gstPercent ?? 18),
        gstAmountInr: Number(vd.gstAmountInr ?? 0),
        grandTotalInr: Number(vd.grandTotalInr ?? 0),
        validUntilIso: toIsoString(vd.validUntilIso),
        termsAndConditions: cleanCustomerText(vd.termsAndConditions, 4000),
        sentAtIso: toIsoString(vd.sentAt),
        createdAtIso: toIsoString(vd.createdAt),
        customerDecision:
          vd.customerDecision === 'approved' || vd.customerDecision === 'declined'
            ? (vd.customerDecision as 'approved' | 'declined')
            : null,
        customerRespondedAtIso: toIsoString(vd.customerRespondedAt),
        customerResponseNote: cleanCustomerText(vd.customerResponseNote, 1000) || null,
      };
    });

    const activeVersion = activeVersionId
      ? mappedVersions.find((v) => v.id === activeVersionId) ?? mappedVersions[0] ?? null
      : mappedVersions[0] ?? null;

    let linkedOrder: {
      orderNumber: string;
      status: string;
      expectedDeliveryDateIso: string | null;
      grandTotalInr: number;
      advancePaidInr: number;
      paymentStatus: string;
    } | null = null;

    const convertedOrderId = cleanCustomerText(qData.convertedOrderId, 128);
    if (convertedOrderId) {
      const orderSnap = await db.collection('orders').doc(convertedOrderId).get();
      if (orderSnap.exists) {
        const od = orderSnap.data() ?? {};
        linkedOrder = {
          orderNumber: cleanCustomerText(od.orderNumber, 40) || orderSnap.id,
          status: cleanCustomerText(od.status, 40) || 'confirmed',
          expectedDeliveryDateIso: toIsoString(od.expectedDeliveryDateIso),
          grandTotalInr: Number(od.grandTotalInr ?? 0),
          advancePaidInr: Number(od.advancePaidInr ?? 0),
          paymentStatus: cleanCustomerText(od.paymentStatus, 40) || 'unpaid',
        };
      }
    }

    return {
      status: cleanCustomerText(qData.status, 40) || 'submitted',
      revisionNumber: Number(qData.revisionNumber ?? 1),
      activeVersion,
      versionHistory: mappedVersions.map((v) => ({
        id: v.id,
        versionNumber: v.versionNumber,
        grandTotalInr: v.grandTotalInr,
        validUntilIso: v.validUntilIso,
        createdAtIso: v.createdAtIso,
        customerDecision: v.customerDecision,
        customerRespondedAtIso: v.customerRespondedAtIso,
      })),
      linkedOrder,
    };
  }
);

/**
 * Authenticated customer callable to approve or decline an active formal quotation
 * prepared by Priya Furniture. Preserves full revision & approval history and logs
 * an internal audit note for the Admin sales team.
 */
export const respondToQuotation = onCall(
  AUTHENTICATED_CUSTOMER_CALLABLE_OPTIONS,
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Sign in to respond to your quotation.');
    }
    const uid = request.auth.uid;
    const customerEmail =
      typeof request.auth.token?.email === 'string' ? request.auth.token.email : 'customer';
    const raw = (request.data && typeof request.data === 'object' ? request.data : {}) as {
      quotationRequestId?: unknown;
      decision?: unknown;
      note?: unknown;
    };

    const quotationRequestId = cleanCustomerText(raw.quotationRequestId, 128);
    const decision =
      raw.decision === 'approve' || raw.decision === 'decline' ? raw.decision : null;
    const note = cleanCustomerText(raw.note, 1000);

    if (!quotationRequestId || quotationRequestId.includes('/') || !decision) {
      throw new HttpsError(
        'invalid-argument',
        'Valid quotationRequestId and decision (approve or decline) are required.'
      );
    }

    const db = getAdminFirestore();
    const quoteRef = db.collection('quotationRequests').doc(quotationRequestId);
    const nowIso = new Date().toISOString();
    const targetStatus = decision === 'approve' ? 'approved' : 'declined';

    await db.runTransaction(async (tx) => {
      const quoteSnap = await tx.get(quoteRef);
      if (!quoteSnap.exists) {
        throw new HttpsError('not-found', 'Quotation request was not found.');
      }
      const qData = quoteSnap.data() ?? {};
      if (cleanCustomerText(qData.userId, 128) !== uid) {
        throw new HttpsError(
          'permission-denied',
          'You can only respond to quotations linked to your own account.'
        );
      }
      if (qData.convertedOrderId) {
        throw new HttpsError(
          'failed-precondition',
          'This quotation has already been converted into a confirmed sales order.'
        );
      }
      const currentStatus = cleanCustomerText(qData.status, 40);
      if (
        currentStatus !== 'quotation_prepared' &&
        currentStatus !== 'awaiting_customer_approval'
      ) {
        throw new HttpsError(
          'failed-precondition',
          'This quotation is not currently awaiting customer approval.'
        );
      }
      const activeVersionId = cleanCustomerText(qData.activeQuotationVersionId, 128);
      if (!activeVersionId) {
        throw new HttpsError(
          'failed-precondition',
          'No formal priced quotation version is ready for approval yet.'
        );
      }

      const versionRef = quoteRef.collection('versions').doc(activeVersionId);
      const versionSnap = await tx.get(versionRef);
      if (!versionSnap.exists) {
        throw new HttpsError('not-found', 'Active quotation version was not found.');
      }

      const versionNum = Number(versionSnap.data()?.versionNumber ?? 1);
      const noteRef = quoteRef.collection('internalNotes').doc(`cust_resp_${Date.now()}`);

      tx.update(quoteRef, {
        status: targetStatus,
        customerDecision: targetStatus,
        customerRespondedAt: nowIso,
        customerResponseNote: note || null,
        updatedAt: new Date(),
      });

      tx.update(versionRef, {
        customerDecision: targetStatus,
        customerRespondedAt: nowIso,
        customerResponseNote: note || null,
      });

      tx.set(noteRef, {
        authorUid: uid,
        authorEmail: customerEmail,
        note:
          decision === 'approve'
            ? `[Customer Approved Rev v${versionNum}]${note ? ` ${note}` : ' Customer confirmed formal quotation via portal.'}`
            : `[Customer Declined / Requested Revision on Rev v${versionNum}]${note ? ` ${note}` : ' Customer declined current quotation revision.'}`,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });

    return {
      quotationRequestId,
      status: targetStatus,
      respondedAtIso: nowIso,
    };
  }
);
