import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Download, Layers } from 'lucide-react';
import { CATEGORIES, PRODUCTS } from '../../data/catalogue';
import {
  fetchAdminProductOverrides,
  mergeCatalogueWithOverrides,
} from '../../services/adminErpService';
import type { AdminProductOverrideRecord } from '../../types/adminErp';
import { SafeImage } from '../../components/SafeImage';
import {
  AdminGlassPanel,
  AdminPageHeader,
  formatInr,
} from '../../components/admin/AdminUiPrimitives';

export function AdminCategoriesPage() {
  const [overrides, setOverrides] = useState<AdminProductOverrideRecord[]>([]);

  useEffect(() => {
    void fetchAdminProductOverrides()
      .then((res) => setOverrides(res.items))
      .catch(() => {
        // Static catalogue remains authoritative fallback when overlay backend is unreachable.
      });
  }, []);

  const mergedProducts = useMemo(() => mergeCatalogueWithOverrides(overrides), [overrides]);

  const categoryStats = useMemo(() => {
    return CATEGORIES.map((category) => {
      const items = mergedProducts.filter((p) => p.categoryId === category.id);
      const activeCount = items.filter((p) => p.isActive).length;
      const featuredCount = items.filter((p) => p.featured).length;
      const rates = items
        .map((p) => p.indicativeBaseRateInr)
        .filter((rate): rate is number => typeof rate === 'number' && rate > 0);
      const minRate = rates.length > 0 ? Math.min(...rates) : null;
      const maxRate = rates.length > 0 ? Math.max(...rates) : null;

      return {
        category,
        totalCount: items.length,
        activeCount,
        featuredCount,
        minRate,
        maxRate,
        coverImage: category.image || items.find((p) => p.primaryImageUrl)?.primaryImageUrl || '',
      };
    });
  }, [mergedProducts]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Catalogue · Collection Structure"
        title="Product Categories"
        description={`Priya Furniture organizes its ${mergedProducts.length}-model commercial furniture line across ${CATEGORIES.length} verified collections (${PRODUCTS.length} baseline catalogue models plus Admin additions).`}
        actions={
          <Link
            to="/admin/products"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 transition-colors whitespace-nowrap"
          >
            <span>Open Full Product Catalogue</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      />

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {categoryStats.map(
          ({ category, totalCount, activeCount, featuredCount, minRate, maxRate, coverImage }) => (
            <AdminGlassPanel key={category.id} className="overflow-hidden flex flex-col">
              <div className="grid grid-cols-1 sm:grid-cols-5 h-full">
                <div className="sm:col-span-2 aspect-[4/3] sm:aspect-auto bg-[#FAF8F4] dark:bg-slate-800 border-b sm:border-b-0 sm:border-r border-[#E9E0D3] dark:border-slate-800">
                  <SafeImage
                    src={coverImage}
                    alt={category.imageAlt}
                    fallbackTitle={category.shortName}
                    className="w-full h-full object-cover"
                  />
                </div>

              <div className="sm:col-span-3 p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[#9B4D17] dark:text-amber-400 font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="font-mono">{category.id}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#202735] dark:text-slate-200">
                      {totalCount} models
                    </span>
                  </div>

                  <h2 className="mt-1.5 font-display text-xl font-medium text-[#202735] dark:text-slate-100">
                    {category.name}
                  </h2>
                  <p className="mt-1.5 text-xs text-[#586070] dark:text-slate-400 leading-relaxed">
                    {category.description}
                  </p>

                  <dl className="mt-4 grid grid-cols-3 gap-2 pt-3 border-t border-[#EFE8DC] dark:border-slate-800 text-xs">
                    <div>
                      <dt className="text-[#586070] dark:text-slate-400">Active</dt>
                      <dd className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                        {activeCount} / {totalCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#586070] dark:text-slate-400">Featured</dt>
                      <dd className="font-mono font-semibold text-[#202735] dark:text-slate-100 tabular-nums mt-0.5">
                        {featuredCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#586070] dark:text-slate-400">Indicative Ref.</dt>
                      <dd className="font-mono font-medium text-[#202735] dark:text-slate-200 tabular-nums mt-0.5">
                        {minRate !== null && maxRate !== null
                          ? minRate === maxRate
                            ? formatInr(minRate)
                            : `${formatInr(minRate)}–${formatInr(maxRate)}`
                          : 'Quote Only'}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EFE8DC] dark:border-slate-800">
                  <Link
                    to={`/admin/products?category=${category.id}`}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9B4D17] dark:text-amber-400 hover:underline"
                  >
                    <span>Manage Models</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>

                  {category.cataloguePdfUrl && (
                    <a
                      href={category.cataloguePdfUrl}
                      download
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Catalogue PDF</span>
                    </a>
                  )}
                </div>
              </div>
              </div>
            </AdminGlassPanel>
          )
        )}
      </section>
    </div>
  );
}
