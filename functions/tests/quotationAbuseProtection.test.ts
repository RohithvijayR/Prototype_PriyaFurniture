/**
 * SEC-02 Comprehensive Unit & Regression Test Suite: Public Quotation Submission Abuse Protection
 *
 * Tests:
 *  - HMAC salt cryptographic entropy, fail-closed production initialization, K_SERVICE enforcement,
 *    isolated dev/test ephemeral salt, and zero secret exposure in errors
 *  - Adversarial trusted client IP extraction (spoofed/malformed/trailing-empty/oversized/multi-value
 *    X-Forwarded-For, multi-hop trusted proxies, ignored untrusted headers, Express req.ip bypass
 *    protection, IPv6 & IPv4-mapped IPv6 canonicalization, and fail-closed fallback bucket)
 *  - Anonymous & authenticated rate limiting, local block cache 0-read/0-write short-circuiting,
 *    window expiry & fixed doc ID reuse, and single-IP Sybil backstop
 *  - Transactional atomicity under concurrency (unique burst & duplicate-ID burst), partial
 *    multi-target rejection (0 writes), cross-instance NTP clock-skew resilience, corrupted
 *    timestamp recovery, and contention-retry idempotency
 *  - Payload byte-size guard & strict schema validation without touching store
 *  - Transient store failure handling & privacy guarantees (zero raw IPs or PII)
 *  - Fail-closed operational configuration validation (malformed env vars cannot disable limits)
 *
 * Run with: ./functions/node_modules/.bin/tsx functions/tests/quotationAbuseProtection.test.ts
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  LocalRateLimitBlockCache,
  QuotationConfigurationError,
  QuotationSubmissionError,
  QuotationSubmissionService,
  deriveRateLimitTargets,
  evaluateRateLimitWindowState,
  extractSafeStoreErrorDiagnostics,
  extractTrustedClientIp,
  isProductionRuntime,
  loadQuotationRateLimitConfig,
  validateRateLimitSalt,
  type AtomicQuotationCommitOutcome,
  type QuotationOperationalLogEvent,
  type QuotationRateLimitConfig,
  type QuotationSubmissionStorePort,
  type RateLimitBucketKind,
  type RateLimitTarget,
} from '../src/services/quotationRateLimiter';
import type { ValidatedQuotationRequestDraft } from '../src/services/quotationValidation';

interface StoredRateLimitDoc {
  bucketKind: RateLimitBucketKind;
  count: number;
  windowStartedAtMs: number;
  windowEndsAtMs: number;
  expiresAtMs: number;
}

/**
 * In-memory transactional store faithfully simulating Firestore's serialized
 * transaction lock semantics, contention retries, read/write counters, and injectable outages.
 */
class InMemoryTransactionalQuotationStore implements QuotationSubmissionStorePort {
  readonly quotations = new Map<string, ValidatedQuotationRequestDraft>();
  readonly rateLimits = new Map<string, StoredRateLimitDoc>();
  readCount = 0;
  writeCount = 0;
  failNextTransaction = false;
  simulateContentionRetries = 0;

  private txChain: Promise<unknown> = Promise.resolve();

  async commitQuotationWithRateLimit(params: {
    validated: ValidatedQuotationRequestDraft;
    targets: readonly RateLimitTarget[];
    windowMs: number;
    recordTtlMs: number;
    now: Date;
  }): Promise<AtomicQuotationCommitOutcome> {
    const run = async (): Promise<AtomicQuotationCommitOutcome> => {
      if (this.failNextTransaction) {
        this.failNextTransaction = false;
        throw new Error('Simulated Firestore transaction unavailable');
      }

      const executeAttempt = async (): Promise<AtomicQuotationCommitOutcome> => {
        const nowMs = params.now.getTime();
        const pendingUpdates: Array<{ docId: string; record: StoredRateLimitDoc }> = [];

        for (const target of params.targets) {
          this.readCount += 1;
          const existing = this.rateLimits.get(target.docId);
          const evaluation = evaluateRateLimitWindowState({
            existingCount: existing?.count ?? 0,
            existingStartMs: existing?.windowStartedAtMs ?? 0,
            existingEndMs: existing?.windowEndsAtMs ?? 0,
            maxRequests: target.maxRequests,
            windowMs: params.windowMs,
            nowMs,
          });

          if (!evaluation.allowed) {
            // Zero writes when already rate-limited!
            return {
              status: 'rate_limited',
              bucketKind: target.kind,
              docId: target.docId,
              resetAtMs: evaluation.resetAtMs,
            };
          }

          pendingUpdates.push({
            docId: target.docId,
            record: {
              bucketKind: target.kind,
              count: evaluation.nextCount,
              windowStartedAtMs: evaluation.windowStartedAtMs,
              windowEndsAtMs: evaluation.windowEndsAtMs,
              expiresAtMs: nowMs + Math.max(params.windowMs, params.recordTtlMs),
            },
          });
        }

        // Simulate async boundary inside transaction so concurrent callers overlap if not serialized
        await Promise.resolve();

        this.readCount += 1;
        if (this.quotations.has(params.validated.id)) {
          // Duplicate ID does NOT consume rate-limit quota or write to store
          return { status: 'already_exists' };
        }

        // Simulate Firestore optimistic contention retry before commit (discards uncommitted writes)
        if (this.simulateContentionRetries > 0) {
          this.simulateContentionRetries -= 1;
          return executeAttempt();
        }

        for (const update of pendingUpdates) {
          this.writeCount += 1;
          this.rateLimits.set(update.docId, update.record);
        }

        this.writeCount += 1;
        this.quotations.set(params.validated.id, params.validated);

        return {
          status: 'created',
          result: {
            quotationRequestId: params.validated.id,
            referenceNumber: params.validated.referenceNumber,
            userId: params.validated.userId,
          },
        };
      };

      return executeAttempt();
    };

    const resultPromise = this.txChain.then(run, run);
    this.txChain = resultPromise.catch(() => {});
    return resultPromise;
  }
}

const TEST_HIGH_ENTROPY_SALT = randomBytes(32).toString('hex');

function makeValidPayload(
  id: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id,
    referenceNumber: 'PF-RFQ-2026-SEC02A',
    userId: null,
    source: 'web_catalogue',
    customerName: 'Priya Test Buyer',
    organizationName: 'Test Salon Studio',
    email: 'sensitive.buyer@example.com',
    phone: '+91 98400 12345',
    requestedProducts: [
      {
        productId: 'barber-chairs-pf-002',
        categoryId: 'barber-chairs',
        categoryName: 'Barber Chairs',
        productCode: 'PF 002',
        productName: 'Classic Hydraulic Barber Chair',
        quantity: 2,
        customizationDetails: 'Matte black finish',
        dimensions: 'Standard',
        materialFinishPreferences: 'Charcoal leatherette',
        indicativeBaseRateInr: 22000,
        imagePath: '/assets/catalogue/barber-chairs/pf-002.jpg',
      },
    ],
    itemCount: 1,
    totalQuantity: 2,
    deliveryLocation: 'Chennai, Tamil Nadu',
    additionalRequirements: 'Private delivery instructions: call gatekeeper',
    status: 'submitted',
    revisionNumber: 1,
    parentQuotationRequestId: null,
    activeQuotationVersionId: null,
    convertedOrderId: null,
    ...overrides,
  };
}

function makeTestConfig(overrides: Partial<QuotationRateLimitConfig> = {}): QuotationRateLimitConfig {
  return {
    windowMs: 15 * 60 * 1000,
    anonymousMaxPerWindow: 3,
    authenticatedMaxPerWindow: 5,
    authenticatedNetworkMaxPerWindow: 7,
    fallbackMaxPerWindow: 2,
    recordTtlMs: 24 * 60 * 60 * 1000,
    maxPayloadBytes: 32 * 1024,
    maxLocalTrackedKeys: 100,
    trustedProxyHops: 1,
    salt: TEST_HIGH_ENTROPY_SALT,
    ...overrides,
  };
}

async function expectSubmissionError(
  label: string,
  expectedCode: QuotationSubmissionError['code'],
  fn: () => Promise<unknown>
): Promise<QuotationSubmissionError> {
  try {
    await fn();
  } catch (error) {
    assert.ok(
      error instanceof QuotationSubmissionError,
      `[${label}] Expected QuotationSubmissionError, got: ${String(error)}`
    );
    assert.equal(
      error.code,
      expectedCode,
      `[${label}] Expected ${expectedCode}, got ${error.code}: ${error.message}`
    );
    return error;
  }
  throw new Error(`[${label}] Expected error ${expectedCode}, but operation succeeded`);
}

function expectConfigError(label: string, fn: () => unknown, mustNotContain?: string): void {
  let threw = false;
  try {
    fn();
  } catch (error) {
    threw = true;
    assert.ok(
      error instanceof QuotationConfigurationError,
      `[${label}] Expected QuotationConfigurationError, got: ${String(error)}`
    );
    if (mustNotContain) {
      assert.equal(
        error.message.includes(mustNotContain),
        false,
        `[${label}] Error message must never leak secret value!`
      );
    }
  }
  assert.equal(threw, true, `[${label}] Expected QuotationConfigurationError, but succeeded`);
}

async function runTests(): Promise<void> {
  let passed = 0;
  const run = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  };

  await run('SEC-04: forged catalogue metadata is replaced with trusted server values while customer inputs are preserved', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const service = new QuotationSubmissionService({
      store,
      config: makeTestConfig(),
      now: () => new Date('2026-12-08T12:00:00.000Z'),
    });

    const payload = makeValidPayload('qr_sec04_forged_metadata');
    const products = payload.requestedProducts as Array<Record<string, unknown>>;
    Object.assign(products[0], {
      categoryName: 'Forged Category',
      productCode: 'EVIL-999',
      productName: 'Forged Premium Chair',
      indicativeBaseRateInr: 1,
      imagePath: '/assets/catalogue/attacker/forged.jpg',
    });

    await service.submit(
      {
        authenticatedUid: null,
        hasAppCheck: true,
        rawRequest: { headers: { 'x-forwarded-for': '203.0.113.201' } },
      },
      payload,
    );

    const saved = store.quotations.get('qr_sec04_forged_metadata');
    assert.ok(saved, 'Quotation should be persisted');
    const product = saved.requestedProducts[0];

    assert.equal(product.productId, 'barber-chairs-pf-002');
    assert.equal(product.categoryId, 'barber-chairs');
    assert.equal(product.categoryName, 'Barber Chairs');
    assert.equal(product.productCode, 'PF 002');
    assert.equal(product.productName, 'Quilted Unisex Styling Chair — PF 002');
    assert.equal(product.indicativeBaseRateInr, 21600);
    assert.equal(product.imagePath, '/assets/catalogue/barber-chairs/pf-002.jpg');

    assert.equal(product.quantity, 2);
    assert.equal(product.customizationDetails, 'Matte black finish');
    assert.equal(product.dimensions, 'Standard');
    assert.equal(product.materialFinishPreferences, 'Charcoal leatherette');
  });

  await run('SEC-04: unknown and category-mismatched product IDs are rejected before any store writes', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const service = new QuotationSubmissionService({
      store,
      config: makeTestConfig(),
    });
    const context = {
      authenticatedUid: null,
      hasAppCheck: true,
      rawRequest: { headers: { 'x-forwarded-for': '203.0.113.202' } },
    };

    const unknown = makeValidPayload('qr_sec04_unknown');
    (unknown.requestedProducts as Array<Record<string, unknown>>)[0].productId =
      'barber-chairs-does-not-exist';
    await expectSubmissionError('unknown catalogue product', 'INVALID_ARGUMENT', () =>
      service.submit(context, unknown),
    );

    const mismatched = makeValidPayload('qr_sec04_category_mismatch');
    (mismatched.requestedProducts as Array<Record<string, unknown>>)[0].categoryId =
      'facial-beds';
    await expectSubmissionError('category mismatch', 'INVALID_ARGUMENT', () =>
      service.submit(context, mismatched),
    );

    assert.equal(store.quotations.size, 0);
    assert.equal(store.writeCount, 0);
  });

  await run('SEC-04: custom furniture requests are rebuilt with canonical server metadata', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const service = new QuotationSubmissionService({
      store,
      config: makeTestConfig(),
    });

    const payload = makeValidPayload('qr_sec04_custom');
    const products = payload.requestedProducts as Array<Record<string, unknown>>;
    Object.assign(products[0], {
      productId: 'custom',
      categoryId: 'custom',
      categoryName: 'Attacker Supplied Category',
      productCode: 'CUSTOM',
      productName: 'Attacker Supplied Product',
      indicativeBaseRateInr: 999999,
      imagePath: '/assets/catalogue/attacker/custom.jpg',
    });

    await service.submit(
      {
        authenticatedUid: null,
        hasAppCheck: true,
        rawRequest: { headers: { 'x-forwarded-for': '203.0.113.203' } },
      },
      payload,
    );

    const saved = store.quotations.get('qr_sec04_custom');
    assert.ok(saved, 'Custom quotation should be persisted');
    const product = saved.requestedProducts[0];

    assert.equal(product.productId, 'custom');
    assert.equal(product.categoryId, 'custom');
    assert.equal(product.categoryName, 'Custom / Other Category');
    assert.equal(product.productCode, 'CUSTOM');
    assert.equal(
      product.productName,
      'Custom / Other Category Furniture Requirement',
    );
    assert.equal(product.indicativeBaseRateInr, null);
    assert.equal(product.imagePath, null);
    assert.equal(product.quantity, 2);
    assert.equal(product.customizationDetails, 'Matte black finish');
  });

  console.log('=== SEC-02 Public Quotation Abuse Protection Unit & Regression Tests ===');

  await run('HMAC salt security: production fails closed on missing/weak/placeholder salts without exposing secrets', () => {
    // Default (empty env) is production (fail-closed)
    assert.equal(isProductionRuntime({}), true);
    assert.equal(isProductionRuntime({ K_SERVICE: 'submitquotationrequest', NODE_ENV: 'test' }), true);
    assert.equal(
      isProductionRuntime({ K_SERVICE: 'submitquotationrequest', FUNCTIONS_EMULATOR: 'true' }),
      true
    );
    assert.equal(isProductionRuntime({ FUNCTIONS_EMULATOR: 'true' }), false);
    assert.equal(isProductionRuntime({ NODE_ENV: 'test' }), false);

    // Missing salt in production fails closed
    expectConfigError('missing prod salt', () => loadQuotationRateLimitConfig({}));
    expectConfigError('missing salt with K_SERVICE + NODE_ENV=test', () =>
      loadQuotationRateLimitConfig({ K_SERVICE: 'submitquotationrequest', NODE_ENV: 'test' })
    );

    // Weak / short / placeholder / low-entropy / periodic salts all rejected without leaking input
    const weakSalts = [
      'short_salt_1234',
      'a'.repeat(64),
      'ab'.repeat(32),
      '0123456789'.repeat(4),
      'priya-furniture-quotation-rl-v1:priyafurniture',
      'YOUR_PRODUCTION_SALT_VALUE_1234567890_XYZ',
      'placeholder-9f8e7d6c5b4a32109876543210abcdef',
      'my-super-secret-value-9876543210-zyxwvutsrq',
    ];
    for (const badSalt of weakSalts) {
      expectConfigError(
        `weak salt rejected (${badSalt.slice(0, 12)})`,
        () => loadQuotationRateLimitConfig({ QUOTATION_RATE_LIMIT_SALT: badSalt }),
        badSalt
      );
      expectConfigError(
        `validateRateLimitSalt rejects (${badSalt.slice(0, 12)})`,
        () => validateRateLimitSalt(badSalt),
        badSalt
      );
    }

    // Real high-entropy 256-bit hex and base64 secrets succeed in production
    const hexSecret = randomBytes(32).toString('hex');
    const b64Secret = randomBytes(32).toString('base64');
    assert.equal(
      loadQuotationRateLimitConfig({ K_SERVICE: 'submitquotationrequest', QUOTATION_RATE_LIMIT_SALT: hexSecret }).salt,
      hexSecret
    );
    assert.equal(
      loadQuotationRateLimitConfig({ K_SERVICE: 'submitquotationrequest', QUOTATION_RATE_LIMIT_SALT: b64Secret }).salt,
      b64Secret
    );

    // Isolated dev/test mode generates an ephemeral high-entropy key (never a predictable hardcoded string)
    const devConfig = loadQuotationRateLimitConfig({ FUNCTIONS_EMULATOR: 'true' });
    assert.equal(devConfig.salt.length, 64);
    assert.equal(devConfig.salt.includes('priya-furniture'), false);
    assert.equal(validateRateLimitSalt(devConfig.salt), devConfig.salt);

    // Explicitly passing a weak salt even in emulator mode still fails closed
    expectConfigError('weak explicit salt in emulator fails closed', () =>
      loadQuotationRateLimitConfig({
        FUNCTIONS_EMULATOR: 'true',
        QUOTATION_RATE_LIMIT_SALT: 'weak-dev-salt',
      })
    );
  });

  await run('Adversarial IP extraction: strict trusted-hop XFF parsing, never walks left, ignores req.ip & spoofable headers', () => {
    // 1. Standard GFE (1 hop): client-prepended spoofed entries ignored; exact rightmost IP extracted
    assert.equal(
      extractTrustedClientIp({
        headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8, 203.0.113.88' },
        ip: '1.2.3.4', // Express trust-proxy leftmost IP MUST be ignored!
      }),
      '203.0.113.88'
    );

    // 2. Multi-value X-Forwarded-For header array
    assert.equal(
      extractTrustedClientIp({
        headers: { 'x-forwarded-for': ['10.0.0.1', '172.16.0.2, 203.0.113.60'] },
        ip: '10.0.0.1',
      }),
      '203.0.113.60'
    );

    // 3. Adversarial malformed / empty rightmost XFF MUST NOT walk left to attacker IP or trust req.ip!
    assert.equal(
      extractTrustedClientIp({
        headers: { 'x-forwarded-for': '1.2.3.4, not-an-ip' },
        ip: '1.2.3.4',
        socket: { remoteAddress: '127.0.0.1' },
      }),
      null
    );
    assert.equal(
      extractTrustedClientIp({
        headers: { 'x-forwarded-for': '1.2.3.4, ' },
        ip: '1.2.3.4',
      }),
      null
    );
    assert.equal(
      extractTrustedClientIp({
        headers: { 'x-forwarded-for': '1.2.3.4, [2001:db8::1]:notaport' },
        ip: '1.2.3.4',
      }),
      null
    );

    // 4. Oversized X-Forwarded-For header fails closed (returns null)
    const hugeXff = `${'1.1.1.1, '.repeat(600)}203.0.113.90`;
    assert.equal(extractTrustedClientIp({ headers: { 'x-forwarded-for': hugeXff } }), null);

    // 5. Configurable trustedProxyHops = 2 (e.g., External LB -> GFE -> Cloud Run)
    assert.equal(
      extractTrustedClientIp(
        { headers: { 'x-forwarded-for': '9.9.9.9, 203.0.113.70, 35.191.0.1' } },
        2
      ),
      '203.0.113.70'
    );
    // Insufficient hops fails closed (returns null)
    assert.equal(
      extractTrustedClientIp({ headers: { 'x-forwarded-for': '203.0.113.70' } }, 2),
      null
    );

    // 6. Untrusted spoofable proxy headers MUST be ignored when X-Forwarded-For is absent
    assert.equal(
      extractTrustedClientIp({
        headers: {
          'x-real-ip': '8.8.8.8',
          forwarded: 'for=8.8.4.4',
          'cf-connecting-ip': '1.1.1.1',
          'true-client-ip': '4.2.2.1',
          'fastly-client-ip': '9.9.9.9',
        },
        socket: { remoteAddress: '198.51.100.42' },
        ip: '8.8.8.8',
      }),
      '198.51.100.42'
    );

    // 7. IPv6 RFC 5952 canonicalization & IPv4-mapped IPv6 equivalence
    assert.equal(
      extractTrustedClientIp({
        headers: { 'x-forwarded-for': '[2001:0DB8:0000:0000:0000:0000:0000:0001]:443' },
      }),
      '2001:db8::1'
    );
    assert.equal(
      extractTrustedClientIp({ headers: { 'x-forwarded-for': '::ffff:203.0.113.5' } }),
      '203.0.113.5'
    );
    assert.equal(
      extractTrustedClientIp({ headers: { 'x-forwarded-for': '::ffff:cb00:7105' } }),
      '203.0.113.5'
    );
  });

  await run('Anonymous submissions succeed up to boundary, reject excess generically, and short-circuit retries with 0 store reads/writes', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const logs: QuotationOperationalLogEvent[] = [];
    let nowMs = Date.parse('2026-07-01T10:00:00.000Z');
    const service = new QuotationSubmissionService({
      store,
      config: makeTestConfig(),
      localBlockCache: new LocalRateLimitBlockCache(50),
      now: () => new Date(nowMs),
      logger: (e) => logs.push(e),
    });

    const anonIp = '203.0.113.55';
    for (let i = 1; i <= 3; i += 1) {
      const res = await service.submit(
        {
          authenticatedUid: null,
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': anonIp } },
        },
        makeValidPayload(`qr_anon_ok_${i}`)
      );
      assert.equal(res.quotationRequestId, `qr_anon_ok_${i}`);
      assert.equal(res.userId, null);
    }

    assert.equal(store.quotations.size, 3);
    assert.equal(store.rateLimits.size, 1);

    // 4th attempt hits Firestore transaction -> rejected with 0 writes and populates local block cache
    const readsBefore4th = store.readCount;
    const writesBefore4th = store.writeCount;
    const err4 = await expectSubmissionError('4th anonymous submission', 'RATE_LIMITED', () =>
      service.submit(
        {
          authenticatedUid: null,
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': anonIp } },
        },
        makeValidPayload('qr_anon_blocked_4')
      )
    );
    assert.equal(store.readCount, readsBefore4th + 1);
    assert.equal(store.writeCount, writesBefore4th, 'Rejected rate-limit attempt must do 0 Firestore writes');
    assert.equal(err4.message.includes(anonIp), false);
    assert.equal(err4.message.includes('15'), false);
    assert.equal(err4.message.includes('anonip_'), false);

    // 5th through 10th hammer attempts must short-circuit in local block cache with 0 reads AND 0 writes
    const readsBeforeBurst = store.readCount;
    const writesBeforeBurst = store.writeCount;
    for (let i = 5; i <= 10; i += 1) {
      await expectSubmissionError(`burst retry ${i}`, 'RATE_LIMITED', () =>
        service.submit(
          {
            authenticatedUid: null,
            hasAppCheck: true,
            rawRequest: { headers: { 'x-forwarded-for': anonIp } },
          },
          makeValidPayload(`qr_anon_burst_${i}`)
        )
      );
    }
    assert.equal(store.readCount, readsBeforeBurst, 'Local block cache must avoid Firestore reads');
    assert.equal(store.writeCount, writesBeforeBurst, 'Local block cache must avoid Firestore writes');
    assert.equal(store.quotations.size, 3);
    assert.equal(logs[0].source, 'firestore_transaction');
    assert.equal(logs[1].source, 'local_block_cache');
  });

  await run('Window expiry resets allowance and reuses the same deterministic rate-limit doc ID', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    let nowMs = Date.parse('2026-07-01T10:00:00.000Z');
    const config = makeTestConfig({ windowMs: 60_000, anonymousMaxPerWindow: 2 });
    const service = new QuotationSubmissionService({
      store,
      config,
      now: () => new Date(nowMs),
    });

    const reqCtx = {
      authenticatedUid: null,
      hasAppCheck: true,
      rawRequest: { headers: { 'x-forwarded-for': '198.51.100.10' } },
    };

    await service.submit(reqCtx, makeValidPayload('qr_win1_a'));
    await service.submit(reqCtx, makeValidPayload('qr_win1_b'));
    await expectSubmissionError('3rd in window 1 blocked', 'RATE_LIMITED', () =>
      service.submit(reqCtx, makeValidPayload('qr_win1_c'))
    );
    assert.equal(store.rateLimits.size, 1);

    // Advance just before expiry (59.9s) -> still blocked
    nowMs += 59_900;
    await expectSubmissionError('still blocked before window end', 'RATE_LIMITED', () =>
      service.submit(reqCtx, makeValidPayload('qr_win1_d'))
    );

    // Advance past 60s expiry -> allowed again and reuses exact same doc ID
    nowMs += 200;
    const afterExpiry = await service.submit(reqCtx, makeValidPayload('qr_win2_a'));
    assert.equal(afterExpiry.quotationRequestId, 'qr_win2_a');
    assert.equal(store.rateLimits.size, 1, 'Rate-limit doc must be reused rather than accumulating docs');
    const [storedDoc] = Array.from(store.rateLimits.values());
    assert.equal(storedDoc.count, 1);
    assert.ok(storedDoc.expiresAtMs > nowMs);
  });

  await run('Malformed XFF and missing IP route to fail-closed fallback bucket; payload changes never bypass IP limit', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const config = makeTestConfig({ anonymousMaxPerWindow: 2, fallbackMaxPerWindow: 1 });
    const service = new QuotationSubmissionService({
      store,
      config,
      now: () => new Date('2026-07-01T11:00:00.000Z'),
    });

    // Attacker tries changing prepended X-Forwarded-For AND email/phone/name on every request
    await service.submit(
      {
        authenticatedUid: null,
        hasAppCheck: true,
        rawRequest: { headers: { 'x-forwarded-for': '10.0.0.1, 203.0.113.99' } },
      },
      makeValidPayload('qr_spoof_1', { email: 'a@one.test', phone: '+91 90000 00001' })
    );
    await service.submit(
      {
        authenticatedUid: null,
        hasAppCheck: true,
        rawRequest: { headers: { 'x-forwarded-for': '172.16.0.9, ::ffff:203.0.113.99' } },
      },
      makeValidPayload('qr_spoof_2', { email: 'b@two.test', phone: '+91 90000 00002' })
    );
    await expectSubmissionError('spoofed XFF prefix still blocked', 'RATE_LIMITED', () =>
      service.submit(
        {
          authenticatedUid: null,
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '8.8.8.8, ::ffff:cb00:7163' } },
        },
        makeValidPayload('qr_spoof_3', { email: 'c@three.test', phone: '+91 90000 00003' })
      )
    );

    // Malformed rightmost XFF routes to fail-closed fallback bucket (limit = 1), NOT attacker's left IP
    await service.submit(
      {
        authenticatedUid: null,
        hasAppCheck: true,
        rawRequest: { headers: { 'x-forwarded-for': '1.2.3.4, malformed' }, ip: '1.2.3.4' },
      },
      makeValidPayload('qr_fallback_1')
    );
    await expectSubmissionError('second malformed XFF hits fail-closed fallback limit', 'RATE_LIMITED', () =>
      service.submit(
        {
          authenticatedUid: null,
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '5.6.7.8, malformed' }, ip: '5.6.7.8' },
        },
        makeValidPayload('qr_fallback_2')
      )
    );
  });

  await run('Authenticated customers use UID limits with isolated quotas and partial multi-target rejection performs 0 writes', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const config = makeTestConfig({
      authenticatedMaxPerWindow: 3,
      authenticatedNetworkMaxPerWindow: 4,
    });
    const service = new QuotationSubmissionService({
      store,
      config,
      now: () => new Date('2026-07-01T12:00:00.000Z'),
    });

    // Customer A submits 3 times from shared IP -> allowed; 4th blocked by UID limit
    for (let i = 1; i <= 3; i += 1) {
      const res = await service.submit(
        {
          authenticatedUid: 'uid_cust_alpha',
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '198.51.100.200' } },
        },
        makeValidPayload(`qr_alpha_${i}`, { userId: 'uid_cust_alpha' })
      );
      assert.equal(res.userId, 'uid_cust_alpha');
    }
    await expectSubmissionError('alpha 4th submission hits UID limit', 'RATE_LIMITED', () =>
      service.submit(
        {
          authenticatedUid: 'uid_cust_alpha',
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '198.51.100.200' } },
        },
        makeValidPayload('qr_alpha_4', { userId: 'uid_cust_alpha' })
      )
    );

    // Customer B on same IP gets 1 submission (reaching shared IP cap 4)
    await service.submit(
      {
        authenticatedUid: 'uid_cust_beta',
        hasAppCheck: true,
        rawRequest: { headers: { 'x-forwarded-for': '198.51.100.200' } },
      },
      makeValidPayload('qr_beta_1', { userId: 'uid_cust_beta' })
    );

    // Customer B 2nd attempt passes UID (1 < 3) but fails shared IP (4 >= 4):
    // MUST perform 0 writes so Customer B's UID counter stays at 1!
    const writesBeforePartialReject = store.writeCount;
    await expectSubmissionError('beta 2nd hits shared authenticated IP Sybil cap', 'RATE_LIMITED', () =>
      service.submit(
        {
          authenticatedUid: 'uid_cust_beta',
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '198.51.100.200' } },
        },
        makeValidPayload('qr_beta_2', { userId: 'uid_cust_beta' })
      )
    );
    assert.equal(store.writeCount, writesBeforePartialReject, 'Partial multi-target reject must perform 0 writes');
    const [betaUidTarget] = deriveRateLimitTargets('uid_cust_beta', '198.51.100.200', config);
    assert.equal(store.rateLimits.get(betaUidTarget.docId)?.count, 1);

    // Customer C on a DIFFERENT IP is completely unaffected
    const resC = await service.submit(
      {
        authenticatedUid: 'uid_cust_gamma',
        hasAppCheck: true,
        rawRequest: { headers: { 'x-forwarded-for': '203.0.113.201' } },
      },
      makeValidPayload('qr_gamma_1', { userId: 'uid_cust_gamma' })
    );
    assert.equal(resC.quotationRequestId, 'qr_gamma_1');
  });

  await run('Transaction integrity: concurrency, duplicate-ID burst, contention retries, and cross-instance NTP clock skew', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    let nowMs = Date.parse('2026-07-01T13:00:00.000Z');
    const config = makeTestConfig({ anonymousMaxPerWindow: 3 });
    const service = new QuotationSubmissionService({
      store,
      config,
      now: () => new Date(nowMs),
    });

    // 1. 10 concurrent unique submissions -> exact 3 succeed, 7 rate-limited
    const uniqueAttempts = Array.from({ length: 10 }, (_, idx) =>
      service.submit(
        {
          authenticatedUid: null,
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '203.0.113.77' } },
        },
        makeValidPayload(`qr_race_${idx}`)
      )
    );
    const settledUnique = await Promise.allSettled(uniqueAttempts);
    assert.equal(settledUnique.filter((r) => r.status === 'fulfilled').length, 3);
    assert.equal(settledUnique.filter((r) => r.status === 'rejected').length, 7);

    // 2. Cross-instance NTP clock skew: Instance 2 clock is 500ms behind windowStartedAtMs -> MUST still block!
    const skewedInstance2 = new QuotationSubmissionService({
      store,
      config,
      localBlockCache: new LocalRateLimitBlockCache(50),
      now: () => new Date(nowMs - 500),
    });
    await expectSubmissionError('clock-skewed instance 2 must still block', 'RATE_LIMITED', () =>
      skewedInstance2.submit(
        {
          authenticatedUid: null,
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '203.0.113.77' } },
        },
        makeValidPayload('qr_skew_bypass_attempt')
      )
    );

    // 3. Corrupted far-future windowEndsAtMs resets safely rather than permanently locking out caller
    const corruptedEval = evaluateRateLimitWindowState({
      existingCount: 99,
      existingStartMs: nowMs,
      existingEndMs: nowMs + 365 * 24 * 60 * 60 * 1000,
      maxRequests: 3,
      windowMs: config.windowMs,
      nowMs,
    });
    assert.equal(corruptedEval.allowed, true);
    if (corruptedEval.allowed) {
      assert.equal(corruptedEval.nextCount, 1);
    }

    // 4. Simulated Firestore contention retries do NOT double-increment quota
    store.simulateContentionRetries = 3;
    await service.submit(
      {
        authenticatedUid: null,
        hasAppCheck: true,
        rawRequest: { headers: { 'x-forwarded-for': '203.0.113.81' } },
      },
      makeValidPayload('qr_retry_idempotent_1')
    );
    const [retryTarget] = deriveRateLimitTargets(null, '203.0.113.81', config);
    assert.equal(
      store.rateLimits.get(retryTarget.docId)?.count,
      1,
      'Contention retries must never double-increment quota'
    );

    // 5. 5 concurrent duplicate-ID submissions -> exact 1 created, 4 ALREADY_EXISTS, quota count === 1
    const dupBurst = Array.from({ length: 5 }, () =>
      service.submit(
        {
          authenticatedUid: null,
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '203.0.113.82' } },
        },
        makeValidPayload('qr_dup_race_same_id')
      )
    );
    const settledDup = await Promise.allSettled(dupBurst);
    assert.equal(settledDup.filter((r) => r.status === 'fulfilled').length, 1);
    const dupRejects = settledDup.filter((r) => r.status === 'rejected');
    assert.equal(dupRejects.length, 4);
    for (const r of dupRejects) {
      assert.ok(r.status === 'rejected');
      assert.ok(r.reason instanceof QuotationSubmissionError);
      assert.equal(r.reason.code, 'ALREADY_EXISTS');
    }
    const [dupTarget] = deriveRateLimitTargets(null, '203.0.113.82', config);
    assert.equal(store.rateLimits.get(dupTarget.docId)?.count, 1);
  });

  await run('Duplicate quotation ID returns ALREADY_EXISTS without overwriting or consuming rate-limit quota', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const service = new QuotationSubmissionService({
      store,
      config: makeTestConfig({ anonymousMaxPerWindow: 2 }),
      now: () => new Date('2026-07-01T14:00:00.000Z'),
    });

    const ctx = {
      authenticatedUid: null,
      hasAppCheck: true,
      rawRequest: { headers: { 'x-forwarded-for': '203.0.113.12' } },
    };

    await service.submit(ctx, makeValidPayload('qr_dup_target', { customerName: 'Original Buyer' }));

    await expectSubmissionError('duplicate ID rejected', 'ALREADY_EXISTS', () =>
      service.submit(ctx, makeValidPayload('qr_dup_target', { customerName: 'Overwrite Attempt' }))
    );

    assert.equal(store.quotations.get('qr_dup_target')?.customerName, 'Original Buyer');
    const [rateDoc] = Array.from(store.rateLimits.values());
    assert.equal(rateDoc.count, 1, 'Duplicate ID must not consume rate-limit quota');

    const second = await service.submit(ctx, makeValidPayload('qr_unique_second'));
    assert.equal(second.quotationRequestId, 'qr_unique_second');
  });

  await run('Oversized payloads and validation failures are rejected with 0 store reads and 0 store writes', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const service = new QuotationSubmissionService({
      store,
      config: makeTestConfig({ maxPayloadBytes: 16 * 1024 }),
      now: () => new Date('2026-07-01T15:00:00.000Z'),
    });

    const ctx = {
      authenticatedUid: null,
      hasAppCheck: true,
      rawRequest: { headers: { 'x-forwarded-for': '203.0.113.33' } },
    };

    await expectSubmissionError('oversized payload rejected', 'INVALID_ARGUMENT', () =>
      service.submit(
        ctx,
        makeValidPayload('qr_huge_1', { additionalRequirements: 'A'.repeat(20_000) })
      )
    );

    await expectSubmissionError('oversized content-length rejected', 'INVALID_ARGUMENT', () =>
      service.submit(
        {
          ...ctx,
          rawRequest: {
            headers: { 'x-forwarded-for': '203.0.113.33', 'content-length': '500000' },
          },
        },
        makeValidPayload('qr_huge_header')
      )
    );

    await expectSubmissionError('invalid email rejected', 'INVALID_ARGUMENT', () =>
      service.submit(ctx, makeValidPayload('qr_bad_email', { email: 'not-an-email' }))
    );

    await expectSubmissionError('anonymous UID spoofing rejected', 'PERMISSION_DENIED', () =>
      service.submit(ctx, makeValidPayload('qr_spoof_uid', { userId: 'uid_victim_999' }))
    );

    assert.equal(store.readCount, 0, 'Pre-transaction rejections must execute 0 Firestore reads');
    assert.equal(store.writeCount, 0, 'Pre-transaction rejections must execute 0 Firestore writes');
    assert.equal(store.rateLimits.size, 0);
  });

  await run('Transient store outage returns INTERNAL without poisoning local block cache', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const service = new QuotationSubmissionService({
      store,
      config: makeTestConfig(),
      now: () => new Date('2026-07-01T16:00:00.000Z'),
    });

    const ctx = {
      authenticatedUid: null,
      hasAppCheck: true,
      rawRequest: { headers: { 'x-forwarded-for': '203.0.113.44' } },
    };

    store.failNextTransaction = true;
    await expectSubmissionError('transient store error', 'INTERNAL', () =>
      service.submit(ctx, makeValidPayload('qr_retry_after_outage'))
    );

    const res = await service.submit(ctx, makeValidPayload('qr_retry_after_outage'));
    assert.equal(res.quotationRequestId, 'qr_retry_after_outage');
  });

  await run('Privacy: zero raw IP addresses, secrets, or customer PII appear in rate-limit docs, keys, or operational logs', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const logs: QuotationOperationalLogEvent[] = [];
    const rawIp = '203.0.113.249';
    const rawUid = 'uid_private_customer_987';
    const service = new QuotationSubmissionService({
      store,
      config: makeTestConfig({ anonymousMaxPerWindow: 1 }),
      now: () => new Date('2026-07-01T17:00:00.000Z'),
      logger: (e) => logs.push(e),
    });

    const ctx = {
      authenticatedUid: null,
      hasAppCheck: true,
      rawRequest: { headers: { 'x-forwarded-for': rawIp } },
    };
    await service.submit(ctx, makeValidPayload('qr_priv_1'));
    await expectSubmissionError('trigger rate limit log', 'RATE_LIMITED', () =>
      service.submit(ctx, makeValidPayload('qr_priv_2'))
    );

    const targets = deriveRateLimitTargets(rawUid, rawIp, makeTestConfig());
    const serializedState = JSON.stringify({
      keys: Array.from(store.rateLimits.keys()),
      docs: Array.from(store.rateLimits.values()),
      logs,
      targets,
    });

    assert.equal(serializedState.includes(rawIp), false, 'Raw IP must never be stored or logged');
    assert.equal(serializedState.includes(rawUid), false, 'Raw UID must be hashed in rate-limit keys');
    assert.equal(serializedState.includes(TEST_HIGH_ENTROPY_SALT), false, 'Salt must never be logged');
    assert.equal(serializedState.includes('sensitive.buyer@example.com'), false);
    assert.equal(serializedState.includes('98400 12345'), false);
    assert.equal(serializedState.includes('call gatekeeper'), false);
  });

  await run('Fail-closed operational configuration: malformed or out-of-range settings cannot silently disable rate limiting', () => {
    const baseProdEnv = {
      K_SERVICE: 'submitquotationrequest',
      QUOTATION_RATE_LIMIT_SALT: TEST_HIGH_ENTROPY_SALT,
    };

    expectConfigError('zero anon max', () =>
      loadQuotationRateLimitConfig({ ...baseProdEnv, QUOTATION_RATE_LIMIT_ANON_MAX: '0' })
    );
    expectConfigError('negative auth max', () =>
      loadQuotationRateLimitConfig({ ...baseProdEnv, QUOTATION_RATE_LIMIT_AUTH_MAX: '-5' })
    );
    expectConfigError('non-numeric disabled string', () =>
      loadQuotationRateLimitConfig({ ...baseProdEnv, QUOTATION_RATE_LIMIT_ANON_MAX: 'disabled' })
    );
    expectConfigError('excessive anon max', () =>
      loadQuotationRateLimitConfig({ ...baseProdEnv, QUOTATION_RATE_LIMIT_ANON_MAX: '999999' })
    );
    expectConfigError('zero windowMs', () =>
      loadQuotationRateLimitConfig({ ...baseProdEnv, QUOTATION_RATE_LIMIT_WINDOW_MS: '0' })
    );
    expectConfigError('zero trustedProxyHops', () =>
      loadQuotationRateLimitConfig({ ...baseProdEnv, QUOTATION_TRUSTED_PROXY_HOPS: '0' })
    );
    expectConfigError('excessive trustedProxyHops', () =>
      loadQuotationRateLimitConfig({ ...baseProdEnv, QUOTATION_TRUSTED_PROXY_HOPS: '20' })
    );

    // Direct service construction with invalid config fails closed immediately
    const store = new InMemoryTransactionalQuotationStore();
    expectConfigError('service rejects zero anonymousMaxPerWindow', () => {
      new QuotationSubmissionService({
        store,
        config: makeTestConfig({ anonymousMaxPerWindow: 0 }),
      });
    });
    expectConfigError('service rejects Infinity windowMs', () => {
      new QuotationSubmissionService({
        store,
        config: makeTestConfig({ windowMs: Number.POSITIVE_INFINITY }),
      });
    });

    // Valid overrides within bounds succeed
    const valid = loadQuotationRateLimitConfig({
      ...baseProdEnv,
      QUOTATION_RATE_LIMIT_WINDOW_MS: '60000',
      QUOTATION_RATE_LIMIT_ANON_MAX: '4',
      QUOTATION_TRUSTED_PROXY_HOPS: '2',
    });
    assert.equal(valid.windowMs, 60_000);
    assert.equal(valid.anonymousMaxPerWindow, 4);
    assert.equal(valid.trustedProxyHops, 2);
  });

  await run('Diagnostic logging: strict allowlist emits only errorName, recognized errorCode, and errorLabel with zero raw identifiers', async () => {
    const leakyMessage =
      'Caller 8xgIbnRgUGTZMW4rYJ1i88joKOr1 at 203.0.113.45 phone +91 98400 12345 / (044) 2461-7890 email buyer@example.com doc quotationRequests/qr_20261228_abc123';

    const numericErr = Object.assign(new Error(leakyMessage), {
      name: 'FirestoreError',
      code: 7,
    });
    const numericDiag = extractSafeStoreErrorDiagnostics(numericErr);
    assert.deepEqual(numericDiag, {
      errorName: 'FirestoreError',
      errorCode: 7,
      errorLabel: 'PERMISSION_DENIED',
    });

    const symbolicErr = Object.assign(new Error(leakyMessage), {
      name: 'FirebaseError',
      code: 'failed-precondition',
    });
    const symbolicDiag = extractSafeStoreErrorDiagnostics(symbolicErr);
    assert.deepEqual(symbolicDiag, {
      errorName: 'FirebaseError',
      errorCode: 'FAILED_PRECONDITION',
      errorLabel: 'FAILED_PRECONDITION',
    });

    for (const unknownCode of [-1, 17, 1.5, 999, 'CUSTOM_SECRET_CODE', 'qr_20261228_abc123', null]) {
      const d = extractSafeStoreErrorDiagnostics(
        Object.assign(new Error(leakyMessage), {
          name: 'CustomSecretError_8xgIbnRgUGTZMW4rYJ1i88joKOr1',
          code: unknownCode,
        })
      );
      assert.deepEqual(d, {
        errorName: 'Error',
        errorLabel: 'UNKNOWN',
      });
    }

    assert.deepEqual(extractSafeStoreErrorDiagnostics(leakyMessage), {
      errorName: 'NonError',
      errorLabel: 'UNKNOWN',
    });
    assert.deepEqual(extractSafeStoreErrorDiagnostics({ secret: leakyMessage, code: 14 }), {
      errorName: 'NonError',
      errorCode: 14,
      errorLabel: 'UNAVAILABLE',
    });

    const logs: QuotationOperationalLogEvent[] = [];
    const failingStore: QuotationSubmissionStorePort = {
      async commitQuotationWithRateLimit() {
        throw Object.assign(new Error(leakyMessage), {
          name: 'GrpcError',
          code: 14,
        });
      },
    };
    const service = new QuotationSubmissionService({
      store: failingStore,
      config: makeTestConfig(),
      now: () => new Date('2026-12-28T03:00:00.000Z'),
      logger: (e) => logs.push(e),
    });

    const err = await expectSubmissionError('store error returns generic INTERNAL', 'INTERNAL', () =>
      service.submit(
        {
          authenticatedUid: '8xgIbnRgUGTZMW4rYJ1i88joKOr1',
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '203.0.113.45' } },
        },
        makeValidPayload('qr_20261228_abc123', { userId: '8xgIbnRgUGTZMW4rYJ1i88joKOr1' })
      )
    );
    assert.equal(
      err.message,
      'Unable to persist the quotation request right now. Please try again shortly.'
    );
    assert.equal(logs.length, 1);
    assert.deepEqual(logs[0], {
      event: 'quotation_submission_store_error',
      source: 'firestore_transaction',
      isAuthenticated: true,
      hasAppCheck: true,
      errorName: 'GrpcError',
      errorCode: 14,
      errorLabel: 'UNAVAILABLE',
      timestampIso: '2026-12-28T03:00:00.000Z',
    });

    const serialized = JSON.stringify(logs[0]);
    for (const forbidden of [
      '8xgIbnRgUGTZMW4rYJ1i88joKOr1',
      '203.0.113.45',
      '98400',
      '2461-7890',
      'buyer@example.com',
      'sensitive.buyer@example.com',
      'quotationRequests/qr_20261228_abc123',
      'qr_20261228_abc123',
      'errorMessage',
    ]) {
      assert.equal(serialized.includes(forbidden), false, `Log must not contain ${forbidden}`);
    }
  });

  console.log(`\nALL ${passed} SEC-02 QUOTATION ABUSE PROTECTION UNIT & REGRESSION TESTS PASSED!`);
}

runTests().catch((err) => {
  console.error('\nSEC-02 QUOTATION ABUSE PROTECTION UNIT TEST SUITE FAILED:', err);
  process.exit(1);
});
