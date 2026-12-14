import { Frame, Page, Response } from 'playwright';
import { config } from './config';
import { hasAuthCookies, screenshot } from './browser';
import { log } from './logger';

export class LoginError extends Error {}

const ACCOUNT_FRAME_URL = /account\.hoyolab\.com/;

/** Opens the HoYoLAB login dialog on the sign-in page and returns the account iframe. */
export async function openLoginFrame(page: Page): Promise<Frame> {
  await page.goto(config.signPageUrl, { waitUntil: 'domcontentloaded' });
  await dismissOverlays(page);

  const existing = await waitForAccountFrame(page, 3_000);
  if (existing) return existing;

  // Logged-out users get the login dialog when they open the avatar menu or tap a reward tile.
  const triggers = [
    page.locator('.mhy-hoyolab-account-block__avatar').first(),
    page.getByText(/^\s*log\s*in\s*$/i).first(),
    page.locator('[class*="actived-day"]').first(),
    page.locator('[class*="sign-item"]').first(),
  ];
  for (const trigger of triggers) {
    if (!(await trigger.isVisible().catch(() => false))) continue;
    await trigger.click({ timeout: 5_000 }).catch(() => undefined);
    const frame = await waitForAccountFrame(page, 8_000);
    if (frame) return frame;
  }
  await screenshot(page, 'login_dialog_not_found');
  throw new LoginError('Could not open the HoYoLAB login dialog.');
}

async function waitForAccountFrame(page: Page, timeoutMs: number): Promise<Frame | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const frame = page.frames().find((f) => ACCOUNT_FRAME_URL.test(f.url()));
    if (frame) {
      const password = frame.locator('input[type="password"]');
      if (await password.isVisible().catch(() => false)) return frame;
    }
    await page.waitForTimeout(500);
  }
  return null;
}

export async function dismissOverlays(page: Page): Promise<void> {
  // The event page shows an app-download guide modal and a cookie banner over the content.
  const overlays = [
    page.locator('[class*="guide-close"]').first(),
    page.locator('.mihoyo-cookie-tips__button').first(),
  ];
  for (const close of overlays) {
    await close.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
    if (await close.isVisible().catch(() => false)) await close.click().catch(() => undefined);
  }
}

/**
 * Logs in through the real login form. The page encrypts the password itself before it
 * calls webLoginByPassword, so we only fill the form and watch that response.
 */
export async function login(page: Page): Promise<void> {
  if (!config.email || !config.password) {
    throw new LoginError('HOYOLAB_EMAIL / HOYOLAB_PASSWORD are not set and there is no valid session.');
  }
  log.info('Logging in with email/password...');
  const frame = await openLoginFrame(page);

  const username = frame
    .locator('input[name="username"], input[type="email"], input[type="text"]')
    .first();
  await username.fill(config.email);
  await frame.locator('input[type="password"]').first().fill(config.password);

  const responsePromise = page.waitForResponse((r) => config.loginApiPattern.test(r.url()), {
    timeout: config.loginTimeoutMs,
  });
  await frame.getByRole('button', { name: /^\s*log\s*in\s*$/i }).first().click();

  let response: Response;
  try {
    response = await responsePromise;
  } catch {
    await screenshot(page, 'login_no_response');
    throw new LoginError('Login request was not sent (a captcha may have been shown before submit).');
  }
  await verifyLoginResponse(page, response);
}

export async function verifyLoginResponse(page: Page, response: Response): Promise<void> {
  const aigis = (await response.allHeaders())['x-rpc-aigis'];
  const body = (await response.json().catch(() => null)) as { retcode?: number; message?: string } | null;

  if (aigis || body?.retcode === -3101) {
    await screenshot(page, 'login_captcha');
    throw new LoginError(
      'HoYoLAB asked for a captcha. Run `npm run login:headed` locally once to log in by hand, ' +
        'or set HOYOLAB_LTOKEN_V2 / HOYOLAB_LTUID_V2 in .env.',
    );
  }
  if (body?.retcode !== 0) {
    await screenshot(page, 'login_failed');
    throw new LoginError(`Login failed: retcode=${body?.retcode} message=${body?.message}`);
  }
  // Give the browser a moment to store the Set-Cookie values.
  await page.waitForTimeout(1_000);
  if (!(await hasAuthCookies(page.context()))) {
    throw new LoginError('Login returned success but ltoken_v2/ltuid_v2 cookies were not set.');
  }
  log.info('Login succeeded.');
}
