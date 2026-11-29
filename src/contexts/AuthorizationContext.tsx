import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onIdTokenChanged, type User } from 'firebase/auth';
import {
  UNAUTHENTICATED_SUBJECT,
  canAccessAdminModule,
  fetchVerifiedUserClaims,
  hasAllPermissions,
  hasAnyPermission,
  hasAnyRole,
  hasPermission,
  hasRole,
  isAdmin,
  isAdminOrOwner,
  isInternalErpUser,
  isOwner,
  isStaff,
  type AuthorizedSubject,
  type ClaimsResolutionStatus,
  type ErpPermission,
  type ErpRole,
} from '../auth';
import { getFirebaseAuth } from '../lib/firebase/client';
import { useAuth } from './AuthContext';

export interface AuthorizationContextValue {
  subject: AuthorizedSubject;
  isAuthenticated: boolean;
  claimsStatus: ClaimsResolutionStatus;
  claimsLoading: boolean;
  claimsError: string | null;
  role: ErpRole | null;
  permissions: readonly ErpPermission[];
  /** Forces a fresh Firebase ID token fetch (`getIdTokenResult(true)`) after trusted role changes. */
  refreshClaims: () => Promise<void>;
  hasRole: (role: ErpRole) => boolean;
  hasAnyRole: (roles: readonly ErpRole[]) => boolean;
  isOwner: () => boolean;
  isAdmin: () => boolean;
  isAdminOrOwner: () => boolean;
  isStaff: () => boolean;
  isInternalErpUser: () => boolean;
  hasPermission: (permission: ErpPermission) => boolean;
  hasAllPermissions: (permissions: readonly ErpPermission[]) => boolean;
  hasAnyPermission: (permissions: readonly ErpPermission[]) => boolean;
  canAccessModule: (requiredPermissions?: readonly ErpPermission[]) => boolean;
}

const AuthorizationContext = createContext<AuthorizationContextValue | null>(null);

/**
 * Provides verified Firebase Custom Claims authorization state across the app.
 *
 * Security boundaries:
 * - Reads ONLY signed Firebase ID token custom claims via `user.getIdTokenResult`.
 * - NEVER treats Firestore `users/{uid}.role` as authorization proof.
 * - NEVER reads `localStorage`, `sessionStorage`, or URL parameters for roles.
 * - NEVER exposes raw JWT strings or full token payloads.
 * - Always fails closed when claims are missing, malformed, revoked, or unavailable.
 */
export function AuthorizationProvider({ children }: { children: ReactNode }) {
  const { user, authLoading } = useAuth();
  const [subject, setSubject] = useState<AuthorizedSubject>(() =>
    authLoading
      ? {
          isAuthenticated: false,
          claimsStatus: 'loading',
          role: null,
          permissions: [],
        }
      : UNAUTHENTICATED_SUBJECT
  );
  const [claimsError, setClaimsError] = useState<string | null>(null);

  const activeUidRef = useRef<string | null>(user?.uid ?? null);
  const requestSeqRef = useRef(0);

  const resolveClaimsForUser = useCallback(
    async (firebaseUser: User, forceRefresh: boolean) => {
      const uid = firebaseUser.uid;
      const seq = ++requestSeqRef.current;

      setClaimsError(null);
      setSubject((prev) => ({
        isAuthenticated: true,
        claimsStatus: 'loading',
        role: forceRefresh ? prev.role : null,
        permissions: forceRefresh ? prev.permissions : [],
      }));

      try {
        const parsed = await fetchVerifiedUserClaims(firebaseUser, forceRefresh);
        if (activeUidRef.current !== uid || requestSeqRef.current !== seq) {
          return;
        }

        setSubject({
          isAuthenticated: true,
          claimsStatus: parsed.status,
          role: parsed.role,
          permissions: parsed.permissions,
        });
      } catch {
        if (activeUidRef.current !== uid || requestSeqRef.current !== seq) {
          return;
        }

        // Fail closed on any token retrieval failure without exposing raw token/SDK internals.
        setClaimsError(
          'Unable to verify your authorization claims right now. Please check your connection and try again.'
        );
        setSubject({
          isAuthenticated: true,
          claimsStatus: 'error',
          role: null,
          permissions: [],
        });
      }
    },
    []
  );

  useEffect(() => {
    activeUidRef.current = user?.uid ?? null;

    if (authLoading) {
      setSubject({
        isAuthenticated: Boolean(user),
        claimsStatus: 'loading',
        role: null,
        permissions: [],
      });
      return;
    }

    if (!user) {
      requestSeqRef.current += 1;
      setClaimsError(null);
      setSubject(UNAUTHENTICATED_SUBJECT);
      return;
    }

    void resolveClaimsForUser(user, false);
  }, [authLoading, resolveClaimsForUser, user]);

  // Keep claims synchronized whenever Firebase refreshes the ID token (e.g., after token expiry or forced refresh).
  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) return;

    const unsubscribe = onIdTokenChanged(auth, (tokenUser) => {
      if (!tokenUser) {
        activeUidRef.current = null;
        requestSeqRef.current += 1;
        setClaimsError(null);
        setSubject(UNAUTHENTICATED_SUBJECT);
        return;
      }

      if (activeUidRef.current === tokenUser.uid) {
        void resolveClaimsForUser(tokenUser, false);
      }
    });

    return () => unsubscribe();
  }, [resolveClaimsForUser]);

  const refreshClaims = useCallback(async () => {
    if (!user) {
      setSubject(UNAUTHENTICATED_SUBJECT);
      setClaimsError(null);
      return;
    }
    await resolveClaimsForUser(user, true);
  }, [resolveClaimsForUser, user]);

  const value = useMemo<AuthorizationContextValue>(() => {
    const claimsLoading = authLoading || subject.claimsStatus === 'loading';
    return {
      subject,
      isAuthenticated: subject.isAuthenticated,
      claimsStatus: subject.claimsStatus,
      claimsLoading,
      claimsError,
      role: subject.role,
      permissions: subject.permissions,
      refreshClaims,
      hasRole: (expectedRole) => hasRole(subject, expectedRole),
      hasAnyRole: (allowedRoles) => hasAnyRole(subject, allowedRoles),
      isOwner: () => isOwner(subject),
      isAdmin: () => isAdmin(subject),
      isAdminOrOwner: () => isAdminOrOwner(subject),
      isStaff: () => isStaff(subject),
      isInternalErpUser: () => isInternalErpUser(subject),
      hasPermission: (permission) => hasPermission(subject, permission),
      hasAllPermissions: (required) => hasAllPermissions(subject, required),
      hasAnyPermission: (required) => hasAnyPermission(subject, required),
      canAccessModule: (required) => canAccessAdminModule(subject, required),
    };
  }, [authLoading, claimsError, refreshClaims, subject]);

  return (
    <AuthorizationContext.Provider value={value}>
      {children}
    </AuthorizationContext.Provider>
  );
}

export function useAuthorization(): AuthorizationContextValue {
  const ctx = useContext(AuthorizationContext);
  if (!ctx) {
    throw new Error('useAuthorization must be used within an AuthorizationProvider.');
  }
  return ctx;
}
