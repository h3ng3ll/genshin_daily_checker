import { Page } from 'playwright';
import { config } from './config';
import { log } from './logger';

export interface ApiResponse<T> {
  retcode: number;
  message: string;
  data: T | null;
}

export interface SignInfo {
  total_sign_day: number;
  today: string;
  is_sign: boolean;
  first_bind: boolean;
}

export interface SignResult {
  code?: string;
  gt_result?: { risk_code: number; gt: string; challenge: string; success: number; is_risk: boolean };
}

export const RETCODE = {
  OK: 0,
  NOT_LOGGED_IN: -100,
  TOO_MANY_REQUESTS: -1004,
  ALREADY_SIGNED: -5003,
} as const;

const INFO_PATTERN = /\/event\/sol\/info\?/;
export const SIGN_PATTERN = /\/event\/sol\/sign(\?|$)/;

/** Base URL of the check-in API. Read from the page's own traffic, so a host change is picked up. */
let apiBase = config.apiBase;

/**
 * Opens the sign-in page and reads the `info` response the page requests by itself.
 * Uses exactly the same host and headers as the real page.
 */
export async function loadSignPage(page: Page): Promise<ApiResponse<SignInfo>> {
  const infoResponse = page
    .waitForResponse((r) => INFO_PATTERN.test(r.url()), { timeout: 30_000 })
    .catch(() => null);
  await page.goto(config.signPageUrl, { waitUntil: 'domcontentloaded' });
  const response = await infoResponse;
  if (!response) {
    log.warn('The page did not request sign info; querying it directly.');
    return getSignInfo(page);
  }
  const url = new URL(response.url());
  apiBase = `${url.origin}/event/sol`;
  return (await response.json()) as ApiResponse<SignInfo>;
}

/** Runs fetch inside the act.hoyolab.com page, so cookies, Origin and Sec-Fetch match the real page. */
async function pageFetch<T>(page: Page, url: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<ApiResponse<T>> {
  return page.evaluate(
    async ({ url, method, body }) => {
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: {
          Accept: 'application/json, text/plain, */*',
          'Content-Type': 'application/json;charset=UTF-8',
          'x-rpc-signgame': 'hk4e',
          'x-rpc-lrsag': '',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return res.json();
    },
    { url, method: init.method, body: init.body },
  ) as Promise<ApiResponse<T>>;
}

export function getSignInfo(page: Page): Promise<ApiResponse<SignInfo>> {
  return pageFetch<SignInfo>(page, `${apiBase}/info?lang=en-us&act_id=${config.actId}`, { method: 'GET' });
}

export function sign(page: Page): Promise<ApiResponse<SignResult>> {
  return pageFetch<SignResult>(page, `${apiBase}/sign?lang=en-us`, {
    method: 'POST',
    body: { act_id: config.actId },
  });
}
