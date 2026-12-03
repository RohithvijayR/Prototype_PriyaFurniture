/**
 * SEC-02 Comprehensive Unit Test Suite: Public Quotation Submission Abuse Protection
 *
 * Tests:
 *  - Anonymous rate limiting (boundary, rejection, local block cache 0-read/0-write short-circuit)
 *  - Window expiry & fixed document ID reuse (no unbounded tracking doc growth)
 *  - Server-side identity extraction & X-Forwarded-For spoofing resistance
 *  - Client payload field isolation (changing email/phone/id cannot bypass IP limit)
 *  - Fail-closed fallback bucket when IP is unavailable
 *  - Authenticated customer UID limits & multi-account IP Sybil backstop
 *  - Transactional concurrency (no race-condition bypass under parallel burst)
 *  - Duplicate ID protection without wasting rate-limit quota
 *  - Payload byte-size guard & schema validation without touching store
 *  - Transient store failure handling (does not falsely block caller)
 *  - Privacy guarantees (zero raw IPs or customer PII in store docs, logs, or errors)
 *  - Config clamping safety
 *
 * Run with: ./functions/node_modules/.bin/tsx functions/tests/quotationAbuseProtection.test.ts
 */
import assert from 'node:assert/strict';
import {
  LocalRateLimitBlockCache,
  QuotationSubmissionError,
  QuotationSubmissionService,
  deriveRateLimitTargets,
  extractTrustedClientIp,
  loadQuotationRateLimitConfig,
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
 * transaction lock semantics, read/write counters, and injectable outages.
 */
class InMemoryTransactionalQuotationStore implements QuotationSubmissionStorePort {
  readonly quotations = new Map<string, ValidatedQuotationRequestDraft>();
  readonly rateLimits = new Map<string, StoredRateLimitDoc>();
  readCount = 0;
  writeCount = 0;
  failNextTransaction = false;

  private txChain: Promise<unknown> = Promise.resolve();

  async commitQuotationWithRateLimit(params: {
    validated: ValidatedQuotationRequestDraft;
    targets: readonly RateLimitTarget[];
    windowMs: number;
    recordTtlMs: number;
    now: Date;
  }): Promise<AtomicQuotationCommitOutcome> {
    // Serialize transactions sequentially just like Firestore pessimistic/optimistic tx retries
    const run = async (): Promise<AtomicQuotationCommitOutcome> => {
      if (this.failNextTransaction) {
        this.failNextTransaction = false;
        throw new Error('Simulated Firestore transaction unavailable');
      }

      const nowMs = params.now.getTime();
      const pendingUpdates: Array<{ docId: string; record: StoredRateLimitDoc }> = [];

      for (const target of params.targets) {
        this.readCount += 1;
        const existing = this.rateLimits.get(target.docId);
        const withinActiveWindow =
          existing !== undefined &&
          existing.windowEndsAtMs > nowMs &&
          existing.windowStartedAtMs <= nowMs;

        if (withinActiveWindow && existing.count >= target.maxRequests) {
          // Zero writes when already rate-limited!
          return {
            status: 'rate_limited',
            bucketKind: target.kind,
            docId: target.docId,
            resetAtMs: existing.windowEndsAtMs,
          };
        }

        const nextCount = withinActiveWindow ? existing.count + 1 : 1;
        const windowStartedAtMs = withinActiveWindow ? existing.windowStartedAtMs : nowMs;
        const windowEndsAtMs = withinActiveWindow ? existing.windowEndsAtMs : nowMs + params.windowMs;

        pendingUpdates.push({
          docId: target.docId,
          record: {
            bucketKind: target.kind,
            count: nextCount,
            windowStartedAtMs,
            windowEndsAtMs,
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

    const resultPromise = this.txChain.then(run, run);
    this.txChain = resultPromise.catch(() => {});
    return resultPromise;
  }
}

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
    salt: 'unit-test-deterministic-salt-v1',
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

async function runTests(): Promise<void> {
  let passed = 0;
  const run = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  };

  console.log('=== SEC-02 Public Quotation Abuse Protection Unit Tests ===');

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
    // Error message must stay generic and never expose raw IP or rate-limit internals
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

    // Advance past 60s expiry -> allowed again and reuses exact same doc ID (still size === 1)
    nowMs += 200;
    const afterExpiry = await service.submit(reqCtx, makeValidPayload('qr_win2_a'));
    assert.equal(afterExpiry.quotationRequestId, 'qr_win2_a');
    assert.equal(store.rateLimits.size, 1, 'Rate-limit doc must be reused rather than accumulating docs');
    const [storedDoc] = Array.from(store.rateLimits.values());
    assert.equal(storedDoc.count, 1);
    assert.ok(storedDoc.expiresAtMs > nowMs);
  });

  await run('Identity extraction resists X-Forwarded-For spoofing, ignores client payload fields, normalizes IPv6-mapped IPv4, and fails closed without IP', async () => {
    assert.equal(
      extractTrustedClientIp({ headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.88' } }),
      '203.0.113.88'
    );
    assert.equal(
      extractTrustedClientIp({ headers: { 'x-forwarded-for': '::ffff:203.0.113.88' } }),
      '203.0.113.88'
    );
    assert.equal(extractTrustedClientIp({ headers: {}, ip: '::ffff:198.51.100.7' }), '198.51.100.7');
    assert.equal(extractTrustedClientIp({ headers: { 'x-forwarded-for': 'not-an-ip' } }), null);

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
          rawRequest: { headers: { 'x-forwarded-for': '8.8.8.8, 203.0.113.99' } },
        },
        makeValidPayload('qr_spoof_3', { email: 'c@three.test', phone: '+91 90000 00003' })
      )
    );

    // Missing IP fails closed into anonymous_fallback (limit = 1)
    await service.submit(
      { authenticatedUid: null, hasAppCheck: true, rawRequest: { headers: {} } },
      makeValidPayload('qr_fallback_1')
    );
    await expectSubmissionError('missing IP hits fail-closed fallback limit', 'RATE_LIMITED', () =>
      service.submit(
        { authenticatedUid: null, hasAppCheck: true, rawRequest: { headers: {} } },
        makeValidPayload('qr_fallback_2')
      )
    );
  });

  await run('Authenticated customers use UID limits with isolated quotas and single-IP Sybil backstop', async () => {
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

    // Customer B on same IP gets 1 submission (reaching shared IP cap 4), then 2nd blocked by IP backstop
    await service.submit(
      {
        authenticatedUid: 'uid_cust_beta',
        hasAppCheck: true,
        rawRequest: { headers: { 'x-forwarded-for': '198.51.100.200' } },
      },
      makeValidPayload('qr_beta_1', { userId: 'uid_cust_beta' })
    );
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

  await run('Atomic transaction prevents race-condition bypass under 10 concurrent submissions', async () => {
    const store = new InMemoryTransactionalQuotationStore();
    const service = new QuotationSubmissionService({
      store,
      config: makeTestConfig({ anonymousMaxPerWindow: 3 }),
      now: () => new Date('2026-07-01T13:00:00.000Z'),
    });

    const attempts = Array.from({ length: 10 }, (_, idx) =>
      service.submit(
        {
          authenticatedUid: null,
          hasAppCheck: true,
          rawRequest: { headers: { 'x-forwarded-for': '203.0.113.77' } },
        },
        makeValidPayload(`qr_race_${idx}`)
      )
    );

    const settled = await Promise.allSettled(attempts);
    const fulfilled = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r) => r.status === 'rejected');

    assert.equal(fulfilled.length, 3, `Expected exact 3 fulfilled, got ${fulfilled.length}`);
    assert.equal(rejected.length, 7, `Expected exact 7 rejected, got ${rejected.length}`);
    assert.equal(store.quotations.size, 3);
    for (const r of rejected) {
      assert.ok(r.status === 'rejected');
      assert.ok(r.reason instanceof QuotationSubmissionError);
      assert.equal(r.reason.code, 'RATE_LIMITED');
    }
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

    // Resubmitting same ID fails with ALREADY_EXISTS and leaves count at 1
    await expectSubmissionError('duplicate ID rejected', 'ALREADY_EXISTS', () =>
      service.submit(ctx, makeValidPayload('qr_dup_target', { customerName: 'Overwrite Attempt' }))
    );

    assert.equal(store.quotations.get('qr_dup_target')?.customerName, 'Original Buyer');
    const [rateDoc] = Array.from(store.rateLimits.values());
    assert.equal(rateDoc.count, 1, 'Duplicate ID must not consume rate-limit quota');

    // Caller can still submit their 2nd legitimate unique quote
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

    // Oversized JSON body
    await expectSubmissionError('oversized payload rejected', 'INVALID_ARGUMENT', () =>
      service.submit(
        ctx,
        makeValidPayload('qr_huge_1', { additionalRequirements: 'A'.repeat(20_000) })
      )
    );

    // Oversized declared Content-Length header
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

    // Invalid schema (bad email)
    await expectSubmissionError('invalid email rejected', 'INVALID_ARGUMENT', () =>
      service.submit(ctx, makeValidPayload('qr_bad_email', { email: 'not-an-email' }))
    );

    // UID spoofing (anonymous caller passing non-null userId)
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

    // Subsequent retry succeeds cleanly
    const res = await service.submit(ctx, makeValidPayload('qr_retry_after_outage'));
    assert.equal(res.quotationRequestId, 'qr_retry_after_outage');
  });

  await run('Privacy: zero raw IP addresses or customer PII appear in rate-limit docs, keys, or operational logs', async () => {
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
    assert.equal(serializedState.includes('sensitive.buyer@example.com'), false);
    assert.equal(serializedState.includes('98400 12345'), false);
    assert.equal(serializedState.includes('call gatekeeper'), false);
  });

  await run('loadQuotationRateLimitConfig clamps invalid or extreme environment values safely', () => {
    const clampedLow = loadQuotationRateLimitConfig({
      QUOTATION_RATE_LIMIT_WINDOW_MS: '1',
      QUOTATION_RATE_LIMIT_ANON_MAX: '0',
      QUOTATION_RATE_LIMIT_AUTH_MAX: '-10',
      QUOTATION_MAX_PAYLOAD_BYTES: '50',
    });
    assert.equal(clampedLow.windowMs, 10_000);
    assert.equal(clampedLow.anonymousMaxPerWindow, 1);
    assert.equal(clampedLow.authenticatedMaxPerWindow, 1);
    assert.equal(clampedLow.maxPayloadBytes, 4 * 1024);

    const clampedHigh = loadQuotationRateLimitConfig({
      QUOTATION_RATE_LIMIT_WINDOW_MS: '999999999',
      QUOTATION_RATE_LIMIT_ANON_MAX: '999999',
      QUOTATION_MAX_PAYLOAD_BYTES: '999999999',
    });
    assert.equal(clampedHigh.windowMs, 24 * 60 * 60 * 1000);
    assert.equal(clampedHigh.anonymousMaxPerWindow, 100);
    assert.equal(clampedHigh.maxPayloadBytes, 128 * 1024);
  });

  console.log(`\nALL ${passed} SEC-02 QUOTATION ABUSE PROTECTION UNIT TESTS PASSED!`);
}

runTests().catch((err) => {
  console.error('\nSEC-02 QUOTATION ABUSE PROTECTION UNIT TEST SUITE FAILED:', err);
  process.exit(1);
});
