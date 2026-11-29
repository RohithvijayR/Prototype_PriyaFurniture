/**
 * Trusted Out-of-Band Initial Owner Bootstrap Script (Phase 2.5.3)
 *
 * Security Invariants:
 * - Executed ONLY by a project administrator with privileged Google Cloud / Firebase
 *   Application Default Credentials (`gcloud auth application-default login` or IAM).
 * - Never exposed as an HTTP/callable endpoint and never reachable from the browser.
 * - Protected by an atomic Firestore transaction on `/systemBootstrap/owner_bootstrap`:
 *   once executed, subsequent runs fail closed with `BOOTSTRAP_ALREADY_COMPLETED` so
 *   bootstrap cannot be replayed or exploited.
 * - Requires explicit CLI confirmation (`--confirm-initial-owner`), target UID, and reason.
 * - Records an immutable `bootstrap_owner` entry in `/roleAuditLogs`.
 *
 * Usage:
 *   cd functions
 *   FIRESTORE_DATABASE_ID="" npm run bootstrap:owner -- \
 *     --uid="<FIREBASE_AUTH_UID>" \
 *     --reason="Initial Priya Furniture ERP owner bootstrap" \
 *     --confirm-initial-owner
 */
import { getAdminAuth, getAdminFirestore } from '../src/config/firebase';
import {
  buildAuthoritativeCustomClaims,
  mergeAuthoritativeCustomClaims,
} from '../src/rbac/claimsSync';
import { CLAIMS_SCHEMA_VERSION } from '../src/rbac/policy';
import {
  AuditLogger,
  buildAuditLogRecord,
  generateAuditId,
} from '../src/services/auditLogger';
import {
  createFirebaseAuthAdminPort,
  createFirestoreStaffAccessStorePort,
  type AuthAdminPort,
  type StaffAccessStorePort,
} from '../src/services/ports';
import {
  OWNER_BOOTSTRAP_DOC_ID,
  type OwnerBootstrapLockRecord,
  type StaffAccessRecord,
} from '../src/types/staffAccess';
import { StaffAccessError } from '../src/utils/errors';
import { validateReason, validateUid } from '../src/utils/validation';

export interface BootstrapOwnerParams {
  targetUid: string;
  reason: string;
  confirmed: boolean;
}

export interface BootstrapOwnerResult {
  ownerUid: string;
  ownerEmail: string;
  claimsVersion: number;
  auditId: string;
  bootstrappedAtIso: string;
}

export async function executeInitialOwnerBootstrap(
  params: BootstrapOwnerParams,
  deps: {
    authPort: AuthAdminPort;
    store: StaffAccessStorePort;
    now?: () => Date;
  }
): Promise<BootstrapOwnerResult> {
  if (!params.confirmed) {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'Explicit confirmation flag (--confirm-initial-owner) is required to execute owner bootstrap.'
    );
  }

  const targetUid = validateUid(params.targetUid, 'targetUid');
  const reason = validateReason(params.reason);
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const auditLogger = new AuditLogger(deps.store);

  const existingLock = await deps.store.getOwnerBootstrapLock();
  if (existingLock) {
    await auditLogger.recordFailureSafe(
      {
        operation: 'bootstrap_owner',
        outcome: 'denied',
        actorUid: null,
        actorRole: null,
        targetUid,
        previousRole: null,
        newRole: 'owner',
        previousAccountStatus: null,
        newAccountStatus: null,
        reason,
        errorCode: 'BOOTSTRAP_ALREADY_COMPLETED',
        metadata: { existingOwnerUid: existingLock.ownerUid },
      },
      now
    );
    throw new StaffAccessError(
      'BOOTSTRAP_ALREADY_COMPLETED',
      'Initial owner bootstrap has already been completed and is permanently locked.'
    );
  }

  const targetUser = await deps.authPort.getUser(targetUid);
  if (!targetUser) {
    await auditLogger.recordFailureSafe(
      {
        operation: 'bootstrap_owner',
        outcome: 'failed',
        actorUid: 'system_bootstrap',
        actorRole: null,
        targetUid,
        previousRole: null,
        newRole: 'owner',
        previousAccountStatus: null,
        newAccountStatus: null,
        reason,
        errorCode: 'TARGET_NOT_FOUND',
      },
      now
    );
    throw new StaffAccessError(
      'TARGET_NOT_FOUND',
      'Target Firebase Authentication user does not exist. Create/register the user in Firebase Auth first.'
    );
  }

  if (targetUser.disabled) {
    await auditLogger.recordFailureSafe(
      {
        operation: 'bootstrap_owner',
        outcome: 'failed',
        actorUid: 'system_bootstrap',
        actorRole: null,
        targetUid,
        previousRole: null,
        newRole: 'owner',
        previousAccountStatus: null,
        newAccountStatus: null,
        reason,
        errorCode: 'TARGET_DISABLED',
      },
      now
    );
    throw new StaffAccessError(
      'TARGET_DISABLED',
      'Cannot bootstrap a disabled Firebase Authentication account as owner.'
    );
  }

  const ownerClaims = buildAuthoritativeCustomClaims('owner', 'active', CLAIMS_SCHEMA_VERSION);
  const mergedOwnerClaims = mergeAuthoritativeCustomClaims(targetUser.customClaims, ownerClaims);

  const auditId = generateAuditId(now);

  const staffRecord: StaffAccessRecord = {
    uid: targetUid,
    email: targetUser.email ?? '',
    displayName: targetUser.displayName ?? targetUser.email ?? targetUid,
    role: 'owner',
    assignedInternalRole: 'owner',
    accountStatus: 'active',
    claimsVersion: CLAIMS_SCHEMA_VERSION,
    convertedFromCustomer: false,
    conversionApprovalReference: null,
    provisionedAtIso: nowIso,
    provisionedByUid: 'system_bootstrap',
    updatedAtIso: nowIso,
    updatedByUid: 'system_bootstrap',
    lastSyncedAtIso: nowIso,
    lastRevokedAtIso: null,
    lastSuspendedAtIso: null,
    lastReason: reason,
  };

  const lockRecord: OwnerBootstrapLockRecord = {
    lockId: OWNER_BOOTSTRAP_DOC_ID,
    ownerUid: targetUid,
    ownerEmail: targetUser.email ?? '',
    bootstrappedAtIso: nowIso,
    reason,
    claimsVersion: CLAIMS_SCHEMA_VERSION,
    auditId,
  };

  const auditRecord = buildAuditLogRecord(
    {
      operation: 'bootstrap_owner',
      outcome: 'succeeded',
      actorUid: 'system_bootstrap',
      actorRole: null,
      targetUid,
      previousRole: null,
      newRole: 'owner',
      previousAccountStatus: null,
      newAccountStatus: 'active',
      reason,
      errorCode: null,
      metadata: {
        bootstrapLockId: OWNER_BOOTSTRAP_DOC_ID,
        claimsVersion: CLAIMS_SCHEMA_VERSION,
      },
    },
    now,
    auditId
  );

  // Atomically claim the single-use bootstrap lock, write /staffAccess/{uid},
  // write the immutable /roleAuditLogs/{auditId} record, and sync /users/{uid}.
  await deps.store.claimOwnerBootstrapLock(lockRecord, staffRecord, auditRecord, {
    role: 'owner',
    accountStatus: 'active',
    accountType: 'internal',
  });

  try {
    await deps.authPort.setCustomUserClaims(targetUid, mergedOwnerClaims);
  } catch (authError) {
    await auditLogger.recordFailureSafe(
      {
        operation: 'bootstrap_owner',
        outcome: 'failed',
        actorUid: 'system_bootstrap',
        actorRole: null,
        targetUid,
        previousRole: null,
        newRole: 'owner',
        previousAccountStatus: null,
        newAccountStatus: 'active',
        reason,
        errorCode: 'INTERNAL_ERROR',
        metadata: {
          bootstrapLockId: OWNER_BOOTSTRAP_DOC_ID,
          authClaimsSyncFailed: true,
        },
      },
      now
    );
    throw authError;
  }

  return {
    ownerUid: targetUid,
    ownerEmail: targetUser.email ?? '',
    claimsVersion: CLAIMS_SCHEMA_VERSION,
    auditId,
    bootstrappedAtIso: nowIso,
  };
}

function parseCliArgs(argv: string[]): BootstrapOwnerParams {
  let targetUid = '';
  let reason = '';
  let confirmed = false;

  for (const arg of argv) {
    if (arg.startsWith('--uid=')) {
      targetUid = arg.slice('--uid='.length);
    } else if (arg.startsWith('--reason=')) {
      reason = arg.slice('--reason='.length);
    } else if (arg === '--confirm-initial-owner') {
      confirmed = true;
    }
  }

  return { targetUid, reason, confirmed };
}

async function main(): Promise<void> {
  const params = parseCliArgs(process.argv.slice(2));
  const authPort = createFirebaseAuthAdminPort(getAdminAuth());
  const store = createFirestoreStaffAccessStorePort(getAdminFirestore());

  const result = await executeInitialOwnerBootstrap(params, { authPort, store });
  console.log(
    JSON.stringify(
      {
        status: 'BOOTSTRAP_COMPLETED',
        ownerUid: result.ownerUid,
        ownerEmail: result.ownerEmail,
        claimsVersion: result.claimsVersion,
        auditId: result.auditId,
        bootstrappedAtIso: result.bootstrappedAtIso,
        nextStep:
          'Have the owner sign out and back in, or click "Refresh Access Status" in the ERP admin workspace.',
      },
      null,
      2
    )
  );
}

const isDirectExecution =
  typeof require !== 'undefined' && require.main === module;

if (isDirectExecution) {
  main().catch((error) => {
    console.error(
      'Owner bootstrap failed:',
      error instanceof Error ? error.message : String(error)
    );
    process.exit(1);
  });
}
