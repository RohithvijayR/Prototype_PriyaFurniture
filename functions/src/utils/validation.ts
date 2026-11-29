import {
  isAssignableStaffRole,
  type AssignableStaffRole,
  type ManagedAccountStatus,
} from '../rbac/policy';
import type {
  AssignStaffRoleRequest,
  CustomerConversionApproval,
  ListRoleAuditLogsRequest,
  ListStaffAccessRequest,
  ProvisionStaffRequest,
  RevokeStaffAccessRequest,
  SetStaffAccountStatusRequest,
} from '../types/staffAccess';
import { StaffAccessError } from './errors';

const UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const APPROVAL_REF_PATTERN = /^[a-zA-Z0-9._:/\-\s]{3,120}$/;

function assertPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new StaffAccessError('INVALID_ARGUMENT', `${label} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function rejectUnexpectedKeys(
  payload: Record<string, unknown>,
  allowedKeys: readonly string[]
): void {
  if ('permissions' in payload || 'customClaims' in payload || 'claims' in payload) {
    throw new StaffAccessError(
      'CLIENT_PERMISSIONS_FORBIDDEN',
      'Client-supplied permissions or custom claims are strictly forbidden. Claims are derived solely from authoritative server roles.'
    );
  }
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) {
      throw new StaffAccessError(
        'INVALID_ARGUMENT',
        `Unexpected request field "${key}" is not allowed.`
      );
    }
  }
}

export function validateUid(value: unknown, fieldName = 'targetUid'): string {
  if (typeof value !== 'string') {
    throw new StaffAccessError('INVALID_ARGUMENT', `${fieldName} must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (!UID_PATTERN.test(trimmed)) {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      `${fieldName} must be 1 to 128 characters matching letters, numbers, hyphens, or underscores.`
    );
  }
  return trimmed;
}

export function validateReason(value: unknown): string {
  if (typeof value !== 'string') {
    throw new StaffAccessError('INVALID_ARGUMENT', 'A reason string (3 to 500 characters) is required.');
  }
  const trimmed = value.trim();
  if (trimmed.length < 3 || trimmed.length > 500) {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'Reason must be between 3 and 500 characters.'
    );
  }
  return trimmed;
}

export function validateAssignableRole(value: unknown): AssignableStaffRole {
  if (typeof value !== 'string') {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Role must be a valid internal role string.');
  }
  const normalized = value.trim();
  if (normalized === 'owner') {
    throw new StaffAccessError(
      'OWNER_ROLE_ASSIGNMENT_FORBIDDEN',
      'Owner privileges cannot be assigned through standard staff management operations. Use the documented out-of-band owner bootstrap procedure.'
    );
  }
  if (!isAssignableStaffRole(normalized)) {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'Unsupported role. Only approved internal roles ("admin" or "staff") may be assigned.'
    );
  }
  return normalized;
}

export function validateAccountStatus(value: unknown): ManagedAccountStatus {
  if (value !== 'active' && value !== 'suspended') {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'Account status must be either "active" or "suspended".'
    );
  }
  return value;
}

function validateOptionalCustomerConversionApproval(
  value: unknown
): CustomerConversionApproval | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  const obj = assertPlainObject(value, 'customerConversionApproval');
  rejectUnexpectedKeys(obj, ['approved', 'approvalReference', 'acknowledgement']);

  if (obj.approved !== true) {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'customerConversionApproval.approved must be explicitly set to true.'
    );
  }
  if (obj.acknowledgement !== 'CONVERT_CUSTOMER_TO_INTERNAL_STAFF') {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'customerConversionApproval.acknowledgement must equal "CONVERT_CUSTOMER_TO_INTERNAL_STAFF".'
    );
  }
  if (typeof obj.approvalReference !== 'string') {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'customerConversionApproval.approvalReference must be a non-empty reference string.'
    );
  }
  const approvalReference = obj.approvalReference.trim();
  if (!APPROVAL_REF_PATTERN.test(approvalReference)) {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'customerConversionApproval.approvalReference must be 3 to 120 safe reference characters.'
    );
  }

  return {
    approved: true,
    approvalReference,
    acknowledgement: 'CONVERT_CUSTOMER_TO_INTERNAL_STAFF',
  };
}

export function validateProvisionStaffRequest(raw: unknown): ProvisionStaffRequest {
  const payload = assertPlainObject(raw, 'ProvisionStaffRequest');
  rejectUnexpectedKeys(payload, ['targetUid', 'role', 'reason', 'customerConversionApproval']);

  return {
    targetUid: validateUid(payload.targetUid, 'targetUid'),
    role: validateAssignableRole(payload.role),
    reason: validateReason(payload.reason),
    customerConversionApproval: validateOptionalCustomerConversionApproval(
      payload.customerConversionApproval
    ),
  };
}

export function validateAssignStaffRoleRequest(raw: unknown): AssignStaffRoleRequest {
  const payload = assertPlainObject(raw, 'AssignStaffRoleRequest');
  rejectUnexpectedKeys(payload, ['targetUid', 'role', 'reason']);

  return {
    targetUid: validateUid(payload.targetUid, 'targetUid'),
    role: validateAssignableRole(payload.role),
    reason: validateReason(payload.reason),
  };
}

export function validateRevokeStaffAccessRequest(raw: unknown): RevokeStaffAccessRequest {
  const payload = assertPlainObject(raw, 'RevokeStaffAccessRequest');
  rejectUnexpectedKeys(payload, ['targetUid', 'reason']);

  return {
    targetUid: validateUid(payload.targetUid, 'targetUid'),
    reason: validateReason(payload.reason),
  };
}

export function validateSetStaffAccountStatusRequest(
  raw: unknown
): SetStaffAccountStatusRequest {
  const payload = assertPlainObject(raw, 'SetStaffAccountStatusRequest');
  rejectUnexpectedKeys(payload, ['targetUid', 'accountStatus', 'reason']);

  return {
    targetUid: validateUid(payload.targetUid, 'targetUid'),
    accountStatus: validateAccountStatus(payload.accountStatus),
    reason: validateReason(payload.reason),
  };
}

export function validateListStaffAccessRequest(raw: unknown): ListStaffAccessRequest {
  if (raw === undefined || raw === null) {
    return { limit: 50 };
  }
  const payload = assertPlainObject(raw, 'ListStaffAccessRequest');
  rejectUnexpectedKeys(payload, ['limit']);

  const limit = payload.limit === undefined ? 50 : payload.limit;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'limit must be an integer between 1 and 100.');
  }
  return { limit };
}

export function validateListRoleAuditLogsRequest(raw: unknown): ListRoleAuditLogsRequest {
  if (raw === undefined || raw === null) {
    return { limit: 50 };
  }
  const payload = assertPlainObject(raw, 'ListRoleAuditLogsRequest');
  rejectUnexpectedKeys(payload, ['limit', 'targetUid']);

  const limit = payload.limit === undefined ? 50 : payload.limit;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'limit must be an integer between 1 and 100.');
  }

  const targetUid =
    payload.targetUid === undefined || payload.targetUid === null || payload.targetUid === ''
      ? undefined
      : validateUid(payload.targetUid, 'targetUid');

  return { limit, targetUid };
}
