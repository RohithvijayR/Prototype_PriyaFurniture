import { createHmac, randomBytes } from 'node:crypto';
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
  type ValidatedQuotationProductSnapshot,
} from './quotationValidation';
import { TRUSTED_CATALOGUE_BY_ID } from '../catalogue/generatedCatalogue';
import {
  PORTABLE_CATALOGUE_IMAGE_PATTERN,
  isValidProductCategory,
} from './productCatalogueValidation';

export const QUOTATION_REQUESTS_COLLECTION = 'quotationRequests';

/**
 * Backend-only Firestore collection storing fixed-window rate-limit state keyed by
 * HMAC-SHA256 digests (never raw IPs or customer PII).
 *
 * OPERATIONAL REQUIREMENT: Configure a Firestore Time-to-Live (TTL) policy on collection
 * group `quotationRateLimits`, field `expiresAt`, so expired rate-limit documents are
 * automatically purged by Firestore without application-level cleanup writes:
 *   gcloud firestore fields ttls update expiresAt \
 *     --collection-group=quotationRateLimits --enable-ttl
 */
export const QUOTATION_RATE_LIMITS_COLLECTION = 'quotationRateLimits';

export const DEFAULT_QUOTATION_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_QUOTATION_ANON_MAX_PER_WINDOW = 3;
export const DEFAULT_QUOTATION_AUTH_MAX_PER_WINDOW = 5;
export const DEFAULT_QUOTATION_AUTH_IP_MAX_PER_WINDOW = 10;
export const DEFAULT_QUOTATION_FALLBACK_MAX_PER_WINDOW = 2;
export const DEFAULT_QUOTATION_RECORD_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_QUOTATION_MAX_PAYLOAD_BYTES = 32 * 1024; // 32 KiB
export const DEFAULT_MAX_LOCAL_TRACKED_KEYS = 1000;
export const DEFAULT_TRUSTED_PROXY_HOPS = 1; // Google Front End (GFE) -> Cloud Run / Functions v2

export const MIN_PRODUCTION_SALT_LENGTH = 32;
export const MIN_PRODUCTION_SALT_UNIQUE_CHARS = 10;
export const MIN_PRODUCTION_SALT_ENTROPY_BITS = 100;

const MIN_WINDOW_MS = 10_000;
const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;
const MIN_ANON_MAX = 1;
const MAX_ANON_MAX = 100;
const MIN_AUTH_MAX = 1;
const MAX_AUTH_MAX = 100;
const MIN_AUTH_IP_MAX = 1;
const MAX_AUTH_IP_MAX = 200;
const MIN_FALLBACK_MAX = 1;
const MAX_FALLBACK_MAX = 50;
const MIN_PAYLOAD_BYTES = 4 * 1024;
const MAX_PAYLOAD_BYTES = 128 * 1024;
const MIN_TRUSTED_PROXY_HOPS = 1;
const MAX_TRUSTED_PROXY_HOPS = 5;
const MAX_XFF_HEADER_LENGTH = 4096;
const HTTP_ENVELOPE_MARGIN_BYTES = 8 * 1024; // Room for callable `{ "data": ... }` wrapper
const MAX_CLOCK_SKEW_TOLERANCE_MS = 60_000; // Tolerate minor NTP drift across Cloud Run instances

const WEAK_SALT_SUBSTRINGS = [
  'placeholder',
  'changeme',
  'replace_me',
  'replace-me',
  'your_',
  'default',
  'example',
  'priya-furniture',
  'test-salt',
  'dev-salt',
  'secret',
  'password',
  '123456',
  'abcdef',
];

let isolatedDevEphemeralSalt: string | null = null;

function getIsolatedDevEphemeralSalt(): string {
  if (!isolatedDevEphemeralSalt) {
    isolatedDevEphemeralSalt = randomBytes(32).toString('hex');
  }
  return isolatedDevEphemeralSalt;
}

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
  trustedProxyHops: number;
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
  source: 'local_block_cache' | 'firestore_transaction' | 'payload_guard' | 'validation' | 'trusted_catalogue';
  isAuthenticated: boolean;
  hasAppCheck: boolean;
  bucketKind?: RateLimitBucketKind;
  bucketKeyPrefix?: string;
  reasonCode?: string;
  errorName?: string;
  errorCode?: string | number;
  errorLabel?: string;
  timestampIso: string;
}

export type QuotationOperationalLogger = (event: QuotationOperationalLogEvent) => void;

export type QuotationSubmissionErrorCode =
  | 'RATE_LIMITED'
  | 'ALREADY_EXISTS'
  | 'INVALID_ARGUMENT'
  | 'PERMISSION_DENIED'
  | 'INTERNAL';

/**
 * Thrown when rate-limit configuration or the production HMAC salt fails validation.
 * Error messages NEVER include raw secret values.
 */
export class QuotationConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotationConfigurationError';
  }
}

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

export interface TrustedCatalogueOverride {
  id: string;
  categoryId: string;
  categoryName: string;
  productCode: string;
  productName: string;
  indicativeBaseRateInr: number | null;
  imagePath: string | null;
  isActive: boolean;
}

export interface QuotationSubmissionStorePort {
  getProductOverridesByIds?: (
    productIds: readonly string[]
  ) => Promise<ReadonlyMap<string, TrustedCatalogueOverride>>;
  commitQuotationWithRateLimit(params: {
    validated: ValidatedQuotationRequestDraft;
    targets: readonly RateLimitTarget[];
    windowMs: number;
    recordTtlMs: number;
    now: Date;
  }): Promise<AtomicQuotationCommitOutcome>;
}

/**
 * Determines whether the runtime must enforce strict production security invariants.
 *
 * - Deployed Cloud Functions v2 / Cloud Run containers ALWAYS set `K_SERVICE`; when
 *   present, production mode is forced unconditionally (cannot be bypassed by stray
 *   `NODE_ENV=test` or `FUNCTIONS_EMULATOR=true` env vars).
 * - Outside Cloud Run, defaults to production (fail-closed) unless explicitly running
 *   in the local Firebase Functions Emulator (`FUNCTIONS_EMULATOR=true`) or test runner
 *   (`NODE_ENV=test`).
 */
export function isProductionRuntime(
  env: Record<string, string | undefined> = process.env
): boolean {
  if (typeof env.K_SERVICE === 'string' && env.K_SERVICE.trim().length > 0) {
    return true;
  }
  const isEmulator = env.FUNCTIONS_EMULATOR === 'true';
  const isTest = env.NODE_ENV === 'test';
  return !(isEmulator || isTest);
}

function computeTotalShannonEntropyBits(value: string): number {
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  const len = value.length;
  let bitsPerChar = 0;
  for (const count of counts.values()) {
    const p = count / len;
    bitsPerChar -= p * Math.log2(p);
  }
  return bitsPerChar * len;
}

function isPeriodicRepetition(value: string): boolean {
  if (value.length < 2) {
    return true;
  }
  return (value + value).slice(1, -1).includes(value);
}

/**
 * Strictly validates `QUOTATION_RATE_LIMIT_SALT` cryptographic strength.
 * Never embeds or echoes the candidate secret in thrown error messages.
 */
export function validateRateLimitSalt(rawSalt: string | undefined): string {
  if (typeof rawSalt !== 'string') {
    throw new QuotationConfigurationError(
      'QUOTATION_RATE_LIMIT_SALT is required and must be a high-entropy secret string.'
    );
  }

  const trimmed = rawSalt.trim();
  if (trimmed.length < MIN_PRODUCTION_SALT_LENGTH) {
    throw new QuotationConfigurationError(
      `QUOTATION_RATE_LIMIT_SALT must be at least ${MIN_PRODUCTION_SALT_LENGTH} characters long.`
    );
  }

  const lower = trimmed.toLowerCase();
  for (const marker of WEAK_SALT_SUBSTRINGS) {
    if (lower.includes(marker)) {
      throw new QuotationConfigurationError(
        'QUOTATION_RATE_LIMIT_SALT contains a disallowed placeholder or predictable marker.'
      );
    }
  }

  if (isPeriodicRepetition(trimmed)) {
    throw new QuotationConfigurationError(
      'QUOTATION_RATE_LIMIT_SALT fails entropy validation due to repetitive structure.'
    );
  }

  const uniqueCharCount = new Set(trimmed).size;
  if (uniqueCharCount < MIN_PRODUCTION_SALT_UNIQUE_CHARS) {
    throw new QuotationConfigurationError(
      'QUOTATION_RATE_LIMIT_SALT has insufficient character diversity.'
    );
  }

  const entropyBits = computeTotalShannonEntropyBits(trimmed);
  if (entropyBits < MIN_PRODUCTION_SALT_ENTROPY_BITS) {
    throw new QuotationConfigurationError(
      'QUOTATION_RATE_LIMIT_SALT has insufficient cryptographic entropy.'
    );
  }

  return trimmed;
}

function parseStrictBoundedInt(
  envName: string,
  rawValue: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (rawValue === undefined || rawValue.trim().length === 0) {
    return fallback;
  }
  const trimmed = rawValue.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new QuotationConfigurationError(
      `Invalid integer configuration for ${envName}; must be an integer between ${min} and ${max}.`
    );
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new QuotationConfigurationError(
      `Out-of-range configuration for ${envName}; must be between ${min} and ${max}.`
    );
  }
  return parsed;
}

function assertPositiveIntInRange(
  fieldName: string,
  value: number,
  min: number,
  max: number
): void {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new QuotationConfigurationError(
      `Invalid quotation rate-limit configuration for ${fieldName}; expected integer in [${min}, ${max}].`
    );
  }
}

/**
 * Validates a resolved `QuotationRateLimitConfig` so misconfiguration can never
 * silently disable rate limiting or weaken cryptographic salt requirements.
 */
export function assertValidQuotationRateLimitConfig(
  config: QuotationRateLimitConfig,
  enforceStrictSalt: boolean
): void {
  assertPositiveIntInRange('windowMs', config.windowMs, MIN_WINDOW_MS, MAX_WINDOW_MS);
  assertPositiveIntInRange(
    'anonymousMaxPerWindow',
    config.anonymousMaxPerWindow,
    MIN_ANON_MAX,
    MAX_ANON_MAX
  );
  assertPositiveIntInRange(
    'authenticatedMaxPerWindow',
    config.authenticatedMaxPerWindow,
    MIN_AUTH_MAX,
    MAX_AUTH_MAX
  );
  assertPositiveIntInRange(
    'authenticatedNetworkMaxPerWindow',
    config.authenticatedNetworkMaxPerWindow,
    MIN_AUTH_IP_MAX,
    MAX_AUTH_IP_MAX
  );
  assertPositiveIntInRange(
    'fallbackMaxPerWindow',
    config.fallbackMaxPerWindow,
    MIN_FALLBACK_MAX,
    MAX_FALLBACK_MAX
  );
  assertPositiveIntInRange(
    'recordTtlMs',
    config.recordTtlMs,
    MIN_WINDOW_MS,
    30 * 24 * 60 * 60 * 1000
  );
  assertPositiveIntInRange(
    'maxPayloadBytes',
    config.maxPayloadBytes,
    MIN_PAYLOAD_BYTES,
    MAX_PAYLOAD_BYTES
  );
  assertPositiveIntInRange('maxLocalTrackedKeys', config.maxLocalTrackedKeys, 1, 50_000);
  assertPositiveIntInRange(
    'trustedProxyHops',
    config.trustedProxyHops,
    MIN_TRUSTED_PROXY_HOPS,
    MAX_TRUSTED_PROXY_HOPS
  );

  if (enforceStrictSalt) {
    validateRateLimitSalt(config.salt);
  } else if (typeof config.salt !== 'string' || config.salt.trim().length < 16) {
    throw new QuotationConfigurationError(
      'Quotation rate-limit salt must be a non-empty string of at least 16 characters.'
    );
  }
}

/**
 * Loads configurable quotation rate-limit and payload-size safeguards from environment variables.
 *
 * Security invariants:
 * - Explicitly malformed or out-of-range numeric env vars fail closed (`QuotationConfigurationError`)
 *   rather than silently disabling rate limiting.
 * - In production (`isProductionRuntime(env) === true`), `QUOTATION_RATE_LIMIT_SALT` is strictly
 *   required and validated for cryptographic entropy; no predictable fallback salt exists.
 * - In isolated local emulator/test environments (`FUNCTIONS_EMULATOR=true` or `NODE_ENV=test`
 *   without `K_SERVICE`), an ephemeral per-process 256-bit random salt is generated if unset.
 */
export function loadQuotationRateLimitConfig(
  env: Record<string, string | undefined> = process.env
): QuotationRateLimitConfig {
  const production = isProductionRuntime(env);
  const rawSalt = env.QUOTATION_RATE_LIMIT_SALT;
  const hasExplicitSalt = typeof rawSalt === 'string' && rawSalt.trim().length > 0;

  let salt: string;
  if (production) {
    salt = validateRateLimitSalt(rawSalt);
  } else if (hasExplicitSalt) {
    salt = validateRateLimitSalt(rawSalt);
  } else {
    salt = getIsolatedDevEphemeralSalt();
  }

  const config: QuotationRateLimitConfig = {
    windowMs: parseStrictBoundedInt(
      'QUOTATION_RATE_LIMIT_WINDOW_MS',
      env.QUOTATION_RATE_LIMIT_WINDOW_MS,
      DEFAULT_QUOTATION_RATE_LIMIT_WINDOW_MS,
      MIN_WINDOW_MS,
      MAX_WINDOW_MS
    ),
    anonymousMaxPerWindow: parseStrictBoundedInt(
      'QUOTATION_RATE_LIMIT_ANON_MAX',
      env.QUOTATION_RATE_LIMIT_ANON_MAX,
      DEFAULT_QUOTATION_ANON_MAX_PER_WINDOW,
      MIN_ANON_MAX,
      MAX_ANON_MAX
    ),
    authenticatedMaxPerWindow: parseStrictBoundedInt(
      'QUOTATION_RATE_LIMIT_AUTH_MAX',
      env.QUOTATION_RATE_LIMIT_AUTH_MAX,
      DEFAULT_QUOTATION_AUTH_MAX_PER_WINDOW,
      MIN_AUTH_MAX,
      MAX_AUTH_MAX
    ),
    authenticatedNetworkMaxPerWindow: parseStrictBoundedInt(
      'QUOTATION_RATE_LIMIT_AUTH_IP_MAX',
      env.QUOTATION_RATE_LIMIT_AUTH_IP_MAX,
      DEFAULT_QUOTATION_AUTH_IP_MAX_PER_WINDOW,
      MIN_AUTH_IP_MAX,
      MAX_AUTH_IP_MAX
    ),
    fallbackMaxPerWindow: parseStrictBoundedInt(
      'QUOTATION_RATE_LIMIT_FALLBACK_MAX',
      env.QUOTATION_RATE_LIMIT_FALLBACK_MAX,
      DEFAULT_QUOTATION_FALLBACK_MAX_PER_WINDOW,
      MIN_FALLBACK_MAX,
      MAX_FALLBACK_MAX
    ),
    recordTtlMs: DEFAULT_QUOTATION_RECORD_TTL_MS,
    maxPayloadBytes: parseStrictBoundedInt(
      'QUOTATION_MAX_PAYLOAD_BYTES',
      env.QUOTATION_MAX_PAYLOAD_BYTES,
      DEFAULT_QUOTATION_MAX_PAYLOAD_BYTES,
      MIN_PAYLOAD_BYTES,
      MAX_PAYLOAD_BYTES
    ),
    maxLocalTrackedKeys: DEFAULT_MAX_LOCAL_TRACKED_KEYS,
    trustedProxyHops: parseStrictBoundedInt(
      'QUOTATION_TRUSTED_PROXY_HOPS',
      env.QUOTATION_TRUSTED_PROXY_HOPS,
      DEFAULT_TRUSTED_PROXY_HOPS,
      MIN_TRUSTED_PROXY_HOPS,
      MAX_TRUSTED_PROXY_HOPS
    ),
    salt,
  };

  assertValidQuotationRateLimitConfig(config, production);
  return config;
}

function canonicalizeIpv6(ipv6: string): string | null {
  try {
    const parsed = new URL(`http://[${ipv6}]/`).hostname;
    if (!parsed.startsWith('[') || !parsed.endsWith(']')) {
      return null;
    }
    const inner = parsed.slice(1, -1).toLowerCase();
    // Convert hex-form IPv4-mapped IPv6 (`::ffff:cb00:7105`) to dotted IPv4 (`203.0.113.5`)
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(inner);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isIP(ipv4) === 4 ? ipv4 : null;
    }
    return isIP(inner) === 6 ? inner : null;
  } catch {
    return null;
  }
}

function normalizeIpAddress(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  let candidate = raw.trim();
  if (!candidate || candidate.length > 64 || /\s/.test(candidate)) {
    return null;
  }

  // Strip IPv6 brackets and optional port (e.g., "[2001:db8::1]:1234" or "1.2.3.4:5678")
  if (candidate.startsWith('[')) {
    const closeBracket = candidate.indexOf(']');
    if (closeBracket <= 1) {
      return null;
    }
    const trailing = candidate.slice(closeBracket + 1);
    if (trailing.length > 0 && !/^:\d{1,5}$/.test(trailing)) {
      return null;
    }
    candidate = candidate.slice(1, closeBracket);
  } else if (candidate.includes('.') && candidate.includes(':') && !candidate.toLowerCase().startsWith('::ffff:')) {
    const lastColon = candidate.lastIndexOf(':');
    const portPart = candidate.slice(lastColon + 1);
    if (!/^\d{1,5}$/.test(portPart)) {
      return null;
    }
    candidate = candidate.slice(0, lastColon);
  }

  const lower = candidate.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    const v4Candidate = lower.slice(7);
    if (isIP(v4Candidate) === 4) {
      return v4Candidate;
    }
  }

  const ipVersion = isIP(lower);
  if (ipVersion === 4) {
    return lower;
  }
  if (ipVersion === 6) {
    return canonicalizeIpv6(lower);
  }
  return null;
}

function collectXForwardedForHeaderValues(
  headers: Record<string, string | string[] | undefined>
): string[] {
  const values: string[] = [];
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() !== 'x-forwarded-for' || val === undefined) {
      continue;
    }
    if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'string') {
          values.push(item);
        }
      }
    } else if (typeof val === 'string') {
      values.push(val);
    }
  }
  return values;
}

/**
 * Extracts a server-observed client IP address for Firebase Cloud Functions v2 / Cloud Run.
 *
 * Trusted proxy semantics:
 * 1. Google Front End (GFE) appends the observed peer IP to the rightmost position of
 *    `X-Forwarded-For` (`trustedProxyHops = 1` for direct `cloudfunctions.net` / Cloud Run).
 *    Client-spoofed values appear to the left of GFE's entry.
 * 2. Because Google Cloud Functions Framework configures Express with `trust proxy = true`,
 *    `rawRequest.ip` returns the LEFTMOST (client-spoofable) `X-Forwarded-For` entry and is
 *    therefore NEVER trusted when `X-Forwarded-For` is present.
 * 3. Spoofable non-GFE headers (`X-Real-IP`, `Forwarded`, `CF-Connecting-IP`, `True-Client-IP`,
 *    `Fastly-Client-IP`, `Client-IP`) are completely ignored.
 * 4. When `X-Forwarded-For` is present, ONLY the exact trusted slot
 *    `entries[entries.length - trustedProxyHops]` is inspected. If that slot is missing,
 *    malformed, or the header exceeds `MAX_XFF_HEADER_LENGTH`, we NEVER walk left into
 *    untrusted entries — we return `null` so the caller fails closed into the bounded
 *    `anonymous_fallback` rate-limit bucket.
 * 5. When `X-Forwarded-For` is absent (direct socket connection / local tests), prefer the
 *    kernel-observed `rawRequest.socket.remoteAddress`, falling back to `rawRequest.ip`
 *    only when no socket address exists.
 */
export function extractTrustedClientIp(
  rawRequest?: RawHttpRequestLike,
  trustedProxyHops: number = DEFAULT_TRUSTED_PROXY_HOPS
): string | null {
  if (!rawRequest) {
    return null;
  }

  const safeHops =
    Number.isSafeInteger(trustedProxyHops) &&
    trustedProxyHops >= MIN_TRUSTED_PROXY_HOPS &&
    trustedProxyHops <= MAX_TRUSTED_PROXY_HOPS
      ? trustedProxyHops
      : DEFAULT_TRUSTED_PROXY_HOPS;

  const headers = rawRequest.headers ?? {};
  const xffValues = collectXForwardedForHeaderValues(headers);

  if (xffValues.length > 0) {
    const combined = xffValues.join(',');
    if (combined.length > MAX_XFF_HEADER_LENGTH) {
      return null;
    }

    const entries = combined.split(',');
    const targetIndex = entries.length - safeHops;
    if (targetIndex < 0 || targetIndex >= entries.length) {
      return null;
    }

    // Strictly inspect ONLY the exact trusted proxy-appended slot.
    // Never walk left into client-controlled entries if the trusted slot is invalid.
    return normalizeIpAddress(entries[targetIndex]);
  }

  const socketIp = normalizeIpAddress(rawRequest.socket?.remoteAddress);
  if (socketIp) {
    return socketIp;
  }

  // Only reached when no X-Forwarded-For header exists and no socket address is populated.
  return normalizeIpAddress(rawRequest.ip);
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

  // Fail closed when an anonymous request has no safely established client IP address.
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
 * Pure window evaluation helper shared by the Firestore transaction and tests.
 *
 * Tolerates minor cross-instance NTP clock skew (`MAX_CLOCK_SKEW_TOLERANCE_MS`) without
 * resetting active counters, while guarding against corrupted far-future `windowEndsAtMs` values.
 */
export function evaluateRateLimitWindowState(params: {
  existingCount: number;
  existingStartMs: number;
  existingEndMs: number;
  maxRequests: number;
  windowMs: number;
  nowMs: number;
}):
  | { allowed: false; resetAtMs: number }
  | { allowed: true; nextCount: number; windowStartedAtMs: number; windowEndsAtMs: number } {
  const { existingCount, existingStartMs, existingEndMs, maxRequests, windowMs, nowMs } = params;

  const isSaneEndMs =
    existingEndMs > nowMs &&
    existingEndMs <= nowMs + windowMs + MAX_CLOCK_SKEW_TOLERANCE_MS;
  const withinActiveWindow = existingCount > 0 && isSaneEndMs;

  if (withinActiveWindow && existingCount >= maxRequests) {
    return { allowed: false, resetAtMs: existingEndMs };
  }

  return {
    allowed: true,
    nextCount: withinActiveWindow ? existingCount + 1 : 1,
    windowStartedAtMs: withinActiveWindow && existingStartMs > 0 ? existingStartMs : nowMs,
    windowEndsAtMs: withinActiveWindow ? existingEndMs : nowMs + windowMs,
  };
}

const FIRESTORE_STATUS_BY_NUMERIC_CODE: Readonly<Record<number, string>> = {
  0: 'OK',
  1: 'CANCELLED',
  2: 'UNKNOWN',
  3: 'INVALID_ARGUMENT',
  4: 'DEADLINE_EXCEEDED',
  5: 'NOT_FOUND',
  6: 'ALREADY_EXISTS',
  7: 'PERMISSION_DENIED',
  8: 'RESOURCE_EXHAUSTED',
  9: 'FAILED_PRECONDITION',
  10: 'ABORTED',
  11: 'OUT_OF_RANGE',
  12: 'UNIMPLEMENTED',
  13: 'INTERNAL',
  14: 'UNAVAILABLE',
  15: 'DATA_LOSS',
  16: 'UNAUTHENTICATED',
};

const FIRESTORE_SYMBOLIC_STATUS_CODES: ReadonlySet<string> = new Set(
  Object.values(FIRESTORE_STATUS_BY_NUMERIC_CODE)
);

const ALLOWED_ERROR_NAMES: ReadonlySet<string> = new Set([
  'Error',
  'FirestoreError',
  'FirebaseError',
  'FirebaseAppError',
  'FirebaseFirestoreError',
  'GrpcError',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'AbortError',
]);

const ALLOWED_FIREBASE_APP_CODES: ReadonlySet<string> = new Set([
  'app/no-app',
  'app/duplicate-app',
  'app/invalid-app-name',
  'app/invalid-app-options',
  'app/invalid-credential',
  'app/invalid-argument',
  'app/internal-error',
  'app/network-error',
  'app/network-timeout',
]);

/**
 * Extracts strictly allowlisted, zero-PII diagnostic metadata from a Firestore
 * transaction error. Never logs raw exception messages, stack traces, paths,
 * UIDs, emails, phone numbers, or IP addresses.
 */
export function extractSafeStoreErrorDiagnostics(error: unknown): {
  errorName: string;
  errorCode?: string | number;
  errorLabel: string;
} {
  const errorName =
    error instanceof Error
      ? ALLOWED_ERROR_NAMES.has(error.name)
        ? error.name
        : 'Error'
      : 'NonError';

  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? (error as { code?: unknown }).code
      : undefined;

  if (
    typeof rawCode === 'number' &&
    Number.isInteger(rawCode) &&
    Object.prototype.hasOwnProperty.call(FIRESTORE_STATUS_BY_NUMERIC_CODE, rawCode)
  ) {
    return {
      errorName,
      errorCode: rawCode,
      errorLabel: FIRESTORE_STATUS_BY_NUMERIC_CODE[rawCode],
    };
  }

  if (typeof rawCode === 'string') {
    const trimmed = rawCode.trim();
    const lower = trimmed.toLowerCase();
    if (ALLOWED_FIREBASE_APP_CODES.has(lower)) {
      return {
        errorName,
        errorCode: lower,
        errorLabel: lower.slice(4).replace(/-/g, '_').toUpperCase(),
      };
    }
    const normalized = trimmed.replace(/-/g, '_').toUpperCase();
    if (FIRESTORE_SYMBOLIC_STATUS_CODES.has(normalized)) {
      return {
        errorName,
        errorCode: normalized,
        errorLabel: normalized,
      };
    }
  }

  return {
    errorName,
    errorLabel: 'UNKNOWN',
  };
}

function isFirestoreAlreadyExistsError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = 'code' in error ? (error as { code?: unknown }).code : undefined;
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    code === 6 ||
    code === 'already-exists' ||
    code === 'ALREADY_EXISTS' ||
    message.includes('already exists')
  );
}

/**
 * Firestore-backed transactional store combining atomic rate-limit enforcement with
 * atomic `/quotationRequests/{id}` creation (`tx.create`).
 *
 * Guarantees:
 * - All reads (`tx.get`) occur before all writes (`tx.set`, `tx.create`) and all mutable state
 *   is scoped inside the transaction callback so Firestore contention retries are strictly idempotent.
 * - No race-condition bypasses across concurrent requests or multiple Cloud Run instances.
 * - Zero Firestore writes on rate-limited rejections or duplicate ID collisions.
 * - Partial multi-target rejection (e.g., UID allowed but shared IP over limit) performs 0 writes.
 * - Deterministic per-identity document IDs + `expiresAt` TTL timestamp prevent unbounded doc growth.
 * - Zero raw IP addresses or customer PII stored inside `/quotationRateLimits`.
 */
export function createFirestoreQuotationStorePort(
  db: Firestore
): QuotationSubmissionStorePort {
  return {
    async getProductOverridesByIds(
      productIds: readonly string[]
    ): Promise<ReadonlyMap<string, TrustedCatalogueOverride>> {
      const uniqueIds = Array.from(
        new Set(productIds.filter((id) => id && id !== 'custom'))
      );
      const result = new Map<string, TrustedCatalogueOverride>();
      if (uniqueIds.length === 0) {
        return result;
      }
      const refs = uniqueIds.map((id) => db.collection('products').doc(id));
      const snaps = await db.getAll(...refs);
      for (const snap of snaps) {
        if (!snap.exists) continue;
        const data = (snap.data() ?? {}) as Record<string, unknown>;
        const categoryId = typeof data.categoryId === 'string' ? data.categoryId.trim() : '';
        const productCode =
          typeof data.productCode === 'string' ? data.productCode.trim().toUpperCase() : '';
        const productName = typeof data.name === 'string' ? data.name.trim() : '';
        const categoryName =
          typeof data.categoryLabel === 'string' && data.categoryLabel.trim()
            ? data.categoryLabel.trim()
            : categoryId;
        if (!isValidProductCategory(categoryId) || !productCode || !productName) continue;

        const rawImages = Array.isArray(data.imagePaths) ? data.imagePaths : [];
        const candidateImage = typeof rawImages[0] === 'string' ? rawImages[0].trim() : '';
        const firstImage = PORTABLE_CATALOGUE_IMAGE_PATTERN.test(candidateImage)
          ? candidateImage
          : null;
        const indicativeBaseRateInr =
          typeof data.indicativeBaseRateInr === 'number' &&
          Number.isFinite(data.indicativeBaseRateInr) &&
          data.indicativeBaseRateInr >= 0
            ? Math.round(data.indicativeBaseRateInr)
            : null;

        result.set(snap.id, {
          id: snap.id,
          categoryId,
          categoryName,
          productCode,
          productName,
          indicativeBaseRateInr,
          imagePath: firstImage,
          isActive: data.isActive !== false,
        });
      }
      return result;
    },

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

          const evaluation = evaluateRateLimitWindowState({
            existingCount,
            existingStartMs,
            existingEndMs,
            maxRequests: target.maxRequests,
            windowMs,
            nowMs,
          });

          if (!evaluation.allowed) {
            // Zero Firestore writes when any bucket is already rate-limited.
            return {
              status: 'rate_limited',
              bucketKind: target.kind,
              docId: target.docId,
              resetAtMs: evaluation.resetAtMs,
            } as const;
          }

          pendingWrites.push({
            ref: rateLimitRefs[i],
            target,
            count: evaluation.nextCount,
            windowStartedAtMs: evaluation.windowStartedAtMs,
            windowEndsAtMs: evaluation.windowEndsAtMs,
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

/**
 * SEC-04 + Catalogue Integration: Rebuild product metadata from trusted server-side
 * sources (Admin-managed Firestore `/products` overrides merged over the verified
 * 59-product server-generated catalogue). Client-controlled metadata is never trusted.
 */
function resolveTrustedProductSnapshots(
  products: ValidatedQuotationProductSnapshot[],
  overridesById?: ReadonlyMap<string, TrustedCatalogueOverride>,
): ValidatedQuotationProductSnapshot[] {
  return products.map((item, index) => {
    if (item.productId === 'custom' || item.categoryId === 'custom') {
      if (item.productId !== 'custom' || item.categoryId !== 'custom') {
        throw new QuotationValidationError(
          'INVALID_ARGUMENT',
          `requestedProducts[${index}] has an invalid custom product identity.`,
        );
      }

      return {
        ...item,
        productId: 'custom',
        categoryId: 'custom',
        categoryName: 'Custom / Other Category',
        productCode: 'CUSTOM',
        productName: 'Custom / Other Category Furniture Requirement',
        indicativeBaseRateInr: null,
        imagePath: null,
      };
    }

    const baseTrusted = TRUSTED_CATALOGUE_BY_ID.get(item.productId);
    const firestoreOverride = overridesById?.get(item.productId);

    const trusted: TrustedCatalogueOverride | undefined = firestoreOverride
      ? {
          id: firestoreOverride.id,
          categoryId: firestoreOverride.categoryId,
          categoryName: firestoreOverride.categoryName,
          productCode: firestoreOverride.productCode,
          productName: firestoreOverride.productName,
          indicativeBaseRateInr: firestoreOverride.indicativeBaseRateInr,
          imagePath: firestoreOverride.imagePath ?? baseTrusted?.imagePath ?? null,
          isActive: firestoreOverride.isActive,
        }
      : baseTrusted;

    if (!trusted || !trusted.isActive || trusted.categoryId !== item.categoryId) {
      throw new QuotationValidationError(
        'INVALID_ARGUMENT',
        `requestedProducts[${index}] does not reference an available catalogue product.`,
      );
    }

    return {
      ...item,
      categoryId: trusted.categoryId as ValidatedQuotationProductSnapshot['categoryId'],
      categoryName: trusted.categoryName,
      productCode: trusted.productCode,
      productName: trusted.productName,
      indicativeBaseRateInr: trusted.indicativeBaseRateInr,
      imagePath: trusted.imagePath,
    };
  });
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
    assertValidQuotationRateLimitConfig(this.config, isProductionRuntime());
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
    const clientIp = extractTrustedClientIp(context.rawRequest, this.config.trustedProxyHops);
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

    // 4. SEC-04 + Catalogue Integration: Rebuild product metadata from trusted server sources
    //    (Firestore `/products` Admin overrides merged over the 59-product generated catalogue).
    try {
      const nonCustomProductIds = validated.requestedProducts
        .map((p) => p.productId)
        .filter((id) => id !== 'custom');
      const overridesById =
        nonCustomProductIds.length > 0 && this.deps.store.getProductOverridesByIds
          ? await this.deps.store.getProductOverridesByIds(nonCustomProductIds)
          : undefined;

      validated.requestedProducts = resolveTrustedProductSnapshots(
        validated.requestedProducts,
        overridesById,
      );
    } catch (error) {
      const reasonCode =
        error instanceof QuotationValidationError ? error.code : 'INVALID_ARGUMENT';
      this.emitOperationalLog({
        event: 'quotation_submission_payload_rejected',
        source: 'trusted_catalogue',
        isAuthenticated,
        hasAppCheck: context.hasAppCheck,
        reasonCode,
        timestampIso: now.toISOString(),
      });
      if (error instanceof QuotationValidationError) {
        throw new QuotationSubmissionError('INVALID_ARGUMENT', error.message, error.code);
      }
      throw new QuotationSubmissionError(
        'INVALID_ARGUMENT',
        'Invalid quotation product selection.',
      );
    }

    // 5. Atomic Firestore transaction: rate-limit check + duplicate-ID check + document creation.
    let outcome: AtomicQuotationCommitOutcome;
    try {
      outcome = await this.deps.store.commitQuotationWithRateLimit({
        validated,
        targets,
        windowMs: this.config.windowMs,
        recordTtlMs: this.config.recordTtlMs,
        now,
      });
    } catch (error) {
      if (isFirestoreAlreadyExistsError(error)) {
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
      const diagnostics = extractSafeStoreErrorDiagnostics(error);
      this.emitOperationalLog({
        event: 'quotation_submission_store_error',
        source: 'firestore_transaction',
        isAuthenticated,
        hasAppCheck: context.hasAppCheck,
        ...diagnostics,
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
