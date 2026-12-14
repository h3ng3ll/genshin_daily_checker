import 'dotenv/config';
import path from 'node:path';

const ACT_ID = 'e202102251931481';

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Debug mode: visible browser, slowed down, network log, step screenshots, window kept open. */
const debug = bool(process.env.DEBUG, false) || process.argv.includes('--debug');

const dataDir = path.resolve(optional(process.env.DATA_DIR) ?? './data');

export const config = {
  actId: ACT_ID,
  signPageUrl: `https://act.hoyolab.com/ys/event/signin-sea-v3/index.html?act_id=${ACT_ID}`,
  apiBase: 'https://sg-act-public-api.hoyolab.com/event/sol',
  loginApiPattern: /\/account\/ma-passport\/api\/webLoginByPassword/,

  email: optional(process.env.HOYOLAB_EMAIL),
  password: optional(process.env.HOYOLAB_PASSWORD),
  cookies: {
    ltokenV2: optional(process.env.HOYOLAB_LTOKEN_V2),
    ltuidV2: optional(process.env.HOYOLAB_LTUID_V2),
    ltmidV2: optional(process.env.HOYOLAB_LTMID_V2),
  },

  cronSchedule: optional(process.env.CRON_SCHEDULE) ?? '10 16 * * *',
  timezone: optional(process.env.TZ) ?? 'UTC',
  runOnStart: bool(process.env.RUN_ON_START, true),
  debug,
  headless: debug ? false : bool(process.env.HEADLESS, true),
  debugSlowMoMs: 300,
  debugHoldMs: 10 * 60_000,

  maxAttempts: 3,
  retryBaseDelayMs: 60_000,
  loginTimeoutMs: 60_000,
  manualLoginTimeoutMs: 5 * 60_000,

  dataDir,
  storageStatePath: path.join(dataDir, 'storageState.json'),
  debugDir: path.join(dataDir, 'debug'),
};

export const AUTH_COOKIES = ['ltoken_v2', 'ltuid_v2'] as const;
