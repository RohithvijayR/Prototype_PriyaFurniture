import { useCallback, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { getAdminBreadcrumbs, resolveAdminNavItem } from '../../utils/adminNavigation';
import { AdminHeader } from './AdminHeader';
import { AdminSidebar } from './AdminSidebar';

const THEME_STORAGE_KEY = 'pf-admin-theme';

export function AdminLayout() {
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const isAdminProfileRoute = location.pathname.replace(/\/+$/, '') === '/admin/profile';
  const activeNavItem = resolveAdminNavItem(location.pathname);
  const pageTitle = isAdminProfileRoute ? 'Account Profile' : activeNavItem.label;
  const breadcrumbs = isAdminProfileRoute
    ? [{ label: 'ERP Admin', to: '/admin' }, { label: 'Account Profile' }]
    : getAdminBreadcrumbs(activeNavItem);

  const handleToggleCollapse = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  const handleCloseMobile = useCallback(() => {
    setMobileSidebarOpen(false);
  }, []);

  const handleOpenMobile = useCallback(() => {
    setMobileSidebarOpen(true);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {
        // Ignore storage errors in restricted iframes.
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    return () => {
      // Remove dark class when navigating back to the public light storefront.
      root.classList.remove('dark');
    };
  }, [darkMode]);

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-[#F5F0E8] dark:bg-slate-950 text-[#202735] dark:text-slate-100 transition-colors duration-200">
      <AdminSidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleCollapse}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={handleCloseMobile}
      />

      <div
        className={`min-h-screen flex flex-col transition-[padding-left] duration-200 ease-out ${
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-[264px]'
        }`}
      >
        <AdminHeader
          pageTitle={pageTitle}
          breadcrumbs={breadcrumbs}
          sidebarCollapsed={sidebarCollapsed}
          darkMode={darkMode}
          onToggleTheme={handleToggleTheme}
          onToggleCollapse={handleToggleCollapse}
          onOpenMobileMenu={handleOpenMobile}
        />

        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
