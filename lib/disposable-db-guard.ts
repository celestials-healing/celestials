export const SAFE_DISPOSABLE_DB_NAME_RE = /^celestials_temp_test_[a-z0-9_]+$/;
export const LOOPBACK_DB_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
export const PROTECTED_DB_NAMES = new Set([
  'celestials',
  'celestials2',
  'production',
  'prod',
  'staging',
  'admin',
  'local',
  'config',
]);
const FORBIDDEN_DB_NAME_SUBSTRINGS = [
  'prod',
  'production',
  'staging',
  'celestials2',
  'admin',
  'local',
  'config',
];

export function extractMongoDbName(uri: string): string | null {
  try {
    const parsed = new URL(uri);
    const dbName = parsed.pathname.replace(/^\/+/, '');
    return dbName || null;
  } catch {
    return null;
  }
}

export function redactMongoDbIdentity(uri: string): string {
  try {
    const parsed = new URL(uri);
    const dbName = parsed.pathname.replace(/^\/+/, '') || '<missing>';
    const portPart = parsed.port ? `:${parsed.port}` : '';
    return `${parsed.protocol}//${parsed.hostname}${portPart}/${dbName}`;
  } catch {
    return '<invalid-uri>';
  }
}

/**
 * Strictly validates that an explicit disposable MongoDB URI targets only a local,
 * single-host, credential-free loopback instance with a dedicated temporary database name.
 * Never falls back to MONGODB_URI and refuses URIs matching any configured MONGODB_URI database.
 */
export function validateDisposableDbUri(
  rawUri: unknown,
  primaryEnvUri: string = ''
): { ok: true; uri: string; dbName: string; host: string; redacted: string } | { ok: false; reason: string } {
  if (typeof rawUri !== 'string') {
    return { ok: false, reason: 'Disposable URI must be provided explicitly via DISPOSABLE_MONGODB_URI' };
  }

  const trimmed = rawUri.trim();
  if (!trimmed || /[\s\x00-\x1f\x7f]/.test(trimmed)) {
    return { ok: false, reason: 'Disposable URI is empty or contains invalid characters' };
  }

  if (trimmed.toLowerCase().startsWith('mongodb+srv://')) {
    return { ok: false, reason: 'mongodb+srv:// URIs are forbidden for disposable database tests' };
  }

  // Reject multi-host seed lists even before URL parsing
  const schemeEnd = trimmed.indexOf('://');
  if (schemeEnd === -1) {
    return { ok: false, reason: 'Disposable URI must include mongodb:// scheme' };
  }
  const afterScheme = trimmed.slice(schemeEnd + 3);
  const authority = afterScheme.split(/[/?#]/, 1)[0] || '';
  if (authority.includes(',') || authority.includes('@')) {
    return { ok: false, reason: 'Disposable URI must be a single loopback host without credentials' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Disposable URI is malformed' };
  }

  if (parsed.protocol !== 'mongodb:') {
    return { ok: false, reason: 'Disposable URI must use mongodb:// protocol' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Disposable URI must not include credentials' };
  }

  if (parsed.search || parsed.hash) {
    return { ok: false, reason: 'Disposable URI must not include query options or fragments' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!LOOPBACK_DB_HOSTS.has(hostname)) {
    return { ok: false, reason: 'Disposable URI must target a loopback host only' };
  }

  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (!SAFE_DISPOSABLE_DB_NAME_RE.test(dbName) || dbName.includes('/')) {
    return { ok: false, reason: 'Disposable DB name must match celestials_temp_test_[a-z0-9_]+' };
  }

  const lowerDb = dbName.toLowerCase();
  if (
    PROTECTED_DB_NAMES.has(lowerDb) ||
    FORBIDDEN_DB_NAME_SUBSTRINGS.some((word) => lowerDb.includes(word))
  ) {
    return {
      ok: false,
      reason: 'Disposable DB name cannot use or resemble protected/production/system databases',
    };
  }

  if (primaryEnvUri) {
    const primaryDbName = extractMongoDbName(primaryEnvUri);
    if (primaryDbName && primaryDbName.toLowerCase() === lowerDb) {
      return { ok: false, reason: 'Disposable DB name must not match MONGODB_URI database' };
    }
  }

  return {
    ok: true,
    uri: trimmed,
    dbName,
    host: hostname,
    redacted: redactMongoDbIdentity(trimmed),
  };
}

export function resolveDisposableTestExecutionConfig(
  env: NodeJS.ProcessEnv
):
  | { enabled: true; uri: string; dbName: string; host: string; redacted: string }
  | { enabled: false; reason: string } {
  if (env.CELESTIALS_RUN_DISPOSABLE_DB_TESTS !== '1') {
    return { enabled: false, reason: 'CELESTIALS_RUN_DISPOSABLE_DB_TESTS=1 not set' };
  }

  const result = validateDisposableDbUri(env.DISPOSABLE_MONGODB_URI, env.MONGODB_URI || '');
  if (!result.ok) {
    return { enabled: false, reason: result.reason };
  }

  return {
    enabled: true,
    uri: result.uri,
    dbName: result.dbName,
    host: result.host,
    redacted: result.redacted,
  };
}

export function isSafeToDropDisposableDatabase(input: {
  createdSafely: boolean;
  readyState: number;
  connectedDbName: string;
  connectedHost: string;
  expectedDbName: string;
}): boolean {
  if (!input.createdSafely || input.readyState !== 1) {
    return false;
  }
  if (!SAFE_DISPOSABLE_DB_NAME_RE.test(input.connectedDbName)) {
    return false;
  }
  const lowerConnected = input.connectedDbName.toLowerCase();
  if (
    PROTECTED_DB_NAMES.has(lowerConnected) ||
    FORBIDDEN_DB_NAME_SUBSTRINGS.some((word) => lowerConnected.includes(word))
  ) {
    return false;
  }
  if (input.connectedDbName !== input.expectedDbName) {
    return false;
  }
  if (!LOOPBACK_DB_HOSTS.has(input.connectedHost.toLowerCase())) {
    return false;
  }
  return true;
}
