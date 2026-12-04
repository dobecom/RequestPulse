# RequestPulse

RequestPulse is a browser-only React application for exploring IIS W3SVC access
logs, HTTP.sys HTTPERR logs, Windows Event Viewer evidence, and IIS
configuration. It also analyzes IIS Failed Request Tracing (FREB) XML files.
Parsing, filtering, aggregation, configuration comparison, and
raw-row navigation happen locally in the browser. Raw evidence is never sent to
an API.

## Features

- Separate file pickers and drop zones for all five evidence types, with compact
  responsive spacing on Home
- Home folder selection and folder drag/drop scan subfolders and extract ZIP
  files locally, then detect supported evidence using filenames and existing
  content validators. Other files are skipped. The combined original folder
  size (including ZIP and unsupported files) must not exceed 3 GiB; exceeding
  it rejects the whole batch and recommends adding files individually.
  Extracted sizes do not count toward this limit. Nested ZIPs are supported up
  to five levels; encrypted/corrupt entries report errors without blocking
  other valid files. Browser memory still limits very large expanded archives.
  Folder-relative and archive paths distinguish duplicate filenames; folder
  imports do not create reusable file handles
- UTC Today and Total visitor counts appear in the shared footer on every tab
- Wide multi-file FREB upload with per-request selection and browser-local XML parsing
- Deduplicated Top 5 FREB error signatures across loaded traces
- IIS request-pipeline visualization that identifies the failing stage and module
- XML-managed FREB definitions, likely causes, and recommended actions
- Side-by-side Event Viewer and IIS configuration upload areas
- Independent Application/System Source and Event ID filters, with
  channel- and provider-specific IIS defaults in
  `src/features/logs/reference/event-viewer-reference.json`
- Shared case-insensitive keyword search across Application and System Source,
  Event ID, Details, file names, provider identities, and raw event data.
  Search combines with the selected UTC week and channel filters, persists
  across week changes, and clears on Restore defaults or new evidence
- Collapsed top-10 Event ID summaries per channel; expand a source/ID entry
  for meaning, likely causes, recommended actions, and official references
- Source/Event ID filter counts and Event ID details share the chart/raw tables' selected UTC week, Source,
  Event ID, channel severity, and shared keyword filters
- Source-specific event explanations with explicit Unknown handling for
  unreferenced IDs
- Configs is the first tab after Home (Home, Configs, W3SVC, HTTPERR, Events,
  FREB). On every page, a round arrow button appears at the bottom-right once
  the page is scrolled down and returns to the top (smooth scroll, reduced-motion
  aware); it stacks below any file-type notice so they never overlap
- Configs page order: the local schema-analysis note, jump links to the
  applicationHost.config and web.config findings (smooth scroll, reduced-motion
  aware), the architecture diagram, then the two schema-comparison tables.
  Pools, sites, applications, virtual directories, bindings, FTP and ARR are
  shown once, in the diagram
- 2.5D isometric IIS architecture diagram at the top of Configs: client
  requests animate into an entry stack that separates two scopes. The
  **Global rules** tier holds what only applicationHost.config can define
  (global URL Rewrite rules and global ARR routing rules). The **Server-level
  settings** tier holds IP and domain restrictions, Request Filtering, HTTP
  redirect, distributed URL Rewrite rules and authentication, which sites
  inherit and may override. Each site card shows only its own site-level
  overrides. The stack then leads into web/FTP sites, the application pools
  they use, and database links parsed from connection strings. No ordering is
  claimed between the layers of the inherited tier.
- ARR is drawn as a separate, server-level lane, not a filter layer. Its
  routing rule is a URL Rewrite rule that targets a server farm or a proxy
  host. It is usually a global rule (the farm wizard creates
  `ARR_<farm>_loadbalance`), but a rule in a site's web.config also works and
  is labelled "Site" in the lane. The request still arrives through the site
  that matches its binding; a matching rule proxies it instead of the site's
  content handler. A farm that no rule references routes nothing and is shown
  as idle. Rules are listed once, in the lane, and kept out of the URL Rewrite
  layer counts. Application pool status, binding ports, endpoint URLs,
  virtual-directory trees, enabled authentication and ARR server farms with
  enabled state and rule-to-farm routing are included. The layout is
  responsive and switches to a stacked flow on narrow screens
- Every dashboard that is showing synthetic sample data (W3SVC, HTTPERR, Events,
  FREB, Configs) has a dashed "This page is currently showing sample data."
  area with an Add files button. Files can also be dropped onto that area. Only
  the tab's own file type is accepted; other files are refused with a
  bottom-right notice that says which files the tab expects
  (`src/features/workspace/uploadTargets.ts`)
- Selecting a site, FTP site, application, virtual directory, ARR farm or
  entry layer opens a balloon with collapsible App pool / ASP.NET / IIS
  categories listing only settings changed from IIS defaults. A web.config can
  be attached to a scope to merge its overrides; secrets are masked
- applicationHost.config and web.config comparison against a bundled XML
  catalog generated from every IIS configuration schema installed on Windows
- Focused risk guidance for high-signal application pool, request, proxy,
  authentication, ASP.NET, session, error-detail, cookie, and tracing settings
- Synthetic applicationHost.config and web.config previews when no uploaded
  configuration files are available
- Dynamic `#Fields` parsing with strict format validation and UTC timestamps;
  IIS and NCSA log formats normalized to W3C fields
- W3SVC per-file, per-UTC-day dashboards with request count and average
  `time-taken` timelines
- HTTPERR hourly-file merging by UTC day with a dynamic count timeline
- Immediate method, URI, date/time, status, timing, queue, reason, site, and
  discovered-field filters
- Hoverable Recharts timelines; selecting a point opens the first source row
- Event Viewer raw tables start with 50 rows and append the next 50 at the
  bottom, with a keyboard-accessible Load more fallback; other raw tables
  retain pagination
- Both Event Viewer raw tables expand full Details with a row click or a
  keyboard-accessible message button, with wrapping even in narrow layouts.
  Expanding a row does not reposition page/table scrollbars; chart selection
  retains explicit navigation. Expanded rows expose message provenance,
  original event data and raw XML
- Responsive Microsoft/Fluent-inspired design using Segoe UI and CSS variables
- Best-effort session visit audit containing only `sessionId` and `page`
- RequestPulse browser favicon and Open Graph link-preview metadata

## Local development

Requirements: Node.js 24 and npm.

```powershell
npm install
npm run dev
```

The default development URL is `http://localhost:3001`. Copy
`.env.dev.example` to `.env.dev` for local development or `.env.prod.example`
to `.env.prod` for a production-mode preview. Both local files are ignored.

`VITE_APP_ENV` selects the application profile, `VITE_API_BASE_URL` defaults to
`/api/v1`, and the development/preview ports default to `3001`.

The unlinked `/version` route reads release history from
`requestpulse.app.application_versions`. Update `release.json` before a new
release; Core-DevOps records its version, description, and Git revision during
deployment.

Release descriptions use `[Fix]`, `[Improve]`, `[Feature]`, `[Security]` and
`[Chore]` headings followed by individual changes. Keep `release.json`'s
description on one line for the deployment scripts, separating items with
semicolons, for example:
`[Fix] - Corrects chart values; - Fixes filter reset [Improve] - Simplifies navigation`.
The page also accepts newline-separated headings and bullets. Older untagged
descriptions are split into individual sentences/clauses and grouped using
their leading Adds, Fixes, Improves or Reworks wording (otherwise Improve).
Existing immutable release rows are not rewritten. Release dates display as
UTC `YYYY-MM-DD`; times and source revisions remain stored but are not shown.
The corrected Events release `v1.6.1` includes `v1.6.0`'s changes in one
display entry. Both original records remain available in the DB/API; the page
only consolidates the older entry after the correction is recorded.

## Quality checks

```powershell
npm test
npm run lint
npm run build
```

## Container

The image uses Node 24 Alpine to build and nginx 1.29 Alpine to serve the SPA.
nginx proxies `/api/` to `core-server:3100`.

```powershell
docker build -t requestpulse .
docker run --rm -p 3001:80 requestpulse
```

Open `http://localhost:3001`. The container health endpoint is `/healthz`.

Application HTML (including SPA fallback routes) is cached for 12 hours
(`max-age=43200`). Hashed assets retain their 365-day immutable cache, while
`/version` remains `private, no-store`. Existing open tabs do not automatically
reload when a release is deployed; cached HTML may use the previous release
until it is revalidated.

## Log recognition

- W3SVC: an active `#Fields:` header must include `cs-uri-stem` and `time-taken`.
  Header-less IIS log format (comma-separated, local server clock) and NCSA
  common log format (`[dd/Mon/yyyy:HH:mm:ss +zzzz]`) files are also detected
  and reordered into W3C fields (`date`, `time`, `s-sitename`, `s-computername`,
  `s-ip`, `cs-method`, `cs-uri-stem`, `cs-uri-query`, `cs-version`, `cs-username`,
  `c-ip`, `sc-status`, `sc-win32-status`, `sc-bytes`, `cs-bytes`, `time-taken`;
  only the fields the source format records). NCSA offsets are converted to UTC;
  IIS format has no offset, so its recorded clock is shown as-is on the UTC axis.
  NCSA records no `time-taken`. Original lines stay available as raw rows.
  Text logs are read in streamed chunks because `Blob.text()` silently returns an
  empty string above roughly 512 MB. To protect browser memory (~675 B per parsed
  row) at most 2,000,000 rows are held in detail. For larger files the first pass
  still scans every line (a 1.17 GB / 8.4M-line NCSA log takes about 20 s) and
  builds an hourly UTC overview (request, 4xx and 5xx counts plus byte offsets).
  W3SVC then shows that whole-file chart and lets you pick a UTC hour range; the
  range is re-read with `File.slice` and replaces the detail rows. HTTPERR keeps
  the first 2,000,000 rows with a row-limit warning.
- HTTPERR: an active `#Fields:` header must include `s-reason` and `s-queuename`.
- IIS configuration: `applicationHost.config` and `web.config` must contain a
  valid XML `<configuration>` root.
- FREB: each XML file must contain a `<failedRequest>` root and trace events.

Headers may change within a file. RequestPulse applies the active header to each
subsequent data row and preserves the original source file and line number.

The configuration reference is stored at
`src/features/config/reference/iis-configuration-reference.xml`. Regenerate it
on a Windows IIS machine with:

```powershell
.\scripts\generate-iis-configuration-reference.ps1
```

The generated catalog contains schema defaults, types, validation metadata, and
allowed enum values. Findings cover explicit non-default values only. Missing
settings may be inherited from parent configuration and are not treated as
disabled.

The architecture diagram uses static, locally bundled assets rather than remote
images: isometric SVG icons in `src/features/config/diagram/assets/`, the
default-diff reference in
`src/features/config/reference/architecture-reference.xml`, and ARR/URL
Rewrite/proxy defaults and routing semantics in
`src/features/config/reference/arr-configuration-reference.xml`. The sample
shown without uploaded files is
`src/features/config/samples/synthetic-applicationHost.config` plus
`synthetic-web.config`; every host name, address and secret in them is
synthetic. The sample declares three web sites (Commerce Storefront, Commerce
API, Reports Legacy) and two FTP sites.

The FREB analysis reference is stored at
`src/features/freb/reference/freb-analysis-reference.xml`. It records the IIS
pipeline stages and evidence-linked module, status, HRESULT, cause, and action
rules used by the local dashboard.

The Event Viewer source/default rules and curated troubleshooting explanations
are in `src/features/logs/reference/event-viewer-reference.json`. Source menus
show all distinct sources present in the selected UTC week, not the
server's installed provider registry. The browser cannot enumerate that registry.
Filter badges count the same matching rows as the chart, raw tables and Event ID
details. Weekly options stay available with zero counts when excluded by active
filters. Changing weeks restores that week's IIS Source/Event ID defaults while
preserving channel severity selections; Restore defaults also uses that week.
Classic names such as `IISCTLS`, `IISLOG`, `W3SVC`, `W3SVC-WP`, and `WAS-LA`
are recognized alongside modern provider names.
Source labels are managed separately from provider identities in
`src/features/logs/reference/event-source-display.json`. For example,
`Microsoft-Windows-IIS-IISReset` and its verified classic alias `IISCTLS`
display as `IIS-IISReset`. The mapping also covers IIS worker processes,
W3SVC, management, logging, performance counters, and WAS. The previously
missing W3C Logging Service (`Microsoft-Windows-W3LOGSVC` / `W3LOGSVC`) and
performance-counter alias `W3Ctrs` are included. Unverified spellings such as
`IIS-W3SVCLog` are not guessed to be aliases of another provider.

Rendered Provider text in the file is retained and used when it is not merely
a known identity/alias. Unknown providers keep their original names; no global
prefix removal is performed. Menus, raw rows, and Event ID details use Source
display labels, while filtering and aggregation use separate provider keys.
Provider GUID/Name, legacy EventSourceName, and rendered text remain inspectable
in the Source tooltip; raw XML is unchanged. Identical display names do not
merge unrelated provider identities. Actual event channels, not a mapping's
expected channel, determine membership; explicit non-Application/System
channels are rejected rather than reassigned using the filename.

`event-viewer-catalog.json` supplements the curated explanations with exact
provider/ID message templates exported from installed Windows metadata.
It records the generating Windows build and is not an exhaustive Windows
Server catalog. Native EVTX commonly stores insertion values rather than
the description displayed by Windows Event Viewer. The parser prefers an
exported rendered message, then reconstructs a description locally only when
the bundled provider identity/GUID, channel, Event ID and explicit version
match and its template can be completely resolved. Missing/unsupported
templates retain the event data/XML with an explicit unavailable-message
label rather than inventing a description. The catalog includes WAS/IIS and
Service Control Manager templates; it does not load Windows DLLs or guarantee
every provider/version. Original event data/XML remain inspectable.
Template insertion parameters are not rendered event values,
and provider templates show N/A for likely causes and recommended actions
when no curated event-specific guidance exists. Unavailable, conflicting, and
unreferenced provider/ID combinations remain **Unknown**. In particular,
IIS-Logging normally writes to its own ETW channel, not Application/System;
the catalog does not relabel such events as System records.

To refresh available Application/System templates on a Windows IIS machine
without reading event records:

```powershell
.\scripts\generate-event-viewer-catalog.ps1
```

## Privacy

Only the audit request is sent: one non-blocking POST per browser session to
`${VITE_API_BASE_URL:-/api/v1}/audit/visits`, with this shape:

```json
{ "sessionId": "browser-session-uuid", "page": "/" }
```

File names, raw lines, parsed values, filters, and chart data remain in browser
memory and are discarded when the page is closed or refreshed.
