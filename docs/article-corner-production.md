# Article Corner production configuration

The Article Corner uses the existing `stutor-chat-worker` and its D1 binding. The mobile bundle receives only normalized article cards. Provider credentials stay in Cloudflare Worker secrets.

## Backup key slots

Each secret is a comma-separated list of keys. The Worker tries the keys in order, then moves to the next provider. Keep no more than 12 keys per provider in one secret and rotate or replace keys in Cloudflare rather than committing them.

```sh
cd /home/ubuntu/stutor/worker
npx wrangler secret put GUARDIAN_API_KEYS --config chat-wrangler.toml
npx wrangler secret put GNEWS_API_KEYS --config chat-wrangler.toml
npx wrangler secret put NEWSAPI_KEYS --config chat-wrangler.toml
npx wrangler deploy --config chat-wrangler.toml
```

Enter comma-separated values when Wrangler prompts, for example `primary-key,backup-key-1,backup-key-2`. Do not put these values in Expo environment variables, source files, or the mobile app.

## Provider policy

For a massive public or monetized production app, use provider keys whose commercial and redistribution terms match StuTor. NewsAPI Developer and GNews Free are not production/commercial licences. The Guardian developer key is free for non-commercial use only. Replace those with commercial keys or written permissions before launch. The Worker only displays a short provider summary and links to the canonical publisher page; it does not republish full copyrighted articles.

## Runtime behavior

The endpoint is `GET /v1/articles?category=technology&q=...&limit=30`. It requires a Firebase ID token, caches successful responses in D1 for 15 minutes, serves stale cache when every provider fails, and returns a clear configuration error when no provider secret is configured. The provider order is Guardian, GNews, then NewsAPI, with each provider's comma-separated backup keys attempted sequentially.
