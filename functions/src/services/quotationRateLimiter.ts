import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import {
  FieldValue,
  Timestamp,
  type Firestore,
} from 'firebase-admin/firestore';
import {
  QuotationValidationError,
  validateQuotationRequestSubmission,
  type ValidatedQuotationRequestDraft,
} from './quotationValidation';

export const QUOTATION_REQUESTS_COLLECTION = 'quotationRequests';
export const QUOTATION_RATE_LIMITS_COLLECTION = 'quotationRateLimits';

export const DEFAULT_QUOTATION_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_QUOTATION_ANON_MAX_PER_WINDOW = 3;
export const DEFAULT_QUOTATION_AUTH_MAX_PER_WINDOW = 5;
export const DEFAULT_QUOTATION_AUTH_IP_MAX_PER_WINDOW = 10;
export const DEFAULT_QUOTATION_FALLBACK_MAX_PER_WINDOW = 2;
export const DEFAULT_QUOTATION_RECORD_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_QUOTATION_MAX_PAYLOAD_BYTES = 32 * 1024; // 32 KiB
export const DEFAULT_MAX_LOCAL_TRACKED_KEYS = 1000;
const HTTP_ENVELOPE_MARGIN_BYTES = 8 * 1024; // Room for callable `{ "data": ... }` wrapper

export type RateLimitBucketKind =
  | 'authenticated_uid'
  | 'authenticated_ip'
  | 'anonymous_ip'
  | 'anonymous_fallback';

export interface QuotationRateLimitConfig {
  windowMs: number;
  anonymousMaxPerWindow: number;
  authenticatedMaxPerWindow: number;
  authenticatedNetworkMaxPerWindow: number;
  fallbackMaxPerWindow: number;
  recordTtlMs: number;
  maxPayloadBytes: number;
  maxLocalTrackedKeys: number;
  salt: string;
}

export interface RateLimitTarget {
  docId: string;
  kind: RateLimitBucketKind;
  maxRequests: number;
}

export interface RawHttpRequestLike {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string | undefined };
}

export interface QuotationSubmissionContext {
  authenticatedUid: string | null;
  hasAppCheck: boolean;
  rawRequest?: RawHttpRequestLike;
}

export interface QuotationOperationalLogEvent {
  event:
    | 'quotation_submission_rate_limited'
    | 'quotation_submission_payload_rejected'
    | 'quotation_submission_duplicate'
    | 'quotation_submission_store_error';
  source: 'local_block_cache' | 'firestore_transaction' | 'payload_guard' | 'validation';
  isAuthenticated: boolean;
  hasAppCheck: boolean;
  bucketKind?: RateLimitBucketKind;
  bucketKeyPrefix?: string;
  reasonCode?: string;
  timestampIso: string;
}

export type QuotationOperationalLogger = (event: QuotationOperationalLogEvent) => void;

export type QuotationSubmissionErrorCode =
  | 'RATE_LIMITED'
  | 'ALREADY_EXISTS'
  | 'INVALID_ARGUMENT'
  | 'PERMISSION_DENIED'
  | 'INTERNAL';

export class QuotationSubmissionError extends Error {
  readonly code: QuotationSubmissionErrorCode;
  readonly reasonCode?: string;

  constructor(code: QuotationSubmissionErrorCode, message: string, reasonCode?: string) {
    super(message);
    this.name = 'QuotationSubmissionError';
    this.code = code;
    this.reasonCode = reasonCode;
  }
}

export interface QuotationSubmissionResult {
  quotationRequestId: string;
  referenceNumber: string;
  userId: string | null;
}

export type AtomicQuotationCommitOutcome =
  | {
      status: 'created';
      result: QuotationSubmissionResult;
    }
  | {
      status: 'rate_limited';
      bucketKind: RateLimitBucketKind;
      docId: string;
      resetAtMs: number;
    }
  | {
      status: 'already_exists';
    };

export interface QuotationSubmissionStorePort {
  commitQuotationWithRateLimit(params: {
    validated: ValidatedQuotationRequestDraft;
    targets: readonly RateLimitTarget[];
    windowMs: number;
    recordTtlMs: number;
    now: Date;
  }): Promise<AtomicQuotationCommitOutcome>;
}

function parseBoundedInt(
  rawValue: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (typeof rawValue !== 'string' || rawValue.trim().length === 0) {
    return fallback;
  }
  const parsed = Number.parseInt(rawValue.trim(), 10);
  if (!Number.isSafeInteger(parsed)) {
    return fallback;
  }
  return Math.min(Math.max(parsed, min), max);
}

/**
 * Loads configurable quotation rate-limit and payload-size safeguards from environment variables.
 * All bounds are clamped to safe operating ranges so misconfiguration cannot disable limits.
 */
export function loadQuotationRateLimitConfig(
  env: Record<string, string | undefined> = process.env
): QuotationRateLimitConfig {
  const configuredSalt = env.QUOTATION_RATE_LIMIT_SALT?.trim();
  const projectHint =
    env.GCLOUD_PROJECT?.trim() ||
    env.GOOGLE_CLOUD_PROJECT?.trim() ||
    'priya-furniture-default';

  return {
    windowMs: parseBoundedInt(
      env.QUOTATION_RATE_LIMIT_WINDOW_MS,
      DEFAULT_QUOTATION_RATE_LIMIT_WINDOW_MS,
      10_000,
      24 * 60 * 60 * 1000
    ),
    anonymousMaxPerWindow: parseBoundedInt(
      env.QUOTATION_RATE_LIMIT_ANON_MAX,
      DEFAULT_QUOTATION_ANON_MAX_PER_WINDOW,
      1,
      100
    ),
    authenticatedMaxPerWindow: parseBoundedInt(
      env.QUOTATION_RATE_LIMIT_AUTH_MAX,
      DEFAULT_QUOTATION_AUTH_MAX_PER_WINDOW,
      1,
      100
    ),
    authenticatedNetworkMaxPerWindow: parseBoundedInt(
      env.QUOTATION_RATE_LIMIT_AUTH_IP_MAX,
      DEFAULT_QUOTATION_AUTH_IP_MAX_PER_WINDOW,
      1,
      200
    ),
    fallbackMaxPerWindow: parseBoundedInt(
      env.QUOTATION_RATE_LIMIT_FALLBACK_MAX,
      DEFAULT_QUOTATION_FALLBACK_MAX_PER_WINDOW,
      1,
      50
    ),
    recordTtlMs: DEFAULT_QUOTATION_RECORD_TTL_MS,
    maxPayloadBytes: parseBoundedInt(
      env.QUOTATION_MAX_PAYLOAD_BYTES,
      DEFAULT_QUOTATION_MAX_PAYLOAD_BYTES,
      4 * 1024,
      128 * 1024
    ),
    maxLocalTrackedKeys: DEFAULT_MAX_LOCAL_TRACKED_KEYS,
    salt: configuredSalt && configuredSalt.length >= 8
      ? configuredSalt
      : `priya-furniture-quotation-rl-v1:${projectHint}`,
  };
}

function normalizeIpAddress(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  let candidate = raw.trim();
  if (!candidate) {
    return null;
  }
  // Strip IPv6 brackets and optional port (e.g., "[2001:db8::1]:1234" or "1.2.3.4:5678")
  if (candidate.startsWith('[')) {
    const closeBracket = candidate.indexOf(']');
    if (closeBracket > 1) {
      candidate = candidate.slice(1, closeBracket);
    }
  } else if (candidate.includes('.') && candidate.includes(':') && !candidate.startsWith('::ffff:')) {
    const lastColon = candidate.lastIndexOf(':');
    candidate = candidate.slice(0, lastColon);
  }
  if (candidate.toLowerCase().startsWith('::ffff:')) {
    candidate = candidate.slice(7);
  }
  candidate = candidate.toLowerCase();
  return isIP(candidate) !== 0 ? candidate : null;
}

/**
 * Extracts a server-observed client IP address from Cloud Functions v2 / Cloud Run requests.
 *
 * Behind Google Front End (GFE), client-supplied `X-Forwarded-For` values appear at the start
 * of the header while the GFE-observed peer IP is appended at the rightmost position. Reading
 * the rightmost valid IP prevents trivial header-prepending bypasses.
 */
export function extractTrustedClientIp(rawRequest?: RawHttpRequestLike): string | null {
  if (!rawRequest) {
    return null;
  }

  const headers = rawRequest.headers ?? {};
  const xffRaw = headers['x-forwarded-for'] ?? headers['X-Forwarded-For'];
  const xffCombined = Array.isArray(xffRaw) ? xffRaw.join(',') : xffRaw;

  if (typeof xffCombined === 'string' && xffCombined.trim().length > 0) {
    const parts = xffCombined.split(',');
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const normalized = normalizeIpAddress(parts[i]);
      if (normalized) {
        return normalized;
      }
    }
  }

  const expressIp = normalizeIpAddress(rawRequest.ip);
  if (expressIp) {
    return expressIp;
  }

  return normalizeIpAddress(rawRequest.socket?.remoteAddress);
}

function hashIdentityKey(salt: string, domain: string, rawIdentity: string): string {
  return createHmac('sha256', salt)
    .update(`${domain}:${rawIdentity}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Derives privacy-preserving rate-limit bucket targets exclusively from server-verified
 * Firebase Auth UID and/or hashed server-observed network address. Never reads client payload fields.
 */
export function deriveRateLimitTargets(
  authenticatedUid: string | null,
  clientIp: string | null,
  config: Pick<
    QuotationRateLimitConfig,
    | 'salt'
    | 'anonymousMaxPerWindow'
    | 'authenticatedMaxPerWindow'
    | 'authenticatedNetworkMaxPerWindow'
    | 'fallbackMaxPerWindow'
  >
): RateLimitTarget[] {
  const cleanUid =
    typeof authenticatedUid === 'string' && authenticatedUid.trim().length > 0
      ? authenticatedUid.trim()
      : null;

  if (cleanUid) {
    const targets: RateLimitTarget[] = [
      {
        docId: `uid_${hashIdentityKey(config.salt, 'uid', cleanUid)}`,
        kind: 'authenticated_uid',
        maxRequests: config.authenticatedMaxPerWindow,
      },
    ];
    if (clientIp) {
      targets.push({
        docId: `authip_${hashIdentityKey(config.salt, 'authip', clientIp)}`,
        kind: 'authenticated_ip',
        maxRequests: config.authenticatedNetworkMaxPerWindow,
      });
    }
    return targets;
  }

  if (clientIp) {
    return [
      {
        docId: `anonip_${hashIdentityKey(config.salt, 'anonip', clientIp)}`,
        kind: 'anonymous_ip',
        maxRequests: config.anonymousMaxPerWindow,
      },
    ];
  }

  // Fail closed when an anonymous request has no extractable IP address.
  return [
    {
      docId: 'anon_fallback_shared',
      kind: 'anonymous_fallback',
      maxRequests: config.fallbackMaxPerWindow,
    },
  ];
}

/**
 * Bounded instance-local block cache.
 *
 * IMPORTANT: This cache is strictly a warm-instance optimization to reject repeated retries from
 * already-rate-limited callers with 0 Firestore reads and 0 Firestore writes until their window
 * expires. It is NOT relied upon for global enforcement; global enforcement is handled atomically
 * via Firestore transactions.
 */
export class LocalRateLimitBlockCache {
  private readonly blockedUntilByDocId = new Map<string, number>();

  constructor(private readonly maxEntries: number = DEFAULT_MAX_LOCAL_TRACKED_KEYS) {}

  getBlockedUntil(docId: string, nowMs: number): number | null {
    const blockedUntil = this.blockedUntilByDocId.get(docId);
    if (blockedUntil === undefined) {
      return null;
    }
    if (nowMs >= blockedUntil) {
      this.blockedUntilByDocId.delete(docId);
      return null;
    }
    return blockedUntil;
  }

  markBlocked(docId: string, blockedUntilMs: number, nowMs: number): void {
    if (blockedUntilMs <= nowMs) {
      return;
    }
    if (!this.blockedUntilByDocId.has(docId) && this.blockedUntilByDocId.size >= this.maxEntries) {
      this.pruneExpired(nowMs);
      if (this.blockedUntilByDocId.size >= this.maxEntries) {
        const oldestKey = this.blockedUntilByDocId.keys().next().value;
        if (oldestKey !== undefined) {
          this.blockedUntilByDocId.delete(oldestKey);
        }
      }
    }
    this.blockedUntilByDocId.set(docId, blockedUntilMs);
  }

  size(): number {
    return this.blockedUntilByDocId.size;
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, expiresAt] of this.blockedUntilByDocId.entries()) {
      if (nowMs >= expiresAt) {
        this.blockedUntilByDocId.delete(key);
      }
    }
  }
}

/**
 * Pre-validation payload byte-size safeguard protecting against multi-megabyte request bodies.
 */
export function assertQuotationPayloadSize(
  rawData: unknown,
  maxPayloadBytes: number,
  rawRequest?: RawHttpRequestLike
): void {
  const rawContentLength =
    rawRequest?.headers?.['content-length'] ?? rawRequest?.headers?.['Content-Length'];
  const headerValue = Array.isArray(rawContentLength) ? rawContentLength[0] : rawContentLength;
  if (typeof headerValue === 'string' && headerValue.trim().length > 0) {
    const declaredBytes = Number.parseInt(headerValue.trim(), 10);
    if (
      Number.isSafeInteger(declaredBytes) &&
      declaredBytes > maxPayloadBytes + HTTP_ENVELOPE_MARGIN_BYTES
    ) {
      throw new QuotationSubmissionError(
        'INVALID_ARGUMENT',
        'Quotation request payload exceeds the maximum allowed size.',
        'PAYLOAD_TOO_LARGE'
      );
    }
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(rawData);
  } catch {
    throw new QuotationSubmissionError(
      'INVALID_ARGUMENT',
      'Quotation request payload must be valid JSON.',
      'INVALID_PAYLOAD'
    );
  }

  if (typeof serialized !== 'string') {
    throw new QuotationSubmissionError(
      'INVALID_ARGUMENT',
      'Quotation request payload must be a JSON object.',
      'INVALID_PAYLOAD'
    );
  }

  if (Buffer.byteLength(serialized, 'utf8') > maxPayloadBytes) {
    throw new QuotationSubmissionError(
      'INVALID_ARGUMENT',
      'Quotation request payload exceeds the maximum allowed size.',
      'PAYLOAD_TOO_LARGE'
    );
  }
}

/**
 * Firestore-backed transactional store combining atomic rate-limit enforcement with
 * atomic `/quotationRequests/{id}` creation (`tx.create`).
 *
 * Guarantees:
 * - No race-condition bypasses across concurrent requests or multiple Cloud Run instances.
 * - Zero Firestore writes on rate-limited rejections or duplicate ID collisions.
 * - Deterministic per-identity document IDs + `expiresAt` TTL timestamp prevent unbounded doc growth.
 * - Zero raw IP addresses or customer PII stored inside `/quotationRateLimits`.
 */
export function createFirestoreQuotationStorePort(
  db: Firestore
): QuotationSubmissionStorePort {
  return {
    async commitQuotationWithRateLimit({
      validated,
      targets,
      windowMs,
      recordTtlMs,
      now,
    }): Promise<AtomicQuotationCommitOutcome> {
      const nowMs = now.getTime();
      const quotationDocRef = db.collection(QUOTATION_REQUESTS_COLLECTION).doc(validated.id);
      const rateLimitRefs = targets.map((target) =>
        db.collection(QUOTATION_RATE_LIMITS_COLLECTION).doc(target.docId)
      );

      return db.runTransaction(async (tx) => {
        const rateLimitSnaps = await Promise.all(rateLimitRefs.map((ref) => tx.get(ref)));

        const pendingWrites: Array<{
          ref: FirebaseFirestore.DocumentReference;
          target: RateLimitTarget;
          count: number;
          windowStartedAtMs: number;
          windowEndsAtMs: number;
        }> = [];

        for (let i = 0; i < targets.length; i += 1) {
          const target = targets[i];
          const snap = rateLimitSnaps[i];
          const data = snap.exists ? snap.data() : undefined;

          const existingCount =
            typeof data?.count === 'number' && Number.isSafeInteger(data.count) && data.count >= 0
              ? data.count
              : 0;
          const existingStartMs =
            typeof data?.windowStartedAtMs === 'number' && Number.isFinite(data.windowStartedAtMs)
              ? data.windowStartedAtMs
              : 0;
          const existingEndMs =
            typeof data?.windowEndsAtMs === 'number' && Number.isFinite(data.windowEndsAtMs)
              ? data.windowEndsAtMs
              : 0;

          const withinActiveWindow = existingEndMs > nowMs && existingStartMs <= nowMs;
          if (withinActiveWindow && existingCount >= target.maxRequests) {
            // Zero Firestore writes when already rate-limited.
            return {
              status: 'rate_limited',
              bucketKind: target.kind,
              docId: target.docId,
              resetAtMs: existingEndMs,
            } as const;
          }

          const nextCount = withinActiveWindow ? existingCount + 1 : 1;
          const windowStartedAtMs = withinActiveWindow ? existingStartMs : nowMs;
          const windowEndsAtMs = withinActiveWindow ? existingEndMs : nowMs + windowMs;

          pendingWrites.push({
            ref: rateLimitRefs[i],
            target,
            count: nextCount,
            windowStartedAtMs,
            windowEndsAtMs,
          });
        }

        const existingQuotationSnap = await tx.get(quotationDocRef);
        if (existingQuotationSnap.exists) {
          // Duplicate submission protection without wasting quota or overwriting existing record.
          return { status: 'already_exists' } as const;
        }

        const expiresAt = Timestamp.fromMillis(nowMs + Math.max(windowMs, recordTtlMs));
        for (const write of pendingWrites) {
          tx.set(write.ref, {
            bucketKind: write.target.kind,
            count: write.count,
            windowStartedAtMs: write.windowStartedAtMs,
            windowEndsAtMs: write.windowEndsAtMs,
            updatedAt: FieldValue.serverTimestamp(),
            expiresAt,
          });
        }

        tx.create(quotationDocRef, {
          ...validated,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return {
          status: 'created',
          result: {
            quotationRequestId: validated.id,
            referenceNumber: validated.referenceNumber,
            userId: validated.userId,
          },
        } as const;
      });
    },
  };
}

export interface QuotationSubmissionServiceDeps {
  store: QuotationSubmissionStorePort;
  config?: QuotationRateLimitConfig;
  localBlockCache?: LocalRateLimitBlockCache;
  now?: () => Date;
  logger?: QuotationOperationalLogger;
}

const GENERIC_RATE_LIMIT_MESSAGE =
  'Too many quotation requests were submitted recently. Please wait a few minutes before trying again.';

export class QuotationSubmissionService {
  private readonly config: QuotationRateLimitConfig;
  private readonly localBlockCache: LocalRateLimitBlockCache;
  private readonly now: () => Date;
  private readonly logger?: QuotationOperationalLogger;

  constructor(private readonly deps: QuotationSubmissionServiceDeps) {
    this.config = deps.config ?? loadQuotationRateLimitConfig();
    this.localBlockCache =
      deps.localBlockCache ?? new LocalRateLimitBlockCache(this.config.maxLocalTrackedKeys);
    this.now = deps.now ?? (() => new Date());
    this.logger = deps.logger;
  }

  private emitOperationalLog(event: QuotationOperationalLogEvent): void {
    if (!this.logger) {
      return;
    }
    try {
      this.logger(event);
    } catch {
      // Never allow operational logging errors to mask security responses.
    }
  }

  async submit(
    context: QuotationSubmissionContext,
    rawData: unknown
  ): Promise<QuotationSubmissionResult> {
    const now = this.now();
    const nowMs = now.getTime();
    const isAuthenticated = Boolean(context.authenticatedUid);
    const clientIp = extractTrustedClientIp(context.rawRequest);
    const targets = deriveRateLimitTargets(context.authenticatedUid, clientIp, this.config);

    // 1. Instance-local fast-path rejection for keys already known to be blocked in this window.
    for (const target of targets) {
      const blockedUntil = this.localBlockCache.getBlockedUntil(target.docId, nowMs);
      if (blockedUntil !== null) {
        this.emitOperationalLog({
          event: 'quotation_submission_rate_limited',
          source: 'local_block_cache',
          isAuthenticated,
          hasAppCheck: context.hasAppCheck,
          bucketKind: target.kind,
          bucketKeyPrefix: target.docId.slice(0, 14),
          timestampIso: now.toISOString(),
        });
        throw new QuotationSubmissionError('RATE_LIMITED', GENERIC_RATE_LIMIT_MESSAGE);
      }
    }

    // 2. Payload byte-size guard (0 Firestore reads/writes on oversized requests).
    try {
      assertQuotationPayloadSize(rawData, this.config.maxPayloadBytes, context.rawRequest);
    } catch (error) {
      this.emitOperationalLog({
        event: 'quotation_submission_payload_rejected',
        source: 'payload_guard',
        isAuthenticated,
        hasAppCheck: context.hasAppCheck,
        reasonCode: error instanceof QuotationSubmissionError ? error.reasonCode : 'INVALID_PAYLOAD',
        timestampIso: now.toISOString(),
      });
      throw error;
    }

    // 3. Authoritative schema & ownership validation (0 Firestore reads/writes on invalid payloads).
    let validated: ValidatedQuotationRequestDraft;
    try {
      validated = validateQuotationRequestSubmission(rawData, context.authenticatedUid);
    } catch (error) {
      const reasonCode =
        error instanceof QuotationValidationError ? error.code : 'INVALID_ARGUMENT';
      this.emitOperationalLog({
        event: 'quotation_submission_payload_rejected',
        source: 'validation',
        isAuthenticated,
        hasAppCheck: context.hasAppCheck,
        reasonCode,
        timestampIso: now.toISOString(),
      });
      if (error instanceof QuotationValidationError) {
        throw new QuotationSubmissionError(
          error.code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : 'INVALID_ARGUMENT',
          error.message,
          error.code
        );
      }
      throw new QuotationSubmissionError('INVALID_ARGUMENT', 'Invalid quotation request payload.');
    }

    // 4. Atomic Firestore transaction: rate-limit check + duplicate-ID check + document creation.
    let outcome: AtomicQuotationCommitOutcome;
    try {
      outcome = await this.deps.store.commitQuotationWithRateLimit({
        validated,
        targets,
        windowMs: this.config.windowMs,
        recordTtlMs: this.config.recordTtlMs,
        now,
      });
    } catch {
      this.emitOperationalLog({
        event: 'quotation_submission_store_error',
        source: 'firestore_transaction',
        isAuthenticated,
        hasAppCheck: context.hasAppCheck,
        timestampIso: now.toISOString(),
      });
      throw new QuotationSubmissionError(
        'INTERNAL',
        'Unable to persist the quotation request right now. Please try again shortly.'
      );
    }

    if (outcome.status === 'rate_limited') {
      this.localBlockCache.markBlocked(outcome.docId, outcome.resetAtMs, nowMs);
      this.emitOperationalLog({
        event: 'quotation_submission_rate_limited',
        source: 'firestore_transaction',
        isAuthenticated,
        hasAppCheck: context.hasAppCheck,
        bucketKind: outcome.bucketKind,
        bucketKeyPrefix: outcome.docId.slice(0, 14),
        timestampIso: now.toISOString(),
      });
      throw new QuotationSubmissionError('RATE_LIMITED', GENERIC_RATE_LIMIT_MESSAGE);
    }

    if (outcome.status === 'already_exists') {
      this.emitOperationalLog({
        event: 'quotation_submission_duplicate',
        source: 'firestore_transaction',
        isAuthenticated,
        hasAppCheck: context.hasAppCheck,
        timestampIso: now.toISOString(),
      });
      throw new QuotationSubmissionError(
        'ALREADY_EXISTS',
        'A quotation request with this identifier has already been submitted.'
      );
    }

    return outcome.result;
  }
}
