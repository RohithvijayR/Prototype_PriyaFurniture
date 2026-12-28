/**
 * Frontend Admin Product Validation & Category-Aware Defaults Test Suite
 *
 * Run with: ./node_modules/.bin/tsx src/utils/adminProductValidation.test.ts
 */
import assert from 'node:assert/strict';
import {
  PRODUCT_CATEGORY_IDS,
  SALON_DEFAULT_CUSTOMIZATION_TEXT,
  getCustomizationPlaceholderForCategory,
  getDefaultCustomizationTextForCategory,
  getSpecsPlaceholderForCategory,
  isValidProductCategoryId,
  validateAdminProductForm,
  type AdminProductFormInput,
} from './adminProductValidation';

let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const CATEGORIES_FIXTURE = [
  { id: 'pedicure-manicure', shortName: 'Pedicure & Manicure' },
  { id: 'barber-chairs', shortName: 'Barber Chairs' },
  { id: 'hairwash-stations', shortName: 'Hairwash Stations' },
  { id: 'facial-beds', shortName: 'Facial Beds' },
  { id: 'sofas', shortName: 'Sofas' },
] as const;

function makeBaseForm(overrides: Partial<AdminProductFormInput> = {}): AdminProductFormInput {
  return {
    productCode: 'PF 001',
    categoryId: 'sofas',
    name: 'Priya Lounge 3-Seater Sofa',
    description: 'Commercial reception sofa with high-density foam.',
    imagePath: '',
    featuresText: 'Solid hardwood frame\nHigh-resilience seat cushions',
    specsText: 'Seating: 3-Seater\nFrame: Kiln-dried hardwood',
    customizationText: 'Fabric or leatherette upholstery colour\n2-seater / 3-seater / L-shape options',
    pricingMode: 'quote_only',
    indicativeBaseRateInr: '',
    isCustomizable: true,
    isActive: true,
    featured: false,
    ...overrides,
  };
}

test('Recognizes sofas and all four existing collections while rejecting unknown categories', () => {
  assert.deepEqual(PRODUCT_CATEGORY_IDS, [
    'pedicure-manicure',
    'barber-chairs',
    'hairwash-stations',
    'facial-beds',
    'sofas',
  ]);

  for (const id of PRODUCT_CATEGORY_IDS) {
    assert.equal(isValidProductCategoryId(id), true, `Expected ${id} to be valid`);
  }
  assert.equal(isValidProductCategoryId('office-desks'), false);
  assert.equal(isValidProductCategoryId('custom'), false);
  assert.equal(isValidProductCategoryId(''), false);
});

test('Removes salon-specific default customisation options for sofas while preserving salon defaults for salon collections', () => {
  assert.equal(getDefaultCustomizationTextForCategory('sofas'), '');
  assert.equal(
    getDefaultCustomizationTextForCategory('sofas').toLowerCase().includes('salon'),
    false
  );
  assert.equal(
    getCustomizationPlaceholderForCategory('sofas').toLowerCase().includes('salon'),
    false
  );
  assert.equal(
    getSpecsPlaceholderForCategory('sofas').toLowerCase().includes('recline'),
    false
  );

  for (const salonCategory of [
    'pedicure-manicure',
    'barber-chairs',
    'hairwash-stations',
    'facial-beds',
  ] as const) {
    assert.equal(
      getDefaultCustomizationTextForCategory(salonCategory),
      SALON_DEFAULT_CUSTOMIZATION_TEXT
    );
  }
});

test('Validates new sofa product creation with quote_only and empty imagePath', () => {
  const result = validateAdminProductForm(makeBaseForm(), CATEGORIES_FIXTURE);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(result.payload.id, undefined);
  assert.equal(result.payload.categoryId, 'sofas');
  assert.equal(result.payload.categoryLabel, 'Sofas');
  assert.equal(result.payload.productCode, 'PF 001');
  assert.equal(result.payload.pricingMode, 'quote_only');
  assert.equal(result.payload.indicativeBaseRateInr, null);
  assert.deepEqual(result.payload.imagePaths, []);
  assert.deepEqual(result.payload.customizationOptions, [
    'Fabric or leatherette upholstery colour',
    '2-seater / 3-seater / L-shape options',
  ]);
  assert.deepEqual(result.payload.specifications, [
    { label: 'Seating', value: '3-Seater' },
    { label: 'Frame', value: 'Kiln-dried hardwood' },
  ]);
});

test('Validates sofa product update with indicative rate, portable subpath image normalization, and disabled customisation', () => {
  const result = validateAdminProductForm(
    makeBaseForm({
      id: 'sofas-pf-002',
      productCode: '  pf   002 ',
      pricingMode: 'indicative_starting_from',
      indicativeBaseRateInr: '45500',
      imagePath: '/Prototype_PriyaFurniture/assets/catalogue/sofas/pf-002.jpg',
      isCustomizable: false,
      featured: true,
    }),
    CATEGORIES_FIXTURE
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(result.payload.id, 'sofas-pf-002');
  assert.equal(result.payload.productCode, 'PF 002');
  assert.equal(result.payload.indicativeBaseRateInr, 45500);
  assert.equal(result.payload.pricingMode, 'indicative_starting_from');
  assert.deepEqual(result.payload.imagePaths, ['/assets/catalogue/sofas/pf-002.jpg']);
  assert.equal(result.payload.isCustomizable, false);
  assert.deepEqual(result.payload.customizationOptions, []);
  assert.equal(result.payload.featured, true);
});

test('Rejects invalid category, invalid indicative rate, and invalid image paths', () => {
  const badCategory = validateAdminProductForm(
    makeBaseForm({ categoryId: 'unknown-category' }),
    CATEGORIES_FIXTURE
  );
  assert.equal(badCategory.ok, false);

  const badRate = validateAdminProductForm(
    makeBaseForm({
      pricingMode: 'indicative_starting_from',
      indicativeBaseRateInr: '0',
    }),
    CATEGORIES_FIXTURE
  );
  assert.equal(badRate.ok, false);

  const externalImage = validateAdminProductForm(
    makeBaseForm({ imagePath: 'https://evil.example/sofa.jpg' }),
    CATEGORIES_FIXTURE
  );
  assert.equal(externalImage.ok, false);

  const traversalImage = validateAdminProductForm(
    makeBaseForm({ imagePath: '/assets/catalogue/sofas/../secret.jpg' }),
    CATEGORIES_FIXTURE
  );
  assert.equal(traversalImage.ok, false);
});

console.log(`\nAll ${passed} frontend adminProductValidation tests passed.`);
