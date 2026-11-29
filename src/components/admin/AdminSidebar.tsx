import { useEffect } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ArrowUpRight, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import { ADMIN_NAV_GROUPS } from '../../utils/adminNavigation';

interface AdminSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function AdminSidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: AdminSidebarProps) {
  const { canAccessModule } = useAuthorization();

  const visibleNavGroups = ADMIN_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => canAccessModule(item.requiredPermissions)),
  })).filter((group) => group.items.length > 0);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseMobile();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const renderNavigation = (isCompact: boolean, closeOnSelect: boolean) => (
    <div className="flex flex-col h-full">
      {/* Brand Lockup */}
      <div
        className={`h-16 flex items-center border-b border-white/10 shrink-0 ${
          isCompact ? 'justify-center px-3' : 'justify-between px-5'
        }`}
      >
        <Link
          to="/admin"
          onClick={closeOnSelect ? onCloseMobile : undefined}
          title="Priya Furniture ERP"
          className="flex items-center gap-2.5 min-w-0 text-white"
        >
          <span className="w-8 h-8 rounded-lg bg-[#9B4D17] text-white font-display text-sm font-semibold flex items-center justify-center shrink-0">
            PF
          </span>
          {!isCompact && (
            <span className="min-w-0 truncate">
              <span className="block font-display text-[15px] font-medium leading-tight text-white truncate">
                Priya Furniture
              </span>
              <span className="block text-[11px] text-[#D9CBB8]/80 tracking-wide truncate">
                Internal ERP
              </span>
            </span>
          )}
        </Link>

        {closeOnSelect && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#D9CBB8] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Navigation Groups */}
      <nav
        aria-label="ERP Admin Navigation"
        className="flex-1 overflow-y-auto py-4 px-3 space-y-5"
      >
        {visibleNavGroups.map((group, groupIndex) => (
          <div key={group.id}>
            {!group.hideHeading &&
              (isCompact ? (
                groupIndex > 0 ? (
                  <div className="mx-2 mb-2 border-t border-white/10" aria-hidden="true" />
                ) : null
              ) : (
                <p className="px-2.5 mb-1.5 text-[11px] font-medium text-[#D9CBB8]/70 tracking-wide">
                  {group.label}
                </p>
              ))}

            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <NavLink
                      to={item.path}
                      end={item.path === '/admin'}
                      onClick={closeOnSelect ? onCloseMobile : undefined}
                      title={isCompact ? `${item.label} (${item.groupLabel})` : undefined}
                      aria-label={isCompact ? item.label : undefined}
                      className={({ isActive }) =>
                        [
                          'group flex items-center rounded-lg text-sm transition-colors duration-150',
                          isCompact
                            ? 'justify-center h-10 w-10 mx-auto'
                            : 'gap-3 px-2.5 py-2',
                          isActive
                            ? 'bg-[#9B4D17] text-white font-medium'
                            : 'text-[#E9E0D3]/85 hover:text-white hover:bg-white/[0.07]',
                        ].join(' ')
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActive
                                ? 'text-white'
                                : 'text-[#D9CBB8]/75 group-hover:text-white'
                            }`}
                            aria-hidden="true"
                          />
                          {!isCompact && (
                            <span className="truncate whitespace-nowrap flex-1">
                              {item.label}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Bottom Utility Area */}
      <div className="border-t border-white/10 p-3 space-y-1.5 shrink-0">
        <Link
          to="/"
          onClick={closeOnSelect ? onCloseMobile : undefined}
          title={isCompact ? 'Public Storefront' : undefined}
          aria-label={isCompact ? 'Return to Public Storefront' : undefined}
          className={`flex items-center rounded-lg text-xs text-[#D9CBB8]/85 hover:text-white hover:bg-white/[0.07] transition-colors ${
            isCompact ? 'justify-center h-10 w-10 mx-auto' : 'justify-between px-2.5 py-2.5'
          }`}
        >
          {isCompact ? (
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          ) : (
            <>
              <span className="whitespace-nowrap truncate">Public Storefront</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-[#D9CBB8]/75" aria-hidden="true" />
            </>
          )}
        </Link>

        {!closeOnSelect && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`w-full flex items-center rounded-lg text-xs text-[#D9CBB8]/80 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer ${
              isCompact ? 'justify-center h-10 w-10 mx-auto' : 'gap-2.5 px-2.5 py-2'
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <>
                <PanelLeftClose className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">Collapse Sidebar</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      <aside
        aria-label="ERP Navigation Sidebar"
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 z-30 bg-[#202735] border-r border-[#2E3647] transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[76px]' : 'w-[264px]'
        }`}
      >
        {renderNavigation(collapsed, false)}
      </aside>

      {/* Mobile & Tablet Slide-Over Sidebar */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="ERP Admin Navigation"
        >
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#202735]/45 backdrop-blur-[2px] cursor-pointer"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#202735] border-r border-[#2E3647] h-full shadow-2xl">
            {renderNavigation(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}
