import * as logger from 'firebase-functions/logger';
import { onCall, type CallableRequest } from 'firebase-functions/v2/https';
import {
  getAdminAuth,
  getAdminFirestore,
  getFunctionsRegion,
} from '../config/firebase';
import type { CallableAuthContext } from '../services/authVerifier';
import {
  createFirebaseAuthAdminPort,
  createFirestoreStaffAccessStorePort,
} from '../services/ports';
import {
  StaffAccessService,
  UnverifiedAuditRateLimiter,
  type SecurityAuditSuppressionEvent,
} from '../services/staffAccessService';
import { toHttpsError } from '../utils/errors';

const runtimeUnverifiedAuditLimiter = new UnverifiedAuditRateLimiter();

function runtimeSecurityLogger(event: SecurityAuditSuppressionEvent): void {
  logger.warn(event.event, event);
}

function extractAuthContext(request: CallableRequest<unknown>): CallableAuthContext | null {
  if (!request.auth) {
    return null;
  }
  return {
    uid: request.auth.uid,
    token: request.auth.token as Record<string, unknown>,
  };
}

function createRuntimeService(): StaffAccessService {
  const authPort = createFirebaseAuthAdminPort(getAdminAuth());
  const store = createFirestoreStaffAccessStorePort(getAdminFirestore());
  return new StaffAccessService({
    authPort,
    store,
    securityLogger: runtimeSecurityLogger,
    unverifiedAuditRateLimiter: runtimeUnverifiedAuditLimiter,
  });
}

const CALLABLE_OPTIONS = {
  region: getFunctionsRegion(),
  maxInstances: 10,
};

export const provisionStaffAccess = onCall(CALLABLE_OPTIONS, async (request) => {
  try {
    const service = createRuntimeService();
    return await service.provisionStaffAccess(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const assignStaffRole = onCall(CALLABLE_OPTIONS, async (request) => {
  try {
    const service = createRuntimeService();
    return await service.assignStaffRole(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const revokeStaffAccess = onCall(CALLABLE_OPTIONS, async (request) => {
  try {
    const service = createRuntimeService();
    return await service.revokeStaffAccess(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const setStaffAccountStatus = onCall(CALLABLE_OPTIONS, async (request) => {
  try {
    const service = createRuntimeService();
    return await service.setStaffAccountStatus(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listStaffAccess = onCall(CALLABLE_OPTIONS, async (request) => {
  try {
    const service = createRuntimeService();
    return await service.listStaffAccess(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listRoleAuditLogs = onCall(CALLABLE_OPTIONS, async (request) => {
  try {
    const service = createRuntimeService();
    return await service.listRoleAuditLogs(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});
