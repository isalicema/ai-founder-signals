import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection } from '../src/db/client.js';
import { safeWorkerError, startWorkerDatabase } from '../src/worker/startup.js';

afterEach(() => vi.restoreAllMocks());

function wrappedError(code: string): Error {
  return new Error('sensitive database detail', {
    cause: Object.assign(new Error('sensitive network detail'), { code }),
  });
}

function setup() {
  const connections: DatabaseConnection[] = [];
  const create = vi.fn(() => {
    const connection = {
      close: vi.fn(async () => undefined),
    } as unknown as DatabaseConnection;
    connections.push(connection);
    return connection;
  });
  const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const infoLog = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  const sleep = vi.fn(async () => undefined);
  return { connections, create, errorLog, infoLog, sleep };
}

describe('bounded worker startup', () => {
  it('recreates connections, closes failures and recovers on the third attempt', async () => {
    const test = setup();
    const initialize = vi.fn()
      .mockRejectedValueOnce(wrappedError('CONNECT_TIMEOUT'))
      .mockRejectedValueOnce(wrappedError('ECONNRESET'))
      .mockResolvedValue({ queued: 2 });

    const result = await startWorkerDatabase(test.create, initialize, test.sleep);

    expect(result.connection).toBe(test.connections[2]);
    expect(test.sleep.mock.calls).toEqual([[5_000], [15_000]]);
    expect(test.connections[0]!.close).toHaveBeenCalledWith({ timeout: 2 });
    expect(test.connections[1]!.close).toHaveBeenCalledWith({ timeout: 2 });
    expect(test.connections[2]!.close).not.toHaveBeenCalled();
    expect(test.infoLog).toHaveBeenCalledWith(expect.stringContaining('worker_startup_recovered'));
    expect(JSON.stringify(test.errorLog.mock.calls)).not.toMatch(/sensitive|database|network/);
  });

  it('stops after three transient failures', async () => {
    const test = setup();
    const initialize = vi.fn().mockRejectedValue(wrappedError('ENOTFOUND'));

    await expect(startWorkerDatabase(test.create, initialize, test.sleep)).rejects.toThrow();

    expect(initialize).toHaveBeenCalledTimes(3);
    expect(test.sleep.mock.calls).toEqual([[5_000], [15_000]]);
    for (const connection of test.connections) expect(connection.close).toHaveBeenCalledOnce();
  });

  it.each(['28P01', '42501', '42P01', 'untrusted_custom_code'])(
    'does not retry permanent or unknown error %s',
    async (code) => {
      const test = setup();
      const initialize = vi.fn().mockRejectedValue(wrappedError(code));

      await expect(startWorkerDatabase(test.create, initialize, test.sleep)).rejects.toThrow();

      expect(initialize).toHaveBeenCalledOnce();
      expect(test.sleep).not.toHaveBeenCalled();
      expect(JSON.stringify(test.errorLog.mock.calls)).not.toContain('sensitive');
    },
  );

  it('recognizes nested aggregate errors and bounds cyclic or deep causes', () => {
    expect(safeWorkerError(new AggregateError([wrappedError('EAI_AGAIN')]))).toEqual({
      code: 'EAI_AGAIN',
      retryable: true,
    });

    const cyclic: { cause?: unknown } = {};
    cyclic.cause = cyclic;
    expect(safeWorkerError(cyclic)).toEqual({ code: 'unknown_error', retryable: false });

    let deep: { cause?: unknown; code?: string } = { code: 'ECONNRESET' };
    for (let index = 0; index < 12; index += 1) deep = { cause: deep };
    expect(safeWorkerError(deep)).toEqual({ code: 'unknown_error', retryable: false });
  });

  it('does not let cleanup errors hide the original failure', async () => {
    const test = setup();
    const original = wrappedError('28P01');
    const create = () => ({
      close: async () => { throw wrappedError('ECONNRESET'); },
    }) as unknown as DatabaseConnection;

    await expect(startWorkerDatabase(create, async () => { throw original; }, test.sleep))
      .rejects.toBe(original);
    expect(test.sleep).not.toHaveBeenCalled();
  });
});
