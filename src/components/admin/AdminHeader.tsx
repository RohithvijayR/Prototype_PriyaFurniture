import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  User,
  X,
} from 'lucide-react';
import { getRoleLabel } from '../../auth';
import { useAuth } from '../../contexts/AuthContext';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import { ADMIN_NAV_ITEMS, type AdminBreadcrumb } from '../../utils/adminNavigation';

interface AdminHeaderProps {
  pageTitle: string;
  breadcrumbs: readonly AdminBreadcrumb[];
  sidebarCollapsed: boolean;
  darkMode: boolean;
  onToggleTheme: () => void;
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
  darkMode,
  onToggleTheme,
  onToggleCollapse,
  onOpenMobileMenu,
}: AdminHeaderProps) {
  const { user, profile, logout } = useAuth();
  const { role, canAccessModule } = useAuthorization();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [activeResultIdx, setActiveResultIdx] = useState(0);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const paletteInputRef = useRef<HTMLInputElement>(null);

  const displayName = (
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'ERP User'
  ).trim();
  const roleLabel = getRoleLabel(role);
  const email = profile?.email || user?.email || '';
  const initials = getInitials(displayName);

  const accessibleModules = useMemo(
    () => ADMIN_NAV_ITEMS.filter((item) => canAccessModule(item.requiredPermissions)),
    [canAccessModule]
  );

  const filteredModules = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    if (!q) return accessibleModules;
    return accessibleModules.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.groupLabel.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q)
    );
  }, [accessibleModules, paletteQuery]);

  // Global Cmd+K / Ctrl+K shortcut for ERP module Quick Jump
  useEffect(() => {
    const handleGlobalKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => {
          const next = !prev;
          if (next) {
            setPaletteQuery('');
            setActiveResultIdx(0);
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  useEffect(() => {
    if (!paletteOpen) return;
    const id = window.setTimeout(() => paletteInputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [paletteOpen]);

  useEffect(() => {
    setActiveResultIdx(0);
  }, [paletteQuery]);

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

  const handleJumpToModule = (path: string) => {
    setPaletteOpen(false);
    setPaletteQuery('');
    navigate(path);
  };

  return (
    <>
      <header className="sticky top-0 z-20 h-14 sm:h-16 border-b border-[#D9CBB8]/85 dark:border-slate-800 admin-glass-header">
        <div className="h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          {/* Left: Navigation toggle & Breadcrumb Trail */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="lg:hidden w-10 h-10 -ml-1.5 inline-flex items-center justify-center rounded-lg text-[#202735] dark:text-slate-100 hover:bg-[#EFE8DC] dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:inline-flex w-9 h-9 -ml-1.5 items-center justify-center rounded-lg text-[#586070] dark:text-slate-400 hover:text-[#202735] dark:hover:text-slate-100 hover:bg-[#EFE8DC] dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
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
                          className="w-3.5 h-3.5 text-[#586070]/60 dark:text-slate-500 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      {crumb.to && !isLast ? (
                        <Link
                          to={crumb.to}
                          className="text-[#586070] dark:text-slate-400 hover:text-[#202735] dark:hover:text-slate-100 transition-colors whitespace-nowrap"
                        >
                          {crumb.label}
                        </Link>
                      ) : (
                        <span
                          aria-current={isLast ? 'page' : undefined}
                          className={
                            isLast
                              ? 'font-medium text-[#202735] dark:text-slate-100 truncate'
                              : 'text-[#586070] dark:text-slate-400 whitespace-nowrap'
                          }
                        >
                          {crumb.label}
                        </span>
                      )}
                    </Fragment>
                  );
                })}
              </nav>

              <span className="sm:hidden block text-sm font-medium text-[#202735] dark:text-slate-100 truncate">
                {pageTitle}
              </span>
            </div>
          </div>

          {/* Right: Quick Module Jump, Theme Toggle & Account Profile Menu */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPaletteQuery('');
                setActiveResultIdx(0);
                setPaletteOpen(true);
              }}
              aria-label="Quick jump to ERP module"
              className="h-9 px-2.5 sm:px-3 inline-flex items-center gap-2 rounded-lg border border-[#D9CBB8]/90 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 text-[#586070] dark:text-slate-300 hover:text-[#202735] dark:hover:text-white hover:border-[#202735]/35 dark:hover:border-slate-500 transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline text-xs">Jump to module…</span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#F5F0E8] dark:bg-slate-800 border border-[#D9CBB8]/80 dark:border-slate-700 text-[#586070] dark:text-slate-400">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              title={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[#D9CBB8]/90 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 text-[#586070] dark:text-slate-300 hover:text-[#202735] dark:hover:text-white transition-colors cursor-pointer"
            >
              {darkMode ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <div ref={menuContainerRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                className="inline-flex items-center gap-2.5 h-10 pl-1.5 pr-2.5 rounded-lg border border-[#D9CBB8]/90 dark:border-slate-700 bg-white/85 dark:bg-slate-900/85 hover:border-[#202735]/40 dark:hover:border-slate-500 text-[#202735] dark:text-slate-100 transition-colors cursor-pointer"
              >
                <span className="w-7 h-7 rounded-md bg-[#202735] dark:bg-amber-600 text-[#F5F0E8] text-xs font-medium flex items-center justify-center shrink-0">
                  {initials}
                </span>
                <span className="hidden md:block text-left max-w-[150px] truncate text-sm font-medium leading-none">
                  {displayName}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[#586070] dark:text-slate-400 transition-transform duration-150 shrink-0 ${
                    menuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Account menu"
                  className="absolute right-0 mt-2 w-64 rounded-xl bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 shadow-[0_14px_34px_-14px_rgba(32,39,53,0.22)] py-1.5 z-40"
                >
                  <div className="px-4 py-3 border-b border-[#E9E0D3] dark:border-slate-800">
                    <p className="text-sm font-medium text-[#202735] dark:text-slate-100 truncate">
                      {displayName}
                    </p>
                    {email && (
                      <p className="text-xs text-[#586070] dark:text-slate-400 truncate mt-0.5">
                        {email}
                      </p>
                    )}
                    <p className="text-[11px] text-[#9B4D17] dark:text-amber-400 mt-1">
                      {roleLabel} · Internal ERP
                    </p>
                  </div>

                  <div className="py-1">
                    <Link
                      to="/admin/profile"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2 text-sm text-[#202735] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors"
                    >
                      <User className="w-4 h-4 text-[#586070] dark:text-slate-400" aria-hidden="true" />
                      <span>Account Profile</span>
                    </Link>
                    <Link
                      to="/"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center justify-between gap-2.5 px-4 py-2 text-sm text-[#202735] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors"
                    >
                      <span>Public Storefront</span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#586070] dark:text-slate-400" aria-hidden="true" />
                    </Link>
                  </div>

                  <div className="border-t border-[#E9E0D3] dark:border-slate-800 pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingOut}
                      onClick={() => void handleSignOut()}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-[#9B4D17] dark:text-amber-400 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <LogOut className="w-4 h-4" aria-hidden="true" />
                      <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Quick Module Jump Modal (Ctrl+K / Cmd+K) */}
      {paletteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick jump to ERP module"
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-[#202735]/45 dark:bg-slate-950/70 backdrop-blur-sm"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[#E9E0D3] dark:border-slate-800">
              <Search className="w-4 h-4 text-[#9B4D17] dark:text-amber-400 shrink-0" aria-hidden="true" />
              <input
                ref={paletteInputRef}
                type="text"
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setPaletteOpen(false);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveResultIdx((idx) =>
                      filteredModules.length > 0 ? (idx + 1) % filteredModules.length : 0
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveResultIdx((idx) =>
                      filteredModules.length > 0
                        ? (idx - 1 + filteredModules.length) % filteredModules.length
                        : 0
                    );
                  } else if (e.key === 'Enter' && filteredModules[activeResultIdx]) {
                    e.preventDefault();
                    handleJumpToModule(filteredModules[activeResultIdx].path);
                  }
                }}
                placeholder="Jump to module (e.g. Quotations, Billing, Inventory, Job Cards)…"
                className="flex-1 bg-transparent text-sm text-[#202735] dark:text-slate-100 placeholder:text-[#586070]/70 dark:placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                aria-label="Close quick jump"
                className="w-7 h-7 inline-flex items-center justify-center rounded-md text-[#586070] dark:text-slate-400 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto py-2">
              {filteredModules.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[#586070] dark:text-slate-400">
                  No permitted ERP modules match &ldquo;{paletteQuery}&rdquo;.
                </p>
              ) : (
                filteredModules.map((item, idx) => {
                  const Icon = item.icon;
                  const isActive = idx === activeResultIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveResultIdx(idx)}
                      onClick={() => handleJumpToModule(item.path)}
                      className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#FAF8F4] dark:bg-slate-800/80'
                          : 'hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? 'text-[#9B4D17] dark:text-amber-400'
                              : 'text-[#586070] dark:text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#202735] dark:text-slate-100 truncate">
                            {item.label}
                          </p>
                          <p className="text-[11px] text-[#586070] dark:text-slate-400 truncate">
                            {item.groupLabel} · {item.summary}
                          </p>
                        </div>
                      </div>
                      <ArrowRight
                        className={`w-3.5 h-3.5 shrink-0 transition-opacity ${
                          isActive
                            ? 'opacity-100 text-[#9B4D17] dark:text-amber-400'
                            : 'opacity-0'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 border-t border-[#E9E0D3] dark:border-slate-800 bg-[#FAF8F4]/70 dark:bg-slate-900/80 flex items-center justify-between text-[11px] text-[#586070] dark:text-slate-400">
              <span>Showing modules allowed for your {roleLabel} role</span>
              <span className="font-mono">↑↓ navigate · ↵ open · esc close</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
