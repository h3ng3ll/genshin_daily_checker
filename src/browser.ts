import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { AUTH_COOKIES, config } from './config';
import { log } from './logger';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const API_HOSTS = /hoyolab\.com|hoyoverse\.com/;
const SENSITIVE_PATHS = /passport|login/i;

export interface Session {
  browser: Browser;
  context: BrowserContext;
  page: Page;
}

export async function openSession(headless: boolean): Promise<Session> {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const browser = await chromium.launch({
    headless,
    slowMo: config.debug ? config.debugSlowMoMs : 0,
    args: ['--disable-blink-features=AutomationControlled'],
  });
  const hasState = fs.existsSync(config.storageStatePath);
  const context = await browser.newContext({
    userAgent: USER_AGENT,
    locale: 'en-US',
    viewport: { width: 1366, height: 900 },
    storageState: hasState ? config.storageStatePath : undefined,
  });
  if (hasState) log.info('Loaded saved session.');
  await injectEnvCookies(context);
  const page = await context.newPage();
  if (config.debug) attachNetworkLog(page);
  return { browser, context, page };
}

/** Debug only: logs every HoYoLAB API call and its retcode. Login bodies are never printed. */
function attachNetworkLog(page: Page): void {
  log.info('DEBUG mode: visible browser, network log and step screenshots enabled.');
  page.on('response', async (response) => {
    const request = response.request();
    if (!['fetch', 'xhr'].includes(request.resourceType())) return;
    const url = response.url();
    if (!API_HOSTS.test(url) || /log-upload|apmplus|mi18n/.test(url)) return;
    let detail = '';
    try {
      const body = (await response.json()) as { retcode?: number; message?: string; data?: unknown };
      detail = `retcode=${body.retcode} ${body.message ?? ''}`;
      if (!SENSITIVE_PATHS.test(url) && /\/event\/sol\//.test(url)) {
        detail += ` data=${JSON.stringify(body.data).slice(0, 200)}`;
      }
    } catch {
      /* not JSON */
    }
    log.info(`[net] ${request.method()} ${response.status()} ${url.split('?')[0]} ${detail}`);
  });
}

async function injectEnvCookies(context: BrowserContext): Promise<void> {
  const { ltokenV2, ltuidV2, ltmidV2 } = config.cookies;
  if (!ltokenV2 || !ltuidV2) return;
  const base = { domain: '.hoyolab.com', path: '/', secure: true, sameSite: 'Lax' as const };
  const cookies = [
    { ...base, name: 'ltoken_v2', value: ltokenV2, httpOnly: true },
    { ...base, name: 'ltuid_v2', value: ltuidV2, httpOnly: false },
  ];
  if (ltmidV2) cookies.push({ ...base, name: 'ltmid_v2', value: ltmidV2, httpOnly: false });
  await context.addCookies(cookies);
  log.info('Injected session cookies from environment.');
}

export async function hasAuthCookies(context: BrowserContext): Promise<boolean> {
  const cookies = await context.cookies('https://act.hoyolab.com');
  return AUTH_COOKIES.every((name) => cookies.some((c) => c.name === name && c.value));
}

export async function saveSession(context: BrowserContext): Promise<void> {
  await context.storageState({ path: config.storageStatePath });
  log.info(`Session saved to ${config.storageStatePath}`);
}

export async function screenshot(page: Page, name: string): Promise<void> {
  try {
    fs.mkdirSync(config.debugDir, { recursive: true });
    const file = path.join(config.debugDir, `${Date.now()}_${name}.png`);
    await page.screenshot({ path: file, fullPage: true });
    log.info(`Screenshot: ${file}`);
  } catch (err) {
    log.warn(`Could not take screenshot: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Debug only: screenshot of a named step. */
export async function debugStep(page: Page, name: string): Promise<void> {
  if (config.debug) await screenshot(page, `step_${name}`);
}

/** Debug only: keeps the window open so you can look at the result. */
export async function holdWindowIfDebug(): Promise<void> {
  if (!config.debug) return;
  if (!process.stdin.isTTY) {
    log.info(`DEBUG: keeping the browser open for ${config.debugHoldMs / 60_000} min.`);
    await new Promise((resolve) => setTimeout(resolve, config.debugHoldMs));
    return;
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await new Promise<void>((resolve) => rl.question('DEBUG: press Enter to close the browser... ', () => resolve()));
  rl.close();
}
