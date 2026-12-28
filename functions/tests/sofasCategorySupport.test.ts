/**
 * Backend Sofas Collection Support, Product Validation & Public Catalogue Sanitization Tests
 *
 * Run with: ./node_modules/.bin/tsx functions/tests/sofasCategorySupport.test.ts
 */
import assert from 'node:assert/strict';
import {
  AdminProductValidationError,
  PRODUCT_CATEGORY_IDS,
  isValidProductCategory,
  sanitizePublicProductDoc,
  validateAdminProductInput,
} from '../src/services/productCatalogueValidation';
import {
  QUOTATION_ALLOWED_CATEGORIES,
  QuotationValidationError,
  validateQuotationRequestSubmission,
} from '../src/services/quotationValidation';
import { TRUSTED_CATALOGUE_BY_ID } from '../src/catalogue/generatedCatalogue';

let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('Backend category registry includes sofas and preserves all four existing collections', () => {
  assert.deepEqual(PRODUCT_CATEGORY_IDS, [
    'pedicure-manicure',
    'barber-chairs',
    'hairwash-stations',
    'facial-beds',
    'sofas',
  ]);
  for (const id of PRODUCT_CATEGORY_IDS) {
    assert.equal(isValidProductCategory(id), true);
  }
  assert.equal(isValidProductCategory('dining-tables'), false);
  assert.equal(isValidProductCategory('custom'), false);
  assert.deepEqual(QUOTATION_ALLOWED_CATEGORIES, [
    'pedicure-manicure',
    'barber-chairs',
    'hairwash-stations',
    'facial-beds',
    'sofas',
    'custom',
  ]);
});

test('Preserves all 59 static trusted catalogue products untouched across the four baseline collections', () => {
  assert.equal(TRUSTED_CATALOGUE_BY_ID.size, 59);
  assert.ok(TRUSTED_CATALOGUE_BY_ID.has('pedicure-manicure-pf-001'));
  assert.ok(TRUSTED_CATALOGUE_BY_ID.has('barber-chairs-pf-001'));
  assert.ok(TRUSTED_CATALOGUE_BY_ID.has('hairwash-stations-pf-001'));
  assert.ok(TRUSTED_CATALOGUE_BY_ID.has('facial-beds-pf-001'));
  assert.equal(TRUSTED_CATALOGUE_BY_ID.has('sofas-pf-001'), false);
});

test('Backend product creation validation accepts sofas and all four existing collections', () => {
  const sofa = validateAdminProductInput({
    productCode: 'pf 001',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    name: 'Priya Reception 3-Seater Sofa',
    description: 'Upholstered reception seating for commercial spaces.',
    features: ['High-density foam', 'Hardwood frame'],
    specifications: [{ label: 'Seating', value: '3-Seater' }],
    imagePaths: [],
    indicativeBaseRateInr: null,
    pricingMode: 'quote_only',
    isCustomizable: true,
    customizationOptions: ['Fabric colour choice', 'Custom width'],
    isActive: true,
    featured: true,
  });

  assert.equal(sofa.isUpdate, false);
  assert.equal(sofa.compositeId, 'sofas-pf-001');
  assert.equal(sofa.categoryId, 'sofas');
  assert.equal(sofa.productCode, 'PF 001');
  assert.equal(sofa.pricingMode, 'quote_only');
  assert.equal(sofa.indicativeBaseRateInr, null);
  assert.deepEqual(sofa.imagePaths, []);
  assert.deepEqual(sofa.customizationOptions, ['Fabric colour choice', 'Custom width']);

  for (const existingCat of [
    'pedicure-manicure',
    'barber-chairs',
    'hairwash-stations',
    'facial-beds',
  ] as const) {
    const res = validateAdminProductInput({
      productCode: 'PF 099',
      categoryId: existingCat,
      categoryLabel: existingCat,
      name: `Model in ${existingCat}`,
      pricingMode: 'quote_only',
    });
    assert.equal(res.compositeId, `${existingCat}-pf-099`);
    assert.equal(res.categoryId, existingCat);
  }
});

test('Backend product update validation accepts sofas with valid imagePath and indicative rate', () => {
  const updated = validateAdminProductInput({
    id: 'sofas-pf-001',
    productCode: 'PF 001',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    name: 'Priya Reception 3-Seater Sofa (Updated)',
    description: 'Updated description',
    features: ['Stain-resistant upholstery'],
    specifications: [{ label: 'Width', value: '72 inches' }],
    imagePaths: ['/assets/catalogue/sofas/pf-001.jpg'],
    indicativeBaseRateInr: 38500,
    pricingMode: 'indicative_starting_from',
    isCustomizable: false,
    customizationOptions: ['Should be cleared when not customizable'],
    isActive: true,
    featured: false,
  });

  assert.equal(updated.isUpdate, true);
  assert.equal(updated.compositeId, 'sofas-pf-001');
  assert.equal(updated.indicativeBaseRateInr, 38500);
  assert.equal(updated.pricingMode, 'indicative_starting_from');
  assert.deepEqual(updated.imagePaths, ['/assets/catalogue/sofas/pf-001.jpg']);
  assert.deepEqual(updated.customizationOptions, []);
});

test('Backend product validation rejects invalid categories, rates, and unsafe image paths', () => {
  assert.throws(
    () =>
      validateAdminProductInput({
        productCode: 'PF 001',
        categoryId: 'office-chairs',
        name: 'Unsupported Category Chair',
        pricingMode: 'quote_only',
      }),
    AdminProductValidationError
  );

  assert.throws(
    () =>
      validateAdminProductInput({
        productCode: 'PF 001',
        categoryId: 'sofas',
        name: 'Sofa Missing Rate',
        pricingMode: 'indicative_starting_from',
        indicativeBaseRateInr: null,
      }),
    AdminProductValidationError
  );

  assert.throws(
    () =>
      validateAdminProductInput({
        productCode: 'PF 001',
        categoryId: 'sofas',
        name: 'Sofa Bad Image',
        pricingMode: 'quote_only',
        imagePaths: ['https://example.com/sofa.jpg'],
      }),
    AdminProductValidationError
  );

  assert.throws(
    () =>
      validateAdminProductInput({
        productCode: 'PF 001',
        categoryId: 'sofas',
        name: 'Sofa Traversal Image',
        pricingMode: 'quote_only',
        imagePaths: ['/assets/catalogue/sofas/../hack.jpg'],
      }),
    AdminProductValidationError
  );
});

test('Public catalogue sanitization accepts sofas & existing four categories, rejects invalid categories, and strips unsafe image paths', () => {
  const sanitizedSofa = sanitizePublicProductDoc('sofas-pf-001', {
    slug: 'sofas-pf-001',
    productCode: 'PF 001',
    categoryId: 'sofas',
    categoryLabel: 'Sofas',
    name: 'Priya Lounge Sofa',
    description: 'Commercial lounge sofa',
    features: ['Hardwood frame'],
    specifications: [{ label: 'Seating', value: '3-Seater' }],
    imagePaths: [
      '/assets/catalogue/sofas/pf-001.jpg',
      'https://external.invalid/x.jpg',
      '/assets/catalogue/sofas/../escape.jpg',
    ],
    indicativeBaseRateInr: 41000,
    pricingMode: 'indicative_starting_from',
    isCustomizable: true,
    customizationOptions: ['Fabric colour'],
    isActive: true,
    featured: true,
    updatedByUid: 'secret_admin_uid_must_not_leak',
  });

  assert.ok(sanitizedSofa);
  assert.equal(sanitizedSofa.categoryId, 'sofas');
  assert.deepEqual(sanitizedSofa.imagePaths, ['/assets/catalogue/sofas/pf-001.jpg']);
  assert.equal('updatedByUid' in sanitizedSofa, false);

  for (const existingCat of [
    'pedicure-manicure',
    'barber-chairs',
    'hairwash-stations',
    'facial-beds',
  ] as const) {
    const doc = sanitizePublicProductDoc(`${existingCat}-pf-001`, {
      productCode: 'PF 001',
      categoryId: existingCat,
      name: `Valid ${existingCat}`,
    });
    assert.ok(doc);
    assert.equal(doc.categoryId, existingCat);
  }

  const invalidDoc = sanitizePublicProductDoc('unknown-pf-001', {
    productCode: 'PF 001',
    categoryId: 'unsupported-category',
    name: 'Should Be Filtered Out',
  });
  assert.equal(invalidDoc, null);
});

test('Quotation request validation accepts sofas (with or without imagePath) and rejects invalid categories', () => {
  const validSofaQuote = validateQuotationRequestSubmission(
    {
      id: 'qr_20261228_sofa01',
      referenceNumber: 'PF-RFQ-2026-SF0001',
      userId: null,
      source: 'web_catalogue',
      customerName: 'UAT Buyer',
      organizationName: 'Priya Lounge Studio',
      email: 'uat@example.com',
      phone: '+91 90030 21099',
      requestedProducts: [
        {
          productId: 'sofas-pf-001',
          categoryId: 'sofas',
          categoryName: 'Sofas',
          productCode: 'PF 001',
          productName: 'Priya Reception 3-Seater Sofa',
          quantity: 2,
          customizationDetails: 'Warm taupe velvet',
          dimensions: '72 x 32 inches',
          materialFinishPreferences: 'Matte walnut legs',
          indicativeBaseRateInr: null,
          imagePath: null,
        },
        {
          productId: 'sofas-pf-002',
          categoryId: 'sofas',
          categoryName: 'Sofas',
          productCode: 'PF 002',
          productName: 'Priya Executive Lounge Sofa',
          quantity: 1,
          customizationDetails: '',
          dimensions: 'Standard',
          materialFinishPreferences: 'Charcoal fabric',
          indicativeBaseRateInr: 42000,
          imagePath: '/assets/catalogue/sofas/pf-002.jpg',
        },
      ],
      itemCount: 2,
      totalQuantity: 3,
      deliveryLocation: 'Chennai, Tamil Nadu',
      additionalRequirements: 'UAT sofa quotation verification.',
      status: 'submitted',
      revisionNumber: 1,
      parentQuotationRequestId: null,
      activeQuotationVersionId: null,
      convertedOrderId: null,
    },
    null
  );

  assert.equal(validSofaQuote.requestedProducts.length, 2);
  assert.equal(validSofaQuote.requestedProducts[0].categoryId, 'sofas');
  assert.equal(validSofaQuote.requestedProducts[1].imagePath, '/assets/catalogue/sofas/pf-002.jpg');

  assert.throws(
    () =>
      validateQuotationRequestSubmission(
        {
          id: 'qr_20261228_badcat',
          referenceNumber: 'PF-RFQ-2026-BD0001',
          userId: null,
          source: 'web_catalogue',
          customerName: 'UAT Buyer',
          organizationName: 'Priya Lounge Studio',
          email: 'uat@example.com',
          phone: '+91 90030 21099',
          requestedProducts: [
            {
              productId: 'bad-pf-001',
              categoryId: 'invalid-category',
              categoryName: 'Invalid',
              productCode: 'PF 001',
              productName: 'Invalid Item',
              quantity: 1,
              customizationDetails: '',
              dimensions: '',
              materialFinishPreferences: '',
              indicativeBaseRateInr: null,
              imagePath: null,
            },
          ],
          itemCount: 1,
          totalQuantity: 1,
          deliveryLocation: 'Chennai',
          additionalRequirements: '',
          status: 'submitted',
          revisionNumber: 1,
          parentQuotationRequestId: null,
          activeQuotationVersionId: null,
          convertedOrderId: null,
        },
        null
      ),
    QuotationValidationError
  );
});

console.log(`\nAll ${passed} backend sofasCategorySupport tests passed.`);
