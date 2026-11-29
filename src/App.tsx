import { useState, useCallback } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { AuthProvider } from './contexts/AuthContext';
import { AuthorizationProvider } from './contexts/AuthorizationContext';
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
import { AdminModulePlaceholderPage } from './pages/admin/AdminModulePlaceholderPage';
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

function renderProtectedAdminModule(moduleId: Exclude<AdminModuleId, 'dashboard'>) {
  return (
    <AdminProtectedRoute
      requiredPermissions={ADMIN_MODULES[moduleId].requiredPermissions}
      embeddedFallback
    >
      <AdminModulePlaceholderPage moduleId={moduleId} />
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
        <Route path="quotations" element={renderProtectedAdminModule('quotations')} />
        <Route path="customers" element={renderProtectedAdminModule('customers')} />
        <Route path="products" element={renderProtectedAdminModule('products')} />
        <Route path="categories" element={renderProtectedAdminModule('categories')} />
        <Route path="inventory" element={renderProtectedAdminModule('inventory')} />
        <Route path="manufacturing" element={renderProtectedAdminModule('manufacturing')} />
        <Route path="billing" element={renderProtectedAdminModule('billing')} />
        <Route path="accounting" element={renderProtectedAdminModule('accounting')} />
        <Route
          path="users"
          element={
            <AdminProtectedRoute
              requiredPermissions={ADMIN_MODULES.users.requiredPermissions}
              embeddedFallback
            >
              <AdminStaffAccessPage />
            </AdminProtectedRoute>
          }
        />
        <Route path="roles" element={renderProtectedAdminModule('roles')} />
        <Route path="settings" element={renderProtectedAdminModule('settings')} />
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
          <LoadingScreen visible={showPreloader} onComplete={handleLoadingComplete} />
          <ScrollToTop />
          <AppShell />
        </AuthorizationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
