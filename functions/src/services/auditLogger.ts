import { randomBytes } from 'node:crypto';
import type { ErpRole, ManagedAccountStatus } from '../rbac/policy';
import type {
  AuditOutcome,
  RoleAuditLogRecord,
  StaffAccessOperation,
} from '../types/staffAccess';
import type { StaffAccessStorePort } from './ports';

const FORBIDDEN_METADATA_KEYS = new Set([
  'password',
  'token',
  'idtoken',
  'accesstoken',
  'refreshtoken',
  'secret',
  'apikey',
  'privatekey',
  'authorization',
  'cookie',
]);

export interface AuditLogInput {
  operation: StaffAccessOperation;
  outcome: AuditOutcome;
  actorUid: string | null;
  actorRole: ErpRole | null;
  targetUid: string | null;
  previousRole: ErpRole | null;
  newRole: ErpRole | null;
  previousAccountStatus: ManagedAccountStatus | null;
  newAccountStatus: ManagedAccountStatus | null;
  reason: string;
  errorCode?: string | null;
  metadata?: Record<string, unknown>;
}

function sanitizeMetadata(
  input: Record<string, unknown> | undefined
): Record<string, string | number | boolean | null> {
  if (!input) return {};
  const cleaned: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(input)) {
    const lower = key.toLowerCase();
    if (
      FORBIDDEN_METADATA_KEYS.has(lower) ||
      lower.includes('token') ||
      lower.includes('password') ||
      lower.includes('secret')
    ) {
      continue;
    }
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      value === null
    ) {
      cleaned[key] = typeof value === 'string' ? value.slice(0, 240) : value;
    }
  }
  return cleaned;
}

export function generateAuditId(now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const rand = randomBytes(5).toString('hex');
  return `aud_${stamp}_${rand}`;
}

export function buildAuditLogRecord(
  input: AuditLogInput,
  now: Date = new Date(),
  explicitAuditId?: string
): RoleAuditLogRecord {
  return {
    auditId: explicitAuditId ?? generateAuditId(now),
    operation: input.operation,
    outcome: input.outcome,
    actorUid: input.actorUid,
    actorRole: input.actorRole,
    targetUid: input.targetUid,
    previousRole: input.previousRole,
    newRole: input.newRole,
    previousAccountStatus: input.previousAccountStatus,
    newAccountStatus: input.newAccountStatus,
    timestampIso: now.toISOString(),
    reason: input.reason.trim().slice(0, 500) || 'No reason provided',
    errorCode: input.errorCode ?? null,
    metadata: sanitizeMetadata(input.metadata),
  };
}

export class AuditLogger {
  constructor(private readonly store: StaffAccessStorePort) {}

  async record(input: AuditLogInput, now: Date = new Date()): Promise<RoleAuditLogRecord> {
    const entry = buildAuditLogRecord(input, now);
    await this.store.writeAuditLog(entry);
    return entry;
  }

  /**
   * Best-effort audit logger for denied/failed attempts so a transient storage
   * hiccup never masks the underlying authorization error.
   */
  async recordFailureSafe(input: AuditLogInput, now: Date = new Date()): Promise<void> {
    try {
      await this.record(input, now);
    } catch {
      // Intentionally swallowed to preserve the primary security denial error.
    }
  }
}
