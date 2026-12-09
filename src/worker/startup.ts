import type { DatabaseConnection } from '../db/client.js';

const TRANSIENT_CODES = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'CONNECT_TIMEOUT',
  'CONNECTION_CLOSED',
  'CONNECTION_ENDED',
  'CONNECTION_DESTROYED',
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '08007',
  '08P01',
  '53300',
  '57P01',
  '57P02',
  '57P03',
  '40001',
  '40P01',
]);

const KNOWN_CODES = new Set([
  ...TRANSIENT_CODES,
  '28P01',
  '28000',
  '42501',
  '42P01',
  '42703',
  '23505',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

const MAX_ERROR_NODES = 16;
const MAX_ERROR_DEPTH = 8;
const MAX_AGGREGATE_ERRORS = 8;
const RETRY_DELAYS_MS = [5_000, 15_000] as const;
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

export interface SafeWorkerError {
  code: string;
  retryable: boolean;
}

/**
 * Return only an allowlisted error code and its retry classification.
 * Messages, stacks, queries, parameters, addresses and connection strings must
 * never cross this logging boundary.
 */
export function safeWorkerError(error: unknown): SafeWorkerError {
  const pending: Array<{ value: unknown; depth: number }> = [{ value: error, depth: 0 }];
  const seen = new Set<unknown>();
  const codes: string[] = [];
  let visited = 0;

  while (pending.length > 0 && visited < MAX_ERROR_NODES) {
    const next = pending.shift()!;
    if (!next.value || typeof next.value !== 'object' || seen.has(next.value)) continue;
    seen.add(next.value);
    visited += 1;

    const row = next.value as { code?: unknown; cause?: unknown; errors?: unknown[] };
    if (typeof row.code === 'string' && KNOWN_CODES.has(row.code)) codes.push(row.code);
    if (next.depth >= MAX_ERROR_DEPTH) continue;
    if (row.cause) pending.push({ value: row.cause, depth: next.depth + 1 });
    if (Array.isArray(row.errors)) {
      for (const child of row.errors.slice(0, MAX_AGGREGATE_ERRORS)) {
        pending.push({ value: child, depth: next.depth + 1 });
      }
    }
  }

  // A permanent code anywhere in a nested error wins over a transient wrapper.
  const code = codes.find((candidate) => !TRANSIENT_CODES.has(candidate))
    ?? codes.at(-1)
    ?? 'unknown_error';
  return { code, retryable: TRANSIENT_CODES.has(code) };
}

export async function closeWorkerConnection(
  connection: DatabaseConnection,
  context: { phase: 'startup' | 'shutdown'; attempt: number | null } = {
    phase: 'shutdown',
    attempt: null,
  },
): Promise<void> {
  try {
    await connection.close({ timeout: 2 });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'worker_connection_close_failed',
      ...context,
      ...safeWorkerError(error),
      retryInMs: null,
    }));
  }
}

/** Retry only the idempotent startup/enqueue phase, never processing jobs. */
export async function startWorkerDatabase<T>(
  create: () => DatabaseConnection,
  initialize: (connection: DatabaseConnection) => Promise<T>,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<{ connection: DatabaseConnection; result: T }> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let connection: DatabaseConnection | undefined;
    try {
      connection = create();
      const result = await initialize(connection);
      if (attempt > 1) {
        console.info(JSON.stringify({
          event: 'worker_startup_recovered',
          phase: 'startup',
          attempt,
        }));
      }
      return { connection, result };
    } catch (error) {
      if (connection) await closeWorkerConnection(connection, { phase: 'startup', attempt });
      const safe = safeWorkerError(error);
      const retry = safe.retryable && attempt < MAX_ATTEMPTS;
      const retryInMs = retry ? RETRY_DELAYS_MS[attempt - 1]! : null;
      console.error(JSON.stringify({
        event: 'worker_startup_failed',
        phase: 'startup',
        attempt,
        maxAttempts: MAX_ATTEMPTS,
        ...safe,
        retryInMs,
      }));
      if (!retry || retryInMs === null) throw error;
      await sleep(retryInMs);
    }
  }

  throw new Error('worker startup exhausted without a result');
}
