# Trend Forecaster (TikTok / Instagram Shop)

Monitors engagement growth on TikTok and Instagram Shop posts and flags items that show rapid growth (potential viral products).

Modes
- api: use partner / authorized API endpoints (preferred)
- browser: use Playwright to render public pages or pages you are authorized to access (use carefully)

Setup
1. Create project directories and files from this package.
2. npm install
3. Add tokens/credentials to KVS:
   - For API mode: store token under key set in apiTokenKvKey
   - For browser login flows (if used), provide storageState in KVS under `<storagePrefix>/storageState.json` or credentials under loginCredentialsKvKey and implement login flow manually (site-specific)
4. Create INPUT.json in storage/key_value_stores/default/INPUT.json with desired configuration.
5. Run: apify run
6. Deploy: apify login && apify push

Notes & limitations
- This Actor uses DOM scraping in browser mode. Social platforms change markup; maintain selectors.
- Do NOT use this to bypass authentication or app protections.
- For large-scale monitoring, obtain official partnership APIs.

Example output item
```json
{
  "platform": "TikTok",
  "handle": null,
  "postId": "7012345678901234567",
  "postUrl": "https://www.tiktok.com/@seller/video/7012345678901234567",
  "views": 12500,
  "likes": 1200,
  "comments": 95,
  "shares": 30,
  "authorFollowers": 50000,
  "engagementRate": 0.0265,
  "growthPct": 60,
  "prevMetricsKey": "trend-forecaster/snapshots/TikTok_7012345678901234567.json",
  "screenshotKey": null,
  "metadata": {},
  "timestamp": "2026-05-06T12:34:56Z"
}