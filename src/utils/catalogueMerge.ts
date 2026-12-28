import type { CatalogueCategory, CatalogueProduct, CategoryId } from '../types/catalogue';

export interface PublicCatalogueOverridePayload {
  id: string;
  slug: string;
  productCode: string;
  categoryId: CategoryId;
  categoryLabel: string;
  name: string;
  description: string;
  features: string[];
  specifications: Array<{ label: string; value: string }>;
  imagePaths: string[];
  indicativeBaseRateInr: number | null;
  pricingMode: 'indicative_starting_from' | 'quote_only';
  isCustomizable: boolean;
  customizationOptions: string[];
  isActive: boolean;
  featured: boolean;
}

/**
 * Pure deterministic merge of Admin-managed Firestore product overlays/additions
 * onto the verified 59-product baseline storefront catalogue.
 *
 * - Preserves all 59 baseline models when no override exists.
 * - Hides models explicitly marked `isActive === false` by Admin.
 * - Reflects Admin edits to name, code, description, specs, features, images, and rates.
 * - Appends brand-new active products created in Admin Products.
 */
export function mergePublicCatalogueProducts(
  baseProducts: readonly CatalogueProduct[],
  overrides: readonly PublicCatalogueOverridePayload[],
  categories: readonly CatalogueCategory[] = [],
  resolveAsset: (assetPath: string) => string = (path) => path
): CatalogueProduct[] {
  if (!overrides || overrides.length === 0) {
    return [...baseProducts];
  }

  const overrideById = new Map<string, PublicCatalogueOverridePayload>();
  for (const ov of overrides) {
    overrideById.set(ov.id, ov);
  }

  const categoryMetaById = new Map(categories.map((c) => [c.id, c]));
  const merged: CatalogueProduct[] = [];
  const consumedIds = new Set<string>();

  for (const base of baseProducts) {
    const ov = overrideById.get(base.id);
    if (!ov) {
      merged.push(base);
      continue;
    }
    consumedIds.add(ov.id);
    if (!ov.isActive) {
      // Admin deactivated this model from public storefront visibility
      continue;
    }

    const resolvedImages =
      ov.imagePaths.length > 0
        ? ov.imagePaths.map((path, idx) => ({
            url: resolveAsset(path),
            alt: `${ov.productCode} — ${ov.name}${idx > 0 ? ` (View ${idx + 1})` : ''}`,
          }))
        : base.images;

    const resolvedColorVariants =
      ov.imagePaths.length > 0
        ? base.colorVariants?.filter((variant) => variant.imageIndex < resolvedImages.length)
        : base.colorVariants;

    merged.push({
      ...base,
      slug: ov.slug || base.slug,
      productCode: ov.productCode || base.productCode,
      categoryId: ov.categoryId || base.categoryId,
      categoryLabel: ov.categoryLabel || base.categoryLabel,
      name: ov.name || base.name,
      description: ov.description || base.description,
      features: ov.features.length > 0 ? ov.features : base.features,
      specifications: ov.specifications.length > 0 ? ov.specifications : base.specifications,
      images: resolvedImages,
      colorVariants:
        resolvedColorVariants && resolvedColorVariants.length > 1
          ? resolvedColorVariants
          : undefined,
      baseReferenceRate:
        ov.pricingMode === 'indicative_starting_from' && ov.indicativeBaseRateInr !== null
          ? ov.indicativeBaseRateInr
          : undefined,
      pricingLabel:
        ov.pricingMode === 'indicative_starting_from' && ov.indicativeBaseRateInr !== null
          ? 'Indicative Starting Rate'
          : 'Price on Quotation',
      customisationOptions:
        ov.isCustomizable && ov.customizationOptions.length > 0
          ? ov.customizationOptions
          : ov.isCustomizable
            ? base.customisationOptions
            : [],
      featured: ov.featured,
    });
  }

  // Append newly added Admin products not present in the static 59-product baseline
  for (const ov of overrides) {
    if (consumedIds.has(ov.id) || !ov.isActive) continue;
    const catMeta = categoryMetaById.get(ov.categoryId);
    const images =
      ov.imagePaths.length > 0
        ? ov.imagePaths.map((path, idx) => ({
            url: resolveAsset(path),
            alt: `${ov.productCode} — ${ov.name}${idx > 0 ? ` (View ${idx + 1})` : ''}`,
          }))
        : catMeta?.image
          ? [{ url: catMeta.image, alt: `${ov.productCode} — ${ov.name}` }]
          : [];

    merged.push({
      id: ov.id,
      slug: ov.slug || ov.id,
      productCode: ov.productCode,
      name: ov.name,
      categoryId: ov.categoryId,
      categoryLabel: ov.categoryLabel || catMeta?.name || ov.categoryId,
      description:
        ov.description || `Commercial-grade ${ov.name} crafted by Priya Furniture.`,
      features: ov.features,
      specifications: ov.specifications,
      images,
      baseReferenceRate:
        ov.pricingMode === 'indicative_starting_from' && ov.indicativeBaseRateInr !== null
          ? ov.indicativeBaseRateInr
          : undefined,
      pricingLabel:
        ov.pricingMode === 'indicative_starting_from' && ov.indicativeBaseRateInr !== null
          ? 'Indicative Starting Rate'
          : 'Price on Quotation',
      availabilityStatus: 'Available on Quotation',
      customisationOptions: ov.isCustomizable ? ov.customizationOptions : [],
      featured: ov.featured,
    });
  }

  return merged;
}
