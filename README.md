# NameVault AI — Domain Investment Intelligence

A dependency-free, locally hosted web application for domain discovery, registrar-backed availability checks, explainable scoring, watchlists, bulk scans, expired-domain closeout search and portfolio tracking.

> **Important:** a generated name is only a candidate. A score is a heuristic signal, not a resale appraisal or profit guarantee. Availability and pricing are provider results at a point in time. Trademark clearance is not enabled in this build. Resale monetary ranges are withheld unless approved, domain-specific comparable-sales data is loaded.

## Requirements

- Node.js 20 or newer (tested with Node 22)
- Optional: Porkbun API credentials for live availability and prices
- Optional: GoDaddy Personal Access Token for GoDaddy v3 checks
- Optional: OpenAI API key for model-generated candidate names
- Optional: NameBio paid API access **and prior written permission** for use of its paid comps API in a product/service

No npm dependencies are required.

## Start locally

```bash
cp .env.example .env
# Add your API credentials to .env (optional)
npm start
```

Open <http://127.0.0.1:8787>.

To use a different port, edit `PORT` in `.env`. The server binds to `127.0.0.1` by default. Do not expose it to the public internet without adding authentication, HTTPS, secure hosting, backups and production rate limiting.

## Environment variables

| Variable | Purpose |
|---|---|
| `PORT` | Local HTTP port; default `8787` |
| `HOST` | Bind address; default `127.0.0.1` |
| `DATA_FILE` | JSON persistence file; default `./data/namevault.json` |
| `PORKBUN_API_KEY` | Porkbun public API key |
| `PORKBUN_SECRET_API_KEY` | Porkbun secret API key |
| `PORKBUN_API_BASE` | Defaults to `https://api.porkbun.com/api/json/v3` |
| `GODADDY_PAT` | GoDaddy v3 personal access token |
| `GODADDY_API_BASE` | Defaults to `https://api.godaddy.com/v3` |
| `OPENAI_API_KEY` | Enables optional model-based naming through the Responses API |
| `OPENAI_MODEL` | Model name; defaults to `gpt-6.2-astra` |
| `NAMEBIO_API_ALLOWED` | Must be set to `true` only after written permission for paid API product use |
| `NAMEBIO_EMAIL` | NameBio account email |
| `NAMEBIO_API_KEY` | NameBio paid API key |

API secrets are read only by the Node server and are never sent to the browser. Restrict credentials to read-only access where supported, use IP allowlists, and never commit `.env` to source control.

## Integrations and data quality

### Porkbun — recommended primary registrar

Uses `POST /domain/checkDomain` to verify up to 25 names per request and retrieve current registration/renewal pricing. The integration uses the documented read scope, batches up to 25 names, respects the 200-name / 60-second bulk budget, and honors `Retry-After` on HTTP 429. Sustained scanning can trigger a stricter provider limit (50 names per 5 minutes after unusually high scan volume); do not continuously scrape. Provider-unresolved names remain `UNVERIFIED`. Sandbox and mock responses are also forced to `UNVERIFIED`. A negative availability response without a clear reason remains `UNVERIFIED`, because it does not necessarily distinguish registered from registry-reserved/restricted.

The app does not register domains. A registrar link opens the provider's domain search page so the user can recheck and decide at checkout. Porkbun's API is not a reseller service; registrations made through its API are recorded by Porkbun as registrar of record.

### GoDaddy v3 — optional

Uses `GET /domains/check-availability?domain=...&optimizeFor=ACCURACY`. If `definitive` is false, even a positive response is retained as `UNVERIFIED`; only definitive results are promoted to `AVAILABLE` or `REGISTERED`. Prices are indicative until GoDaddy's registration quote stage.

### OpenAI Responses API — optional

If `OPENAI_API_KEY` is configured, the name generator requests schema-constrained JSON SLD candidates from the Responses API using the default `gpt-6.2-astra` model. Otherwise it uses a local deterministic word-combination engine and identifies that source in discovery history. Scoring is deterministic and does not depend on the model's opinion.

### NameBio

- The free `RetailStats` endpoint can be queried on a domain-detail screen. It returns **aggregated keyword sales data**, not exact comparables for the selected domain. The app caches responses for 24 hours, spaces uncached requests to stay below the documented 4 requests/minute limit, and displays attribution.
- The paid `/comps/` endpoint is available only when credentials are configured **and** `NAMEBIO_API_ALLOWED=true`. NameBio requires written permission before using paid API data in a product or service and requires attribution when displaying data. When at least three comps are returned, the app displays the 25th / 50th / 75th percentiles as indicative reference levels. These are not guaranteed resale prices.

### Trademarks

WIPO, EUIPO and USPTO are not integrated as live APIs in this build. Legal status therefore remains `NOT CHECKED`; links to official research are provided in the interface. The scoring engine uses a neutral legal adjustment (50/100) until actual legal data is connected. This is not legal advice or clearance.

### Namecheap and Openprovider

Both offer API-based domain-check services. They are not wired into this starter release. The registrar layer is modular; the live adapters included here are Porkbun and GoDaddy. Namecheap price retrieval needs its pricing endpoint in addition to availability checks, and Openprovider needs reseller-account/API activation and registry-specific terms.

## Scoring model

The investment score is a deterministic weighted score from 0 to 100. The Brandable Premium strategy uses the following default weights:

- Brandability: 20%
- Commercial potential: 20%
- Market-demand proxy: 15%
- Memorability / pronunciation: 10%
- Length: 10%
- Industry-growth proxy: 10%
- SEO relevance: 5%
- Extension quality: 5%
- Legal-risk adjustment: 5% (neutral until legal checks are connected)

Quick Flip and Long-term Hold use alternative weight distributions that place more emphasis on commercial demand and growth proxies respectively. The strategy and its weighting are recorded in the score explanation.

Market demand and industry growth are explicitly marked as proxies. There is no direct live search-volume or future-growth data connector in this release. The score is a way to prioritize research, not an appraisal.

## Implemented features

- Responsive dark SaaS interface
- Overview dashboard and provider connection status
- Multi-industry naming discovery with `.com`, `.ai`, `.io`, `.co`, `.net`, `.org`, `.app`, `.dev` and custom extension support in the API
- Candidate batches up to 1,000; provider requests run in the background with progress polling
- Optional OpenAI name generation; local rule-based fallback clearly identified
- Porkbun live bulk availability/pricing adapter
- GoDaddy v3 availability/pricing adapter with conservative definitive handling
- Explainable weighted scoring and potential-buyer profiles (personas, not verified leads)
- Bulk scanner for supplied domains
- Watchlist with batch recheck
- Portfolio manager with acquisition cost, renewal cost, asking price and sale status
- CSV export of current discovery results (opens in Excel and other spreadsheet software)
- Print-to-PDF discovery report from the browser
- Portfolio CSV export with net asking-profit and ROI calculations
- Portfolio totals kept separated by currency; no implicit FX conversion
- Porkbun expired-domain closeout search (read-only)
- NameBio free keyword retail-sales statistics; paid comps gated by permission
- Persistent local JSON storage
- No auto-registration or automated purchases

## Deliberate limitations in this release

- No user accounts / multi-tenant authentication; intended for a local personal instance.
- No PostgreSQL or Redis in this first runnable build; data persists in a local JSON file.
- Watchlist rechecks are user-triggered; no always-on scheduled monitoring or notifications.
- No live WIPO/EUIPO/USPTO API integration; trademark status remains NOT CHECKED.
- No automatic expired-domain backorders or auction bidding; closeout search is read-only.
- No resale appraisal without domain-specific sales comparables. The app will not fabricate resale ranges, buyer enquiries or time-to-sale estimates.
- No renewal price is displayed when the connected provider does not return one.
- No automatic registration, payment, or checkout execution.

## Tests

```bash
npm test
```

The tests cover score bounds, registrar response classification, conservative treatment of ambiguous availability, and candidate generation. Live registrar integration tests require your own credentials and are intentionally not fabricated.

## API routes

- `GET /api/health`
- `GET /api/status`
- `GET /api/state`
- `POST /api/discover`
- `POST /api/bulk-scan`
- `GET /api/jobs/:id`
- `POST /api/watchlist`
- `DELETE /api/watchlist/:domain`
- `POST /api/portfolio`
- `DELETE /api/portfolio/:id`
- `GET /api/export.csv`
- `GET /api/closeouts`
- `GET /api/retailstats/:keyword`
- `GET /api/comps/:domain` (only with approved NameBio paid API access)

## Sources used for integration design

- Porkbun API reference: <https://porkbun.com/llms-full.txt>
- GoDaddy Domains v3 availability guide: <https://developer.godaddy.com/en/docs/api-users/domains/search>
- OpenAI Responses API: <https://developers.openai.com/api/reference/resources/responses/methods/create>
- NameBio API terms and endpoint reference: <https://api.namebio.com/docs/>
- Namecheap domain-check API: <https://www.namecheap.com/support/api/methods/domains/check/>
- Openprovider domain-check API: <https://docs.openprovider.com/>

## Android APK client

A native Android WebView client project is included in [`android/`](android/). It provides a native setup screen, validates the `/api/health` endpoint, stores the server address locally, supports CSV downloads and keeps registrar/OpenAI API credentials on the backend. See [`android/README.md`](android/README.md) for Android Studio build instructions and trusted-LAN setup.

**Important:** the Android app requires this Node.js backend to be running on a trusted computer/VPS. The current backend has no user authentication, so do not expose it publicly as-is. An APK has not been built in this environment because Android SDK/Gradle are not installed and Google/Gradle download hosts are unreachable from the build container.
