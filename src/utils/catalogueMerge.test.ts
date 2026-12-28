/**
 * Public Catalogue Merge Regression Test Suite
 *
 * Run with: ./node_modules/.bin/tsx src/utils/catalogueMerge.test.ts
 */
import assert from 'node:assert/strict';
import type { CatalogueCategory, CatalogueProduct } from '../types/catalogue';
import {
  mergePublicCatalogueProducts,
  type PublicCatalogueOverridePayload,
} from './catalogueMerge';

let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const SAMPLE_CATEGORIES: CatalogueCategory[] = [
  {
    id: 'barber-chairs',
    name: 'Barber Chairs',
    shortName: 'Barber Chairs',
    tagline: 'Heavy-duty reclining barber chairs',
    description: 'Commercial barber chairs',
    image: '/assets/categories/barber-chairs.jpg',
    imageAlt: 'Barber Chairs',
  },
];

const BASE_PRODUCTS: CatalogueProduct[] = Array.from({ length: 59 }, (_, idx) => ({
  id: `barber-chairs-pf-${String(idx + 1).padStart(3, '0')}`,
  slug: `barber-chairs-pf-${String(idx + 1).padStart(3, '0')}`,
  productCode: `PF-${String(idx + 1).padStart(3, '0')}`,
  name: `Priya Classic Model ${idx + 1}`,
  categoryId: 'barber-chairs',
  categoryLabel: 'Barber Chairs',
  description: 'Commercial-grade salon furniture.',
  features: ['Heavy-duty hydraulic base'],
  specifications: [{ label: 'Frame', value: 'Chrome steel' }],
  images: [{ url: `/assets/p-${idx + 1}.jpg`, alt: `PF-${idx + 1}` }],
  pricingLabel: 'Price on Quotation',
  availabilityStatus: 'Available on Quotation',
  customisationOptions: ['Upholstery colour'],
  featured: idx < 4,
}));

test('preserves all 59 baseline products when no overrides exist', () => {
  const merged = mergePublicCatalogueProducts(BASE_PRODUCTS, [], SAMPLE_CATEGORIES);
  assert.equal(merged.length, 59);
  assert.equal(merged[0].productCode, 'PF-001');
  assert.equal(merged[58].productCode, 'PF-059');
});

test('applies Admin edits to existing baseline product while preserving others', () => {
  const override: PublicCatalogueOverridePayload = {
    id: 'barber-chairs-pf-001',
    slug: 'barber-chairs-pf-001',
    productCode: 'PF-001',
    categoryId: 'barber-chairs',
    categoryLabel: 'Barber Chairs',
    name: 'Priya Royal Hydraulic Barber Chair (2026 Edition)',
    description: 'Upgraded cast-aluminium footrest and Italian leatherette.',
    features: ['Heavy-duty pump', 'Lockable 45-degree recline'],
    specifications: [{ label: 'Load Capacity', value: '220 kg' }],
    imagePaths: ['/assets/custom-pf-001.jpg'],
    indicativeBaseRateInr: 28500,
    pricingMode: 'indicative_starting_from',
    isCustomizable: true,
    customizationOptions: ['Matte Black', 'Cognac Tan'],
    isActive: true,
    featured: true,
  };

  const merged = mergePublicCatalogueProducts(
    BASE_PRODUCTS,
    [override],
    SAMPLE_CATEGORIES,
    (p) => `/prefix${p}`
  );
  assert.equal(merged.length, 59);
  assert.equal(merged[0].name, 'Priya Royal Hydraulic Barber Chair (2026 Edition)');
  assert.equal(merged[0].baseReferenceRate, 28500);
  assert.equal(merged[0].pricingLabel, 'Indicative Starting Rate');
  assert.deepEqual(merged[0].customisationOptions, ['Matte Black', 'Cognac Tan']);
  assert.equal(merged[0].images[0].url, '/prefix/assets/custom-pf-001.jpg');
});

test('hides baseline product when Admin sets isActive to false', () => {
  const deactivated: PublicCatalogueOverridePayload = {
    id: 'barber-chairs-pf-002',
    slug: 'barber-chairs-pf-002',
    productCode: 'PF-002',
    categoryId: 'barber-chairs',
    categoryLabel: 'Barber Chairs',
    name: 'Discontinued Chair',
    description: 'Archived',
    features: [],
    specifications: [],
    imagePaths: [],
    indicativeBaseRateInr: null,
    pricingMode: 'quote_only',
    isCustomizable: false,
    customizationOptions: [],
    isActive: false,
    featured: false,
  };

  const merged = mergePublicCatalogueProducts(BASE_PRODUCTS, [deactivated], SAMPLE_CATEGORIES);
  assert.equal(merged.length, 58);
  assert.equal(
    merged.some((p) => p.id === 'barber-chairs-pf-002'),
    false
  );
});

test('appends newly added active Admin product with category fallback image and ignores inactive new product', () => {
  const addedActive: PublicCatalogueOverridePayload = {
    id: 'barber-chairs-pf-901',
    slug: 'barber-chairs-pf-901',
    productCode: 'PF-901',
    categoryId: 'barber-chairs',
    categoryLabel: '',
    name: 'Priya Sovereign Barber Chair',
    description: '',
    features: ['360-degree swivel'],
    specifications: [{ label: 'Warranty', value: '2 Years' }],
    imagePaths: [],
    indicativeBaseRateInr: null,
    pricingMode: 'quote_only',
    isCustomizable: true,
    customizationOptions: ['Custom Embroidery'],
    isActive: true,
    featured: false,
  };

  const addedInactive: PublicCatalogueOverridePayload = {
    ...addedActive,
    id: 'barber-chairs-pf-902',
    slug: 'barber-chairs-pf-902',
    productCode: 'PF-902',
    isActive: false,
  };

  const merged = mergePublicCatalogueProducts(
    BASE_PRODUCTS,
    [addedActive, addedInactive],
    SAMPLE_CATEGORIES
  );
  assert.equal(merged.length, 60);
  const created = merged.find((p) => p.id === 'barber-chairs-pf-901');
  assert.ok(created);
  assert.equal(created.categoryLabel, 'Barber Chairs');
  assert.equal(created.pricingLabel, 'Price on Quotation');
  assert.equal(created.availabilityStatus, 'Available on Quotation');
  assert.equal(created.images[0].url, '/assets/categories/barber-chairs.jpg');
  assert.equal(
    merged.some((p) => p.id === 'barber-chairs-pf-902'),
    false
  );
});

test('merges active sofa products cleanly with or without imagePaths while preserving all 59 baseline models', () => {
  const categoriesWithSofas: CatalogueCategory[] = [
    ...SAMPLE_CATEGORIES,
    {
      id: 'sofas',
      name: 'Sofas',
      shortName: 'Sofas',
      tagline: 'Commercial reception and lounge sofas',
      description: 'Waiting lounge sofas crafted to order',
      image: '',
      imageAlt: 'Sofas',
    },
  ];

  const sofaWithImage: PublicCatalogueOverridePayload = {
    id: 'sofas-pf-s01',
    slug: 'sofas-pf-s01',
    productCode: 'PF S01',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    name: 'Priya Imperial 3-Seater Lounge Sofa',
    description: 'Reception lounge sofa with commercial cushioning.',
    features: ['High-density foam', 'Stain-resistant upholstery'],
    specifications: [{ label: 'Seating Capacity', value: '3-Seater' }],
    imagePaths: ['/assets/catalogue/sofas/pf-s01.jpg'],
    indicativeBaseRateInr: 42000,
    pricingMode: 'indicative_starting_from',
    isCustomizable: true,
    customizationOptions: ['Fabric / Leatherette Colour', 'Seating Configuration'],
    isActive: true,
    featured: true,
  };

  const sofaWithoutImage: PublicCatalogueOverridePayload = {
    id: 'sofas-pf-s02',
    slug: 'sofas-pf-s02',
    productCode: 'PF S02',
    categoryId: 'sofas',
    categoryLabel: '',
    name: 'Priya Modular Waiting Sofa',
    description: 'Modular waiting sofa made to order.',
    features: ['Modular layout'],
    specifications: [],
    imagePaths: [],
    indicativeBaseRateInr: null,
    pricingMode: 'quote_only',
    isCustomizable: false,
    customizationOptions: [],
    isActive: true,
    featured: false,
  };

  const merged = mergePublicCatalogueProducts(
    BASE_PRODUCTS,
    [sofaWithImage, sofaWithoutImage],
    categoriesWithSofas,
    (p) => `/base${p}`
  );

  assert.equal(merged.length, 61);
  const firstSofa = merged.find((p) => p.id === 'sofas-pf-s01');
  const secondSofa = merged.find((p) => p.id === 'sofas-pf-s02');
  assert.ok(firstSofa);
  assert.ok(secondSofa);
  assert.equal(firstSofa.categoryId, 'sofas');
  assert.equal(firstSofa.images[0].url, '/base/assets/catalogue/sofas/pf-s01.jpg');
  assert.equal(firstSofa.baseReferenceRate, 42000);
  assert.equal(firstSofa.pricingLabel, 'Indicative Starting Rate');

  assert.equal(secondSofa.categoryId, 'sofas');
  assert.equal(secondSofa.categoryLabel, 'Sofas');
  assert.equal(secondSofa.images.length, 0);
  assert.equal(secondSofa.pricingLabel, 'Price on Quotation');
});

console.log(`\nAll ${passed} catalogue merge tests passed.`);
