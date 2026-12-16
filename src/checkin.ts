import { Page } from 'playwright';
import { ApiResponse, getSignInfo, loadSignPage, RETCODE, sign, SIGN_PATTERN, SignInfo } from './api';
import { debugStep, hasAuthCookies, holdWindowIfDebug, openSession, saveSession, screenshot } from './browser';
import { config } from './config';
import { dismissOverlays, login } from './login';
import { log } from './logger';

export type CheckinOutcome = 'signed' | 'already_signed';

export class CheckinError extends Error {}

function describe(res: ApiResponse<unknown>): string {
  return `retcode=${res.retcode} ${res.message}`;
}

async function ensureLoggedIn(page: Page): Promise<SignInfo> {
  if (await hasAuthCookies(page.context())) {
    const info = await loadSignPage(page);
    if (info.retcode === RETCODE.OK && info.data) return info.data;
    log.warn(`Saved session rejected (${describe(info)}). Logging in again.`);
  } else {
    log.info('No session cookies found.');
  }

  await login(page);
  await saveSession(page.context());
  await debugStep(page, 'after_login');

  const info = await loadSignPage(page);
  if (info.retcode !== RETCODE.OK || !info.data) {
    throw new CheckinError(`Still not authorised after login: ${describe(info)}`);
  }
  return info.data;
}

/** Fallback when the API call is refused: click today's highlighted tile, like a person would. */
async function signViaUi(page: Page): Promise<void> {
  log.warn("Falling back to clicking today's reward tile.");
  await dismissOverlays(page);
  const tile = page.locator('[class*="actived-day"]').first();
  if (!(await tile.isVisible({ timeout: 10_000 }).catch(() => false))) {
    await screenshot(page, 'ui_tile_not_found');
    throw new CheckinError("Today's reward tile was not found on the page.");
  }
  const signResponse = page.waitForResponse((r) => SIGN_PATTERN.test(r.url()), { timeout: 15_000 }).catch(() => null);
  await tile.click();
  const response = await signResponse;
  if (response) {
    const body = (await response.json().catch(() => null)) as ApiResponse<unknown> | null;
    if (body) log.info(`UI sign response: ${describe(body)}`);
  }
}

async function performCheckin(page: Page): Promise<CheckinOutcome> {
  const before = await ensureLoggedIn(page);
  await dismissOverlays(page);
  await debugStep(page, 'sign_page');

  if (before.is_sign) {
    log.info(`Already signed today (${before.today}). Total days this month: ${before.total_sign_day}.`);
    return 'already_signed';
  }

  const result = await sign(page);
  log.info(`Sign API response: ${describe(result)}`);
  if (result.retcode === RETCODE.ALREADY_SIGNED) return 'already_signed';

  const risky = result.data?.gt_result?.is_risk === true;
  if (result.retcode !== RETCODE.OK || risky) {
    if (risky) log.warn('HoYoLAB asked for a captcha on sign.');
    await signViaUi(page);
  }

  const after = await getSignInfo(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await debugStep(page, 'after_sign');
  if (after.retcode === RETCODE.OK && after.data?.is_sign) {
    log.info(`Signed in for ${after.data.today}. Total days this month: ${after.data.total_sign_day}.`);
    return 'signed';
  }
  await screenshot(page, 'sign_not_confirmed');
  throw new CheckinError(`Check-in not confirmed: ${describe(after)}`);
}

export async function runCheckin(): Promise<CheckinOutcome> {
  const { page, browser, context } = await openSession(config.headless);
  try {
    return await performCheckin(page);
  } finally {
    await saveSession(context).catch((err) => {
      log.warn(`Could not save session: ${err instanceof Error ? err.message : String(err)}`);
    });
    await holdWindowIfDebug();
    await browser.close();
  }
}
