import appletConfig from '../../../firebase-applet-config.json';

export interface FirebaseRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

export type FirebaseRuntimeEnvironment =
  | 'production'
  | 'preview'
  | 'development'
  | 'test'
  | 'emulator';

export type FirebaseConfigSource = 'env' | 'emulator' | 'applet-config' | 'unconfigured';

export type FirebaseConfigErrorCode =
  | 'FIREBASE_DISABLED'
  | 'INVALID_ENVIRONMENT'
  | 'INVALID_ENVIRONMENT_COMBINATION'
  | 'EMULATOR_FORBIDDEN_IN_PRODUCTION'
  | 'APPLET_FALLBACK_FORBIDDEN_IN_PRODUCTION'
  | 'MISSING_PRODUCTION_CONFIG'
  | 'MISSING_CONFIG'
  | 'PARTIAL_ENV_CONFIG'
  | 'INVALID_CONFIG_VALUE'
  | 'DISALLOWED_PRODUCTION_PROJECT'
  | 'EMULATOR_REQUIRES_DEMO_PROJECT'
  | 'INVALID_EMULATOR_CONFIG';

export interface FirebaseEmulatorConfig {
  enabled: boolean;
  host: string;
  authPort: number;
  firestorePort: number;
  functionsPort: number;
}

export type AppCheckProviderType = 'recaptcha-v3' | 'recaptcha-enterprise';

export type AppCheckConfigErrorCode =
  | 'MISSING_PRODUCTION_APP_CHECK_SITE_KEY'
  | 'INVALID_APP_CHECK_PROVIDER'
  | 'APP_CHECK_DEBUG_FORBIDDEN_IN_PRODUCTION';

export interface ResolvedAppCheckConfig {
  required: boolean;
  isConfigured: boolean;
  provider: AppCheckProviderType | null;
  siteKey: string | null;
  debugToken: string | boolean | null;
  errorCode: AppCheckConfigErrorCode | null;
  error: string | null;
}

export interface ResolvedFirebaseConfig {
  isConfigured: boolean;
  environment: FirebaseRuntimeEnvironment;
  source: FirebaseConfigSource;
  config: FirebaseRuntimeConfig | null;
  emulator: FirebaseEmulatorConfig;
  appCheck: ResolvedAppCheckConfig;
  missingKeys: string[];
  errorCode: FirebaseConfigErrorCode | null;
  error: string | null;
}

export interface RawFirebaseEnv {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_DATABASE_ID?: string;
  VITE_FIREBASE_DISABLED?: string;
  VITE_APP_ENV?: string;
  VITE_ALLOW_APPLET_CONFIG_FALLBACK?: string;
  VITE_USE_FIREBASE_EMULATORS?: string;
  VITE_FIREBASE_EMULATOR_HOST?: string;
  VITE_FIREBASE_AUTH_EMULATOR_PORT?: string;
  VITE_FIREBASE_FIRESTORE_EMULATOR_PORT?: string;
  VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT?: string;
  VITE_FIREBASE_FUNCTIONS_REGION?: string;
  VITE_FIREBASE_APP_CHECK_SITE_KEY?: string;
  VITE_FIREBASE_APP_CHECK_PROVIDER?: string;
  VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN?: string;
  MODE?: string;
  PROD?: boolean;
  DEV?: boolean;
}

export interface RawAppletConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

export class FirebaseConfigurationError extends Error {
  readonly code: FirebaseConfigErrorCode | AppCheckConfigErrorCode;
  readonly environment: FirebaseRuntimeEnvironment;

  constructor(
    code: FirebaseConfigErrorCode | AppCheckConfigErrorCode,
    environment: FirebaseRuntimeEnvironment,
    message: string
  ) {
    super(message);
    this.name = 'FirebaseConfigurationError';
    this.code = code;
    this.environment = environment;
  }
}

export const DEFAULT_EMULATOR_HOST = '127.0.0.1';
export const DEFAULT_AUTH_EMULATOR_PORT = 9099;
export const DEFAULT_FIRESTORE_EMULATOR_PORT = 8080;
export const DEFAULT_FUNCTIONS_EMULATOR_PORT = 5001;

const ALLOWED_LOCAL_EMULATOR_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const REQUIRED_CORE_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

const PLACEHOLDER_MARKERS = new Set([
  'remixed-project-id',
  'your_firebase_api_key',
  'your_firebase_project_id',
  'your_firebase_app_id',
  'your_messaging_sender_id',
  'your-project-id',
  'your-firebase-project-id',
  'your-project-id.firebaseapp.com',
  'your-project-id.firebasestorage.app',
  'your-project-id.appspot.com',
  '1:000000000000:web:0000000000000000',
  'placeholder',
  'changeme',
  'change-me',
  'replace-me',
]);

const APP_CHECK_PLACEHOLDER_MARKERS = new Set([
  'your_recaptcha_site_key',
  'your_app_check_site_key',
  'your_site_key',
  'placeholder',
  'changeme',
  'change-me',
  'replace-me',
]);

const PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const FIREBASE_WEB_APP_ID_PATTERN = /^1:\d+:web:[a-f0-9]+$/i;
const NUMERIC_SENDER_ID_PATTERN = /^\d{3,}$/;

const DISALLOWED_PRODUCTION_PROJECT_PREFIXES = [
  'demo-',
  'gen-lang-client-',
  'sandbox-',
  'local-',
  'test-',
  'dev-',
  'example-',
  'remixed-',
];

const DISALLOWED_PRODUCTION_PROJECT_SUFFIXES = ['-demo', '-sandbox', '-local', '-test', '-dev'];

function cleanRawString(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .replace(/,+$/, '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();
}

function normalizeValue(value: unknown): string {
  const cleaned = cleanRawString(value);
  if (!cleaned || PLACEHOLDER_MARKERS.has(cleaned.toLowerCase())) {
    return '';
  }
  return cleaned;
}

function normalizeAppCheckSiteKey(value: unknown): string {
  const cleaned = cleanRawString(value);
  if (!cleaned || APP_CHECK_PLACEHOLDER_MARKERS.has(cleaned.toLowerCase())) {
    return '';
  }
  return cleaned;
}

function parseStrictBooleanFlag(
  rawValue: unknown,
  envKey: string
): { valid: boolean; value: boolean; isSet: boolean; error?: string } {
  const cleaned = cleanRawString(rawValue).toLowerCase();
  if (!cleaned) {
    return { valid: true, value: false, isSet: false };
  }
  if (cleaned === 'true') {
    return { valid: true, value: true, isSet: true };
  }
  if (cleaned === 'false') {
    return { valid: true, value: false, isSet: true };
  }
  return {
    valid: false,
    value: false,
    isSet: true,
    error: `${envKey} must be either "true" or "false".`,
  };
}

function parseStrictPort(
  rawValue: unknown,
  defaultPort: number,
  envKey: string
): { valid: boolean; port: number; error?: string } {
  const cleaned = cleanRawString(rawValue);
  if (!cleaned) {
    return { valid: true, port: defaultPort };
  }
  if (!/^\d+$/.test(cleaned)) {
    return {
      valid: false,
      port: defaultPort,
      error: `${envKey} must be a valid TCP port between 1 and 65535.`,
    };
  }
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return {
      valid: false,
      port: defaultPort,
      error: `${envKey} must be a valid TCP port between 1 and 65535.`,
    };
  }
  return { valid: true, port: parsed };
}

export function isLocalEmulatorHost(host: string): boolean {
  return ALLOWED_LOCAL_EMULATOR_HOSTS.has(cleanRawString(host).toLowerCase());
}

export function isDemoProjectId(projectId: string): boolean {
  const normalized = cleanRawString(projectId).toLowerCase();
  return normalized.startsWith('demo-') && PROJECT_ID_PATTERN.test(normalized);
}

export function isDisallowedProductionProjectId(projectId: string): boolean {
  const normalized = cleanRawString(projectId).toLowerCase();
  if (!normalized) return true;
  if (DISALLOWED_PRODUCTION_PROJECT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return true;
  }
  if (DISALLOWED_PRODUCTION_PROJECT_SUFFIXES.some((suffix) => normalized.endsWith(suffix))) {
    return true;
  }
  return false;
}

function referencesDisallowedProductionHost(host: string): boolean {
  const lower = cleanRawString(host).toLowerCase();
  if (!lower) return true;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) {
    return true;
  }
  const firstLabel = lower.split('.')[0] ?? '';
  return isDisallowedProductionProjectId(firstLabel);
}

function isDisallowedProductionDatabaseId(databaseId: string): boolean {
  const normalized = cleanRawString(databaseId).toLowerCase();
  if (!normalized || normalized === '(default)') {
    return false;
  }
  return normalized.startsWith('ai-studio-') || isDisallowedProductionProjectId(normalized);
}

function disabledEmulatorConfig(): FirebaseEmulatorConfig {
  return {
    enabled: false,
    host: DEFAULT_EMULATOR_HOST,
    authPort: DEFAULT_AUTH_EMULATOR_PORT,
    firestorePort: DEFAULT_FIRESTORE_EMULATOR_PORT,
    functionsPort: DEFAULT_FUNCTIONS_EMULATOR_PORT,
  };
}

/**
 * Pure App Check configuration resolver enforcing strict production and preview rules:
 * - Production and preview require a non-placeholder `VITE_FIREBASE_APP_CHECK_SITE_KEY`.
 * - Provider must be `recaptcha-v3` (default) or `recaptcha-enterprise`.
 * - Debug tokens are strictly forbidden in `production` and `preview`.
 */
export function resolveAppCheckConfig(
  env: RawFirebaseEnv,
  environment: FirebaseRuntimeEnvironment
): ResolvedAppCheckConfig {
  const required = environment === 'production' || environment === 'preview';
  const rawProvider = cleanRawString(env.VITE_FIREBASE_APP_CHECK_PROVIDER).toLowerCase();
  let provider: AppCheckProviderType;

  if (!rawProvider || rawProvider === 'recaptcha-v3') {
    provider = 'recaptcha-v3';
  } else if (rawProvider === 'recaptcha-enterprise') {
    provider = 'recaptcha-enterprise';
  } else {
    return {
      required,
      isConfigured: false,
      provider: null,
      siteKey: null,
      debugToken: null,
      errorCode: 'INVALID_APP_CHECK_PROVIDER',
      error:
        'VITE_FIREBASE_APP_CHECK_PROVIDER must be "recaptcha-v3" or "recaptcha-enterprise".',
    };
  }

  const rawDebugToken = cleanRawString(env.VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN);
  const debugTokenEnabled = rawDebugToken.length > 0 && rawDebugToken.toLowerCase() !== 'false';

  if (debugTokenEnabled && (environment === 'production' || environment === 'preview')) {
    return {
      required,
      isConfigured: false,
      provider: null,
      siteKey: null,
      debugToken: null,
      errorCode: 'APP_CHECK_DEBUG_FORBIDDEN_IN_PRODUCTION',
      error:
        'VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN cannot be enabled in production or preview environments.',
    };
  }

  const siteKey = normalizeAppCheckSiteKey(env.VITE_FIREBASE_APP_CHECK_SITE_KEY);
  if (!siteKey) {
    if (required) {
      return {
        required: true,
        isConfigured: false,
        provider: null,
        siteKey: null,
        debugToken: null,
        errorCode: 'MISSING_PRODUCTION_APP_CHECK_SITE_KEY',
        error: `Firebase App Check site key (VITE_FIREBASE_APP_CHECK_SITE_KEY) is required in ${environment}.`,
      };
    }

    return {
      required: false,
      isConfigured: false,
      provider: null,
      siteKey: null,
      debugToken: null,
      errorCode: null,
      error: null,
    };
  }

  const debugToken = debugTokenEnabled
    ? rawDebugToken.toLowerCase() === 'true'
      ? true
      : rawDebugToken
    : null;

  return {
    required,
    isConfigured: true,
    provider,
    siteKey,
    debugToken,
    errorCode: null,
    error: null,
  };
}

function validateCandidate(
  candidate: RawAppletConfig,
  environment: FirebaseRuntimeEnvironment
): {
  valid: boolean;
  missingKeys: string[];
  config: FirebaseRuntimeConfig | null;
  errorCode: FirebaseConfigErrorCode | null;
  error: string | null;
} {
  const apiKey = normalizeValue(candidate.apiKey);
  const authDomain = normalizeValue(candidate.authDomain);
  const projectId = normalizeValue(candidate.projectId);
  const storageBucket = normalizeValue(candidate.storageBucket);
  const messagingSenderId = normalizeValue(candidate.messagingSenderId);
  const appId = normalizeValue(candidate.appId);
  const firestoreDatabaseId = normalizeValue(candidate.firestoreDatabaseId);

  const missingKeys: string[] = [];
  if (!apiKey) missingKeys.push('VITE_FIREBASE_API_KEY');
  if (!authDomain) missingKeys.push('VITE_FIREBASE_AUTH_DOMAIN');
  if (!projectId) missingKeys.push('VITE_FIREBASE_PROJECT_ID');
  if (!storageBucket) missingKeys.push('VITE_FIREBASE_STORAGE_BUCKET');
  if (!messagingSenderId) missingKeys.push('VITE_FIREBASE_MESSAGING_SENDER_ID');
  if (!appId) missingKeys.push('VITE_FIREBASE_APP_ID');

  if (missingKeys.length > 0) {
    return {
      valid: false,
      missingKeys,
      config: null,
      errorCode: 'PARTIAL_ENV_CONFIG',
      error: `Incomplete Firebase configuration for ${environment}. Missing or placeholder keys: ${missingKeys.join(', ')}.`,
    };
  }

  if (!PROJECT_ID_PATTERN.test(projectId)) {
    return {
      valid: false,
      missingKeys: [],
      config: null,
      errorCode: 'INVALID_CONFIG_VALUE',
      error: 'VITE_FIREBASE_PROJECT_ID does not match a valid Firebase project ID format.',
    };
  }

  if (!HOSTNAME_PATTERN.test(authDomain) || authDomain.includes('://')) {
    return {
      valid: false,
      missingKeys: [],
      config: null,
      errorCode: 'INVALID_CONFIG_VALUE',
      error: 'VITE_FIREBASE_AUTH_DOMAIN must be a valid domain hostname.',
    };
  }

  if (!HOSTNAME_PATTERN.test(storageBucket) || storageBucket.includes('://')) {
    return {
      valid: false,
      missingKeys: [],
      config: null,
      errorCode: 'INVALID_CONFIG_VALUE',
      error: 'VITE_FIREBASE_STORAGE_BUCKET must be a valid storage bucket hostname.',
    };
  }

  if (!NUMERIC_SENDER_ID_PATTERN.test(messagingSenderId)) {
    return {
      valid: false,
      missingKeys: [],
      config: null,
      errorCode: 'INVALID_CONFIG_VALUE',
      error: 'VITE_FIREBASE_MESSAGING_SENDER_ID must be a numeric sender identifier.',
    };
  }

  if (!FIREBASE_WEB_APP_ID_PATTERN.test(appId)) {
    return {
      valid: false,
      missingKeys: [],
      config: null,
      errorCode: 'INVALID_CONFIG_VALUE',
      error: 'VITE_FIREBASE_APP_ID does not match the Firebase web app ID format.',
    };
  }

  if (environment === 'production' || environment === 'preview') {
    if (
      isDisallowedProductionProjectId(projectId) ||
      referencesDisallowedProductionHost(authDomain) ||
      referencesDisallowedProductionHost(storageBucket)
    ) {
      return {
        valid: false,
        missingKeys: [],
        config: null,
        errorCode: 'DISALLOWED_PRODUCTION_PROJECT',
        error: `Demo, sandbox, or applet Firebase project configurations are strictly forbidden in ${environment} builds.`,
      };
    }

    if (firestoreDatabaseId && isDisallowedProductionDatabaseId(firestoreDatabaseId)) {
      return {
        valid: false,
        missingKeys: [],
        config: null,
        errorCode: 'DISALLOWED_PRODUCTION_PROJECT',
        error: `Sandbox, demo, or AI Studio Firestore database identifiers are forbidden in ${environment} builds.`,
      };
    }
  }

  return {
    valid: true,
    missingKeys: [],
    config: {
      apiKey,
      authDomain,
      projectId,
      storageBucket,
      messagingSenderId,
      appId,
      firestoreDatabaseId:
        firestoreDatabaseId && firestoreDatabaseId !== '(default)'
          ? firestoreDatabaseId
          : undefined,
    },
    errorCode: null,
    error: null,
  };
}

function makeUnconfiguredResult(
  environment: FirebaseRuntimeEnvironment,
  appCheck: ResolvedAppCheckConfig,
  errorCode: FirebaseConfigErrorCode,
  error: string,
  missingKeys: string[] = []
): ResolvedFirebaseConfig {
  return {
    isConfigured: false,
    environment,
    source: 'unconfigured',
    config: null,
    emulator: disabledEmulatorConfig(),
    appCheck,
    missingKeys,
    errorCode,
    error,
  };
}

function resolveTargetEnvironment(env: RawFirebaseEnv): {
  valid: boolean;
  environment: FirebaseRuntimeEnvironment;
  emulatorsRequested: boolean;
  allowAppletFallback: boolean;
  errorCode: FirebaseConfigErrorCode | null;
  error: string | null;
} {
  const mode = cleanRawString(env.MODE).toLowerCase();
  const explicitAppEnv = cleanRawString(env.VITE_APP_ENV).toLowerCase();

  const isBuildProd = env.PROD === true || mode === 'production';
  const isLockedProductionBuild = mode === 'production' || (env.PROD === true && !mode);

  const emulatorFlag = parseStrictBooleanFlag(
    env.VITE_USE_FIREBASE_EMULATORS,
    'VITE_USE_FIREBASE_EMULATORS'
  );
  if (!emulatorFlag.valid) {
    return {
      valid: false,
      environment: isBuildProd ? 'production' : 'development',
      emulatorsRequested: false,
      allowAppletFallback: false,
      errorCode: 'INVALID_EMULATOR_CONFIG',
      error: emulatorFlag.error!,
    };
  }

  const appletFallbackFlag = parseStrictBooleanFlag(
    env.VITE_ALLOW_APPLET_CONFIG_FALLBACK,
    'VITE_ALLOW_APPLET_CONFIG_FALLBACK'
  );
  if (!appletFallbackFlag.valid) {
    return {
      valid: false,
      environment: isBuildProd ? 'production' : 'development',
      emulatorsRequested: false,
      allowAppletFallback: false,
      errorCode: 'INVALID_ENVIRONMENT_COMBINATION',
      error: appletFallbackFlag.error!,
    };
  }

  if (
    explicitAppEnv &&
    !['production', 'preview', 'development', 'test', 'emulator'].includes(explicitAppEnv)
  ) {
    return {
      valid: false,
      environment: isBuildProd ? 'production' : 'development',
      emulatorsRequested: false,
      allowAppletFallback: false,
      errorCode: 'INVALID_ENVIRONMENT',
      error:
        'VITE_APP_ENV must be one of "production", "preview", "development", "test", or "emulator".',
    };
  }

  // Determine base environment deterministically. Unknown runtimes default to production (fail closed).
  let baseEnv: FirebaseRuntimeEnvironment;
  if (isLockedProductionBuild) {
    baseEnv = 'production';
    if (explicitAppEnv && explicitAppEnv !== 'production') {
      return {
        valid: false,
        environment: 'production',
        emulatorsRequested: false,
        allowAppletFallback: false,
        errorCode: 'INVALID_ENVIRONMENT_COMBINATION',
        error:
          'Production builds cannot be downgraded via VITE_APP_ENV to a non-production environment.',
      };
    }
  } else if (explicitAppEnv) {
    baseEnv = explicitAppEnv as FirebaseRuntimeEnvironment;
  } else if (mode === 'preview') {
    baseEnv = 'preview';
  } else if (mode === 'test') {
    baseEnv = 'test';
  } else if (mode === 'development' || (env.DEV === true && env.PROD !== true)) {
    baseEnv = 'development';
  } else {
    // Fail closed when build/runtime mode is unspecified.
    baseEnv = 'production';
  }

  if (env.PROD === true && (baseEnv === 'development' || baseEnv === 'test' || baseEnv === 'emulator')) {
    return {
      valid: false,
      environment: 'production',
      emulatorsRequested: false,
      allowAppletFallback: false,
      errorCode: 'INVALID_ENVIRONMENT_COMBINATION',
      error:
        'Production Vite builds (PROD=true) cannot target development, test, or emulator environments.',
    };
  }

  if (baseEnv === 'production' || baseEnv === 'preview') {
    if (emulatorFlag.value) {
      return {
        valid: false,
        environment: baseEnv,
        emulatorsRequested: false,
        allowAppletFallback: false,
        errorCode: 'EMULATOR_FORBIDDEN_IN_PRODUCTION',
        error: `Firebase emulators (VITE_USE_FIREBASE_EMULATORS=true) are strictly forbidden in ${baseEnv}.`,
      };
    }
    if (appletFallbackFlag.value) {
      return {
        valid: false,
        environment: baseEnv,
        emulatorsRequested: false,
        allowAppletFallback: false,
        errorCode: 'APPLET_FALLBACK_FORBIDDEN_IN_PRODUCTION',
        error: `Applet configuration fallback is strictly forbidden in ${baseEnv}.`,
      };
    }
  }

  if (baseEnv === 'emulator') {
    if (emulatorFlag.isSet && !emulatorFlag.value) {
      return {
        valid: false,
        environment: 'emulator',
        emulatorsRequested: false,
        allowAppletFallback: false,
        errorCode: 'INVALID_ENVIRONMENT_COMBINATION',
        error:
          'VITE_APP_ENV="emulator" conflicts with VITE_USE_FIREBASE_EMULATORS="false".',
      };
    }
    if (appletFallbackFlag.value) {
      return {
        valid: false,
        environment: 'emulator',
        emulatorsRequested: false,
        allowAppletFallback: false,
        errorCode: 'INVALID_ENVIRONMENT_COMBINATION',
        error: 'Applet configuration fallback cannot be combined with Firebase emulator mode.',
      };
    }
    return {
      valid: true,
      environment: 'emulator',
      emulatorsRequested: true,
      allowAppletFallback: false,
      errorCode: null,
      error: null,
    };
  }

  if (emulatorFlag.value) {
    if (appletFallbackFlag.value) {
      return {
        valid: false,
        environment: 'emulator',
        emulatorsRequested: false,
        allowAppletFallback: false,
        errorCode: 'INVALID_ENVIRONMENT_COMBINATION',
        error: 'Applet configuration fallback cannot be combined with Firebase emulator mode.',
      };
    }
    return {
      valid: true,
      environment: 'emulator',
      emulatorsRequested: true,
      allowAppletFallback: false,
      errorCode: null,
      error: null,
    };
  }

  return {
    valid: true,
    environment: baseEnv,
    emulatorsRequested: false,
    allowAppletFallback: appletFallbackFlag.value,
    errorCode: null,
    error: null,
  };
}

function resolveEmulatorModeConfig(
  env: RawFirebaseEnv,
  appCheck: ResolvedAppCheckConfig
): ResolvedFirebaseConfig {
  const host = cleanRawString(env.VITE_FIREBASE_EMULATOR_HOST) || DEFAULT_EMULATOR_HOST;
  if (!isLocalEmulatorHost(host)) {
    return makeUnconfiguredResult(
      'emulator',
      appCheck,
      'INVALID_EMULATOR_CONFIG',
      'VITE_FIREBASE_EMULATOR_HOST must be a local loopback host (127.0.0.1, localhost, or ::1).'
    );
  }

  const authPort = parseStrictPort(
    env.VITE_FIREBASE_AUTH_EMULATOR_PORT,
    DEFAULT_AUTH_EMULATOR_PORT,
    'VITE_FIREBASE_AUTH_EMULATOR_PORT'
  );
  if (!authPort.valid) {
    return makeUnconfiguredResult('emulator', appCheck, 'INVALID_EMULATOR_CONFIG', authPort.error!);
  }

  const firestorePort = parseStrictPort(
    env.VITE_FIREBASE_FIRESTORE_EMULATOR_PORT,
    DEFAULT_FIRESTORE_EMULATOR_PORT,
    'VITE_FIREBASE_FIRESTORE_EMULATOR_PORT'
  );
  if (!firestorePort.valid) {
    return makeUnconfiguredResult(
      'emulator',
      appCheck,
      'INVALID_EMULATOR_CONFIG',
      firestorePort.error!
    );
  }

  const functionsPort = parseStrictPort(
    env.VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT,
    DEFAULT_FUNCTIONS_EMULATOR_PORT,
    'VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT'
  );
  if (!functionsPort.valid) {
    return makeUnconfiguredResult(
      'emulator',
      appCheck,
      'INVALID_EMULATOR_CONFIG',
      functionsPort.error!
    );
  }

  const projectId = normalizeValue(env.VITE_FIREBASE_PROJECT_ID);
  if (!projectId) {
    return makeUnconfiguredResult(
      'emulator',
      appCheck,
      'EMULATOR_REQUIRES_DEMO_PROJECT',
      'Emulator mode requires an explicit demo-* project ID (for example, VITE_FIREBASE_PROJECT_ID="demo-priya-furniture").',
      ['VITE_FIREBASE_PROJECT_ID']
    );
  }

  if (!isDemoProjectId(projectId)) {
    return makeUnconfiguredResult(
      'emulator',
      appCheck,
      'EMULATOR_REQUIRES_DEMO_PROJECT',
      'Emulator mode only permits explicit "demo-*" project IDs to prevent accidental connectivity to live Firebase projects.'
    );
  }

  const apiKey = normalizeValue(env.VITE_FIREBASE_API_KEY) || 'demo-emulator-api-key';
  const authDomain =
    normalizeValue(env.VITE_FIREBASE_AUTH_DOMAIN) || `${projectId}.firebaseapp.com`;
  const storageBucket =
    normalizeValue(env.VITE_FIREBASE_STORAGE_BUCKET) || `${projectId}.firebasestorage.app`;
  const messagingSenderId = normalizeValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID) || '000000000000';
  const appId = normalizeValue(env.VITE_FIREBASE_APP_ID) || '1:000000000000:web:0000000000000001';

  // Ensure optional domain overrides do not silently reference a real non-demo Firebase project.
  if (
    !authDomain.toLowerCase().startsWith(`${projectId.toLowerCase()}.`) ||
    !storageBucket.toLowerCase().startsWith(`${projectId.toLowerCase()}.`)
  ) {
    return makeUnconfiguredResult(
      'emulator',
      appCheck,
      'INVALID_EMULATOR_CONFIG',
      'Emulator authDomain and storageBucket must belong to the configured demo-* project ID.'
    );
  }

  return {
    isConfigured: true,
    environment: 'emulator',
    source: 'emulator',
    config: {
      apiKey,
      authDomain,
      projectId,
      storageBucket,
      messagingSenderId,
      appId,
      firestoreDatabaseId: undefined,
    },
    emulator: {
      enabled: true,
      host,
      authPort: authPort.port,
      firestorePort: firestorePort.port,
      functionsPort: functionsPort.port,
    },
    appCheck,
    missingKeys: [],
    errorCode: null,
    error: null,
  };
}

/**
 * Pure, deterministic Firebase runtime configuration resolver with strict environment isolation:
 * - Production requires all 6 explicit non-placeholder `VITE_FIREBASE_*` keys and forbids
 *   applet-config fallback, emulator mode, demo/sandbox project IDs, and App Check debug tokens.
 * - Unknown/unspecified build environments fail closed as `production`.
 * - Emulator mode must be explicitly enabled in non-production, binds strictly to local loopback
 *   hosts, and requires an explicit `demo-*` project ID.
 * - Applet fallback never activates implicitly; it is only allowed in non-production (`development`
 *   or `test`) when `VITE_ALLOW_APPLET_CONFIG_FALLBACK="true"` is explicitly set and no
 *   `VITE_FIREBASE_*` variables are present.
 */
export function resolveFirebaseConfig(
  env: RawFirebaseEnv,
  fallbackConfig?: RawAppletConfig | null
): ResolvedFirebaseConfig {
  const envResolution = resolveTargetEnvironment(env);
  const appCheck = resolveAppCheckConfig(env, envResolution.environment);

  const disabledFlag = parseStrictBooleanFlag(env.VITE_FIREBASE_DISABLED, 'VITE_FIREBASE_DISABLED');
  if (!disabledFlag.valid) {
    return makeUnconfiguredResult(
      envResolution.environment,
      appCheck,
      'INVALID_CONFIG_VALUE',
      disabledFlag.error!
    );
  }
  if (disabledFlag.value) {
    return makeUnconfiguredResult(
      envResolution.environment,
      appCheck,
      'FIREBASE_DISABLED',
      'Firebase integration is explicitly disabled via VITE_FIREBASE_DISABLED=true.',
      ['VITE_FIREBASE_DISABLED=true']
    );
  }

  if (!envResolution.valid) {
    return makeUnconfiguredResult(
      envResolution.environment,
      appCheck,
      envResolution.errorCode!,
      envResolution.error!
    );
  }

  const { environment, emulatorsRequested, allowAppletFallback } = envResolution;

  if (emulatorsRequested) {
    return resolveEmulatorModeConfig(env, appCheck);
  }

  const envCandidate: RawAppletConfig = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    firestoreDatabaseId: env.VITE_FIREBASE_DATABASE_ID,
  };

  // Detect any raw (pre-placeholder-stripping) env input so partial or placeholder-only
  // environment configuration never silently falls through to a fallback config.
  const hasAnyRawEnvValue = Object.values(envCandidate).some((v) => cleanRawString(v).length > 0);
  if (hasAnyRawEnvValue) {
    const envCheck = validateCandidate(envCandidate, environment);
    if (envCheck.valid && envCheck.config) {
      return {
        isConfigured: true,
        environment,
        source: 'env',
        config: envCheck.config,
        emulator: disabledEmulatorConfig(),
        appCheck,
        missingKeys: [],
        errorCode: null,
        error: null,
      };
    }
    return makeUnconfiguredResult(
      environment,
      appCheck,
      envCheck.errorCode ?? 'PARTIAL_ENV_CONFIG',
      envCheck.error ?? 'Incomplete or invalid Firebase environment configuration.',
      envCheck.missingKeys
    );
  }

  // Production and preview NEVER permit applet-config fallback.
  if (environment === 'production' || environment === 'preview') {
    return makeUnconfiguredResult(
      environment,
      appCheck,
      'MISSING_PRODUCTION_CONFIG',
      `Firebase is not configured for ${environment}. Provide all required VITE_FIREBASE_* environment variables; sandbox/applet fallback is disabled.`,
      [...REQUIRED_CORE_KEYS]
    );
  }

  // Non-production (development/test) only uses applet fallback when explicitly opted in.
  if (allowAppletFallback && fallbackConfig) {
    const fallbackCheck = validateCandidate(fallbackConfig, environment);
    if (fallbackCheck.valid && fallbackCheck.config) {
      return {
        isConfigured: true,
        environment,
        source: 'applet-config',
        config: fallbackCheck.config,
        emulator: disabledEmulatorConfig(),
        appCheck,
        missingKeys: [],
        errorCode: null,
        error: null,
      };
    }
    return makeUnconfiguredResult(
      environment,
      appCheck,
      fallbackCheck.errorCode ?? 'INVALID_CONFIG_VALUE',
      fallbackCheck.error ?? 'Explicit applet fallback configuration is incomplete or invalid.',
      fallbackCheck.missingKeys
    );
  }

  return makeUnconfiguredResult(
    environment,
    appCheck,
    'MISSING_CONFIG',
    `Firebase is not configured for ${environment}. Configure VITE_FIREBASE_* variables or enable local emulator mode (VITE_USE_FIREBASE_EMULATORS=true with a demo-* project ID).`,
    [...REQUIRED_CORE_KEYS]
  );
}

/**
 * Throws a clear, non-sensitive `FirebaseConfigurationError` if the resolved configuration
 * is invalid or incomplete.
 */
export function assertValidFirebaseConfig(resolved: ResolvedFirebaseConfig): FirebaseRuntimeConfig {
  if (!resolved.isConfigured || !resolved.config) {
    throw new FirebaseConfigurationError(
      resolved.errorCode ?? 'MISSING_CONFIG',
      resolved.environment,
      resolved.error ?? 'Firebase configuration is missing or invalid for this environment.'
    );
  }
  return resolved.config;
}

const runtimeEnv: RawFirebaseEnv =
  typeof import.meta !== 'undefined' && import.meta.env
    ? {
        VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
        VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
        VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
        VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
        VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
        VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
        VITE_FIREBASE_DATABASE_ID: import.meta.env.VITE_FIREBASE_DATABASE_ID,
        VITE_FIREBASE_DISABLED: import.meta.env.VITE_FIREBASE_DISABLED,
        VITE_APP_ENV: import.meta.env.VITE_APP_ENV,
        VITE_ALLOW_APPLET_CONFIG_FALLBACK: import.meta.env.VITE_ALLOW_APPLET_CONFIG_FALLBACK,
        VITE_USE_FIREBASE_EMULATORS: import.meta.env.VITE_USE_FIREBASE_EMULATORS,
        VITE_FIREBASE_EMULATOR_HOST: import.meta.env.VITE_FIREBASE_EMULATOR_HOST,
        VITE_FIREBASE_AUTH_EMULATOR_PORT: import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_PORT,
        VITE_FIREBASE_FIRESTORE_EMULATOR_PORT: import.meta.env.VITE_FIREBASE_FIRESTORE_EMULATOR_PORT,
        VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT: import.meta.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT,
        VITE_FIREBASE_FUNCTIONS_REGION: import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION,
        VITE_FIREBASE_APP_CHECK_SITE_KEY: import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY,
        VITE_FIREBASE_APP_CHECK_PROVIDER: import.meta.env.VITE_FIREBASE_APP_CHECK_PROVIDER,
        VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN: import.meta.env.VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN,
        MODE: import.meta.env.MODE,
        PROD: import.meta.env.PROD,
        DEV: import.meta.env.DEV,
      }
    : {};

const runtimeMode = (runtimeEnv.MODE ?? '').toLowerCase();
const devFallbackConfig: RawAppletConfig | null =
  runtimeEnv.PROD === true || runtimeMode === 'production' || runtimeMode === 'preview'
    ? null
    : ((appletConfig as RawAppletConfig | null) ?? null);

export const resolvedFirebaseConfig: ResolvedFirebaseConfig = resolveFirebaseConfig(
  runtimeEnv,
  devFallbackConfig
);

export function isFirebaseConfigured(): boolean {
  return resolvedFirebaseConfig.isConfigured;
}

export function getFirebaseConfigError(): string | null {
  return resolvedFirebaseConfig.error;
}
