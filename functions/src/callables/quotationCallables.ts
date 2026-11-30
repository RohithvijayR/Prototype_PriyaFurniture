import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAdminFirestore, getFunctionsRegion } from '../config/firebase';
import {
  QuotationValidationError,
  validateQuotationRequestSubmission,
} from '../services/quotationValidation';

const QUOTATION_REQUESTS_COLLECTION = 'quotationRequests';

const PUBLIC_QUOTATION_CALLABLE_OPTIONS = {
  region: getFunctionsRegion(),
  maxInstances: 10,
  invoker: 'public' as const,
};

function isAlreadyExistsError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = 'code' in error ? (error as { code?: unknown }).code : undefined;
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    code === 6 ||
    code === 'already-exists' ||
    code === 'ALREADY_EXISTS' ||
    message.includes('already exists')
  );
}

/**
 * Trusted server-side entry point for creating `/quotationRequests/{quotationRequestId}`.
 *
 * - Supports both anonymous storefront visitors (`request.auth == undefined` -> `userId = null`)
 *   and authenticated customers (`userId = request.auth.uid`).
 * - Validates EVERY product snapshot in `requestedProducts` (1..10 items) and enforces the
 *   exact 20-key authoritative schema before persisting via Admin SDK `docRef.create(...)`.
 * - Atomic `create()` prevents duplicate ID overwrites and preserves post-create immutability.
 */
export const submitQuotationRequest = onCall(
  PUBLIC_QUOTATION_CALLABLE_OPTIONS,
  async (request) => {
    const authenticatedUid = request.auth?.uid ?? null;

    let validated;
    try {
      validated = validateQuotationRequestSubmission(request.data, authenticatedUid);
    } catch (error) {
      if (error instanceof QuotationValidationError) {
        throw new HttpsError(
          error.code === 'PERMISSION_DENIED' ? 'permission-denied' : 'invalid-argument',
          error.message,
          { reasonCode: error.code }
        );
      }
      throw new HttpsError('invalid-argument', 'Invalid quotation request payload.');
    }

    const db = getAdminFirestore();
    const docRef = db.collection(QUOTATION_REQUESTS_COLLECTION).doc(validated.id);

    try {
      await docRef.create({
        ...validated,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } catch (error) {
      if (isAlreadyExistsError(error)) {
        throw new HttpsError(
          'already-exists',
          'A quotation request with this identifier has already been submitted.'
        );
      }
      throw new HttpsError(
        'internal',
        'Unable to persist the quotation request right now. Please try again shortly.'
      );
    }

    return {
      quotationRequestId: validated.id,
      referenceNumber: validated.referenceNumber,
      userId: validated.userId,
    };
  }
);
