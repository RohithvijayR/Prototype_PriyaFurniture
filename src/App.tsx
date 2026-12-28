import { useState, useCallback, type ReactElement } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { AuthProvider } from './contexts/AuthContext';
import { AuthorizationProvider } from './contexts/AuthorizationContext';
import { CatalogueProvider } from './contexts/CatalogueContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { ScrollToTop } from './components/ScrollToTop';
import { LoadingScreen } from './components/LoadingScreen';
import { PageTransition } from './components/MotionPrimitives';
import { ProtectedRoute } from './components/ProtectedRoute';
import { PublicOnlyRoute } from './components/PublicOnlyRoute';
import { HomePage } from './pages/HomePage';
import { CataloguePage } from './pages/CataloguePage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { QuoteRequestPage } from './pages/QuoteRequestPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { AccountProfilePage } from './pages/AccountProfilePage';
import { MyQuotationsPage } from './pages/MyQuotationsPage';
import { QuotationDetailPage } from './pages/QuotationDetailPage';
import { AdminProtectedRoute } from './components/admin/AdminProtectedRoute';
import { AdminLayout } from './components/admin/AdminLayout';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminEnquiriesPage } from './pages/admin/AdminEnquiriesPage';
import { AdminQuotationsPage } from './pages/admin/AdminQuotationsPage';
import { AdminOrdersPage } from './pages/admin/AdminOrdersPage';
import { AdminCustomersPage } from './pages/admin/AdminCustomersPage';
import { AdminProductsPage } from './pages/admin/AdminProductsPage';
import { AdminCategoriesPage } from './pages/admin/AdminCategoriesPage';
import { AdminInventoryPage } from './pages/admin/AdminInventoryPage';
import { AdminManufacturingPage } from './pages/admin/AdminManufacturingPage';
import { AdminBillingPage } from './pages/admin/AdminBillingPage';
import { AdminAccountingPage } from './pages/admin/AdminAccountingPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminRolesPage } from './pages/admin/AdminRolesPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminStaffAccessPage } from './pages/admin/AdminStaffAccessPage';
import { ADMIN_MODULES, type AdminModuleId } from './utils/adminNavigation';
import { getRouterBasename } from './utils/assetPath';

function AnimatedRoutes() {
  const location = useLocation();

  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        <Route
          path="/"
          element={
            <PageTransition>
              <HomePage />
            </PageTransition>
          }
        />
        <Route
          path="/catalogue"
          element={
            <PageTransition>
              <CataloguePage />
            </PageTransition>
          }
        />
        <Route
          path="/product/:slug"
          element={
            <PageTransition>
              <ProductDetailPage />
            </PageTransition>
          }
        />
        <Route
          path="/quote"
          element={
            <PageTransition>
              <QuoteRequestPage />
            </PageTransition>
          }
        />
        <Route
          path="/login"
          element={
            <PublicOnlyRoute>
              <PageTransition>
                <LoginPage />
              </PageTransition>
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/register"
          element={
            <PublicOnlyRoute>
              <PageTransition>
                <RegisterPage />
              </PageTransition>
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <PageTransition>
              <ForgotPasswordPage />
            </PageTransition>
          }
        />
        <Route
          path="/account"
          element={
            <ProtectedRoute>
              <PageTransition>
                <AccountProfilePage />
              </PageTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <Navigate to="/account" replace />
            </ProtectedRoute>
          }
        />
        <Route
          path="/quotations"
          element={
            <ProtectedRoute>
              <PageTransition>
                <MyQuotationsPage />
              </PageTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/quotations/:quotationId"
          element={
            <ProtectedRoute>
              <PageTransition>
                <QuotationDetailPage />
              </PageTransition>
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AnimatePresence>
  );
}

function renderProtectedAdminElement(
  moduleId: Exclude<AdminModuleId, 'dashboard'>,
  element: ReactElement
) {
  return (
    <AdminProtectedRoute
      requiredPermissions={ADMIN_MODULES[moduleId].requiredPermissions}
      embeddedFallback
    >
      {element}
    </AdminProtectedRoute>
  );
}

function AdminRoutes() {
  return (
    <Routes>
      <Route
        path="/admin"
        element={
          <AdminProtectedRoute>
            <AdminLayout />
          </AdminProtectedRoute>
        }
      >
        <Route index element={<AdminDashboardPage />} />
        <Route path="enquiries" element={renderProtectedAdminElement('enquiries', <AdminEnquiriesPage />)} />
        <Route path="quotations" element={renderProtectedAdminElement('quotations', <AdminQuotationsPage />)} />
        <Route path="orders" element={renderProtectedAdminElement('orders', <AdminOrdersPage />)} />
        <Route path="customers" element={renderProtectedAdminElement('customers', <AdminCustomersPage />)} />
        <Route path="products" element={renderProtectedAdminElement('products', <AdminProductsPage />)} />
        <Route path="categories" element={renderProtectedAdminElement('categories', <AdminCategoriesPage />)} />
        <Route path="inventory" element={renderProtectedAdminElement('inventory', <AdminInventoryPage />)} />
        <Route path="manufacturing" element={renderProtectedAdminElement('manufacturing', <AdminManufacturingPage />)} />
        <Route path="reports" element={renderProtectedAdminElement('reports', <AdminReportsPage />)} />
        <Route path="billing" element={renderProtectedAdminElement('billing', <AdminBillingPage />)} />
        <Route path="accounting" element={renderProtectedAdminElement('accounting', <AdminAccountingPage />)} />
        <Route path="users" element={renderProtectedAdminElement('users', <AdminStaffAccessPage />)} />
        <Route path="roles" element={renderProtectedAdminElement('roles', <AdminRolesPage />)} />
        <Route path="settings" element={renderProtectedAdminElement('settings', <AdminSettingsPage />)} />
        <Route path="profile" element={<AccountProfilePage embeddedInAdmin />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  );
}

function AppShell() {
  const location = useLocation();
  const isAdminRoute =
    location.pathname === '/admin' || location.pathname.startsWith('/admin/');

  if (isAdminRoute) {
    return <AdminRoutes />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#202735]">
      <Navbar />
      <div className="flex-1">
        <AnimatedRoutes />
      </div>
      <Footer />
    </div>
  );
}

export default function App() {
  const [showPreloader, setShowPreloader] = useState(true);
  const basename = getRouterBasename();

  const handleLoadingComplete = useCallback(() => {
    setShowPreloader(false);
  }, []);

  return (
    <BrowserRouter basename={basename}>
      <AuthProvider>
        <AuthorizationProvider>
          <CatalogueProvider>
            <LoadingScreen visible={showPreloader} onComplete={handleLoadingComplete} />
            <ScrollToTop />
            <AppShell />
          </CatalogueProvider>
        </AuthorizationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
