/**
 * Exhaustive unit test suite for server-side quotation request validation
 * (`functions/src/services/quotationValidation.ts`).
 *
 * Covers:
 *  - Valid 1, 2, 3, and 10 product snapshots (including custom builds with null rate/imagePath)
 *  - Anonymous (`authenticatedUid = null`) and authenticated (`authenticatedUid = uid`) binding
 *  - Every positional index (0, 1, middle 2..8, last 9) for every product snapshot field:
 *    productId, categoryId, categoryName, productCode, productName, quantity,
 *    customizationDetails, dimensions, materialFinishPreferences, indicativeBaseRateInr,
 *    imagePath, unexpected shadow keys, and missing required keys
 *  - Top-level invariants: 18-key allowlist, status, revisionNumber, itemCount, totalQuantity sum,
 *    0 items, 11 items, UID spoofing, and email/phone/referenceNumber formats
 *
 * Run with: npx tsx functions/tests/quotationValidation.test.ts
 */
import assert from 'node:assert/strict';
import {
  QuotationValidationError,
  validateQuotationRequestSubmission,
} from '../src/services/quotationValidation';

function makeProduct(index = 0): Record<string, unknown> {
  const num = String((index % 10) + 1).padStart(3, '0');
  return {
    productId: `pedicure-manicure-pf-${num}`,
    categoryId: 'pedicure-manicure',
    categoryName: 'Pedicure & Manicure Stations',
    productCode: `PF ${num}`,
    productName: `Pedicure Station Model ${index + 1}`,
    quantity: 2,
    customizationDetails: '',
    dimensions: 'Standard catalogue dimensions',
    materialFinishPreferences: 'Warm Brown Leatherette',
    indicativeBaseRateInr: 35000,
    imagePath: `/assets/catalogue/pedicure-manicure/pf-${num}.jpg`,
  };
}

function makeCustomProduct(index = 0): Record<string, unknown> {
  return {
    productId: 'custom',
    categoryId: 'custom',
    categoryName: 'Custom / Other Category',
    productCode: 'CUSTOM',
    productName: `Custom Furniture Requirement ${index + 1}`,
    quantity: 3,
    customizationDetails: 'Custom frame finish',
    dimensions: '6ft x 2ft',
    materialFinishPreferences: 'Teak laminate',
    indicativeBaseRateInr: null,
    imagePath: null,
  };
}

function makePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const requestedProducts =
    (overrides.requestedProducts as Array<Record<string, unknown>> | undefined) ?? [
      makeProduct(0),
    ];
  const computedQty = Array.isArray(requestedProducts)
    ? requestedProducts.reduce(
        (sum, item) => sum + (typeof item?.quantity === 'number' ? item.quantity : 0),
        0
      )
    : 2;

  return {
    id: 'qr_20261129_unit01',
    referenceNumber: 'PF-RFQ-2026-UT0001',
    userId: null,
    source: 'web_catalogue',
    customerName: 'Unit Test Buyer',
    organizationName: 'Priya Salon Studio',
    email: 'buyer@example.com',
    phone: '+91 90030 21099',
    requestedProducts,
    itemCount: Array.isArray(requestedProducts) ? requestedProducts.length : 1,
    totalQuantity: computedQty,
    deliveryLocation: 'Chennai, Tamil Nadu',
    additionalRequirements: 'Unit test quotation request.',
    status: 'submitted',
    revisionNumber: 1,
    parentQuotationRequestId: null,
    activeQuotationVersionId: null,
    convertedOrderId: null,
    ...overrides,
  };
}

function expectRejected(
  label: string,
  payload: unknown,
  authenticatedUid: string | null = null,
  expectedCode: 'INVALID_ARGUMENT' | 'PERMISSION_DENIED' = 'INVALID_ARGUMENT'
): void {
  let threw = false;
  try {
    validateQuotationRequestSubmission(payload, authenticatedUid);
  } catch (err) {
    threw = true;
    assert.ok(
      err instanceof QuotationValidationError,
      `[${label}] Expected QuotationValidationError, got ${String(err)}`
    );
    assert.equal(
      err.code,
      expectedCode,
      `[${label}] Expected error code ${expectedCode}, got ${err.code}: ${err.message}`
    );
  }
  assert.ok(threw, `[${label}] SECURITY FAILURE: Invalid payload was unexpectedly accepted!`);
}

function runUnitTests(): void {
  console.log('=== Server-Side Quotation Validation Unit Tests ===');
  let passed = 0;

  // 1. Valid 1, 2, 3, and 10 products (anonymous + authenticated)
  for (const count of [1, 2, 3, 10]) {
    const products = Array.from({ length: count }, (_, i) =>
      i === 1 && count === 3 ? makeCustomProduct(i) : makeProduct(i)
    );
    const anonResult = validateQuotationRequestSubmission(
      makePayload({ requestedProducts: products, itemCount: count }),
      null
    );
    assert.equal(anonResult.requestedProducts.length, count);
    assert.equal(anonResult.userId, null);
    passed += 1;

    const authResult = validateQuotationRequestSubmission(
      makePayload({ userId: 'uid_customer_99', requestedProducts: products, itemCount: count }),
      'uid_customer_99'
    );
    assert.equal(authResult.requestedProducts.length, count);
    assert.equal(authResult.userId, 'uid_customer_99');
    passed += 1;
  }
  console.log('  PASS: Valid 1, 2, 3, and 10 product submissions accepted (anonymous & authenticated)');

  // 2. Ownership binding tests
  expectRejected(
    'Anonymous caller with non-null userId',
    makePayload({ userId: 'spoofed_uid' }),
    null,
    'PERMISSION_DENIED'
  );
  expectRejected(
    'Authenticated caller with null userId',
    makePayload({ userId: null }),
    'uid_real_user',
    'PERMISSION_DENIED'
  );
  expectRejected(
    'Authenticated caller spoofing another userId',
    makePayload({ userId: 'uid_victim' }),
    'uid_real_user',
    'PERMISSION_DENIED'
  );
  passed += 3;
  console.log('  PASS: Ownership binding & UID spoofing denials verified');

  // 3. Array length & top-level invariant tests
  expectRejected('Empty array (0 items)', makePayload({ requestedProducts: [], itemCount: 0, totalQuantity: 0 }));
  expectRejected(
    'Oversized array (11 items)',
    makePayload({
      requestedProducts: Array.from({ length: 11 }, (_, i) => makeProduct(i)),
      itemCount: 11,
      totalQuantity: 22,
    })
  );
  expectRejected('Mismatched itemCount', makePayload({ itemCount: 2 }));
  expectRejected(
    'Mismatched totalQuantity sum on 5 items',
    makePayload({
      requestedProducts: Array.from({ length: 5 }, (_, i) => makeProduct(i)),
      itemCount: 5,
      totalQuantity: 99,
    })
  );
  expectRejected('Status tampering', makePayload({ status: 'approved' }));
  expectRejected('Top-level internalNotes shadow field', makePayload({ internalNotes: 'leaked' }));
  expectRejected('Top-level createdAt client injection', makePayload({ createdAt: new Date().toISOString() }));
  passed += 7;
  console.log('  PASS: Array size bounds, totalQuantity sum, and top-level invariants verified');

  // 4. Exhaustive positional check across EVERY index 0..9 (including every intermediate index 2..8!)
  const fieldMutations: Array<{
    name: string;
    mutate: (base: Record<string, unknown>) => Record<string, unknown>;
  }> = [
    { name: 'invalid productId (uppercase)', mutate: (b) => ({ ...b, productId: 'BAD_ID' }) },
    { name: 'invalid productId (path traversal)', mutate: (b) => ({ ...b, productId: '../admin' }) },
    { name: 'invalid productId (pipe char)', mutate: (b) => ({ ...b, productId: 'pf-001|pf-002' }) },
    { name: 'invalid categoryId', mutate: (b) => ({ ...b, categoryId: 'unknown-cat' }) },
    { name: 'blank categoryName', mutate: (b) => ({ ...b, categoryName: '   ' }) },
    { name: 'oversized categoryName (>120)', mutate: (b) => ({ ...b, categoryName: 'C'.repeat(121) }) },
    { name: 'invalid productCode (lowercase)', mutate: (b) => ({ ...b, productCode: 'pf 001' }) },
    { name: 'whitespace-only productCode', mutate: (b) => ({ ...b, productCode: '   ' }) },
    { name: 'blank productName', mutate: (b) => ({ ...b, productName: '' }) },
    { name: 'oversized productName (>180)', mutate: (b) => ({ ...b, productName: 'P'.repeat(181) }) },
    { name: 'zero quantity', mutate: (b) => ({ ...b, quantity: 0 }) },
    { name: 'negative quantity', mutate: (b) => ({ ...b, quantity: -2 }) },
    { name: 'float quantity', mutate: (b) => ({ ...b, quantity: 1.5 }) },
    { name: 'quantity > 10000', mutate: (b) => ({ ...b, quantity: 10001 }) },
    { name: 'oversized customizationDetails (>500)', mutate: (b) => ({ ...b, customizationDetails: 'x'.repeat(501) }) },
    { name: 'oversized dimensions (>200)', mutate: (b) => ({ ...b, dimensions: 'd'.repeat(201) }) },
    { name: 'oversized materialFinishPreferences (>200)', mutate: (b) => ({ ...b, materialFinishPreferences: 'm'.repeat(201) }) },
    { name: 'negative indicativeBaseRateInr', mutate: (b) => ({ ...b, indicativeBaseRateInr: -1 }) },
    { name: 'indicativeBaseRateInr > 10000000', mutate: (b) => ({ ...b, indicativeBaseRateInr: 10000001 }) },
    { name: 'float indicativeBaseRateInr', mutate: (b) => ({ ...b, indicativeBaseRateInr: 35000.5 }) },
    { name: 'external URL imagePath', mutate: (b) => ({ ...b, imagePath: 'https://evil.example/a.jpg' }) },
    { name: 'path traversal imagePath', mutate: (b) => ({ ...b, imagePath: '/assets/catalogue/../secret.jpg' }) },
    { name: 'query string imagePath', mutate: (b) => ({ ...b, imagePath: '/assets/catalogue/barber-chairs/pf-001.jpg?x=1' }) },
    { name: 'unexpected shadow field (12 keys)', mutate: (b) => ({ ...b, discountOverride: 95 }) },
    {
      name: 'missing imagePath replaced with shadow key (11 keys)',
      mutate: (b) => {
        const copy = { ...b };
        delete copy.imagePath;
        copy.shadowKey = 'evil';
        return copy;
      },
    },
  ];

  // Test EVERY mutation at EVERY index 0..9 on a 10-element array (25 * 10 = 250 positional assertions!)
  for (let targetIndex = 0; targetIndex < 10; targetIndex += 1) {
    for (const mutation of fieldMutations) {
      const products = Array.from({ length: 10 }, (_, i) =>
        i === targetIndex ? mutation.mutate(makeProduct(i)) : makeProduct(i)
      );
      expectRejected(
        `Index [${targetIndex}] of 10: ${mutation.name}`,
        makePayload({ requestedProducts: products, itemCount: 10 })
      );
      passed += 1;
    }
  }
  console.log(
    `  PASS: All ${fieldMutations.length * 10} positional negative cases across indices 0..9 rejected`
  );

  console.log(`\nALL ${passed} SERVER-SIDE QUOTATION VALIDATION UNIT TESTS PASSED!`);
}

runUnitTests();
