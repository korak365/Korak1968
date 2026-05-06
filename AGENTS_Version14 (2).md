# Trend Forecaster - AI Agent Instructions

Purpose
- Monitor emerging/viral posts on TikTok and Instagram Shop by tracking engagement metrics over time and computing growth rates.
- Preferred workflow: use partner/official APIs (mode=api).
- Browser mode (mode=browser) uses Playwright to render public pages or pages you are authorized to access.

Do
- Use official APIs where possible; store tokens in KVS.
- Only automate accounts/pages you own or have permission to monitor in browser mode.
- Respect rate limits, robots.txt, and Terms of Service.
- Tune CSS selectors to your target page structure; social platforms change markup frequently.
- Persist snapshots in KVS for delta computations; retention and rotation policies are recommended.

Don't
- Do not attempt to bypass app protections, reverse-engineer internal mobile endpoints, or access data without authorization.
- Do not share API tokens or credentials in source control.

Run
- npm install
- apify run
- apify login && apify push to deploy

Inputs
- Edit .actor/input_schema.json or set storage/key_value_stores/default/INPUT.json

Alerts
- Configure webhookUrl to receive JSON alerts when growth threshold is exceeded.