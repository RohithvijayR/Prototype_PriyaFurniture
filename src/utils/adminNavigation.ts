import {
  Armchair,
  BarChart3,
  Boxes,
  Building2,
  Calculator,
  ClipboardList,
  Factory,
  FileText,
  Layers,
  LayoutDashboard,
  MessageSquareText,
  Receipt,
  Settings,
  ShieldCheck,
  UserCog,
  type LucideIcon,
} from 'lucide-react';
import type { ErpPermission } from '../auth';

export type AdminModuleId =
  | 'dashboard'
  | 'enquiries'
  | 'quotations'
  | 'orders'
  | 'customers'
  | 'products'
  | 'categories'
  | 'inventory'
  | 'manufacturing'
  | 'billing'
  | 'accounting'
  | 'reports'
  | 'users'
  | 'roles'
  | 'settings';

export type AdminGroupId =
  | 'overview'
  | 'business'
  | 'catalogue'
  | 'operations'
  | 'finance'
  | 'administration';

export interface AdminNavItem {
  id: AdminModuleId;
  label: string;
  path: string;
  groupId: AdminGroupId;
  groupLabel: string;
  icon: LucideIcon;
  isPlaceholder: boolean;
  requiredPermissions?: readonly ErpPermission[];
  summary: string;
  plannedScope: readonly string[];
}

export interface AdminNavGroup {
  id: AdminGroupId;
  label: string;
  hideHeading?: boolean;
  items: readonly AdminNavItem[];
}

export interface AdminBreadcrumb {
  label: string;
  to?: string;
}

export const ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = [
  {
    id: 'overview',
    label: 'Overview',
    hideHeading: true,
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        path: '/admin',
        groupId: 'overview',
        groupLabel: 'Overview',
        icon: LayoutDashboard,
        isPlaceholder: false,
        summary: 'Live business overview, KPIs, pipeline charts, pending actions, and activity feed.',
        plannedScope: [],
      },
    ],
  },
  {
    id: 'business',
    label: 'Business Management',
    items: [
      {
        id: 'enquiries',
        label: 'Enquiries',
        path: '/admin/enquiries',
        groupId: 'business',
        groupLabel: 'Business Management',
        icon: MessageSquareText,
        isPlaceholder: false,
        requiredPermissions: ['quotations.read'],
        summary: 'Website, phone, and WhatsApp lead intake, staff assignment, and follow-up tracking.',
        plannedScope: [],
      },
      {
        id: 'quotations',
        label: 'Quotations',
        path: '/admin/quotations',
        groupId: 'business',
        groupLabel: 'Business Management',
        icon: FileText,
        isPlaceholder: false,
        requiredPermissions: ['quotations.read'],
        summary: 'RFQ review, authorized pricing & GST preparation, PDF generation, revisions, and approval.',
        plannedScope: [],
      },
      {
        id: 'orders',
        label: 'Orders',
        path: '/admin/orders',
        groupId: 'business',
        groupLabel: 'Business Management',
        icon: ClipboardList,
        isPlaceholder: false,
        requiredPermissions: ['manufacturing.read'],
        summary: 'Order conversion from approved quotations, production status tracking, and delivery schedules.',
        plannedScope: [],
      },
      {
        id: 'customers',
        label: 'Customers',
        path: '/admin/customers',
        groupId: 'business',
        groupLabel: 'Business Management',
        icon: Building2,
        isPlaceholder: false,
        requiredPermissions: ['customers.read'],
        summary: 'Individual and business customer directory, profiles, and full enquiry/quotation/order history.',
        plannedScope: [],
      },
    ],
  },
  {
    id: 'catalogue',
    label: 'Catalogue',
    items: [
      {
        id: 'products',
        label: 'Products',
        path: '/admin/products',
        groupId: 'catalogue',
        groupLabel: 'Catalogue',
        icon: Armchair,
        isPlaceholder: false,
        requiredPermissions: ['products.read'],
        summary: 'Master furniture catalogue, PF model codes, specifications, customisation options, and availability.',
        plannedScope: [],
      },
      {
        id: 'categories',
        label: 'Categories',
        path: '/admin/categories',
        groupId: 'catalogue',
        groupLabel: 'Catalogue',
        icon: Layers,
        isPlaceholder: false,
        requiredPermissions: ['products.read'],
        summary: 'Collection structure, product distribution, and downloadable Priya Furniture catalogue PDFs.',
        plannedScope: [],
      },
    ],
  },
  {
    id: 'operations',
    label: 'Operations',
    items: [
      {
        id: 'inventory',
        label: 'Inventory',
        path: '/admin/inventory',
        groupId: 'operations',
        groupLabel: 'Operations',
        icon: Boxes,
        isPlaceholder: false,
        requiredPermissions: ['inventory.read'],
        summary: 'Raw materials, upholstery stock, hydraulic components, and finished goods tracking.',
        plannedScope: [],
      },
      {
        id: 'manufacturing',
        label: 'Manufacturing',
        path: '/admin/manufacturing',
        groupId: 'operations',
        groupLabel: 'Operations',
        icon: Factory,
        isPlaceholder: false,
        requiredPermissions: ['manufacturing.read'],
        summary: 'Workshop job cards, custom build stages, upholstery finishing, and dispatch readiness.',
        plannedScope: [],
      },
    ],
  },
  {
    id: 'finance',
    label: 'Finance & Analytics',
    items: [
      {
        id: 'reports',
        label: 'Reports & Analytics',
        path: '/admin/reports',
        groupId: 'finance',
        groupLabel: 'Finance & Analytics',
        icon: BarChart3,
        isPlaceholder: false,
        requiredPermissions: ['quotations.read'],
        summary: 'Sales, revenue, quotation conversion, order fulfillment, customer, and product demand reports.',
        plannedScope: [],
      },
      {
        id: 'billing',
        label: 'Billing',
        path: '/admin/billing',
        groupId: 'finance',
        groupLabel: 'Finance & Analytics',
        icon: Receipt,
        isPlaceholder: false,
        requiredPermissions: ['billing.read'],
        summary: 'Proforma invoices, tax invoicing, advance receipts, and dispatch billing records.',
        plannedScope: [],
      },
      {
        id: 'accounting',
        label: 'Accounting',
        path: '/admin/accounting',
        groupId: 'finance',
        groupLabel: 'Finance & Analytics',
        icon: Calculator,
        isPlaceholder: false,
        requiredPermissions: ['accounting.read'],
        summary: 'Receivables, supplier payables, workshop cost summaries, and financial ledgers.',
        plannedScope: [],
      },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    items: [
      {
        id: 'users',
        label: 'Staff & Users',
        path: '/admin/users',
        groupId: 'administration',
        groupLabel: 'Administration',
        icon: UserCog,
        isPlaceholder: false,
        requiredPermissions: ['users.manage'],
        summary: 'Internal team directory, account provisioning, role assignment, suspension, and audit logs.',
        plannedScope: [],
      },
      {
        id: 'roles',
        label: 'Roles & Permissions',
        path: '/admin/roles',
        groupId: 'administration',
        groupLabel: 'Administration',
        icon: ShieldCheck,
        isPlaceholder: false,
        requiredPermissions: ['roles.manage'],
        summary: 'Authoritative RBAC matrix backed by verified Firebase Custom Claims and Owner Bootstrap.',
        plannedScope: [],
      },
      {
        id: 'settings',
        label: 'Settings',
        path: '/admin/settings',
        groupId: 'administration',
        groupLabel: 'Administration',
        icon: Settings,
        isPlaceholder: false,
        requiredPermissions: ['settings.manage'],
        summary: 'Company profile, contact details, GST & billing preferences, quotation terms, and notifications.',
        plannedScope: [],
      },
    ],
  },
] as const;

export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap(
  (group) => group.items
);

export const ADMIN_MODULES: Record<AdminModuleId, AdminNavItem> = ADMIN_NAV_ITEMS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<AdminModuleId, AdminNavItem>
);

export function resolveAdminNavItem(pathname: string): AdminNavItem {
  const normalized = pathname.replace(/\/+$/, '') || '/admin';
  const exact = ADMIN_NAV_ITEMS.find((item) => item.path === normalized);
  if (exact) return exact;

  const prefixMatch = ADMIN_NAV_ITEMS.find(
    (item) => item.path !== '/admin' && normalized.startsWith(`${item.path}/`)
  );
  return prefixMatch ?? ADMIN_MODULES.dashboard;
}

export function getAdminBreadcrumbs(item: AdminNavItem): AdminBreadcrumb[] {
  if (item.id === 'dashboard') {
    return [{ label: 'ERP Admin', to: '/admin' }, { label: 'Dashboard' }];
  }
  return [
    { label: 'ERP Admin', to: '/admin' },
    { label: item.groupLabel },
    { label: item.label },
  ];
}

export {
  evaluateAdminWorkspaceAccess,
  type AdminWorkspaceAccessDecision,
  type AdminWorkspaceDenialReason,
} from '../auth';

export function formatAdminTodayDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}
