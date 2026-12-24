import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Edit3,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import { CATEGORIES, PRODUCTS, type CategoryId } from '../../data/catalogue';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import { useCatalogue } from '../../contexts/CatalogueContext';
import {
  AdminErpError,
  fetchAdminProductOverrides,
  mergeCatalogueWithOverrides,
  saveAdminProductOverride,
} from '../../services/adminErpService';
import type {
  AdminMergedProduct,
  AdminProductOverrideRecord,
  UpsertAdminProductInput,
} from '../../types/adminErp';
import { SafeImage } from '../../components/SafeImage';
import {
  AdminEmptyState,
  AdminGlassPanel,
  AdminModal,
  AdminPageHeader,
  formatInr,
} from '../../components/admin/AdminUiPrimitives';

interface ProductFormState {
  id?: string;
  productCode: string;
  categoryId: CategoryId;
  name: string;
  description: string;
  imagePath: string;
  featuresText: string;
  specsText: string;
  customizationText: string;
  pricingMode: 'indicative_starting_from' | 'quote_only';
  indicativeBaseRateInr: string;
  isCustomizable: boolean;
  isActive: boolean;
  featured: boolean;
}

const ORIGIN_LABELS: Record<AdminMergedProduct['recordOrigin'], string> = {
  static_catalogue: 'Static Catalogue',
  catalogue_with_override: 'Edited Overlay',
  firestore_addition: 'Added Product',
};

function emptyProductForm(): ProductFormState {
  return {
    productCode: '',
    categoryId: 'barber-chairs',
    name: '',
    description: '',
    imagePath: '',
    featuresText: '',
    specsText: '',
    customizationText:
      'Upholstery leatherette colour customisation\nFrame finish options\nCustom salon dimensions on bulk orders',
    pricingMode: 'quote_only',
    indicativeBaseRateInr: '',
    isCustomizable: true,
    isActive: true,
    featured: false,
  };
}

function productToForm(product: AdminMergedProduct): ProductFormState {
  return {
    id: product.id,
    productCode: product.productCode,
    categoryId: product.categoryId,
    name: product.name,
    description: product.description,
    imagePath: product.imagePaths[0] || '',
    featuresText: product.features.join('\n'),
    specsText: product.specifications.map((s) => `${s.label}: ${s.value}`).join('\n'),
    customizationText: product.customizationOptions.join('\n'),
    pricingMode: product.pricingMode,
    indicativeBaseRateInr:
      product.indicativeBaseRateInr !== null ? String(product.indicativeBaseRateInr) : '',
    isCustomizable: product.isCustomizable,
    isActive: product.isActive,
    featured: product.featured,
  };
}

export function AdminProductsPage() {
  const { hasPermission } = useAuthorization();
  const { refreshCatalogue } = useCatalogue();
  const canCreate = hasPermission('products.create');
  const canUpdate = hasPermission('products.update');
  const [searchParams, setSearchParams] = useSearchParams();

  const [overrides, setOverrides] = useState<AdminProductOverrideRecord[]>([]);
  const [syncLoading, setSyncLoading] = useState(true);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CategoryId>(() => {
    const fromQuery = searchParams.get('category');
    return CATEGORIES.some((c) => c.id === fromQuery) ? (fromQuery as CategoryId) : 'all';
  });
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [originFilter, setOriginFilter] = useState<'all' | AdminMergedProduct['recordOrigin']>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<AdminMergedProduct | null>(null);
  const [form, setForm] = useState<ProductFormState>(emptyProductForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadOverrides = useCallback(async () => {
    setSyncLoading(true);
    setSyncNotice(null);
    try {
      const response = await fetchAdminProductOverrides();
      setOverrides(response.items);
    } catch (err) {
      setSyncNotice(
        err instanceof AdminErpError
          ? `${err.message} Showing all ${PRODUCTS.length} verified catalogue models from the local storefront source.`
          : `Showing all ${PRODUCTS.length} verified catalogue models. Live Firestore overlays could not be fetched.`
      );
    } finally {
      setSyncLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverrides();
  }, [loadOverrides]);

  const mergedProducts = useMemo(() => mergeCatalogueWithOverrides(overrides), [overrides]);

  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return mergedProducts.filter((product) => {
      if (categoryFilter !== 'all' && product.categoryId !== categoryFilter) return false;
      if (statusFilter === 'active' && !product.isActive) return false;
      if (statusFilter === 'inactive' && product.isActive) return false;
      if (originFilter !== 'all' && product.recordOrigin !== originFilter) return false;
      if (!query) return true;
      return (
        product.productCode.toLowerCase().includes(query) ||
        product.name.toLowerCase().includes(query) ||
        product.categoryLabel.toLowerCase().includes(query) ||
        product.description.toLowerCase().includes(query)
      );
    });
  }, [mergedProducts, categoryFilter, statusFilter, originFilter, searchQuery]);

  const handleCategoryChange = (value: 'all' | CategoryId) => {
    setCategoryFilter(value);
    if (value === 'all') {
      searchParams.delete('category');
    } else {
      searchParams.set('category', value);
    }
    setSearchParams(searchParams, { replace: true });
  };

  const openCreateModal = () => {
    setEditingProduct(null);
    setForm(emptyProductForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (product: AdminMergedProduct) => {
    setEditingProduct(product);
    setForm(productToForm(product));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!form.productCode.trim() || !form.name.trim()) {
      setFormError('Product code (e.g., PF 021) and model name are required.');
      return;
    }

    const categoryObj = CATEGORIES.find((c) => c.id === form.categoryId);
    const parsedRate =
      form.pricingMode === 'indicative_starting_from' && form.indicativeBaseRateInr.trim()
        ? Number(form.indicativeBaseRateInr)
        : null;

    if (
      form.pricingMode === 'indicative_starting_from' &&
      (parsedRate === null || !Number.isFinite(parsedRate) || parsedRate <= 0)
    ) {
      setFormError('Enter a valid positive indicative reference rate or switch to Quote Only.');
      return;
    }

    const features = form.featuresText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const specifications = form.specsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const sep = line.indexOf(':');
        if (sep === -1) return { label: 'Specification', value: line };
        return {
          label: line.slice(0, sep).trim() || 'Specification',
          value: line.slice(sep + 1).trim(),
        };
      })
      .filter((spec) => Boolean(spec.value));

    const customizationOptions = form.customizationText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const payload: UpsertAdminProductInput = {
      id: form.id,
      productCode: form.productCode.trim().toUpperCase(),
      categoryId: form.categoryId,
      categoryLabel: categoryObj?.shortName || form.categoryId,
      name: form.name.trim(),
      description: form.description.trim(),
      features,
      specifications,
      imagePaths: form.imagePath.trim() ? [form.imagePath.trim()] : [],
      indicativeBaseRateInr: parsedRate,
      pricingMode: form.pricingMode,
      isCustomizable: form.isCustomizable,
      customizationOptions,
      isActive: form.isActive,
      featured: form.featured,
    };

    setSaving(true);
    try {
      const { product } = await saveAdminProductOverride(payload);
      setModalOpen(false);
      setFeedback(
        editingProduct
          ? `Saved Firestore catalogue overlay for ${product.productCode} (${product.name}).`
          : `Added ${product.productCode} (${product.name}) to the catalogue.`
      );
      await loadOverrides();
      void refreshCatalogue();
    } catch (err) {
      setFormError(
        err instanceof AdminErpError ? err.message : 'Unable to save product record.'
      );
    } finally {
      setSaving(false);
    }
  };

  const activeCount = mergedProducts.filter((p) => p.isActive).length;
  const overlayCount = mergedProducts.filter(
    (p) => p.recordOrigin !== 'static_catalogue'
  ).length;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Catalogue · Master Product Registry"
        title="Product & Catalogue Management"
        description="Manages Priya Furniture's authoritative 59-model storefront catalogue alongside Firestore product overlays, customisation options, availability, and indicative reference pricing."
        actions={
          <>
            <Link
              to="/admin/categories"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <span>View Collections</span>
            </Link>
            <button
              type="button"
              onClick={() => void loadOverrides()}
              disabled={syncLoading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncLoading ? 'animate-spin' : ''}`} />
              <span>Sync Overlays</span>
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Product</span>
              </button>
            )}
          </>
        }
      />

      {feedback && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/40 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {syncNotice && (
        <div className="px-4 py-3 rounded-xl border border-amber-300/70 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-[#7D3B10] dark:text-amber-300 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{syncNotice}</span>
        </div>
      )}

      {/* Catalogue KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Total Models</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {mergedProducts.length}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Active &amp; Available</p>
          <p className="mt-1 font-display text-2xl font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
            {activeCount}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Collections</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {CATEGORIES.length}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Firestore Overlays / Additions</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
            {overlayCount}
          </p>
        </AdminGlassPanel>
      </section>

      {/* Filter Toolbar */}
      <AdminGlassPanel className="p-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-[#586070] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by PF model code, product name, category, or description..."
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 placeholder:text-[#586070]/70 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#9B4D17] dark:focus:border-amber-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by collection"
              value={categoryFilter}
              onChange={(e) => handleCategoryChange(e.target.value as 'all' | CategoryId)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Collections ({mergedProducts.length})</option>
              {CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.shortName}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by availability"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Availability</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
            </select>

            <select
              aria-label="Filter by source"
              value={originFilter}
              onChange={(e) =>
                setOriginFilter(e.target.value as 'all' | AdminMergedProduct['recordOrigin'])
              }
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Sources</option>
              <option value="static_catalogue">Static Catalogue</option>
              <option value="catalogue_with_override">Edited Overlays</option>
              <option value="firestore_addition">Added Products</option>
            </select>
          </div>
        </div>
      </AdminGlassPanel>

      {/* Product Table */}
      {filteredProducts.length === 0 ? (
        <AdminGlassPanel>
          <AdminEmptyState
            title="No matching catalogue models"
            description="Adjust your search query or collection filters to inspect Priya Furniture products."
          />
        </AdminGlassPanel>
      ) : (
        <AdminGlassPanel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[11px] uppercase tracking-wider text-[#586070] dark:text-slate-400">
                  <th className="py-3 px-5 font-medium">Product</th>
                  <th className="py-3 px-4 font-medium">Collection</th>
                  <th className="py-3 px-4 font-medium">Indicative Ref. Rate</th>
                  <th className="py-3 px-4 font-medium">Status &amp; Source</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80 text-sm">
                {filteredProducts.map((product) => (
                  <tr
                    key={product.id}
                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#E9E0D3] dark:border-slate-700 shrink-0 bg-[#FAF8F4] dark:bg-slate-800">
                          <SafeImage
                            src={product.primaryImageUrl || ''}
                            alt={product.name}
                            fallbackTitle={product.productCode}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[#9B4D17] dark:text-amber-400">
                              {product.productCode}
                            </span>
                            {product.featured && (
                              <Star
                                className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0"
                                aria-label="Featured model"
                              />
                            )}
                          </div>
                          <div className="font-medium text-[#202735] dark:text-slate-100 truncate max-w-[280px]">
                            {product.name}
                          </div>
                          <div className="text-[11px] text-[#586070] dark:text-slate-400 truncate max-w-[280px]">
                            {product.specifications.length} specs · {product.features.length} features
                            {product.isCustomizable ? ' · Customisable' : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#202735] dark:text-slate-200">
                      {product.categoryLabel}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {product.indicativeBaseRateInr ? (
                        <div>
                          <div className="font-mono font-medium tabular-nums text-[#202735] dark:text-slate-100">
                            From {formatInr(product.indicativeBaseRateInr)}
                          </div>
                          <div className="text-[11px] text-[#586070] dark:text-slate-400">
                            Indicative ref. only
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#586070] dark:text-slate-400">Quote on Request</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div
                        className={
                          product.isActive
                            ? 'font-medium text-emerald-700 dark:text-emerald-400'
                            : 'font-medium text-rose-700 dark:text-rose-400'
                        }
                      >
                        {product.isActive ? 'Active' : 'Inactive'}
                      </div>
                      <div className="text-[11px] text-[#586070] dark:text-slate-400">
                        {ORIGIN_LABELS[product.recordOrigin]}
                      </div>
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {product.isActive && (
                          <Link
                            to={`/product/${product.slug}`}
                            className="p-1.5 rounded-lg text-[#586070] dark:text-slate-400 hover:text-[#202735] dark:hover:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800"
                            aria-label={`View ${product.name} on storefront`}
                            title="View on storefront"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        )}
                        {canUpdate && (
                          <button
                            type="button"
                            onClick={() => openEditModal(product)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#202735] dark:text-slate-200 border border-[#D9CBB8] dark:border-slate-700 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-3 border-t border-[#E9E0D3] dark:border-slate-800 text-xs text-[#586070] dark:text-slate-400">
            Showing {filteredProducts.length} of {mergedProducts.length} catalogue models. Indicative
            reference rates never auto-set final commercial quotation prices.
          </div>
        </AdminGlassPanel>
      )}

      {/* Add / Edit Product Overlay Modal */}
      <AdminModal
        open={modalOpen}
        title={
          editingProduct
            ? `Edit ${editingProduct.productCode} — ${editingProduct.name}`
            : 'Add Catalogue Product'
        }
        subtitle="Persists cleanly to Firestore `/products/{categoryId}__{productCode}` without duplicating the storefront catalogue."
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                PF Model Code *
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingProduct)}
                value={form.productCode}
                onChange={(e) => setForm((s) => ({ ...s, productCode: e.target.value }))}
                placeholder="PF 022"
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 disabled:opacity-60"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Collection *
              </label>
              <select
                disabled={Boolean(editingProduct)}
                value={form.categoryId}
                onChange={(e) =>
                  setForm((s) => ({ ...s, categoryId: e.target.value as CategoryId }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 disabled:opacity-60"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Product Title *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Image Asset Path
              </label>
              <input
                type="text"
                value={form.imagePath}
                onChange={(e) => setForm((s) => ({ ...s, imagePath: e.target.value }))}
                placeholder="/assets/catalogue/..."
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Description
            </label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Pricing Display Mode
              </label>
              <select
                value={form.pricingMode}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    pricingMode: e.target.value as 'indicative_starting_from' | 'quote_only',
                  }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                <option value="quote_only">Quote Only (Price on Request)</option>
                <option value="indicative_starting_from">Indicative Starting From (Ref. Only)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Indicative Base Rate (INR · Reference Only)
              </label>
              <input
                type="number"
                min={0}
                step={100}
                disabled={form.pricingMode === 'quote_only'}
                value={form.indicativeBaseRateInr}
                onChange={(e) => setForm((s) => ({ ...s, indicativeBaseRateInr: e.target.value }))}
                placeholder="e.g. 18500"
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 disabled:opacity-50"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Key Features (one per line)
              </label>
              <textarea
                rows={4}
                value={form.featuresText}
                onChange={(e) => setForm((s) => ({ ...s, featuresText: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-xs bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Specifications (`Label: Value` per line)
              </label>
              <textarea
                rows={4}
                value={form.specsText}
                onChange={(e) => setForm((s) => ({ ...s, specsText: e.target.value }))}
                placeholder="Frame: Heavy-duty MS powder-coated&#10;Recline: 45–55 degree hydraulic"
                className="w-full px-3.5 py-2 rounded-xl text-xs bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Customisation Options (one per line)
            </label>
            <textarea
              rows={2}
              value={form.customizationText}
              onChange={(e) => setForm((s) => ({ ...s, customizationText: e.target.value }))}
              className="w-full px-3.5 py-2 rounded-xl text-xs bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1 text-xs text-[#202735] dark:text-slate-200">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm((s) => ({ ...s, isActive: e.target.checked }))}
                className="accent-[#9B4D17]"
              />
              <span>Active / Available for Quotation</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isCustomizable}
                onChange={(e) => setForm((s) => ({ ...s, isCustomizable: e.target.checked }))}
                className="accent-[#9B4D17]"
              />
              <span>Supports Customisation</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(e) => setForm((s) => ({ ...s, featured: e.target.checked }))}
                className="accent-[#9B4D17]"
              />
              <span>Featured Model</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E9E0D3] dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : editingProduct ? 'Save Product Overlay' : 'Add Product'}
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
