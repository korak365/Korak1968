// Trend Forecaster - TikTok & Instagram Shop
// Identifies posts with rapid engagement growth and flags them as potential viral products.
// Modes:
//  - api: call partner API endpoints (preferred; requires token in KVS)
//  - browser: use Playwright to open public pages (or pages you are authorized to access) and extract metrics
//
// IMPORTANT: Do not use this Actor to access data you are not authorized to access. Prefer official APIs.

import { Actor } from 'apify';
import { PlaywrightCrawler, CheerioCrawler, Dataset, KeyValueStore } from 'crawlee';
import fetch from 'node-fetch';
import cheerio from 'cheerio';

await Actor.init();

const input = (await Actor.getInput()) ?? {};
const {
  mode = 'browser',
  apiBaseUrl = '',
  apiTokenKvKey = 'TREND_FORECASTER_API_TOKEN',
  startUrls = [],
  loginCredentialsKvKey = '',
  selectors = {
    likes: 'button[data-e2e="like-button"], .like-count, .tiktok-1fxv3mt-ButtonText',
    comments: '.comment-count, .tiktok-1fxv3mt-CommentNumber',
    shares: '.share-count',
    views: 'strong.video-count, .play-count',
    authorFollowers: '.tiktok-1fxv3mt-Followers, .x1ey2m1c ._ac2a'
  },
  maxRequestsPerCrawl = 500,
  concurrency = 3,
  growthWindowHours = 6,
  growthAlertPct = 50,
  saveScreenshots = false,
  webhookUrl = '',
  storagePrefix = 'trend-forecaster',
  respectRobots = true
} = input;

// KVS & dataset
const kv = await KeyValueStore.open();
const dataset = await Dataset.open();

// Utility: normalize integer from text
function parseNumber(text) {
  if (!text) return null;
  const cleaned = text.replace(/[,·\s]/g, '').replace(/[^\d]/g, '');
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : null;
}

// Compose unique id for storing previous snapshot
function snapshotKey(platform, postId) {
  return `${storagePrefix}/snapshots/${platform}_${encodeURIComponent(postId)}.json`;
}

// Compute percent growth: ((new - old) / old) * 100
function pctGrowth(oldV, newV) {
  if (oldV == null || oldV === 0) {
    if (newV == null) return 0;
    return newV > 0 ? 100 : 0;
  }
  return ((newV - oldV) / oldV) * 100;
}

// Post webhook (best-effort)
async function postWebhook(payload) {
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch (e) {
    console.warn('Webhook failed', e.message);
  }
}

// API mode: call partner endpoints (must be provided by user/partner)
async function apiFetchLoop() {
  const tokenRaw = await kv.getValue(apiTokenKvKey);
  if (!tokenRaw) throw new Error(`API token not found in KVS key ${apiTokenKvKey}`);
  const token = typeof tokenRaw === 'string' ? tokenRaw : (tokenRaw.token || '');
  if (!apiBaseUrl) throw new Error('apiBaseUrl must be configured for API mode');

  for (const url of startUrls) {
    // User must provide partner API URLs in startUrls or use apiBaseUrl + path; this is a template
    // Example API response expected: { platform, handle, postId, likes, comments, shares, views, authorFollowers }
    try {
      const res = await fetch(url.startsWith('http') ? url : `${apiBaseUrl}${url}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
      });
      if (!res.ok) {
        console.warn('API request failed', res.status, url);
        continue;
      }
      const json = await res.json();
      // Accept either array or single item
      const items = Array.isArray(json) ? json : (json.items || [json]);
      for (const it of items) {
        await processMetricsItem(it.platform || it.source || 'api', it);
      }
    } catch (e) {
      console.warn('API fetch error', e.message);
    }
  }
}

// Browser mode: PlaywrightCrawler to render pages and extract metrics from DOM
async function browserFetchLoop() {
  // If login credentials provided, attempt to persist storageState to KVS so Playwright crawler reuses session
  if (loginCredentialsKvKey) {
    // Do not automatically log in here unless the user intentionally stored credentials in KVS
    // Implementing login flows is site-specific; user should provide selectors and tune workflow
    // For safety, we skip automatic login unless storageState present.
    // If user wants login automation, they should add storageState manually into KVS under storagePrefix/storageState.json
  }

  const stateKey = `${storagePrefix}/storageState.json`;
  const storageState = await kv.getValue(stateKey); // may be undefined

  const crawler = new PlaywrightCrawler({
    launchContext: { launchOptions: { headless: true, storageState } },
    maxRequestsPerCrawl,
    maxConcurrency: concurrency,
    requestHandler: async ({ page, request, log }) => {
      const url = request.loadedUrl || request.url;
      log.info('Visiting', { url });
      try {
        // Wait a short time for dynamic metrics to load
        await page.waitForTimeout(1200);
        const content = await page.content();
        const $ = cheerio.load(content);

        // Try to extract platform and ids
        let platform = 'unknown';
        try {
          const host = new URL(url).hostname;
          if (host.includes('tiktok.com')) platform = 'TikTok';
          else if (host.includes('instagram.com')) platform = 'Instagram';
        } catch {}

        // Heuristics for postId and handle
        const postIdMatch = url.match(/(?:video\/|reel\/|tv\/)([0-9A-Za-z_-]+)/);
        const postId = postIdMatch ? postIdMatch[1] : url;

        // Extract metrics using provided selectors (best-effort)
        const rawLikes = $(selectors.likes).first().text() || '';
        const rawComments = $(selectors.comments).first().text() || '';
        const rawShares = $(selectors.shares).first().text() || '';
        const rawViews = $(selectors.views).first().text() || '';
        const rawFollowers = $(selectors.authorFollowers).first().text() || '';

        const likes = parseNumber(rawLikes);
        const comments = parseNumber(rawComments);
        const shares = parseNumber(rawShares);
        const views = parseNumber(rawViews);
        const authorFollowers = parseNumber(rawFollowers);

        // Engagement rate
        const engagement = ( (likes || 0) + (comments || 0) + (shares || 0) );
        const engagementRate = authorFollowers ? (engagement / authorFollowers) : null;

        // Save screenshot optionally
        let screenshotKey = null;
        if (saveScreenshots) {
          try {
            const buf = await page.screenshot({ fullPage: false });
            const key = `${storagePrefix}/screenshots/${encodeURIComponent(new URL(url).hostname)}_${Date.now()}.png`;
            await kv.setValue(key, buf, { contentType: 'image/png' });
            screenshotKey = key;
          } catch (e) {
            log.warning('Screenshot failed', e.message);
          }
        }

        const item = {
          platform,
          handle: null,
          postId,
          postUrl: url,
          views,
          likes,
          comments,
          shares,
          authorFollowers,
          engagementRate,
          growthPct: 0,
          prevMetricsKey: null,
          screenshotKey,
          metadata: { rawLikes, rawComments, rawShares, rawViews, rawFollowers },
          timestamp: new Date().toISOString()
        };

        await processMetricsItem(platform, item);
      } catch (e) {
        log.warning('Page processing error', e.message);
      }
    }
  });

  await crawler.run(startUrls);
}

// Core: process a metrics item, compute growth vs previous snapshot, save, and alert if needed
async function processMetricsItem(platform, item) {
  // Determine unique post identifier
  const postId = item.postId || item.postUrl || `unknown_${Date.now()}`;
  const snapKey = snapshotKey(platform, postId);

  // Load previous snapshot (if any)
  let prev = null;
  try {
    prev = await kv.getValue(snapKey);
    if (typeof prev === 'string') prev = JSON.parse(prev);
  } catch (e) {
    prev = null;
  }

  // Compute growthPct based on likes primarily, fallback to views
  const prevLikes = prev?.likes ?? prev?.views ?? null;
  const currentLikes = item.likes ?? item.views ?? null;
  const growth = pctGrowth(prevLikes, currentLikes);
  item.growthPct = Math.round(growth * 100) / 100; // percent value

  // Update prevMetricsKey and persist new snapshot
  item.prevMetricsKey = prev ? snapKey : null;
  await kv.setValue(snapKey, JSON.stringify({ likes: item.likes, views: item.views, comments: item.comments, shares: item.shares, authorFollowers: item.authorFollowers, timestamp: item.timestamp }), { contentType: 'application/json' });

  // Save to dataset
  await dataset.pushData(item);

  // Alert if growthPct exceeds threshold (and positive)
  if (growth >= (growthAlertPct / 100)) {
    const alert = {
      platform: item.platform,
      postId,
      postUrl: item.postUrl,
      likes: item.likes,
      views: item.views,
      engagementRate: item.engagementRate,
      growthPct: item.growthPct,
      timestamp: item.timestamp
    };
    await postWebhook(alert);
  }
}

// Top-level run
try {
  if (mode === 'api') {
    console.log('Running in API mode');
    await apiFetchLoop();
  } else {
    console.log('Running in Browser mode (playwright)');
    await browserFetchLoop();
  }
  console.log('Finished run.');
  await Actor.exit();
} catch (err) {
  console.error('Actor failed', err);
  throw err;
}