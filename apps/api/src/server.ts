import { matchExtractedDrafts } from './modules/applications/extracted-drafts.js';
import { buildApp } from './app.js';
import { env } from './config/env.js';

async function start() {
  const app = await buildApp();

  let timer: NodeJS.Timeout | undefined;
  let stopping = false;
  let active: Promise<void> | undefined;
  const matchDrafts = async () => {
    try {
      const failures = await matchExtractedDrafts(app.prisma);
      if (failures) app.log.warn({ failures }, 'Some draft matches were skipped or deferred');
    } catch {
      app.log.warn('Could not check extracted drafts. Will retry.');
    } finally {
      if (!stopping) timer = setTimeout(() => { active = matchDrafts(); }, 5000);
    }
  };

  const shutdown = async (signal: string) => {
    stopping = true;
    clearTimeout(timer);
    await active;
    app.log.info(`Received ${signal}, closing server gracefully...`);
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    const address = await app.listen({ port: env.PORT, host: env.HOST });
    active = matchDrafts();
    app.log.info(`Scholaris API server running at ${address}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
