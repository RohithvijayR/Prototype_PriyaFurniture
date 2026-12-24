import { HttpsError, type FunctionsErrorCode } from 'firebase-functions/v2/https';

export type StaffAccessErrorCode =
  | 'UNAUTHENTICATED'
  | 'INVALID_CLAIMS'
  | 'ACTOR_INACTIVE'
  | 'PERMISSION_DENIED'
  | 'OWNER_ROLE_ASSIGNMENT_FORBIDDEN'
  | 'SELF_MODIFICATION_FORBIDDEN'
  | 'CLIENT_PERMISSIONS_FORBIDDEN'
  | 'INVALID_ARGUMENT'
  | 'TARGET_NOT_FOUND'
  | 'TARGET_DISABLED'
  | 'ALREADY_PROVISIONED'
  | 'CUSTOMER_CONVERSION_APPROVAL_REQUIRED'
  | 'TARGET_NOT_PROVISIONED'
  | 'TARGET_SUSPENDED'
  | 'INVALID_STATUS_TRANSITION'
  | 'BOOTSTRAP_ALREADY_COMPLETED'
  | 'NOT_FOUND'
  | 'FAILED_PRECONDITION'
  | 'ALREADY_EXISTS'
  | 'INTERNAL_ERROR';

const HTTPS_CODE_MAP: Readonly<Record<StaffAccessErrorCode, FunctionsErrorCode>> = {
  UNAUTHENTICATED: 'unauthenticated',
  INVALID_CLAIMS: 'permission-denied',
  ACTOR_INACTIVE: 'permission-denied',
  PERMISSION_DENIED: 'permission-denied',
  OWNER_ROLE_ASSIGNMENT_FORBIDDEN: 'permission-denied',
  SELF_MODIFICATION_FORBIDDEN: 'permission-denied',
  CLIENT_PERMISSIONS_FORBIDDEN: 'invalid-argument',
  INVALID_ARGUMENT: 'invalid-argument',
  TARGET_NOT_FOUND: 'not-found',
  TARGET_DISABLED: 'failed-precondition',
  ALREADY_PROVISIONED: 'already-exists',
  CUSTOMER_CONVERSION_APPROVAL_REQUIRED: 'failed-precondition',
  TARGET_NOT_PROVISIONED: 'failed-precondition',
  TARGET_SUSPENDED: 'failed-precondition',
  INVALID_STATUS_TRANSITION: 'failed-precondition',
  BOOTSTRAP_ALREADY_COMPLETED: 'already-exists',
  NOT_FOUND: 'not-found',
  FAILED_PRECONDITION: 'failed-precondition',
  ALREADY_EXISTS: 'already-exists',
  INTERNAL_ERROR: 'internal',
};

export class StaffAccessError extends Error {
  readonly code: StaffAccessErrorCode;
  readonly httpsCode: FunctionsErrorCode;
  readonly details?: Record<string, string | number | boolean>;

  constructor(
    code: StaffAccessErrorCode,
    message: string,
    details?: Record<string, string | number | boolean>
  ) {
    super(message);
    this.name = 'StaffAccessError';
    this.code = code;
    this.httpsCode = HTTPS_CODE_MAP[code];
    this.details = details;
  }
}

export function toHttpsError(error: unknown): HttpsError {
  if (error instanceof HttpsError) {
    return error;
  }
  if (error instanceof StaffAccessError) {
    return new HttpsError(error.httpsCode, error.message, {
      reasonCode: error.code,
      ...(error.details ?? {}),
    });
  }
  return new HttpsError(
    'internal',
    'An unexpected server error occurred while processing the staff access request.',
    { reasonCode: 'INTERNAL_ERROR' }
  );
}
