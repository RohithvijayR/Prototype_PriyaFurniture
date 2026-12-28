/**
 * Pure, dependency-free backend product category registry, Admin product write validation,
 * and public storefront catalogue sanitization.
 *
 * Kept free of `firebase-admin` and `firebase-functions` imports so it serves as the
 * single authoritative backend source of truth and can be exhaustively unit tested.
 */

export const PRODUCT_CATEGORY_IDS = [
  'pedicure-manicure',
  'barber-chairs',
  'hairwash-stations',
  'facial-beds',
  'sofas',
] as const;

export type ProductCategoryId = (typeof PRODUCT_CATEGORY_IDS)[number];

export const VALID_PRODUCT_CATEGORIES = new Set<ProductCategoryId>(PRODUCT_CATEGORY_IDS);

export const PRODUCT_CODE_PATTERN = /^[A-Z0-9]([A-Z0-9 -]{0,30}[A-Z0-9])?$/;
export const PORTABLE_CATALOGUE_IMAGE_PATTERN =
  /^\/assets\/catalogue\/[a-z0-9_-]+(\/[a-z0-9_-]+)*\.[a-z0-9]+$/;
const DOCUMENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export interface PublicCatalogueOverrideRecord {
  id: string;
  slug: string;
  productCode: string;
  categoryId: ProductCategoryId;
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

export interface ValidatedAdminProductWrite {
  isUpdate: boolean;
  compositeId: string;
  slug: string;
  productCode: string;
  categoryId: ProductCategoryId;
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

export class AdminProductValidationError extends Error {
  readonly code = 'INVALID_ARGUMENT' as const;

  constructor(message: string) {
    super(message);
    this.name = 'AdminProductValidationError';
  }
}

function cleanStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function isValidProductCategory(value: unknown): value is ProductCategoryId {
  return typeof value === 'string' && VALID_PRODUCT_CATEGORIES.has(value as ProductCategoryId);
}

export function validateAdminProductInput(rawInput: unknown): ValidatedAdminProductWrite {
  const input = (
    rawInput && typeof rawInput === 'object' ? rawInput : {}
  ) as Record<string, unknown>;
  const rawId = cleanStr(input.id, 128);
  const isUpdate = Boolean(rawId);

  const productCode = cleanStr(input.productCode, 32).toUpperCase().replace(/\s+/g, ' ');
  const categoryId = cleanStr(input.categoryId, 40);
  const name = cleanStr(input.name, 180);

  if (!productCode || !PRODUCT_CODE_PATTERN.test(productCode)) {
    throw new AdminProductValidationError('A valid PF model code is required (e.g., PF 001).');
  }
  if (!isValidProductCategory(categoryId)) {
    throw new AdminProductValidationError(
      'Product category is invalid. Select a supported collection.'
    );
  }
  if (!name) {
    throw new AdminProductValidationError('Product name is required.');
  }

  const normalizedSlugSegment = slugify(productCode);
  if (!normalizedSlugSegment) {
    throw new AdminProductValidationError('Product code could not be normalized.');
  }
  const expectedCompositeId = `${categoryId}-${normalizedSlugSegment}`;
  if (rawId && rawId !== expectedCompositeId) {
    throw new AdminProductValidationError(
      'Product document ID must match the composite ID derived from category and product code.'
    );
  }
  const compositeId = expectedCompositeId;
  if (!DOCUMENT_ID_PATTERN.test(compositeId)) {
    throw new AdminProductValidationError('Product document ID format is invalid.');
  }

  const pricingMode =
    input.pricingMode === 'indicative_starting_from' ? 'indicative_starting_from' : 'quote_only';

  let rate: number | null = null;
  if (pricingMode === 'indicative_starting_from') {
    if (input.indicativeBaseRateInr === null || input.indicativeBaseRateInr === undefined) {
      throw new AdminProductValidationError(
        'A positive indicative base rate is required when indicative pricing mode is selected.'
      );
    }
    const parsed =
      typeof input.indicativeBaseRateInr === 'number'
        ? input.indicativeBaseRateInr
        : Number(input.indicativeBaseRateInr);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10_000_000) {
      throw new AdminProductValidationError(
        'Indicative base rate must be a positive number up to 10,000,000 INR.'
      );
    }
    rate = Math.round(parsed);
  }

  const features = Array.isArray(input.features)
    ? input.features.map((f) => cleanStr(f, 240)).filter(Boolean).slice(0, 20)
    : [];
  const specifications = Array.isArray(input.specifications)
    ? input.specifications
        .map((s) => {
          const obj = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
          return {
            label: cleanStr(obj.label, 80),
            value: cleanStr(obj.value, 160),
          };
        })
        .filter((s) => s.label && s.value)
        .slice(0, 20)
    : [];

  const isCustomizable = Boolean(input.isCustomizable ?? true);
  const customizationOptions =
    isCustomizable && Array.isArray(input.customizationOptions)
      ? input.customizationOptions.map((o) => cleanStr(o, 160)).filter(Boolean).slice(0, 20)
      : [];

  const rawImagePaths = Array.isArray(input.imagePaths)
    ? input.imagePaths.map((p) => cleanStr(p, 300)).filter(Boolean)
    : [];
  for (const imagePath of rawImagePaths) {
    if (!PORTABLE_CATALOGUE_IMAGE_PATTERN.test(imagePath)) {
      throw new AdminProductValidationError(
        'Image asset path must be a lowercase portable /assets/catalogue/... path.'
      );
    }
  }
  const imagePaths = rawImagePaths.slice(0, 12);

  return {
    isUpdate,
    compositeId,
    slug: compositeId,
    productCode,
    categoryId,
    categoryLabel: cleanStr(input.categoryLabel, 120) || categoryId,
    name,
    description: cleanStr(input.description, 2000),
    features,
    specifications,
    imagePaths,
    indicativeBaseRateInr: rate,
    pricingMode: rate === null ? 'quote_only' : 'indicative_starting_from',
    isCustomizable,
    customizationOptions,
    isActive: input.isActive !== false,
    featured: Boolean(input.featured),
  };
}

export function sanitizePublicProductDoc(
  docId: string,
  raw: Record<string, unknown>
): PublicCatalogueOverrideRecord | null {
  const categoryId = cleanStr(raw.categoryId, 40);
  const productCode = cleanStr(raw.productCode, 32).toUpperCase();
  const name = cleanStr(raw.name, 180);
  if (!isValidProductCategory(categoryId) || !productCode || !name) {
    return null;
  }

  const rate =
    typeof raw.indicativeBaseRateInr === 'number' &&
    Number.isFinite(raw.indicativeBaseRateInr) &&
    raw.indicativeBaseRateInr > 0
      ? Math.round(raw.indicativeBaseRateInr)
      : null;

  const features = Array.isArray(raw.features)
    ? raw.features.map((f) => cleanStr(f, 240)).filter(Boolean).slice(0, 20)
    : [];
  const specifications = Array.isArray(raw.specifications)
    ? raw.specifications
        .map((s) => {
          const obj = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
          return {
            label: cleanStr(obj.label, 80),
            value: cleanStr(obj.value, 160),
          };
        })
        .filter((s) => s.label && s.value)
        .slice(0, 20)
    : [];
  const customizationOptions = Array.isArray(raw.customizationOptions)
    ? raw.customizationOptions.map((o) => cleanStr(o, 160)).filter(Boolean).slice(0, 20)
    : [];
  const imagePaths = Array.isArray(raw.imagePaths)
    ? raw.imagePaths
        .map((p) => cleanStr(p, 300))
        .filter((p) => PORTABLE_CATALOGUE_IMAGE_PATTERN.test(p))
        .slice(0, 12)
    : [];

  return {
    id: docId,
    slug: cleanStr(raw.slug, 128) || docId,
    productCode,
    categoryId,
    categoryLabel: cleanStr(raw.categoryLabel, 120) || categoryId,
    name,
    description: cleanStr(raw.description, 2000),
    features,
    specifications,
    imagePaths,
    indicativeBaseRateInr: rate,
    pricingMode: rate === null ? 'quote_only' : 'indicative_starting_from',
    isCustomizable: raw.isCustomizable !== false,
    customizationOptions,
    isActive: raw.isActive !== false,
    featured: Boolean(raw.featured),
  };
}
