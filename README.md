# Genshin Daily Checker

Claims the Genshin Impact daily check-in reward on HoYoLAB
(`act_id=e202102251931481`). It uses Playwright for login and runs on a cron schedule in Docker.

## How it works
1. Loads the saved session (`data/storageState.json`), or the cookies from `.env`.
2. If the session is missing or expired, it logs in through the real HoYoLAB form with
   `HOYOLAB_EMAIL` / `HOYOLAB_PASSWORD`. The page encrypts the password itself, and the
   resulting `ltoken_v2` / `ltuid_v2` cookies last about a year. They are saved back to `data/`.
3. Calls `event/sol/info`, then `event/sol/sign`, through the logged-in browser context.
   If the API is refused, it clicks today's reward tile instead.

## Setup
```bash
cp .env.example .env   # fill in HOYOLAB_EMAIL and HOYOLAB_PASSWORD
```

### Run locally
```bash
npm install
npx playwright install chromium
npm run once            # single check-in
npm run debug           # single check-in in a visible browser (see below)
```

### Debug window mode
`npm run debug` (or `DEBUG=true`) does the following:
- opens a **visible** Chromium window, slowed down so you can follow each step
- logs every HoYoLAB API call with its `retcode` (`[net] ...` lines; login bodies are never printed)
- saves a screenshot of each step to `data/debug/` (`step_sign_page`, `step_after_sign`, ...)
- keeps the window open at the end until you press **Enter**

Debug mode needs a screen, so run it locally, not in Docker.

### Docker (scheduled)
```bash
docker compose up -d --build        # runs on CRON_SCHEDULE (default 16:10 UTC daily)
docker compose logs -f
docker compose run --rm checker --once   # one-off run
```
Or use host cron instead of the built-in scheduler:
```
10 16 * * * cd /path/to/genshin_daily_checker && docker compose run --rm checker --once
```

## Captcha
If HoYoLAB shows a captcha during headless login, the run fails with a clear message and
saves a screenshot in `data/debug/`. Log in once by hand:
```bash
npm run login:headed    # solve the captcha in the window; the session is saved to ./data
```
Or paste `ltoken_v2` / `ltuid_v2` / `ltmid_v2` from your browser cookies into `.env`.

## Exit codes (`--once`)
`0` = signed or already signed · `1` = failed after 3 attempts.
