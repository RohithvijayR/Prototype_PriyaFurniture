import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { evaluateAdminWorkspaceAccess, type ErpPermission } from '../../auth';
import { useAuth } from '../../contexts/AuthContext';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import { AdminAccessRestrictedPage } from '../../pages/admin/AdminAccessRestrictedPage';

interface AdminProtectedRouteProps {
  children: ReactNode;
  /** Optional module-level permissions required in addition to verified internal ERP role claims. */
  requiredPermissions?: readonly ErpPermission[];
  /** Render restricted notice inline when nested inside AdminLayout. */
  embeddedFallback?: boolean;
}

/**
 * Protected route guard for `/admin` and nested ERP routes.
 *
 * Security model (Phase 2.5.2):
 * - Redirects unauthenticated visitors to `/login` while preserving return path.
 * - Waits for Firebase Auth session restoration and ID token claims verification.
 * - Evaluates ONLY verified Firebase Custom Claims via `AuthorizationContext`
 *   (never trusting Firestore `users/{uid}.role` alone).
 * - Fails closed when claims are missing, invalid, revoked, errored, customer-only,
 *   or lacking required module permissions.
 */
export function AdminProtectedRoute({
  children,
  requiredPermissions,
  embeddedFallback = false,
}: AdminProtectedRouteProps) {
  const { user, authLoading } = useAuth();
  const { subject, claimsLoading } = useAuthorization();
  const location = useLocation();

  if (authLoading || (user && claimsLoading)) {
    return (
      <main
        className={
          embeddedFallback
            ? 'py-16 flex items-center justify-center px-5'
            : 'min-h-screen bg-[#F5F0E8] flex items-center justify-center px-5 py-12'
        }
      >
        <div
          role="status"
          aria-live="polite"
          className="bg-white border border-[#D9CBB8] rounded-2xl px-7 py-6 flex items-center gap-3.5 text-sm text-[#202735]"
        >
          <Loader2 className="w-4 h-4 animate-spin text-[#9B4D17]" aria-hidden="true" />
          <span>Verifying Priya Furniture ERP authorization...</span>
        </div>
      </main>
    );
  }

  const decision = evaluateAdminWorkspaceAccess(subject, requiredPermissions);

  if (decision.status === 'unauthenticated') {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to="/login" replace state={{ from: returnTo }} />;
  }

  if (decision.status === 'loading') {
    return null;
  }

  if (decision.status === 'denied') {
    return (
      <AdminAccessRestrictedPage
        reason={decision.reason}
        embedded={embeddedFallback && decision.reason === 'missing_permission'}
      />
    );
  }

  return <>{children}</>;
}
