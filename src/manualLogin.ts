import { openSession, saveSession } from './browser';
import { config } from './config';
import { openLoginFrame, verifyLoginResponse } from './login';
import { log } from './logger';

/**
 * One-off login in a visible browser, for when HoYoLAB shows a captcha.
 * Credentials are pre-filled from .env if present; you solve the captcha and submit.
 */
async function main(): Promise<void> {
  const { browser, context, page } = await openSession(false);
  try {
    const frame = await openLoginFrame(page);
    if (config.email) {
      await frame.locator('input[name="username"], input[type="email"], input[type="text"]').first().fill(config.email);
    }
    if (config.password) {
      await frame.locator('input[type="password"]').first().fill(config.password);
    }
    log.info(`Finish the login in the browser window (you have ${config.manualLoginTimeoutMs / 60_000} min)...`);
    const response = await page.waitForResponse(
      async (r) => {
        if (!config.loginApiPattern.test(r.url())) return false;
        const body = (await r.json().catch(() => null)) as { retcode?: number } | null;
        return body?.retcode === 0;
      },
      { timeout: config.manualLoginTimeoutMs },
    );
    await verifyLoginResponse(page, response);
    await saveSession(context);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  log.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
