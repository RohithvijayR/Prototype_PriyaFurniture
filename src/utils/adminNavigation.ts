import {
  Armchair,
  Boxes,
  Building2,
  Calculator,
  Factory,
  FileText,
  Layers,
  LayoutDashboard,
  Receipt,
  Settings,
  ShieldCheck,
  UserCog,
  type LucideIcon,
} from 'lucide-react';
import type { ErpPermission } from '../auth';

export type AdminModuleId =
  | 'dashboard'
  | 'quotations'
  | 'customers'
  | 'products'
  | 'categories'
  | 'inventory'
  | 'manufacturing'
  | 'billing'
  | 'accounting'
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
        summary: 'Internal ERP command overview and module workspace directory.',
        plannedScope: [],
      },
    ],
  },
  {
    id: 'business',
    label: 'Business Management',
    items: [
      {
        id: 'quotations',
        label: 'Quotations',
        path: '/admin/quotations',
        groupId: 'business',
        groupLabel: 'Business Management',
        icon: FileText,
        isPlaceholder: true,
        requiredPermissions: ['quotations.read'],
        summary: 'Incoming B2B quotation review, factory pricing preparation, and status progression.',
        plannedScope: [
          'Review submitted customer quotation requests and product snapshots',
          'Prepare itemized factory quotations and manage lifecycle status transitions',
          'Record internal sales desk notes isolated from customer-visible records',
        ],
      },
      {
        id: 'customers',
        label: 'Customers',
        path: '/admin/customers',
        groupId: 'business',
        groupLabel: 'Business Management',
        icon: Building2,
        isPlaceholder: true,
        requiredPermissions: ['customers.read'],
        summary: 'Commercial client directory, salon/institutional accounts, and inquiry history.',
        plannedScope: [
          'Browse registered commercial and individual customer accounts',
          'View organization billing, shipping, and primary contact records',
          'Cross-reference historical quotation requests and order activity',
        ],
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
        isPlaceholder: true,
        requiredPermissions: ['products.read'],
        summary: 'Master catalogue items, PF model codes, specifications, and indicative reference rates.',
        plannedScope: [
          'Manage Priya Furniture models keyed by composite category and PF code identifiers',
          'Maintain specifications, upholstery options, and indicative starting reference rates',
          'Control active catalogue visibility without breaking historical quotation snapshots',
        ],
      },
      {
        id: 'categories',
        label: 'Categories',
        path: '/admin/categories',
        groupId: 'catalogue',
        groupLabel: 'Catalogue',
        icon: Layers,
        isPlaceholder: true,
        requiredPermissions: ['products.read'],
        summary: 'Collection structure, display order, and downloadable catalogue PDF associations.',
        plannedScope: [
          'Organize product collections and storefront category taxonomy',
          'Manage collection descriptions, display ordering, and reference PDFs',
          'Prepare additional institutional furniture lines beyond salon collections',
        ],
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
        isPlaceholder: true,
        requiredPermissions: ['inventory.read'],
        summary: 'Raw materials, upholstery stock, hydraulic components, and finished goods tracking.',
        plannedScope: [
          'Track frames, hydraulic pumps, ceramic basins, foam, and leatherette rolls',
          'Monitor reorder thresholds and stock movements across workshop stores',
          'Reserve component allocations against confirmed production schedules',
        ],
      },
      {
        id: 'manufacturing',
        label: 'Manufacturing',
        path: '/admin/manufacturing',
        groupId: 'operations',
        groupLabel: 'Operations',
        icon: Factory,
        isPlaceholder: true,
        requiredPermissions: ['manufacturing.read'],
        summary: 'Workshop job cards, custom build stages, upholstery finishing, and dispatch readiness.',
        plannedScope: [
          'Convert approved quotations into workshop production orders and job cards',
          'Track fabrication, powder coating, upholstery, quality inspection, and packing',
          'Coordinate dispatch schedules with customer delivery locations',
        ],
      },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    items: [
      {
        id: 'billing',
        label: 'Billing',
        path: '/admin/billing',
        groupId: 'finance',
        groupLabel: 'Finance',
        icon: Receipt,
        isPlaceholder: true,
        requiredPermissions: ['billing.read'],
        summary: 'Proforma invoices, tax invoicing, advance receipts, and dispatch billing records.',
        plannedScope: [
          'Generate proforma and GST tax invoices from approved commercial orders',
          'Track advance deposits, milestone receipts, and balance due schedules',
          'Maintain printable customer billing documentation',
        ],
      },
      {
        id: 'accounting',
        label: 'Accounting',
        path: '/admin/accounting',
        groupId: 'finance',
        groupLabel: 'Finance',
        icon: Calculator,
        isPlaceholder: true,
        requiredPermissions: ['accounting.read'],
        summary: 'Receivables, supplier payables, workshop cost summaries, and financial ledgers.',
        plannedScope: [
          'Monitor accounts receivable aging and customer payment reconciliations',
          'Record raw material supplier payables and manufacturing overhead summaries',
          'Export period summaries for statutory accounting and audit review',
        ],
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
        summary: 'Internal team directory, account activation status, and administrative provisioning.',
        plannedScope: [
          'Provision internal staff, sales desk, and management accounts via server-controlled workflows',
          'Review account status and manage suspension or deactivation safely',
          'Audit account changes without allowing client-side role self-elevation',
        ],
      },
      {
        id: 'roles',
        label: 'Roles & Permissions',
        path: '/admin/roles',
        groupId: 'administration',
        groupLabel: 'Administration',
        icon: ShieldCheck,
        isPlaceholder: true,
        requiredPermissions: ['roles.manage'],
        summary: 'Centralized role-based access control architecture backed by verified Firebase Custom Claims.',
        plannedScope: [
          'Manage owner, admin, staff, and customer role assignments through a trusted backend',
          'Enforce server-verified custom claims and aligned Firestore Security Rules',
          'Maintain audit trails for every privileged role assignment or revocation',
        ],
      },
      {
        id: 'settings',
        label: 'Settings',
        path: '/admin/settings',
        groupId: 'administration',
        groupLabel: 'Administration',
        icon: Settings,
        isPlaceholder: true,
        requiredPermissions: ['settings.manage'],
        summary: 'Company profile, quotation reference prefixes, tax defaults, and ERP configuration.',
        plannedScope: [
          'Configure organization legal details, sales desk contacts, and factory address',
          'Manage quotation numbering conventions and default commercial terms',
          'Control internal ERP workspace preferences once backend settings rules are enabled',
        ],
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
