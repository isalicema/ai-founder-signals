/**
 * Worker 主入口。GitHub Actions 每天调一次，也可以本地手动跑。
 *
 *   npx tsx tools/worker.ts            # 排当日 discover + 跑到队列排空
 *   npx tsx tools/worker.ts --no-enqueue   # 只消费现有队列，不新排任务
 *   npx tsx tools/worker.ts --max-jobs 5   # 小步试跑
 */
import { fileURLToPath } from 'node:url';

try { process.loadEnvFile(fileURLToPath(new URL('../.env.local', import.meta.url))); } catch { /* 可选 */ }

import { createDatabaseConnection } from '../src/db/client.js';
import type { DatabaseConnection } from '../src/db/client.js';
import { runWorker, enqueueDailyDiscover, today } from '../src/worker/run.js';
import { closeWorkerConnection, safeWorkerError, startWorkerDatabase } from '../src/worker/startup.js';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string, fallback: number) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
};

for (const [name, hint] of [
  ['SUPABASE_DB_URL', '数据库连接串'],
  ['DEEPSEEK_API_KEY', 'DeepSeek key（或设 AFS_LLM_PROVIDER=anthropic）'],
] as const) {
  if (!process.env[name]?.trim() && !(name === 'DEEPSEEK_API_KEY' && process.env.AFS_LLM_PROVIDER === 'anthropic')) {
    console.error(`❌ 缺少 ${name}（${hint}）——请在 .env.local 里配置`);
    process.exit(1);
  }
}

let connection: DatabaseConnection | undefined;
const discoverDay = today();
let phase: 'startup' | 'process' = 'startup';
try {
  const started = await startWorkerDatabase(
    () => createDatabaseConnection({ maxConnections: 2 }),
    async (candidate) => {
      await candidate.sql`select 1`;
      return flag('--no-enqueue')
        ? null
        : enqueueDailyDiscover(candidate.db, candidate.sql, discoverDay);
    },
  );
  connection = started.connection;
  if (started.result) {
    console.log(`已排 ${started.result.queued} 个 discover 任务`);
    if (started.result.skipped.length > 0) {
      console.log(`跳过 ${started.result.skipped.length} 个暂无适配器的信源`);
    }
  }
  phase = 'process';
  const report = await runWorker(connection.db, connection.sql, {
    maxJobs: value('--max-jobs', 200),
    budgetMs: value('--budget-min', 20) * 60 * 1000,
  });
  console.log(`\n认领 ${report.claimed} · 完成 ${report.completed} · 失败 ${report.failed} · 停因 ${report.stoppedBy}`);
  for (const [k, v] of Object.entries(report.outcomes).sort()) console.log(`  ${k}: ${v}`);
  console.log(`\n${report.usage}`);
  if (report.failed > 0) process.exitCode = 1;
} catch (error) {
  console.error(JSON.stringify({
    event: 'worker_failed',
    phase,
    attempt: phase === 'process' ? 1 : null,
    ...safeWorkerError(error),
    retryInMs: null,
  }));
  process.exitCode = 1;
} finally {
  if (connection) await closeWorkerConnection(connection);
}
