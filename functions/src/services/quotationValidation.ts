/**
 * Authoritative server-side validation for `/quotationRequests/{quotationRequestId}`.
 *
 * Validates the exact 18 draft fields (20 with server-generated `createdAt` & `updatedAt`)
 * and EVERY element (indices 0..9) of `requestedProducts` without being constrained by
 * Firestore Security Rules' 1,000-expression and 10-regex-call limits.
 */

export type QuotationCategoryId =
  | 'pedicure-manicure'
  | 'barber-chairs'
  | 'hairwash-stations'
  | 'facial-beds'
  | 'sofas'
  | 'custom';

export interface ValidatedQuotationProductSnapshot {
  productId: string;
  categoryId: QuotationCategoryId;
  categoryName: string;
  productCode: string;
  productName: string;
  quantity: number;
  customizationDetails: string;
  dimensions: string;
  materialFinishPreferences: string;
  indicativeBaseRateInr: number | null;
  imagePath: string | null;
}

export interface ValidatedQuotationRequestDraft {
  id: string;
  referenceNumber: string;
  userId: string | null;
  source: 'web_catalogue';
  customerName: string;
  organizationName: string;
  email: string;
  phone: string;
  requestedProducts: ValidatedQuotationProductSnapshot[];
  itemCount: number;
  totalQuantity: number;
  deliveryLocation: string;
  additionalRequirements: string;
  status: 'submitted';
  revisionNumber: 1;
  parentQuotationRequestId: null;
  activeQuotationVersionId: null;
  convertedOrderId: null;
}

export type QuotationValidationErrorCode = 'INVALID_ARGUMENT' | 'PERMISSION_DENIED';

export class QuotationValidationError extends Error {
  readonly code: QuotationValidationErrorCode;

  constructor(code: QuotationValidationErrorCode, message: string) {
    super(message);
    this.name = 'QuotationValidationError';
    this.code = code;
  }
}

export const QUOTATION_ALLOWED_CATEGORIES: readonly QuotationCategoryId[] = [
  'pedicure-manicure',
  'barber-chairs',
  'hairwash-stations',
  'facial-beds',
  'sofas',
  'custom',
] as const;

const ALLOWED_CATEGORY_SET = new Set<string>(QUOTATION_ALLOWED_CATEGORIES);

const TOP_LEVEL_ALLOWED_KEYS = new Set<string>([
  'id',
  'referenceNumber',
  'userId',
  'source',
  'customerName',
  'organizationName',
  'email',
  'phone',
  'requestedProducts',
  'itemCount',
  'totalQuantity',
  'deliveryLocation',
  'additionalRequirements',
  'status',
  'revisionNumber',
  'parentQuotationRequestId',
  'activeQuotationVersionId',
  'convertedOrderId',
]);

const PRODUCT_SNAPSHOT_ALLOWED_KEYS = new Set<string>([
  'productId',
  'categoryId',
  'categoryName',
  'productCode',
  'productName',
  'quantity',
  'customizationDetails',
  'dimensions',
  'materialFinishPreferences',
  'indicativeBaseRateInr',
  'imagePath',
]);

const PATTERNS = {
  DOCUMENT_ID: /^[a-zA-Z0-9_-]{1,128}$/,
  REFERENCE_NUMBER: /^PF-RFQ-[0-9]{4}-[A-Z0-9]{4,8}$/,
  EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  PHONE: /^[+0-9()\s.-]{7,32}$/,
  PRODUCT_ID: /^[a-z0-9-]{1,100}$/,
  PRODUCT_CODE: /^[A-Z0-9]([A-Z0-9 -]{0,30}[A-Z0-9])?$/,
  // Strictly enforces portable `/assets/catalogue/...` paths with lowercase segments and file extension.
  // Structurally forbids `..` path traversal, query strings, external URLs, schemes, and whitespace.
  IMAGE_PATH: /^\/assets\/catalogue\/[a-z0-9_-]+(\/[a-z0-9_-]+)*\.[a-z0-9]+$/,
} as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertExactKeys(
  record: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>,
  contextLabel: string
): void {
  const keys = Object.keys(record);
  if (keys.length !== allowedKeys.size) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      `${contextLabel} must contain exactly ${allowedKeys.size} allowed fields.`
    );
  }
  for (const key of keys) {
    if (!allowedKeys.has(key)) {
      throw new QuotationValidationError(
        'INVALID_ARGUMENT',
        `${contextLabel} contains unexpected field "${key}".`
      );
    }
  }
  for (const requiredKey of allowedKeys) {
    if (!Object.prototype.hasOwnProperty.call(record, requiredKey)) {
      throw new QuotationValidationError(
        'INVALID_ARGUMENT',
        `${contextLabel} is missing required field "${requiredKey}".`
      );
    }
  }
}

function assertBoundedString(
  value: unknown,
  minLen: number,
  maxLen: number,
  fieldLabel: string,
  requireNonBlank = false
): string {
  if (typeof value !== 'string') {
    throw new QuotationValidationError('INVALID_ARGUMENT', `${fieldLabel} must be a string.`);
  }
  if (value.length < minLen || value.length > maxLen) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      `${fieldLabel} length must be between ${minLen} and ${maxLen} characters.`
    );
  }
  if (requireNonBlank && value.trim().length < minLen) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      `${fieldLabel} cannot be blank.`
    );
  }
  return value;
}

function validateProductSnapshot(
  rawItem: unknown,
  index: number
): ValidatedQuotationProductSnapshot {
  const label = `requestedProducts[${index}]`;
  if (!isPlainRecord(rawItem)) {
    throw new QuotationValidationError('INVALID_ARGUMENT', `${label} must be an object.`);
  }

  assertExactKeys(rawItem, PRODUCT_SNAPSHOT_ALLOWED_KEYS, label);

  const productId = assertBoundedString(rawItem.productId, 1, 100, `${label}.productId`);
  if (!PATTERNS.PRODUCT_ID.test(productId)) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      `${label}.productId has an invalid format.`
    );
  }

  if (typeof rawItem.categoryId !== 'string' || !ALLOWED_CATEGORY_SET.has(rawItem.categoryId)) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      `${label}.categoryId is not an allowed category.`
    );
  }
  const categoryId = rawItem.categoryId as QuotationCategoryId;

  const categoryName = assertBoundedString(
    rawItem.categoryName,
    1,
    120,
    `${label}.categoryName`,
    true
  );

  const productCode = assertBoundedString(rawItem.productCode, 1, 32, `${label}.productCode`);
  if (!PATTERNS.PRODUCT_CODE.test(productCode)) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      `${label}.productCode has an invalid format.`
    );
  }

  const productName = assertBoundedString(
    rawItem.productName,
    1,
    180,
    `${label}.productName`,
    true
  );

  const quantity = rawItem.quantity;
  if (
    typeof quantity !== 'number' ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > 10000
  ) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      `${label}.quantity must be an integer between 1 and 10000.`
    );
  }

  const customizationDetails = assertBoundedString(
    rawItem.customizationDetails,
    0,
    500,
    `${label}.customizationDetails`
  );

  const dimensions = assertBoundedString(rawItem.dimensions, 0, 200, `${label}.dimensions`);

  const materialFinishPreferences = assertBoundedString(
    rawItem.materialFinishPreferences,
    0,
    200,
    `${label}.materialFinishPreferences`
  );

  let indicativeBaseRateInr: number | null;
  if (rawItem.indicativeBaseRateInr === null) {
    indicativeBaseRateInr = null;
  } else if (
    typeof rawItem.indicativeBaseRateInr === 'number' &&
    Number.isSafeInteger(rawItem.indicativeBaseRateInr) &&
    rawItem.indicativeBaseRateInr >= 0 &&
    rawItem.indicativeBaseRateInr <= 10000000
  ) {
    indicativeBaseRateInr = rawItem.indicativeBaseRateInr;
  } else {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      `${label}.indicativeBaseRateInr must be null or an integer between 0 and 10000000.`
    );
  }

  let imagePath: string | null;
  if (rawItem.imagePath === null) {
    imagePath = null;
  } else {
    const candidatePath = assertBoundedString(rawItem.imagePath, 1, 300, `${label}.imagePath`);
    if (!PATTERNS.IMAGE_PATH.test(candidatePath)) {
      throw new QuotationValidationError(
        'INVALID_ARGUMENT',
        `${label}.imagePath must be a valid local /assets/catalogue/ image path.`
      );
    }
    imagePath = candidatePath;
  }

  return {
    productId,
    categoryId,
    categoryName,
    productCode,
    productName,
    quantity,
    customizationDetails,
    dimensions,
    materialFinishPreferences,
    indicativeBaseRateInr,
    imagePath,
  };
}

/**
 * Validates a quotation request submission payload against the authoritative schema
 * and enforces caller ownership binding (`userId === null` for anonymous callers,
 * `userId === authenticatedUid` for signed-in callers).
 */
export function validateQuotationRequestSubmission(
  rawInput: unknown,
  authenticatedUid: string | null
): ValidatedQuotationRequestDraft {
  if (!isPlainRecord(rawInput)) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      'Quotation request payload must be a JSON object.'
    );
  }

  assertExactKeys(rawInput, TOP_LEVEL_ALLOWED_KEYS, 'quotationRequest');

  const id = assertBoundedString(rawInput.id, 1, 128, 'id');
  if (!PATTERNS.DOCUMENT_ID.test(id)) {
    throw new QuotationValidationError('INVALID_ARGUMENT', 'id contains disallowed characters.');
  }

  const referenceNumber = assertBoundedString(rawInput.referenceNumber, 12, 32, 'referenceNumber');
  if (!PATTERNS.REFERENCE_NUMBER.test(referenceNumber)) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      'referenceNumber does not match the required PF-RFQ format.'
    );
  }

  // Enforce strict ownership binding using server-verified Firebase Auth state
  if (authenticatedUid === null) {
    if (rawInput.userId !== null) {
      throw new QuotationValidationError(
        'PERMISSION_DENIED',
        'Anonymous quotation requests must have userId set to null.'
      );
    }
  } else {
    if (typeof rawInput.userId !== 'string' || rawInput.userId !== authenticatedUid) {
      throw new QuotationValidationError(
        'PERMISSION_DENIED',
        'Authenticated quotation requests must bind userId to the signed-in user.'
      );
    }
  }
  const userId = authenticatedUid;

  if (rawInput.source !== 'web_catalogue') {
    throw new QuotationValidationError('INVALID_ARGUMENT', 'source must be "web_catalogue".');
  }

  const customerName = assertBoundedString(rawInput.customerName, 1, 120, 'customerName', true);
  const organizationName = assertBoundedString(
    rawInput.organizationName,
    1,
    160,
    'organizationName',
    true
  );

  const email = assertBoundedString(rawInput.email, 5, 254, 'email');
  if (!PATTERNS.EMAIL.test(email)) {
    throw new QuotationValidationError('INVALID_ARGUMENT', 'email must be a valid email address.');
  }

  const phone = assertBoundedString(rawInput.phone, 7, 32, 'phone');
  if (!PATTERNS.PHONE.test(phone)) {
    throw new QuotationValidationError('INVALID_ARGUMENT', 'phone contains invalid characters.');
  }

  if (!Array.isArray(rawInput.requestedProducts)) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      'requestedProducts must be an array.'
    );
  }
  if (rawInput.requestedProducts.length < 1 || rawInput.requestedProducts.length > 10) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      'requestedProducts must contain between 1 and 10 product snapshots.'
    );
  }

  // Validate EVERY product snapshot element (indices 0..length-1), including all intermediate elements.
  const validatedProducts: ValidatedQuotationProductSnapshot[] = [];
  let computedTotalQuantity = 0;
  for (let i = 0; i < rawInput.requestedProducts.length; i += 1) {
    const validatedItem = validateProductSnapshot(rawInput.requestedProducts[i], i);
    validatedProducts.push(validatedItem);
    computedTotalQuantity += validatedItem.quantity;
  }

  if (rawInput.itemCount !== validatedProducts.length) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      'itemCount must match the number of requestedProducts.'
    );
  }

  if (
    typeof rawInput.totalQuantity !== 'number' ||
    !Number.isSafeInteger(rawInput.totalQuantity) ||
    rawInput.totalQuantity < validatedProducts.length ||
    rawInput.totalQuantity > 100000 ||
    rawInput.totalQuantity !== computedTotalQuantity
  ) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      'totalQuantity must equal the exact sum of requestedProducts quantities and not exceed 100000.'
    );
  }

  const deliveryLocation = assertBoundedString(
    rawInput.deliveryLocation,
    2,
    200,
    'deliveryLocation',
    true
  );

  const additionalRequirements = assertBoundedString(
    rawInput.additionalRequirements,
    0,
    2000,
    'additionalRequirements'
  );

  if (rawInput.status !== 'submitted') {
    throw new QuotationValidationError('INVALID_ARGUMENT', 'status must be "submitted" on create.');
  }
  if (rawInput.revisionNumber !== 1) {
    throw new QuotationValidationError('INVALID_ARGUMENT', 'revisionNumber must be 1 on create.');
  }
  if (rawInput.parentQuotationRequestId !== null) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      'parentQuotationRequestId must be null on create.'
    );
  }
  if (rawInput.activeQuotationVersionId !== null) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      'activeQuotationVersionId must be null on create.'
    );
  }
  if (rawInput.convertedOrderId !== null) {
    throw new QuotationValidationError(
      'INVALID_ARGUMENT',
      'convertedOrderId must be null on create.'
    );
  }

  return {
    id,
    referenceNumber,
    userId,
    source: 'web_catalogue',
    customerName,
    organizationName,
    email,
    phone,
    requestedProducts: validatedProducts,
    itemCount: validatedProducts.length,
    totalQuantity: computedTotalQuantity,
    deliveryLocation,
    additionalRequirements,
    status: 'submitted',
    revisionNumber: 1,
    parentQuotationRequestId: null,
    activeQuotationVersionId: null,
    convertedOrderId: null,
  };
}
