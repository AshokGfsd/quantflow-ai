# News sources: announcements, disclosures and RSS feeds

The **News** page can read RSS and Atom feeds as well as Upstox news. Use it for exchange announcements, regulator notices and news sites, including Tamil ones. Feeds are added by the owner. Nothing is fetched until you add a feed.

## Suggested sources

These buttons fill in the form; you still choose **Add feed**:

| Source | Address |
| --- | --- |
| NSE corporate announcements | `https://nsearchives.nseindia.com/content/RSS/Online_announcements.xml` |
| BSE notices | `https://www.bseindia.com/data/xml/notices.xml` |
| SEBI press releases, circulars and orders | `https://www.sebi.gov.in/sebirss.xml` |

Exchanges sometimes block automated readers or move their feeds. When that happens, the feed's row shows the error, for example `Feed answered HTTP 403`. Any other RSS or Atom address works too, including Tamil business news feeds; pick **Tamil** as the language for those.

## How feeds are read

- **When:** when you choose **Read now** or **Read all active feeds**, and every 30 minutes while automation is on. A feed that fails records its error; the other feeds are still read.
- **Address limits:**
  - Only public `https://` addresses with a host name and port 443 are accepted, with no user name or password.
  - Host names that resolve to private, loopback, link-local, carrier-grade NAT or multicast addresses are refused at connection time. A feed therefore cannot reach the servers' own network.
  - Redirects are not followed: add the final address instead.
  - A feed may be at most 2 MB, may pause for at most 15 seconds, and must finish within 30 seconds in total. At most 20 feeds can be added.
- **Parsing:**
  - RSS 2.0, RSS 1.0 and Atom are read.
  - Documents with a `DOCTYPE` or entity declarations are refused.
  - HTML in titles and summaries is reduced to plain text, and script and style blocks are dropped. Item links must be `https://`.
  - Items older than seven days, or more than an hour in the future, are skipped. Items without a date take the time they were first read.
- **Storage:** items go into the same seven-day news store as Upstox news (`news_articles`, with `source = FEED`) and follow the same retention setting. Removing a feed removes its items.

Feed text is untrusted. It is shown as text and never treated as instructions. No feed, score or sentiment can place, change or approve an order (`executionAllowed` is always `false`).

## Relevance scoring

Each item is matched against the NSE equities in the local instrument list. That list holds instruments you have searched for or watched, so feeds only match those. Scores:

| Match | Score |
| --- | --- |
| Company name in the title | 0.9 |
| NSE symbol in the title | 0.7 |
| Company name in the summary | 0.6 |
| NSE symbol in the summary | 0.4 |
| No match | 0 |

Before matching, company names are compared without words such as "Limited". Common words that are also symbols (THE, INDIA, BANK, and so on) never match. A match on an instrument that is in one of your watchlists gets 0.1 extra, up to 1. The News page shows the matched instrument, the score and the reason, and can filter by source, language and minimum relevance.

## Tamil news

An item counts as Tamil when the feed is set to Tamil and the item contains Tamil script, or when at least 30% of its letters are Tamil script in any feed. Tamil items are stored, shown and scored for relevance. Their English company names and symbols still match. They are **not** sent for sentiment, because the FinBERT model reads English only. The page says so on each Tamil item.

## API

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/news/feeds` | Returns the feeds, the presets and the limit |
| POST | `/api/news/feeds` | `{name, url, language: "en" or "ta", kind: "EXCHANGE", "REGULATOR" or "NEWS"}` |
| POST | `/api/news/feeds/:id/enabled` | `{enabled: true or false}` |
| POST | `/api/news/feeds/:id/remove` | `{}` |
| POST | `/api/news/feeds/refresh` | `{id: null}` reads all active feeds; `{id}` reads one feed |

`GET /api/news` items now also carry `source`, `feedId`, `language`, `relevance`, `matchedInstrument` and `matchReason`.

The tables come from migration `044_news_feeds.sql`.
