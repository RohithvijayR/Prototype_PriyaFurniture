import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, LogOut, RefreshCw, ShieldAlert, User } from 'lucide-react';
import { getRoleLabel, type AdminWorkspaceDenialReason } from '../../auth';
import { useAuth } from '../../contexts/AuthContext';
import { useAuthorization } from '../../contexts/AuthorizationContext';

interface AdminAccessRestrictedPageProps {
  reason: AdminWorkspaceDenialReason;
  /** When true, renders an inline card inside AdminLayout (e.g., module-level permission denial). */
  embedded?: boolean;
}

export function AdminAccessRestrictedPage({
  reason,
  embedded = false,
}: AdminAccessRestrictedPageProps) {
  const { user, logout } = useAuth();
  const { role, claimsStatus, claimsError, refreshClaims } = useAuthorization();
  const navigate = useNavigate();
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleRefreshClaims = async () => {
    setRefreshing(true);
    try {
      await refreshClaims();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      navigate('/login', {
        replace: true,
        state: { notice: 'You have been signed out of your Priya Furniture account.' },
      });
    } finally {
      setSigningOut(false);
    }
  };

  const headingByReason: Record<AdminWorkspaceDenialReason, string> = {
    missing_claims: 'Administrative Access Required',
    invalid_claims: 'Authorization Verification Failed',
    claims_error: 'Unable to Verify Authorization',
    insufficient_role: 'Administrative Access Required',
    missing_permission: 'Module Permission Required',
  };

  const explanationByReason: Record<AdminWorkspaceDenialReason, string> = {
    missing_claims:
      'Your signed-in account does not currently carry verified internal ERP claims. Standard customer accounts cannot access internal management tools, and profile fields alone do not grant administrative privileges.',
    invalid_claims:
      'Your account authorization claims could not be validated or are no longer active. Access remains locked until valid claims are assigned through the trusted server workflow.',
    claims_error:
      claimsError ||
      'We could not verify your authorization claims right now. Administrative routes fail closed whenever verification is unavailable.',
    insufficient_role:
      'The Priya Furniture ERP workspace is restricted to authorized internal roles (Owner, Administrator, or Staff). Customer accounts remain separated from internal ERP operations.',
    missing_permission:
      'Your verified ERP role does not include permission to open this module. Contact the organization owner if your responsibilities require access.',
  };

  const verifiedRoleSummary =
    claimsStatus === 'verified'
      ? getRoleLabel(role)
      : claimsStatus === 'missing'
        ? 'No internal ERP claim assigned'
        : claimsStatus === 'invalid'
          ? 'Invalid or inactive claim'
          : 'Verification unavailable';

  const cardContent = (
    <section
      aria-labelledby="admin-restricted-heading"
      className="w-full max-w-xl bg-white border border-[#D9CBB8] rounded-2xl p-6 sm:p-8"
    >
      <div className="flex items-start gap-4">
        <div className="w-10 h-10 rounded-xl bg-[#FAF8F4] border border-[#D9CBB8] flex items-center justify-center shrink-0 text-[#9B4D17]">
          <ShieldAlert className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-[#9B4D17] mb-1">
            Internal ERP · Access Restricted
          </p>
          <h1
            id="admin-restricted-heading"
            className="font-display text-2xl sm:text-[26px] font-medium text-[#202735] leading-snug"
          >
            {headingByReason[reason]}
          </h1>
          <p className="mt-3 text-sm text-[#586070] leading-relaxed">
            {explanationByReason[reason]}
          </p>
        </div>
      </div>

      <dl className="mt-6 pt-5 border-t border-[#E9E0D3] grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="text-xs text-[#586070] mb-0.5">Signed-In Account</dt>
          <dd className="text-[#202735] font-medium truncate">
            {user?.email || 'Authenticated user'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-[#586070] mb-0.5">Verified Claim Status</dt>
          <dd className="text-[#202735] font-medium">{verifiedRoleSummary}</dd>
        </div>
      </dl>

      <p className="mt-5 text-xs text-[#586070] leading-relaxed">
        Internal ERP roles are issued exclusively via trusted server-side Firebase Custom Claims
        and cannot be elevated from the browser. If your role was recently updated, refresh your
        access token below.
      </p>

      <div className="mt-6 pt-5 border-t border-[#E9E0D3] flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleRefreshClaims()}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#9B4D17] text-white hover:bg-[#7E3D10] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw
            className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{refreshing ? 'Refreshing...' : 'Refresh Access Status'}</span>
        </button>

        {embedded ? (
          <Link
            to="/admin"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#202735] text-white hover:bg-[#2E3647] transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Dashboard</span>
          </Link>
        ) : (
          <Link
            to="/account"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#202735] text-white hover:bg-[#2E3647] transition-colors whitespace-nowrap"
          >
            <User className="w-4 h-4" aria-hidden="true" />
            <span>Go to My Account</span>
          </Link>
        )}

        {!embedded && (
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-[#D9CBB8] text-[#202735] hover:border-[#202735] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
          </button>
        )}
      </div>
    </section>
  );

  if (embedded) {
    return <div className="py-6 flex justify-center">{cardContent}</div>;
  }

  return (
    <div className="min-h-screen bg-[#F5F0E8] text-[#202735] flex flex-col">
      <header className="border-b border-[#D9CBB8]/80 bg-[#FAF8F4]/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <Link
            to="/"
            className="font-display text-lg font-medium tracking-tight text-[#202735] whitespace-nowrap shrink-0"
          >
            Priya Furniture
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-[#586070] hover:text-[#202735] transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Return to Storefront</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 py-12">{cardContent}</main>
    </div>
  );
}
