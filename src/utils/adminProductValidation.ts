import type { CategoryId } from '../types/catalogue';
import type { UpsertAdminProductInput } from '../types/adminErp';
import { normalizePortableAssetPath } from '../lib/firebase/mappers';

export const PRODUCT_CATEGORY_IDS = [
  'pedicure-manicure',
  'barber-chairs',
  'hairwash-stations',
  'facial-beds',
  'sofas',
] as const;

export type SupportedProductCategoryId = (typeof PRODUCT_CATEGORY_IDS)[number];

export interface AdminProductFormInput {
  id?: string;
  productCode: string;
  categoryId: string;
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

export type AdminProductValidationResult =
  | { ok: true; payload: UpsertAdminProductInput }
  | { ok: false; error: string };

const VALID_CATEGORY_ID_SET = new Set<string>(PRODUCT_CATEGORY_IDS);
const PRODUCT_CODE_PATTERN = /^[A-Z0-9]([A-Z0-9 -]{0,30}[A-Z0-9])?$/;
const PORTABLE_CATALOGUE_IMAGE_PATTERN =
  /^\/assets\/catalogue\/[a-z0-9_-]+(\/[a-z0-9_-]+)*\.[a-z0-9]+$/;

export const SALON_DEFAULT_CUSTOMIZATION_TEXT =
  'Upholstery leatherette colour customisation\nFrame finish options\nCustom salon dimensions on bulk orders';

export function isValidProductCategoryId(value: string): value is SupportedProductCategoryId {
  return VALID_CATEGORY_ID_SET.has(value);
}

/**
 * Returns default customisation options for a newly created product in the given collection.
 * Sofa products intentionally start blank so salon-specific defaults are never silently reused.
 */
export function getDefaultCustomizationTextForCategory(
  categoryId: SupportedProductCategoryId
): string {
  if (categoryId === 'sofas') {
    return '';
  }
  return SALON_DEFAULT_CUSTOMIZATION_TEXT;
}

export function getCustomizationPlaceholderForCategory(
  categoryId: SupportedProductCategoryId
): string {
  if (categoryId === 'sofas') {
    return 'Upholstery fabric or leatherette colour\nSeating configuration (2-seater, 3-seater, L-shape)\nCushion firmness and leg finish';
  }
  return 'Upholstery leatherette colour customisation\nFrame finish options\nCustom dimensions on bulk orders';
}

export function getSpecsPlaceholderForCategory(categoryId: SupportedProductCategoryId): string {
  if (categoryId === 'sofas') {
    return 'Frame: Kiln-dried hardwood / powder-coated MS\nSeating Capacity: 3-Seater\nUpholstery: Commercial-grade fabric / leatherette';
  }
  return 'Frame: Heavy-duty MS powder-coated\nRecline: 45–55 degree hydraulic';
}

export function isValidPortableCatalogueImagePath(assetPath: string): boolean {
  return PORTABLE_CATALOGUE_IMAGE_PATTERN.test(assetPath);
}

export function validateAdminProductForm(
  form: AdminProductFormInput,
  categories: readonly { id: string; shortName: string }[]
): AdminProductValidationResult {
  const categoryId = form.categoryId.trim();
  if (!isValidProductCategoryId(categoryId)) {
    return {
      ok: false,
      error: 'Select a valid product collection.',
    };
  }

  const productCode = form.productCode.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!productCode || !PRODUCT_CODE_PATTERN.test(productCode)) {
    return {
      ok: false,
      error: 'Enter a valid PF model code (e.g., PF 001 or PF 021).',
    };
  }

  const name = form.name.trim();
  if (!name) {
    return {
      ok: false,
      error: 'Product title is required.',
    };
  }
  if (name.length > 180) {
    return {
      ok: false,
      error: 'Product title must be 180 characters or fewer.',
    };
  }

  const description = form.description.trim();
  if (description.length > 2000) {
    return {
      ok: false,
      error: 'Description must be 2,000 characters or fewer.',
    };
  }

  const pricingMode =
    form.pricingMode === 'indicative_starting_from' ? 'indicative_starting_from' : 'quote_only';
  const parsedRate =
    pricingMode === 'indicative_starting_from' && form.indicativeBaseRateInr.trim()
      ? Number(form.indicativeBaseRateInr)
      : null;

  if (
    pricingMode === 'indicative_starting_from' &&
    (parsedRate === null ||
      !Number.isFinite(parsedRate) ||
      parsedRate <= 0 ||
      parsedRate > 10_000_000)
  ) {
    return {
      ok: false,
      error: 'Enter a valid positive indicative reference rate or switch to Quote Only.',
    };
  }

  const rawImagePath = form.imagePath.trim();
  let imagePaths: string[] = [];
  if (rawImagePath) {
    const portablePath = normalizePortableAssetPath(rawImagePath);
    if (!isValidPortableCatalogueImagePath(portablePath)) {
      return {
        ok: false,
        error:
          'Image asset path must be a lowercase portable catalogue path like /assets/catalogue/sofas/pf-001.jpg (or leave blank).',
      };
    }
    imagePaths = [portablePath];
  }

  const features = form.featuresText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20);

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
    .filter((spec) => Boolean(spec.value))
    .slice(0, 20);

  const customizationOptions = form.isCustomizable
    ? form.customizationText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 20)
    : [];

  const categoryObj = categories.find((c) => c.id === categoryId);

  return {
    ok: true,
    payload: {
      id: form.id,
      productCode,
      categoryId: categoryId as CategoryId,
      categoryLabel: categoryObj?.shortName || categoryId,
      name,
      description,
      features,
      specifications,
      imagePaths,
      indicativeBaseRateInr: parsedRate !== null ? Math.round(parsedRate) : null,
      pricingMode,
      isCustomizable: form.isCustomizable,
      customizationOptions,
      isActive: form.isActive,
      featured: form.featured,
    },
  };
}
