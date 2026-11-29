import { httpsCallable } from 'firebase/functions';
import {
  StaffAccessBackendError,
  type AssignStaffRoleRequest,
  type ProvisionStaffAccessRequest,
  type RevokeStaffAccessRequest,
  type RoleAuditLogListResult,
  type SetStaffAccountStatusRequest,
  type StaffAccessListResult,
  type StaffAccessMutationResult,
} from '../auth';
import { getFirebaseAuth, getFirebaseFunctions } from '../lib/firebase/client';

/**
 * Authenticated Frontend Client for Trusted Staff Access Cloud Functions (Phase 2.5.3)
 *
 * Security invariants:
 * - Never writes custom claims or privileged roles locally.
 * - Never reads or writes `/staffAccess`, `/roleAuditLogs`, or `/systemBootstrap` directly in Firestore.
 * - Requires an authenticated Firebase Auth user and delegates all authorization and mutations
 *   exclusively to Firebase Cloud Functions (`functions/src/callables/staffAccessCallables.ts`).
 */

function extractReasonCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'details' in error) {
    const details = (error as { details?: unknown }).details;
    if (details && typeof details === 'object' && 'reasonCode' in details) {
      const reasonCode = (details as { reasonCode?: unknown }).reasonCode;
      if (typeof reasonCode === 'string') {
        return reasonCode;
      }
    }
  }
  return undefined;
}

export function classifyStaffAccessBackendError(error: unknown): StaffAccessBackendError {
  if (error instanceof StaffAccessBackendError) {
    return error;
  }

  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code).toLowerCase()
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lowerMessage = rawMessage.toLowerCase();
  const reasonCode = extractReasonCode(error);

  if (
    rawCode === 'functions/unauthenticated' ||
    rawCode === 'unauthenticated'
  ) {
    return new StaffAccessBackendError(
      'unauthenticated',
      'Your session is not authenticated. Please sign in again to continue.',
      reasonCode
    );
  }

  if (
    rawCode === 'functions/permission-denied' ||
    rawCode === 'permission-denied'
  ) {
    return new StaffAccessBackendError(
      'permission-denied',
      rawMessage ||
        'Access denied by the trusted backend. Your verified role does not permit this operation.',
      reasonCode
    );
  }

  if (
    rawCode === 'functions/invalid-argument' ||
    rawCode === 'invalid-argument'
  ) {
    return new StaffAccessBackendError(
      'validation',
      rawMessage || 'Please check the submitted fields and try again.',
      reasonCode
    );
  }

  if (
    rawCode === 'functions/failed-precondition' ||
    rawCode === 'failed-precondition'
  ) {
    return new StaffAccessBackendError(
      'precondition-failed',
      rawMessage || 'This operation cannot be completed in the target account’s current state.',
      reasonCode
    );
  }

  if (
    rawCode === 'functions/already-exists' ||
    rawCode === 'already-exists'
  ) {
    return new StaffAccessBackendError(
      'already-exists',
      rawMessage || 'This account already has an active internal staff assignment.',
      reasonCode
    );
  }

  // Distinguish missing target user (reasonCode === 'TARGET_NOT_FOUND') from an undeployed
  // Cloud Function endpoint (generic functions/not-found or network/CORS error).
  if (reasonCode === 'TARGET_NOT_FOUND') {
    return new StaffAccessBackendError(
      'not-found',
      rawMessage || 'Target Firebase Authentication user was not found.',
      reasonCode
    );
  }

  if (
    rawCode === 'functions/unavailable' ||
    rawCode === 'functions/not-found' ||
    rawCode === 'functions/internal' && (lowerMessage === 'internal' || lowerMessage.includes('cors') || lowerMessage.includes('fetch')) ||
    lowerMessage.includes('failed to fetch') ||
    lowerMessage.includes('network') ||
    lowerMessage.includes('cors') ||
    lowerMessage.includes('err_connection_refused')
  ) {
    return new StaffAccessBackendError(
      'backend-unavailable',
      'The trusted Staff Access Cloud Functions backend is not currently deployed or reachable for this Firebase project. Deploy `functions/` or connect to the local Firebase Emulator Suite to manage staff access.',
      reasonCode ?? 'BACKEND_UNAVAILABLE'
    );
  }

  return new StaffAccessBackendError(
    'unknown',
    'Unable to complete the staff access request right now. Please check backend deployment status and try again.',
    reasonCode
  );
}

async function invokeTrustedCallable<TRequest, TResponse>(
  functionName: string,
  payload: TRequest
): Promise<TResponse> {
  const auth = getFirebaseAuth();
  const functionsInstance = getFirebaseFunctions();

  if (!auth || !functionsInstance) {
    throw new StaffAccessBackendError(
      'backend-unavailable',
      'Firebase Functions client is not configured in this environment.',
      'FIREBASE_UNCONFIGURED'
    );
  }

  if (!auth.currentUser) {
    throw new StaffAccessBackendError(
      'unauthenticated',
      'You must be signed in with a verified internal ERP account to invoke staff management endpoints.',
      'UNAUTHENTICATED'
    );
  }

  try {
    const callable = httpsCallable<TRequest, TResponse>(functionsInstance, functionName);
    const result = await callable(payload);
    return result.data;
  } catch (error) {
    throw classifyStaffAccessBackendError(error);
  }
}

export function listStaffAccessBackend(limit = 50): Promise<StaffAccessListResult> {
  return invokeTrustedCallable<{ limit: number }, StaffAccessListResult>('listStaffAccess', {
    limit,
  });
}

export function listRoleAuditLogsBackend(
  limit = 25,
  targetUid?: string
): Promise<RoleAuditLogListResult> {
  return invokeTrustedCallable<{ limit: number; targetUid?: string }, RoleAuditLogListResult>(
    'listRoleAuditLogs',
    targetUid ? { limit, targetUid } : { limit }
  );
}

export function provisionStaffAccessBackend(
  request: ProvisionStaffAccessRequest
): Promise<StaffAccessMutationResult> {
  return invokeTrustedCallable<ProvisionStaffAccessRequest, StaffAccessMutationResult>(
    'provisionStaffAccess',
    request
  );
}

export function assignStaffRoleBackend(
  request: AssignStaffRoleRequest
): Promise<StaffAccessMutationResult> {
  return invokeTrustedCallable<AssignStaffRoleRequest, StaffAccessMutationResult>(
    'assignStaffRole',
    request
  );
}

export function revokeStaffAccessBackend(
  request: RevokeStaffAccessRequest
): Promise<StaffAccessMutationResult> {
  return invokeTrustedCallable<RevokeStaffAccessRequest, StaffAccessMutationResult>(
    'revokeStaffAccess',
    request
  );
}

export function setStaffAccountStatusBackend(
  request: SetStaffAccountStatusRequest
): Promise<StaffAccessMutationResult> {
  return invokeTrustedCallable<SetStaffAccountStatusRequest, StaffAccessMutationResult>(
    'setStaffAccountStatus',
    request
  );
}
