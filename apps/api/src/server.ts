import { recoverInterruptedJobs } from './modules/automation/job-recovery.js';
import { matchExtractedDrafts } from './modules/applications/extracted-drafts.js';
import { buildApp } from './app.js';
import { env } from './config/env.js';

async function start() {
  const app = await buildApp();

  let stopping = false;
  const loops: Array<{ timer?: NodeJS.Timeout; active?: Promise<void> }> = [];
  function repeat(interval: number, task: () => Promise<void>, failure: string) {
    const loop: (typeof loops)[number] = {};
    loops.push(loop);
    const run = () => {
      loop.active = task().catch(() => app.log.warn(failure)).finally(() => {
        if (!stopping) loop.timer = setTimeout(run, interval);
      });
    };
    run();
  }

  const shutdown = async (signal: string) => {
    stopping = true;
    for (const loop of loops) clearTimeout(loop.timer);
    await Promise.all(loops.map(loop => loop.active));
    app.log.info(`Received ${signal}, closing server gracefully...`);
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    const address = await app.listen({ port: env.PORT, host: env.HOST });
    repeat(5000, async () => {
      const failures = await matchExtractedDrafts(app.prisma);
      if (failures) app.log.warn({ failures }, 'Some draft matches were skipped or deferred');
    }, 'Could not check extracted drafts. Will retry.');
    repeat(30000, async () => {
      const counts = await recoverInterruptedJobs(app.prisma);
      if (counts.deferred) app.log.warn(counts, 'Some automation recoveries were deferred');
      else if (counts.released || counts.dispatched) app.log.info(counts, 'Recovered interrupted automation');
    }, 'Could not check interrupted automation jobs. Will retry.');
    app.log.info(`Scholaris API server running at ${address}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
