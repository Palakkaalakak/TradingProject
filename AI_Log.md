# Verdant change log (humans and AI)

Add a dated entry here in the same change set as every contribution. Newest entries go first. Include author, scope, reason, validation, and open work; update [Learning_doc.md](Learning_doc.md) with reusable findings. See [AGENTS.md](AGENTS.md).

## 2026-12-20 — Quicker option windows and reference-informed research tools

- **Author:** AI coding assistant.
- **Changes:** Options Lab requests nine near-spot strikes by default, reuses warm lines when widened, and shows either verified option side while a slow catalog continues. Added cancellation, request deadlines and retry backoff; option scans disclose missing quote, open-interest and delta coverage. Reviewed the 60 scanner text files, two Word documents and five workbook tabs as references without adding the originals to the repository. Expanded scanner profiles and presets, refined Trend Retracement and Slingshot, separated watch and structure evidence from paper tickets, and added a workbook-inspired expectancy and drawdown tool to Guided Session. No live routing or data migration.
- **Verification:** 48 Node tests, seven Python bridge tests, production build, `git diff --check`, and mocked mobile Chromium for strike-window selection, expectancy and scanner pivot rendering. The delayed-catalog fixture returned both sides in about 0.23 s while the full catalog remained blocked; the narrow window opened 18 option subscriptions instead of 42 in the fixture.
- **Open:** Live IBKR latency, quote entitlements and platform scan parity are unverified. Daily-bar profiles are research aids, not a port of every variant. The workbook’s valuation sheets are not imported.

## 2026-12-15 — Guided sessions, Stock Desk, and VMI fundamentals refresh

- **Author:** AI coding assistant.
- **Changes:** Added the administrator's VMI browser-sync control and a cache-first fundamentals lookup, using the installed VMIProject CLI and shared cache. Expanded scanner research with market-context and liquidity filters, cached annual revenue growth, ranked results, course-based presets and two candlestick profiles. Added a daily Guided Session and a standalone Stock Desk with quote provenance, long/short paper fills, shared sizing and replay math, and position exits. No broker order routing or data migrations.
- **Verification:** 44 Node tests, six Python bridge tests, production build and `git diff --check`. Mocked Chromium desktop/mobile exercised the Guided Session, settings sync button, scanner preset/ranking, and stock quote, sizing, entry and exit without an option chain.
- **Open:** Native Windows launcher and live IBKR portal login, entitlements and a full provider-backed S&P 500 refresh/scan were not verified here. Scanner results use completed daily bars, not intraday execution signals.

## 2026-12-15 — Make slow IB option discovery progressive

- **Author:** AI coding assistant.
- **Changes:** The workbench can show the underlying and expirations without waiting for the full option catalog. Slow catalog requests remain in flight and are shared across refreshes. A bounded pair of exact near-money lookups can produce IB-verified quotes before the full catalog finishes. Incomplete results are labeled and cannot be auto-built or archived as complete. Warm quote subscriptions still observe the same line limit; no fallback prices or contracts are invented.
- **Verification:** Node/Python suites, build and diff check. A delayed-catalog fixture returned the first priced pair in about 0.77s while the full catalog was blocked; Chromium verified incremental rendering, capture gating and preserved search text. The timing is specific to the fixture, not a live IB benchmark.
- **Open:** No native Windows or logged-in IB session was available. Time to actual quotes depends on IB providing a stock price, recognized contracts and entitled market data.

## 2026-12-15 — Fix IB handshake and make updating launch-free

- **Author:** AI coding assistant.
- **Changes:** Reproduced the IB socket handshake failing after connect because `ib_async` expects a typed startup flag, not integer zero. Switched to `StartupFetchNONE` and matched VMI's independent read-only connection loop and automatic port order. Removed both extra localhost HTTP hops; the localhost app uses a private Worker binding and Python process pipes. The same D1 binding, persistence directory and market APIs remain in place. `Update Trading.bat` now only fast-forwards the repository.
- **Verification:** Node and Python suites, production build and `git diff --check`. A real `ib_async` protocol regression checks the handshake. The actual localhost launcher reached `Connected` with a TCP Gateway fixture started both before and after Trading, and recovered after the fixture disconnected without restarting Trading. Checked the local page and scripts returned 200 and anonymous market data still returned 401.
- **Open:** No native Windows batch execution or user-owned live IB session was available. Tests use a protocol fixture, not live market entitlements.

## 2026-12-15 — Recover the IB bridge and display share quotes during outages

- **Author:** AI coding assistant.
- **Changes:** The localhost launcher now keeps a stable, authenticated IB supervisor endpoint while Python starts or restarts. Startup checks the interpreter, imports, timezone data, and dependency installation; Retry can retry bridge setup or wake Gateway/TWS socket probing without waiting for reconnect backoff. The UI reports launcher, bridge, and broker socket failures separately. Yahoo Finance, without a token, supplies indicative regular-session share prices for the watchlist and selected symbol only when IB is offline. No Yahoo data is used for options, fundamentals, history, replay, or ledger snapshots.
- **Verification:** Node and Python suites, production build, `git diff --check`, Chromium retry/fallback with mocked quotes, and a Workerd request through the real launcher supervisor and Python process to a deliberately closed IB port. A direct Yahoo chart request returned actual public equity metadata.
- **Open:** The user's logged-in IB session and native Windows launcher were not available for testing. Yahoo can rate-limit the anonymous endpoint.

## 2026-12-15 — IB Gateway quotes, options, and fundamentals

- **Author:** AI coding assistant.
- **Changes:** Removed the Tradier integration from market watch, entry snapshots, option chains, scanner, and daily-bar replay. The launcher now starts a read-only IB bridge, with reconnect, warm stock/option subscriptions, cached contract discovery, a capped line pool, and paged strike windows. The browser continuously refreshes visible quotes without replacing active search input, labels IB connection and feed state separately, and never silently falls back to simulation. Fundamentals follow VMI's Gateway-first / IB Fundamentals Explorer-cache fallback. Integrated the concurrently added watchlist/profile scanner with IB historical bars and retained its pacing, profile filters, and uploaded-bar path. No data reset or broker order routing.
- **Verification:** Node suite, production build, `git diff --check`, Python bridge tests with mock IB streams and a fixture VMI cache, Chromium desktop/mobile smoke with mock ticks and reconnect, and a Workerd-to-real-loopback-bridge check (authorized disconnected status and unauthorized rejection).
- **Open:** No logged-in IB session, populated user VMI cache, real market data latency or entitlement coverage, or native Windows launch was verified here. IB determines which quotes and Greeks it publishes; blank fields are not fabricated.

## 2026-12-15 — Strategy watchlists and full-universe research scanner

- **Author:** AI coding assistant.
- **Changes:** Added course-linked playbooks and a tagged watchlist builder, union/intersection, duplication, deletion and scan prefill. Expanded daily scans to manual lists, saved lists and the dated 503-symbol S&P 500 snapshot. Added focused rules, broad prefilters, indicator/strategy controls, progress, stop/resume/retry, evidence, exports and watchlist/paper-ticket handoffs. Migration 0010 and GitHub backup handling preserve strategy tags. The three course references already existed; no duplicate upload was added.
- **Verification:** All 38 tests, production build, `git diff --check` and isolated local D1 migration. Five Chromium fidelity views covered strategy search/keyboard focus, combined watchlists, index/sector setup, uploaded-bar evidence/export, and mobile shortlist/ticket navigation. A separate mocked-provider pass verified all 503 tickers, stop/resume and retry.
- **Open:** No real Tradier token was used for a full-index scan. Focused signals approximate selected daily-bar rules rather than reproducing all visual/context criteria. The index snapshot needs periodic refresh; older PC clients must update before reading backups newly written with strategy tags.

## 2026-12-08 — Localhost reset, keyboard-only administration, and keyless GitHub sync

- **Author:** AI coding assistant.
- **Changes:** Keeps the existing localhost launcher; removes the public admin button and restores the target-bound two-password challenge using the VMI flow as reference. Migration 0009 resets local accounts, sessions, GitHub configuration and dependent paper records once. The admin's private GitHub token belongs to the installation and works for all member accounts. Successful app writes publish automatically and sign-in pulls before verifying credentials. Secondary PCs are provisioned by an administrator; no recovery-key form or legacy backup import remains. The new compressed state file uses private GitHub access rather than a separate encryption key, and excludes token/session material and plaintext passwords.
- **Verification:** `npm test`, `npm run build`, and `git diff --check`; isolated DB tests cover the one-time reset, one-use and expired challenges, member access, shared-token sync between PCs, token rotation, and SHA conflicts using mocked GitHub. Local Wrangler D1 applied all migrations; Chromium checked the private keyboard flow and verified that the member forms expose neither an admin button nor GitHub/recovery fields.
- **Open:** Native Windows and a real private GitHub token/repository were not used. No user-owned GitHub backup file or PC was modified by testing.

## 2026-12-08 — Default to localhost and use GitHub for transfers

- **Author:** AI coding assistant.
- **Changes:** Normal Windows launch and update start the existing loopback database, ignoring stale shared-link configuration. First-run setup and restore receive a launcher-generated key without a terminal copy/paste. The app offers a visible admin sign-in button for backup and token recovery. The existing encrypted GitHub backup format and conflict checks are unchanged.
- **Verification:** Unit/integration suite, production build and `git diff --check`; Chromium opened the real local D1 app through the normal launcher, verified that the key was removed from the address bar, and submitted the restore form to token validation. GitHub save and restore across two databases are exercised with mocked GitHub.
- **Open:** Native Windows launch and writes to a real private GitHub repository were not tested. No user data was transferred.

## 2026-12-08 — Import an existing workspace into a new shared host

- **Author:** AI coding assistant.
- **Changes:** A blank hosted workspace can restore an encrypted backup during authorized admin setup. Existing credentials and trades carry over; sessions and GitHub tokens do not. No ongoing backup or replacement access was enabled on hosted deployments.
- **Verification:** `npm test`, `npm run build` and `git diff --check`; mocked GitHub and isolated databases cover valid, invalid and cross-origin imports, existing credentials, and refusal after initialization.
- **Open:** No production deployment or user database transfer was performed. Imports are not a merge of separate workspaces.

## 2026-12-08 — Open the shared workspace from the browser

- **Author:** AI coding assistant.
- **Changes:** Replaced the unconfigured startup error with a loopback browser form. Regular startup opens the shared HTTPS workspace and never creates a separate database. A release can ship a canonical URL in `package.json`; explicit launch arguments still work.
- **Verification:** `npm test`, `npm run build`, and `git diff --check`; regressions cover launching without a URL, rejecting non-HTTPS links and cross-origin form posts, and forwarding to the shared workspace. Existing integration tests use the same database from multiple clients.
- **Open:** No permanent production URL was configured or deployed, and the native Windows launcher was not exercised.

## 2026-12-03 — One workspace and one admin password across devices

- **Author:** AI coding assistant.
- **Changes:** Windows launchers send members to the shared HTTPS URL and never fall back to a local database. Admin setup and initial restore require explicit bootstrap authorization on the owner server; regular signup always creates a member. Migration 0008 retains the first admin password, accounts, trades and backup revision; retires the second password and challenge without wiping the workspace. The updated restore can still read v2 backups.
- **Verification:** All 31 tests, production build and `git diff --check` passed. Tests used two clients against one database and verified protected bootstrap, role separation, upgrade preservation, launcher arguments and mocked GitHub restores. Isolated Wrangler D1 applied migration 0008; Chromium showed member registration without setup controls, and signup succeeded through the preview HTTPS origin.
- **Open:** No production endpoint, real workspace, real GitHub backup or native Windows installation was changed or tested.

## 2026-12-03 — Require a verified GitHub connection on localhost

- **Author:** AI coding assistant.
- **Changes:** First-run setup and restore require a verified private GitHub connection. A server-side gate blocks local workspace access until configured; admin verification remains available for token setup and rotation. The PAT is encrypted using a launcher-generated machine key and excluded from backups and API responses. No new data reset.
- **Verification:** All 29 tests, production build and `git diff --check` passed. Tests mock GitHub for setup, expired validation, revocation and admin rotation. Isolated Wrangler D1 applied migration 0007 and rejected missing and invalid PATs without creating an account. Chromium loaded the sign-in gate without console errors.
- **Open:** No real private repository or native Windows run was used. Successful write access is checked during backup, not during token verification.

## 2026-12-03 — One-time workspace wipe and separate double-Enter admin access

- **Author:** AI coding assistant.
- **Changes:** Migration 0006 wipes prior local accounts, credentials, trades, and sync metadata once. Setup creates a normal account plus two independent admin passwords. Normal sign-in never elevates; double Enter starts a single-use challenge for the typed username, and the second password grants an audited admin session in that enabled workspace. GitHub backup v2 carries the new credential configuration and cannot restore pre-reset v1 accounts.
- **Verification:** All 28 tests, production build and `git diff --check` passed. Wrangler applied the migration, HTTP checks verified the normal and elevated paths, and a repeat migration run kept new accounts. The explicit factory reset then removed the test accounts. Chromium loaded the sign-in gate without console messages.
- **Open:** No live GitHub backup, hosted database, or Windows installation was touched. Browser smoke did not exercise physical keypresses.

## 2026-12-03 — Localhost GitHub workspace backup and restore

- **Author:** AI coding assistant.
- **Changes:** Replaced terminal token setup with a localhost-only GitHub backup form. The updater starts the localhost app after updating, and the app commits encrypted workspace data to a private GitHub repository. Restore transfers account credentials and trading records, never active sessions or machine secrets. Local revision checks and GitHub file SHAs protect against overwriting divergent changes.
- **Verification:** All 27 tests, production build, and `git diff --check` passed. Two SQLite databases verified member/admin sign-in after restore, conflicts, and rejected public repos. Wrangler applied all migrations, and the built worker round-tripped an encrypted file in workerd/D1 with mocked GitHub. Chromium loaded the sandbox sign-in gate without console messages; loopback HTTP returned the restore affordance.
- **Open:** No real private GitHub repository, PAT, Windows launcher, or user database was used. Save and restore are manual; there is no automatic merge or live cross-PC sync.

## 2026-12-03 — Optional GitHub token setup

- **Author:** AI coding assistant.
- **Changes:** Added an explicit `--github-setup` mode to the Windows updater. It reads a token without echoing it, verifies it against the GitHub API, and fetches `main` without saving credentials. Normal public updates and Verdant accounts remain independent of GitHub credentials.
- **Verification:** All 26 tests, production build and `git diff --check` passed. Git resolved the temporary header only for the pinned repository URL, and a Linux pseudo-terminal smoke test verified hidden input and cancellation. Authenticated network requests were mocked in automated tests.
- **Open:** No native Windows run or real PAT-backed fetch was performed.

## 2026-12-03 — One shared workspace owner and fresh sign-in

- **Author:** AI coding assistant.
- **Changes:** Made the Windows launcher open a configured shared HTTPS workspace unless the server operator explicitly starts local mode. Removed the second owner password and verification challenge, revoked old sessions, and kept new tokens only in the active document. Added an operator-only reset that invalidates passwords without deleting usernames, workspace IDs or trading data.
- **Verification:** All 23 tests, production build and `git diff --check` passed. Applied migrations and ran the reset SQL on isolated Wrangler D1; HTTP smoke covered owner setup, registration, access, old cookies and logout. Chromium loaded the sign-in gate from a protected hash deep link without console messages. Linux launcher checks covered shared URL and invalid flags.
- **Open:** No native Windows run, deployment, or reset of a real user database was performed.

## 2026-12-02 — Username-based accounts

- **Author:** AI coding assistant.
- **Changes:** Replaced email fields and display names with usernames across owner setup, registration, sign-in, elevated access and account controls. Migration 0003 assigns unique usernames to existing accounts, retaining old sign-in identifiers as optional aliases without rewriting workspace IDs, sessions or trade data. Fixed a timing-sensitive snapshot test by freezing its model clock.
- **Verification:** All 22 automated tests, production build and `git diff --check` passed. Wrangler applied all migrations to local D1, and HTTP smoke tests verified setup, registration and case-insensitive sign-in. Chromium found the username fields on setup and sign-in with no console messages.
- **Open:** No production database or hosted deployment was changed.

## 2026-12-02 — Owner controls, research history and setup review

- **Author:** AI coding assistant.
- **Changes:** Added transactional owner setup, two-password scoped admin verification and account controls; portfolio and watchlist editing and assignment; tab and graph focus; a PAM, technical and options scanner; a setup reference library; realized P&L by individual and combined entry types; a trade what-if calculator and exportable option-chain history. Migration 0002 adds scoped sessions, collections, account audit and quote snapshots. Trade audit records the actor separately from the selected workspace.
- **Verification:** Integration tests cover transactional bootstrap, timed one-use challenges, registration pause, account resets/revocation, workspace isolation, archival deduplication, and scanner partial data. Chromium checked mobile setup, portfolio/watchlist flows, scanner, guides, snapshot review, focus, journal what-if, overlapping entry P&L and elevated account controls.
- **Open:** No hosted deploy, IBKR integration, real Tradier login, native Windows smoke test, or unattended market capture. Scanner rules are bounded proxies rather than complete course automation.
## 2026-12-02 — Trade-entry snapshots and outcome comparisons

- **Author:** AI coding assistant.
- **Changes:** Saved versioned entry context with paper trades: New York timing, available company and benchmark observations, optional manually entered characteristics, and a pre-entry bar for historical replays when available. Journal Details and export expose the snapshot, and Analytics compares the share of winners and losers for each group. Existing trade records were not rewritten.
- **Verification:** 14 automated tests, production build and `git diff --check` passed. Chromium at 375 px verified logging and closing two simulated trades, journal details, JSON export, and winner/loser shares by sector without page overflow or browser errors.
- **Open:** No real Tradier token or production deployment was used; provider coverage was tested with fixtures only.

## 2026-12-02 — Mandatory workspace sign-in and saved accents

- **Author:** AI coding assistant.
- **Changes:** Restored the sign-in portion of the previously uncommitted work. Removed guest workspace rendering, required an active session for market and workspace APIs, and saved the chosen accent alongside the account’s defaults while preserving the charcoal surfaces.
- **Verification:** 12 automated tests, production build and `git diff --check` passed. Chromium used built assets and an isolated SQLite-backed API to check a gated deep link, no guest market requests, 375 px layout, registration, accent persistence, sign-out, rejected password and sign-in.
- **Open:** One-time owner bootstrap, two-password elevation, account controls, portfolio/watchlist tools, focus modes, and scanner were absent from the resumed checkout and are not included in this round. No production deploy or real Tradier verification.

## 2026-12-02 — Preserve the original reference uploads

- **Author:** AI coding assistant.
- **Changes:** Added the original Stock Trading, PAM, Options, and VMI handbook uploads under `references/course/` for future contributors. Linked them from Verdant's handbook without replacing it.
- **Verification:** Compared the staged Git blobs byte-for-byte against the uploads, ran the existing automated suite and production build, and checked that the reference files are absent from built site assets. Source whitespace was preserved intentionally.

## 2026-12-02 — Green workspace accents

- **Author:** AI coding assistant.
- **Changes:** Switched the workspace highlight palette, chart marker, ticker tint, and favicon from blue to green in `public/style.css` and `public/index.html`. Kept the charcoal surfaces and gain/loss colors unchanged; updated the theme guidance in `Learning_doc.md`.
- **Verification:** All 11 automated tests, production build, and `git diff --check` passed. Checked green accent tokens, contrast on key surfaces, and favicon color parity in built assets. Chromium loaded the preview through the payoff chart without console messages.
- **Open:** No production deployment was performed.

## 2026-12-02 — Charcoal and blue theme, Windows launchers, contributor workflow

- **Author:** AI coding assistant.
- **Why:** Match the VMI-inspired gray workspace with lighter use of blue; make local startup and updates accessible by double-click; establish durable engineering handoff docs.
- **Changes:** Replaced green-tinted UI surfaces and chart literals with neutral and blue theme tokens in `public/`; kept gain/loss colors separate. Added `Start Trading.bat`, `Update Trading.bat`, and their Node startup runner in `tools/launch.mjs`. Added contributor rules and the initial Verdant learning handbook.
- **Verification:** All 11 automated tests, production build, and `git diff --check` passed. The Linux launcher installed locked dependencies and applied the fresh D1 migration, served the root and health routes, refused an occupied port, reused dependencies and the schema on a repeat start, and released the port on SIGTERM. Chromium loaded the themed preview through the payoff chart with no console messages.
- **Open:** Native Windows double-click, browser launch, window close, and updater smoke tests need an actual Windows host.

## 2026-12-02 — Initial trading workspace

- **Author:** AI coding assistant. Initial implementation `20683e7`; verification and refinements `89fb426`.
- **Changes:** Built the Pages/D1 paper workspace, options builder and scenarios, sign-in, risk sizing, journal and analytics, backdated admin audit, and stock-plan historical reconciliation. Used the VMI handbook for market-data provenance, workspace scoping, and replay principles rather than copying investing features.
- **Verification:** 11 automated tests passed; checked desktop and mobile Chromium workflows. Local simulated HTTP chain loads over 96 symbol–expiry pairs: 4.22 ms cold median, 4.01 ms warm median, and 8.61 ms slowest cold. Tradier was exercised with fixtures, not with a real token.
- **Open:** Provider latency and coverage, always-on execution, option exercise/assignment and automated option exits are not verified or not implemented. PAM setup names are user defined.
