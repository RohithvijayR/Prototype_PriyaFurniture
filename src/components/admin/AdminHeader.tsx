import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  User,
} from 'lucide-react';
import { getRoleLabel } from '../../auth';
import { useAuth } from '../../contexts/AuthContext';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import type { AdminBreadcrumb } from '../../utils/adminNavigation';

interface AdminHeaderProps {
  pageTitle: string;
  breadcrumbs: readonly AdminBreadcrumb[];
  sidebarCollapsed: boolean;
  onToggleCollapse: () => void;
  onOpenMobileMenu: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AdminHeader({
  pageTitle,
  breadcrumbs,
  sidebarCollapsed,
  onToggleCollapse,
  onOpenMobileMenu,
}: AdminHeaderProps) {
  const { user, profile, logout } = useAuth();
  const { role } = useAuthorization();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const displayName = (
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'ERP User'
  ).trim();
  const roleLabel = getRoleLabel(role);
  const email = profile?.email || user?.email || '';
  const initials = getInitials(displayName);

  useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const handleSignOut = async () => {
    setSigningOut(true);
    setMenuOpen(false);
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

  return (
    <header className="sticky top-0 z-20 h-14 sm:h-16 border-b border-[#D9CBB8]/85 bg-[#FAF8F4]/88 backdrop-blur-md">
      <div className="h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        {/* Left: Navigation toggle & Breadcrumb Trail */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden w-10 h-10 -ml-1.5 inline-flex items-center justify-center rounded-lg text-[#202735] hover:bg-[#EFE8DC] transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:inline-flex w-9 h-9 -ml-1.5 items-center justify-center rounded-lg text-[#586070] hover:text-[#202735] hover:bg-[#EFE8DC] transition-colors cursor-pointer shrink-0"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-xs">
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1;
                return (
                  <Fragment key={`${crumb.label}-${index}`}>
                    {index > 0 && (
                      <ChevronRight
                        className="w-3.5 h-3.5 text-[#586070]/60 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    {crumb.to && !isLast ? (
                      <Link
                        to={crumb.to}
                        className="text-[#586070] hover:text-[#202735] transition-colors whitespace-nowrap"
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <span
                        aria-current={isLast ? 'page' : undefined}
                        className={
                          isLast
                            ? 'font-medium text-[#202735] truncate'
                            : 'text-[#586070] whitespace-nowrap'
                        }
                      >
                        {crumb.label}
                      </span>
                    )}
                  </Fragment>
                );
              })}
            </nav>

            <span className="sm:hidden block text-sm font-medium text-[#202735] truncate">
              {pageTitle}
            </span>
          </div>
        </div>

        {/* Right: Account / Profile Menu */}
        <div ref={menuContainerRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="inline-flex items-center gap-2.5 h-10 pl-1.5 pr-2.5 rounded-lg border border-[#D9CBB8]/90 bg-white/85 hover:border-[#202735]/40 text-[#202735] transition-colors cursor-pointer"
          >
            <span className="w-7 h-7 rounded-md bg-[#202735] text-[#F5F0E8] text-xs font-medium flex items-center justify-center shrink-0">
              {initials}
            </span>
            <span className="hidden md:block text-left max-w-[150px] truncate text-sm font-medium leading-none">
              {displayName}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#586070] transition-transform duration-150 shrink-0 ${
                menuOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Account menu"
              className="absolute right-0 mt-2 w-64 rounded-xl bg-white border border-[#D9CBB8] shadow-[0_14px_34px_-14px_rgba(32,39,53,0.22)] py-1.5 z-40"
            >
              <div className="px-4 py-3 border-b border-[#E9E0D3]">
                <p className="text-sm font-medium text-[#202735] truncate">{displayName}</p>
                {email && <p className="text-xs text-[#586070] truncate mt-0.5">{email}</p>}
                <p className="text-[11px] text-[#9B4D17] mt-1">
                  {roleLabel} · Internal ERP
                </p>
              </div>

              <div className="py-1">
                <Link
                  to="/account"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2.5 px-4 py-2 text-sm text-[#202735] hover:bg-[#FAF8F4] transition-colors"
                >
                  <User className="w-4 h-4 text-[#586070]" aria-hidden="true" />
                  <span>Account Profile</span>
                </Link>
                <Link
                  to="/"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center justify-between gap-2.5 px-4 py-2 text-sm text-[#202735] hover:bg-[#FAF8F4] transition-colors"
                >
                  <span>Public Storefront</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#586070]" aria-hidden="true" />
                </Link>
              </div>

              <div className="border-t border-[#E9E0D3] pt-1">
                <button
                  type="button"
                  role="menuitem"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                  className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-[#9B4D17] hover:bg-[#FAF8F4] transition-colors cursor-pointer disabled:opacity-60"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
