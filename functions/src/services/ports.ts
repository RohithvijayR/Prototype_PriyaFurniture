import type { Auth } from 'firebase-admin/auth';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { ErpRole, ManagedAccountStatus } from '../rbac/policy';
import {
  BACKEND_COLLECTIONS,
  OWNER_BOOTSTRAP_DOC_ID,
  type OwnerBootstrapLockRecord,
  type RoleAuditLogRecord,
  type StaffAccessRecord,
} from '../types/staffAccess';
import { StaffAccessError } from '../utils/errors';

export interface AuthUserSnapshot {
  uid: string;
  email: string | null;
  displayName: string | null;
  disabled: boolean;
  customClaims: Record<string, unknown> | null;
  tokensValidAfterTime?: string | null;
}

export interface UserProfileSnapshot {
  uid: string;
  role?: string;
  accountType?: string;
  accountStatus?: string;
}

export interface UserProfileMirrorUpdate {
  role: ErpRole;
  accountStatus: ManagedAccountStatus;
  accountType?: 'internal';
}

export interface AtomicStaffAccessMutation {
  staffRecord: StaffAccessRecord;
  auditRecord: RoleAuditLogRecord;
  userProfileMirror?: UserProfileMirrorUpdate;
}

export interface AuthAdminPort {
  getUser(uid: string): Promise<AuthUserSnapshot | null>;
  setCustomUserClaims(uid: string, claims: Record<string, unknown>): Promise<void>;
  revokeRefreshTokens(uid: string): Promise<void>;
}

export interface StaffAccessStorePort {
  getStaffAccess(uid: string): Promise<StaffAccessRecord | null>;
  saveStaffAccess(record: StaffAccessRecord): Promise<void>;
  commitStaffAccessMutation(mutation: AtomicStaffAccessMutation): Promise<void>;
  listStaffAccess(limit: number): Promise<StaffAccessRecord[]>;
  getUserProfile(uid: string): Promise<UserProfileSnapshot | null>;
  hasCustomerQuotationRequests(uid: string): Promise<boolean>;
  syncUserProfileMirror(uid: string, updates: UserProfileMirrorUpdate): Promise<void>;
  writeAuditLog(record: RoleAuditLogRecord): Promise<void>;
  listAuditLogs(limit: number, targetUid?: string): Promise<RoleAuditLogRecord[]>;
  claimOwnerBootstrapLock(
    lockRecord: OwnerBootstrapLockRecord,
    staffRecord: StaffAccessRecord,
    auditRecord: RoleAuditLogRecord,
    userProfileMirror?: UserProfileMirrorUpdate
  ): Promise<void>;
  getOwnerBootstrapLock(): Promise<OwnerBootstrapLockRecord | null>;
}

export function createFirebaseAuthAdminPort(auth: Auth): AuthAdminPort {
  return {
    async getUser(uid: string): Promise<AuthUserSnapshot | null> {
      try {
        const record = await auth.getUser(uid);
        return {
          uid: record.uid,
          email: record.email ?? null,
          displayName: record.displayName ?? null,
          disabled: Boolean(record.disabled),
          customClaims:
            record.customClaims && typeof record.customClaims === 'object'
              ? { ...record.customClaims }
              : null,
          tokensValidAfterTime: record.tokensValidAfterTime ?? null,
        };
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code)
            : '';
        if (code === 'auth/user-not-found') {
          return null;
        }
        throw error;
      }
    },

    async setCustomUserClaims(uid: string, claims: Record<string, unknown>): Promise<void> {
      await auth.setCustomUserClaims(uid, { ...claims });
    },

    async revokeRefreshTokens(uid: string): Promise<void> {
      await auth.revokeRefreshTokens(uid);
    },
  };
}

export function createFirestoreStaffAccessStorePort(db: Firestore): StaffAccessStorePort {
  return {
    async getStaffAccess(uid: string): Promise<StaffAccessRecord | null> {
      const snap = await db.collection(BACKEND_COLLECTIONS.STAFF_ACCESS).doc(uid).get();
      if (!snap.exists) return null;
      return snap.data() as StaffAccessRecord;
    },

    async saveStaffAccess(record: StaffAccessRecord): Promise<void> {
      await db
        .collection(BACKEND_COLLECTIONS.STAFF_ACCESS)
        .doc(record.uid)
        .set({
          ...record,
          updatedAt: FieldValue.serverTimestamp(),
        });
    },

    async commitStaffAccessMutation(mutation: AtomicStaffAccessMutation): Promise<void> {
      const staffRef = db
        .collection(BACKEND_COLLECTIONS.STAFF_ACCESS)
        .doc(mutation.staffRecord.uid);
      const auditRef = db
        .collection(BACKEND_COLLECTIONS.ROLE_AUDIT_LOGS)
        .doc(mutation.auditRecord.auditId);
      const userRef = mutation.userProfileMirror
        ? db.collection(BACKEND_COLLECTIONS.USERS).doc(mutation.staffRecord.uid)
        : null;

      await db.runTransaction(async (tx) => {
        const userSnap = userRef ? await tx.get(userRef) : null;

        tx.set(staffRef, {
          ...mutation.staffRecord,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.create(auditRef, {
          ...mutation.auditRecord,
          createdAt: FieldValue.serverTimestamp(),
        });

        if (userRef && userSnap?.exists && mutation.userProfileMirror) {
          const patch: Record<string, unknown> = {
            role: mutation.userProfileMirror.role,
            accountStatus: mutation.userProfileMirror.accountStatus,
            updatedAt: FieldValue.serverTimestamp(),
          };
          if (mutation.userProfileMirror.accountType) {
            patch.accountType = mutation.userProfileMirror.accountType;
          }
          tx.update(userRef, patch);
        }
      });
    },

    async listStaffAccess(limit: number): Promise<StaffAccessRecord[]> {
      const snapshot = await db
        .collection(BACKEND_COLLECTIONS.STAFF_ACCESS)
        .orderBy('updatedAtIso', 'desc')
        .limit(limit)
        .get();
      return snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          uid: String(data.uid ?? docSnap.id),
          email: String(data.email ?? ''),
          displayName: String(data.displayName ?? ''),
          role: data.role,
          assignedInternalRole: data.assignedInternalRole ?? null,
          accountStatus: data.accountStatus,
          claimsVersion: Number(data.claimsVersion ?? 1),
          convertedFromCustomer: Boolean(data.convertedFromCustomer),
          conversionApprovalReference: data.conversionApprovalReference ?? null,
          provisionedAtIso: String(data.provisionedAtIso ?? ''),
          provisionedByUid: String(data.provisionedByUid ?? ''),
          updatedAtIso: String(data.updatedAtIso ?? ''),
          updatedByUid: String(data.updatedByUid ?? ''),
          lastSyncedAtIso: String(data.lastSyncedAtIso ?? ''),
          lastRevokedAtIso: data.lastRevokedAtIso ?? null,
          lastSuspendedAtIso: data.lastSuspendedAtIso ?? null,
          lastReason: String(data.lastReason ?? ''),
        } as StaffAccessRecord;
      });
    },

    async getUserProfile(uid: string): Promise<UserProfileSnapshot | null> {
      const snap = await db.collection(BACKEND_COLLECTIONS.USERS).doc(uid).get();
      if (!snap.exists) return null;
      const data = snap.data() ?? {};
      return {
        uid,
        role: typeof data.role === 'string' ? data.role : undefined,
        accountType: typeof data.accountType === 'string' ? data.accountType : undefined,
        accountStatus:
          typeof data.accountStatus === 'string' ? data.accountStatus : undefined,
      };
    },

    async hasCustomerQuotationRequests(uid: string): Promise<boolean> {
      const snap = await db
        .collection(BACKEND_COLLECTIONS.QUOTATION_REQUESTS)
        .where('userId', '==', uid)
        .limit(1)
        .get();
      return !snap.empty;
    },

    async syncUserProfileMirror(
      uid: string,
      updates: UserProfileMirrorUpdate
    ): Promise<void> {
      const ref = db.collection(BACKEND_COLLECTIONS.USERS).doc(uid);
      const snap = await ref.get();
      if (!snap.exists) {
        return;
      }
      const patch: Record<string, unknown> = {
        role: updates.role,
        accountStatus: updates.accountStatus,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (updates.accountType) {
        patch.accountType = updates.accountType;
      }
      await ref.update(patch);
    },

    async writeAuditLog(record: RoleAuditLogRecord): Promise<void> {
      await db
        .collection(BACKEND_COLLECTIONS.ROLE_AUDIT_LOGS)
        .doc(record.auditId)
        .create({
          ...record,
          createdAt: FieldValue.serverTimestamp(),
        });
    },

    async listAuditLogs(limit: number, targetUid?: string): Promise<RoleAuditLogRecord[]> {
      const baseRef = db.collection(BACKEND_COLLECTIONS.ROLE_AUDIT_LOGS);
      const queryRef = targetUid
        ? baseRef.where('targetUid', '==', targetUid).orderBy('timestampIso', 'desc').limit(limit)
        : baseRef.orderBy('timestampIso', 'desc').limit(limit);
      const snapshot = await queryRef.get();
      return snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          auditId: String(data.auditId ?? docSnap.id),
          operation: data.operation,
          outcome: data.outcome,
          actorUid: data.actorUid ?? null,
          actorRole: data.actorRole ?? null,
          targetUid: data.targetUid ?? null,
          previousRole: data.previousRole ?? null,
          newRole: data.newRole ?? null,
          previousAccountStatus: data.previousAccountStatus ?? null,
          newAccountStatus: data.newAccountStatus ?? null,
          timestampIso: String(data.timestampIso ?? ''),
          reason: String(data.reason ?? ''),
          errorCode: data.errorCode ?? null,
          metadata: (data.metadata ?? {}) as Record<string, string | number | boolean | null>,
        } as RoleAuditLogRecord;
      });
    },

    async claimOwnerBootstrapLock(
      lockRecord: OwnerBootstrapLockRecord,
      staffRecord: StaffAccessRecord,
      auditRecord: RoleAuditLogRecord,
      userProfileMirror?: UserProfileMirrorUpdate
    ): Promise<void> {
      const lockRef = db
        .collection(BACKEND_COLLECTIONS.SYSTEM_BOOTSTRAP)
        .doc(OWNER_BOOTSTRAP_DOC_ID);
      const staffRef = db
        .collection(BACKEND_COLLECTIONS.STAFF_ACCESS)
        .doc(staffRecord.uid);
      const auditRef = db
        .collection(BACKEND_COLLECTIONS.ROLE_AUDIT_LOGS)
        .doc(auditRecord.auditId);
      const userRef = userProfileMirror
        ? db.collection(BACKEND_COLLECTIONS.USERS).doc(staffRecord.uid)
        : null;

      await db.runTransaction(async (tx) => {
        const [existingLock, userSnap] = await Promise.all([
          tx.get(lockRef),
          userRef ? tx.get(userRef) : Promise.resolve(null),
        ]);
        if (existingLock.exists) {
          throw new StaffAccessError(
            'BOOTSTRAP_ALREADY_COMPLETED',
            'Initial owner bootstrap has already been completed and cannot be executed again.'
          );
        }
        tx.create(lockRef, {
          ...lockRecord,
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(staffRef, {
          ...staffRecord,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.create(auditRef, {
          ...auditRecord,
          createdAt: FieldValue.serverTimestamp(),
        });
        if (userRef && userSnap?.exists && userProfileMirror) {
          const patch: Record<string, unknown> = {
            role: userProfileMirror.role,
            accountStatus: userProfileMirror.accountStatus,
            updatedAt: FieldValue.serverTimestamp(),
          };
          if (userProfileMirror.accountType) {
            patch.accountType = userProfileMirror.accountType;
          }
          tx.update(userRef, patch);
        }
      });
    },

    async getOwnerBootstrapLock(): Promise<OwnerBootstrapLockRecord | null> {
      const snap = await db
        .collection(BACKEND_COLLECTIONS.SYSTEM_BOOTSTRAP)
        .doc(OWNER_BOOTSTRAP_DOC_ID)
        .get();
      if (!snap.exists) return null;
      return snap.data() as OwnerBootstrapLockRecord;
    },
  };
}
