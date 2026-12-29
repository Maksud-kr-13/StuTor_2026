# Article Corner research — 2026-11-27

## Official source findings

- NewsAPI pricing: https://newsapi.org/pricing
  - Developer plan is $0 for development/testing only.
  - 100 requests/day, 24-hour article delay, search up to one month old.
  - The official FAQ says Developer cannot be used in staging or production, including internally.
  - It does not provide full article content; results include URLs.
  - Business plan is listed at $449/month for production/published commercial projects.

- GNews pricing: https://gnews.io/pricing
  - Free plan is for non-commercial projects.
  - 100 requests/day, up to 10 articles/request, 12-hour delay, last 30 days, content truncated to 250 characters, localhost CORS only.
  - Full article content and commercial use require a paid plan; paid Essential is listed at EUR49.99/month.

- The Guardian Open Platform access: https://open-platform.theguardian.com/access/
  - Developer key is free for non-commercial usage.
  - Up to 1 call/second and 500 calls/day, access to article text and over 1.9 million pieces of content.
  - Commercial usage requires a commercial key with custom quota/throttle and usage-dependent pricing.

- The Guardian API documentation: https://open-platform.theguardian.com/documentation/
  - Requires an API key.
  - Content search endpoint supports filters, tags, sections, dates, paging and single-item requests.
  - Default responses are minimal; additional detail is requested with parameters.
  - Polling applications should respect rate limits; HTTPS content API is available.

- BBC mobile RSS guidance: https://www.bbc.com/news/help-11144227
  - BBC says feeds are free for personal/non-commercial use.
  - Non-commercial mobile sites must preserve proper format and attribution, such as BBC News or bbc.co.uk/news.

- BBC global terms: https://www.bbc.com/pages/terms-of-use
  - Metadata/RSS use generally requires permission from BBC Public Service.
  - Individuals may add BBC News RSS if they do not change the feed/remove branding and provide prominent BBC News/BBC.com attribution.
  - Businesses need a metadata licence for metadata, text, media, links or RSS feeds; there may be a fee.

## Recommended product architecture

Use a Cloudflare Worker server-side aggregator, not client-side API calls. Store provider keys as protected Worker secrets. Fetch feeds on a controlled schedule or cache-on-request, normalize articles into a small common shape, cache in D1/KV, and return only cached article cards to the StuTor mobile app. Article cards should include title, source, published time, image only when licensed, short provider-provided summary, category, and outbound canonical URL. Open the publisher URL for the full article instead of copying full copyrighted articles into StuTor.

For an initial non-commercial prototype, The Guardian developer API is the strongest single-key source for full article text and search; GNews is broader but only returns 250 characters on free and has a 12-hour delay; NewsAPI is useful for development only and must not be used in production under its free plan. RSS can avoid API keys but must be evaluated feed-by-feed for licensing, attribution, branding, and commercial use; BBC specifically requires business licensing for business use.

## Additional providers researched — 2026-11-27

- NewsData.io official pricing: https://newsdata.io/pricing
  - Free plan is explicitly for testing and personal projects, with 200 API credits/day, 30 days of history, 12-hour delay, and 1–10 articles per credit.
  - Paid Basic is listed at $199.99/month for 20,000 credits; Professional $349.99/month; Corporate $1,299.99/month. Enterprise/custom options advertise custom scaling and full article content.
  - Free is not a safe commercial production licence based on the wording "testing & personal projects".

- Event Registry / NewsAPI.ai official pages: https://eventregistry.org/plans and https://eventregistry.org/news_api
  - NewsAPI.ai advertises real-time and archive data from 150,000+ publishers in 50+ languages with entities, topics, categories, sentiment and events.
  - Event Registry's token page says free users get 2,000 tokens for testing, with a maximum of 500/day; subscribed API users receive monthly quotas and commercial terms should be confirmed with sales.

- NewsCatcher official pricing and news API pages: https://www.newscatcherapi.com/pricing and https://www.newscatcherapi.com/news-api
  - Pricing page advertises 10,000 free credits every 30 days; news API requests cost 1, 5 or 10 credits depending on effort. The free tier's permitted use and production rights should be confirmed before launch.
  - Commercial/top-up pricing is available, and the API supports multilingual news search and advanced querying.

- Currents API official pricing: https://currentsapi.services/en/product/price
  - Search results currently advertise a free tier of 250 requests/day and paid Builder/Professional/Scale plans. Verify current commercial-use terms and exact quotas directly in the provider account before relying on it.

## Recommendation update

For a large public StuTor app, NewsData.io, Event Registry/NewsAPI.ai, NewsCatcher, and Currents are possible additional providers, but their free tiers should be treated as testing or low-volume evaluation until their current commercial redistribution terms are confirmed. NewsData.io and Event Registry are particularly interesting for broader international coverage; NewsCatcher is attractive for search-oriented feeds; Currents is a lower-cost fallback candidate. A provider adapter can be added to the existing Worker without changing the mobile API.
