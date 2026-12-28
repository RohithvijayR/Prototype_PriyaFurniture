import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  PEDICURE_MANICURE_PRODUCTS,
} from '../../src/data/catalogues/pedicureManicure';
import {
  BARBER_CHAIR_PRODUCTS,
} from '../../src/data/catalogues/barberChairs';
import {
  HAIRWASH_STATION_PRODUCTS,
} from '../../src/data/catalogues/hairwashStations';
import {
  FACIAL_BED_PRODUCTS,
} from '../../src/data/catalogues/facialBeds';
import {
  SOFA_PRODUCTS,
} from '../../src/data/catalogues/sofas';
import type { CatalogueProduct } from '../../src/types/catalogue';

const products: CatalogueProduct[] = [
  ...PEDICURE_MANICURE_PRODUCTS,
  ...BARBER_CHAIR_PRODUCTS,
  ...HAIRWASH_STATION_PRODUCTS,
  ...FACIAL_BED_PRODUCTS,
  ...SOFA_PRODUCTS,
];

const seen = new Set<string>();

for (const product of products) {
  if (!product.id || seen.has(product.id)) {
    throw new Error(`Missing or duplicate catalogue product ID: ${product.id}`);
  }
  seen.add(product.id);

  if (!product.categoryId || !product.productCode || !product.name) {
    throw new Error(`Incomplete trusted metadata for product: ${product.id}`);
  }
}

for (const product of products) {
  const imagePath = product.images[0]?.url;

  if (
    imagePath != null &&
    !/^\/assets\/catalogue\/[A-Za-z0-9/_-]+\.[A-Za-z0-9]+$/.test(imagePath)
  ) {
    throw new Error(
      `Unsafe catalogue image path for product ${product.id}: ${imagePath}`,
    );
  }
}

const snapshot = products.map((product) => ({
  id: product.id,
  categoryId: product.categoryId,
  categoryName: product.categoryLabel,
  productCode: product.productCode,
  productName: product.name,
  indicativeBaseRateInr:
    typeof product.baseReferenceRate === 'number' &&
    Number.isFinite(product.baseReferenceRate) &&
    product.baseReferenceRate >= 0
      ? Math.round(product.baseReferenceRate)
      : null,
  imagePath: product.images[0]?.url ?? null,
  isActive: product.availabilityStatus?.toLowerCase() !== 'inactive',
}));

const output = `// AUTO-GENERATED FILE. DO NOT EDIT MANUALLY.
// Source: src/data/catalogues/*
// Regenerate with: npx tsx functions/scripts/generateCatalogue.ts

export interface TrustedCatalogueProduct {
  id: string;
  categoryId: string;
  categoryName: string;
  productCode: string;
  productName: string;
  indicativeBaseRateInr: number | null;
  imagePath: string | null;
  isActive: boolean;
}

export const TRUSTED_CATALOGUE: readonly TrustedCatalogueProduct[] = ${JSON.stringify(snapshot, null, 2)};

export const TRUSTED_CATALOGUE_BY_ID = new Map(
  TRUSTED_CATALOGUE.map((product) => [product.id, product]),
);
`;

writeFileSync(
  resolve(process.cwd(), 'functions/src/catalogue/generatedCatalogue.ts'),
  output,
  'utf8',
);

console.log(`Generated trusted catalogue with ${snapshot.length} products.`);
console.log(`Unique product IDs: ${seen.size}.`);
