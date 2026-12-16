import cron from 'node-cron';
import { runCheckin } from './checkin';
import { config } from './config';
import { log } from './logger';
import { LoginError } from './login';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function runWithRetry(): Promise<boolean> {
  for (let attempt = 1; attempt <= config.maxAttempts; attempt++) {
    try {
      log.info(`Check-in attempt ${attempt}/${config.maxAttempts}`);
      await runCheckin();
      return true;
    } catch (err) {
      log.error(err instanceof Error ? err.message : String(err));
      if (err instanceof LoginError) {
        log.info('Not retrying: repeated login attempts get the account rate-limited.');
        return false;
      }
      if (attempt < config.maxAttempts) {
        const delay = config.retryBaseDelayMs * attempt;
        log.info(`Retrying in ${delay / 1000}s...`);
        await sleep(delay);
      }
    }
  }
  return false;
}

async function main(): Promise<void> {
  if (process.argv.includes('--once')) {
    const ok = await runWithRetry();
    process.exit(ok ? 0 : 1);
  }

  if (!cron.validate(config.cronSchedule)) {
    log.error(`Invalid CRON_SCHEDULE: "${config.cronSchedule}"`);
    process.exit(1);
  }

  let running = false;
  const job = async () => {
    if (running) {
      log.warn('Previous run still in progress, skipping this tick.');
      return;
    }
    running = true;
    try {
      await runWithRetry();
    } finally {
      running = false;
    }
  };

  cron.schedule(config.cronSchedule, job, { timezone: config.timezone });
  log.info(`Scheduler started: "${config.cronSchedule}" (${config.timezone}).`);
  if (config.runOnStart) await job();
}

main().catch((err) => {
  log.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});
