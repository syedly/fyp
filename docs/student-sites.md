# AI Site Studio: student websites

Every student can have a personal static website (plain HTML, CSS and vanilla JavaScript; nothing is compiled
per student). They edit it by chatting with an AI in a full-screen, Lovable-style studio, or by asking the
general Feham AI chat ("make me a portfolio website"). The site shows **verified LMS data**: the quizzes they
created, their quiz results and success rate, achievements, and their published blog posts. **Nothing is public
until an administrator approves the exact version**, and an administrator can take any site offline at once.

The platform is pre-live: every flag defaults to **off**.

## Where things are

| Part | Path |
| --- | --- |
| Student studio (full screen) | `/studio` (client `pages/SiteStudio.jsx`) |
| Student blog | `/blog` (client `pages/MyBlog.jsx`) |
| Admin moderation queue | Admin → People → **Student Sites** (`/admin/student-sites`, client `pages/admin/AdminStudentSites.jsx`) |
| Live sites | `GET /org/<slug>` on the **API server** (`server/src/routes/publicSites.js`) |
| Server modules | `server/src/services/studentSites/` (config, slug, manifest, sanitizer, renderer, starterTemplate, aiAgent, siteService) |
| Studio and admin API | `server/src/routes/siteStudio.js`, `server/src/controllers/siteStudioController.js`, `server/src/controllers/adminStudentSitesController.js` |
| Blog API | `server/src/routes/blog.js`, `server/src/controllers/blogController.js` |
| AI site agent | `ai-engine/app/routers/site_agent.py` (`POST /sites/generate`) |
| General chat's website tool | `ai-engine/app/services/site_tools.py` (`edit_my_site`) |

## Data (MongoDB collections)

Mongoose creates the collections and indexes on first use, so there is **no migration step**.

- `studentsites`: one per student (`studentId` and `slug` unique). `status` is `draft`, `pending_approval`,
  `published`, `rejected` or `suspended`. Version pointers: `draftVersionId` (being edited), `submittedVersionId`
  (the exact version sent for review), `publishedVersionId` (the approved version, the only one ever served).
  Also `reviewNote`, `lastDecision`, `submittedAt`, `publishedAt`.
- `siteversions`: immutable versions (updates are refused by the model). `versionNumber`, `html`, `css`, `js`,
  `manifest` (the verified data snapshot), `source` (`starter`, `ai`, `sync`, `restore`), `promptUsed`,
  `aiSummary`, `aiModel`, `securityFlags`, `createdBy`. Unique `(siteId, versionNumber)`.
- `sitemoderationlogs`: every admin decision (`approve`, `reject`, `request_changes`, `suspend`) with the version
  and the note. Append-only.
- `blogposts`: a student's plain-text posts (`draft` or `published`).

## Environment variables

Server (`server/.env`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `STUDENT_SITES_ENABLED` | `false` | Turns on the studio, blog, admin queue and `/org/<slug>`. Off: all of them answer 404. |
| `STUDENT_SITES_AI_ENABLED` | `false` | Turns on AI editing (studio and general chat). Off: the studio still syncs, restores and submits. |
| `STUDENT_SITES_AI_EDITS_PER_HOUR` | `10` | Per-student AI edit cap per hour (failed attempts count). |
| `STUDENT_SITES_AI_EDITS_PER_DAY` | `30` | Per-student AI edit cap per day. |
| `STUDENT_SITES_AI_TIMEOUT_SECONDS` | `25` | Time limit of each AI call, 5–30 (the harness retries at most once). |
| `STUDENT_SITES_BASE_DOMAIN` | empty | Optional: also serve `org.<slug>.<domain>` and `<slug>.org.<domain>`. |
| `STUDENT_SITES_AUTO_APPROVE` | `false` | Local testing only: Submit publishes at once (ignored in production). |
| `STUDENT_SITES_CONTACT_RATE_MAX` | `5` | Contact form messages per visitor per 10 minutes. |
| `STUDENT_SITES_CONTACT_PER_DAY` | `50` | Contact form messages per site per day. |

AI engine (`ai-engine/.env`): `SITE_AGENT_TIMEOUT_SECONDS` (default 25) is the engine's own upper limit.

The Super Admin's **AI Settings** also have a "sites" feature for students (on by default when AI is on for
students); turning it off blocks AI edits from the studio and from the general chat.

The admin permission is `admin.sites.moderate` ("Student Sites — Review, Approve, Reject and Suspend"). The Super
Admin always has it; it is in the Student Affairs office preset, and can be ticked for any Sub Admin.

## How a version is made and published

1. First visit to `/studio` creates the site with the starter template (version 1) and a free slug from the
   student's name. The student can change the slug (lower-case letters, digits, single hyphens, 3–40 characters,
   reserved words such as `admin`, `api`, `org`, `www`, `auth`, `studio` refused).
2. Each AI edit, LMS data sync or restore makes the student's draft point at a version. AI edits and syncs create
   a new immutable version; restore points the draft at an earlier one.
3. **Submit for Approval** sets `pending_approval` and records the exact `submittedVersionId`. Editing while it
   waits withdraws the submission (back to `draft`), so an admin can never approve a version nobody reviewed.
4. The admin reviews the submitted version next to what is live now and decides:
   - **Approve**: `publishedVersionId` = the submitted version, `status` = `published`. The request must name that
     version id, or it is refused (409).
   - **Request changes** / **Reject**: `status` = `rejected`, with a required note the student sees.
   - **Suspend**: `status` = `suspended`; the site stops being served on the next request (no caching, no
     redeploy). Approving a version again reinstates it.
   The student gets a notification for every decision.
5. `/org/<slug>` serves the approved version while the site is not suspended. A newer draft under review never
   replaces it until it is approved.

## Pages

Besides the home page (`/org/<slug>/`) a site can have up to **6 more pages** (`/org/<slug>/<page>`), for example
`about`, `projects` or `contact`. Students ask the AI ("create an About page"); pages share the version's
`styles.css` and `app.js`, link to each other with relative links (`href="about"`, home `href="./"`), and the
script can tell which page it is on from `document.body.dataset.page`. `/org/<slug>` redirects to `/org/<slug>/` so
those links resolve under the site. Every page is sanitized and size-limited like the home page; page addresses
are lower-case letters, digits and hyphens, and words like `index`, `api` or `admin` are refused. The studio and the
admin review have page tabs.

## Contact form

Sites cannot contain forms, inputs or scripts that touch them. Instead the platform provides one safe contact form:
the AI puts `<div data-feham-contact></div>` where it should go, and the renderer replaces it with a fixed form
(name, email, message, a hidden spam trap, and a note telling visitors never to share passwords). Messages are posted
to `POST /org/<slug>/contact` (or `/contact` on a site host), which:
- accepts them only for a live, unsuspended site whose published page really has the form;
- parses at most 8 KB, keeps plain text only (name ≤ 100, email ≤ 200, message ≤ 2000 characters);
- rate-limits each visitor (`STUDENT_SITES_CONTACT_RATE_MAX`, default 5 per 10 minutes) and caps each site per day
  (`STUDENT_SITES_CONTACT_PER_DAY`, default 50); bots that fill the spam trap are thanked and ignored;
- stores the message in `sitecontactmessages` and notifies the owner, who reads and deletes them in the studio's
  **Messages** tab.
On a page with the form, the live CSP allows `form-action` to that exact contact address only (everywhere else it
stays `'none'`). Scripts that read or change forms are blocked, and stylesheet or page text about passwords, logins
or cards, or CSS that hides the form's note, is flagged for the reviewer. The AI never invents emails, phone numbers
or addresses.

## Local testing without an admin

`STUDENT_SITES_AUTO_APPROVE=true` makes **Submit** publish immediately (the studio button reads "Publish now"), so you
can test without an admin account. It is ignored when `NODE_ENV=production`, and every such publish is recorded in
the moderation log as an auto-approval. Leave it off (the default) for anything real.

## Verified data (no spoofing)

`services/studentSites/manifest.js` builds the snapshot on the server from the database only: name and the month
they joined (never email, roll number, grades or attendance), statistics from their own quiz attempts (attempts
flagged for cheating are left out; success = at least 50%), the quizzes they created with attempt counts and
averages, achievements derived from those numbers, and their published blog posts. Each version stores the snapshot
it was made with, so an approved version shows exactly the data the admin saw.

The page shows it two ways, both filled by the server's renderer:
- `data-lms="stats.averageScore"` slots: the server replaces the whole content of every slot element with the
  verified value, whatever the page or the AI put there.
- `<script type="application/json" id="lms-data">`: the full snapshot, JSON-escaped, for the page script to build
  lists with `textContent`. Any other element claiming that id is removed.
Numbers typed into the page instead of slots are flagged for the reviewer (`html-hardcoded-stat`).

## Security layers

- **Strict AI harness** (`services/studentSites/aiAgent.js` + `ai-engine/app/routers/site_agent.py`): the agent has
  no tools; it returns text only. The reply must be exactly `{ html, css, js, ai_summary }` (Zod on the server,
  Pydantic in the engine), with html ≤ 80 KB, css ≤ 40 KB, js ≤ 30 KB; prompts ≤ 2,000 characters. A reply that
  fails the schema or the scanner is retried **once** with the exact error; a second failure aborts and the draft
  is untouched. Each call is limited to 25 s by default; timeouts are not retried.
- **Prompt injection**: the student request, the current site and all LMS content (quiz titles, blog posts) go to
  the model as JSON-encoded untrusted data blocks, and the system prompt tells it to ignore any instruction inside
  them.
- **Sanitizer and risk scanner** (`services/studentSites/sanitizer.js`), on every AI bundle before saving and again
  on every render: an HTML allowlist (scripts, event handlers, `javascript:` URLs, iframes, objects, embeds, forms,
  meta, base, link, inline styles, SVG removed; https/mailto links only; https or inline-image `src` only), CSS
  cleaning (`@import`, non-https `url()`, `expression()`, bindings, markup), and a JavaScript scanner that **blocks**
  network calls (`fetch`, XHR, WebSocket, EventSource, sendBeacon, WebRTC), cookies and storage, `window.parent`
  / `top` / `opener`, `postMessage`, navigation, `eval` / `Function`, `document.write`, workers and `</script`, and
  **warns** about obfuscation, `innerHTML` and touching verified-data slots. Findings are stored in
  `securityFlags` and shown to the reviewer.
- **Sandboxed previews**: the studio and the admin review show sites in `<iframe sandbox="allow-scripts"
  referrerpolicy="no-referrer" srcdoc=…>`, never with `allow-same-origin`, so site scripts get an opaque origin
  with no access to cookies, storage, the sign-in token or the parent page. The preview sends no `postMessage`
  and none is listened for. The document also carries the strict CSP as a `<meta>` tag.
- **Live headers** on `/org/<slug>` (and the 404/503 pages):
  `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https: data:; font-src https: data:; connect-src 'none'; form-action 'none'; frame-ancestors 'self'; base-uri 'none'`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, a restrictive
  `Permissions-Policy`, `X-Frame-Options: SAMEORIGIN`.
- **Rate limits**: per-student hourly and daily AI edit caps counted from the AI usage log (survives restarts).
- **Kill switch**: Suspend takes one site offline at once; `STUDENT_SITES_ENABLED=false` takes every site offline
  (restart the server to apply an env change).

### Before public launch: use a separate domain

Live sites are served by the API server, which is already a different origin from the app in development
(`http://localhost:5000` vs `http://localhost:5173`). Before going public, serve student sites from a **separate
registrable domain** (for example `univertree-sites.com`), not a subdomain of the LMS: point that domain at the API
server (or a proxy that forwards only `/org/*` and the site hosts to it) and set `STUDENT_SITES_BASE_DOMAIN`. Then
student JavaScript can never share cookies or storage with the LMS, even if a future change loosened the CSP.

## The general AI chat

The floating Feham AI chat has an `edit_my_site` tool, attached only when a student asks to create or change their
own website/portfolio (never during a quiz or in scheduled runs). It calls `POST /api/site-studio/ai-edit` as that
student, so the same harness, limits, sanitizer, version history and approval apply. The chat emits `siteUpdated`,
and an open `/studio` page reloads its preview immediately.

## API

Student (role Student, own site only; all answer 404 while `STUDENT_SITES_ENABLED` is off):

| Method | Path | Body | |
| --- | --- | --- | --- |
| GET | `/api/site-studio` | | Site, draft (with rendered preview), live version, history, limits, AI quota. Creates the site on first use. |
| POST | `/api/site-studio/slug` | `{ slug }` | Change the address (400 invalid, 409 taken). |
| POST | `/api/site-studio/ai-edit` | `{ prompt }` | AI edit. `?stream=1` streams progress as server-sent events. 429 over the cap, 503 when AI is off, 403 when suspended, 422 when the AI could not produce a valid bundle. |
| POST | `/api/site-studio/sync-lms` | | New draft version with fresh verified data. |
| POST | `/api/site-studio/restore` | `{ versionId }` | Make an earlier version the draft. |
| POST | `/api/site-studio/submit` | | Submit the draft for approval. |
| GET / POST / PATCH / DELETE | `/api/blog/mine`, `/api/blog`, `/api/blog/:id` | `{ title, body, status }` | The student's blog posts. |

Admin (`admin.sites.moderate`):

| Method | Path | Body | |
| --- | --- | --- | --- |
| GET | `/api/admin/student-sites` | `?status=&q=` | List with student, slug, status and security-flag counts. |
| GET | `/api/admin/student-sites/:siteId` | | Submitted/draft and live versions (rendered), flags, prompt history, decisions. |
| POST | `/api/admin/student-sites/:siteId/decision` | `{ action, note, versionId }` | `approve` (needs the submitted `versionId`), `reject`, `request_changes`, `suspend` (notes required for the last three). |

Public: `GET /org/<slug>` (and, with `STUDENT_SITES_BASE_DOMAIN`, any path on `org.<slug>.<domain>` or
`<slug>.org.<domain>`).

## Local testing

1. In `server/.env` set `STUDENT_SITES_ENABLED=true` and `STUDENT_SITES_AI_ENABLED=true`, then `npm start` in
   the repository root.
2. Sign in as a student and open **AI Tools → AI Site Studio** (`/studio`). Try a quick edit ("Dark mode portfolio")
   and watch the progress steps and the preview update. Optional: write and publish a post under **Learning → My
   Blog**, then **Sync LMS data**.
3. Ask the floating AI chat "make my website show my top quizzes first" while the studio is open: the preview
   updates when it is done.
4. **Submit for Approval**.
5. Sign in as the Super Admin (or a Sub Admin with `admin.sites.moderate`) and open **People → Student Sites**.
   Review the submitted version next to the live one, then **Approve**.
6. Open `http://localhost:5000/org/<slug>`: the approved site is served with the strict headers.
7. **Suspend** it: the same URL now answers 503. Approve (reinstate) to bring it back.

Automated tests: `node --test tests/studentSites.test.js` in `server/`, and `python -m pytest
tests/test_site_agent.py tests/test_site_tools.py` in `ai-engine/` (with its venv).

## Custom domain and wildcard subdomains (later)

`/org/<slug>` is the default and needs no DNS. To also serve `org.<slug>.<domain>` and `<slug>.org.<domain>`:

1. Use a domain you own (a platform domain such as `vercel.app` cannot host your own wildcard subdomains).
2. Add wildcard DNS records pointing at the host that runs the Feham API server, for example
   `*.org.sites.example.com CNAME api-host.example.net` (for `<slug>.org.<domain>`) and, for the `org.<slug>` form,
   records for `org.*`-style names as your DNS provider allows (many only support one wildcard label, in which case
   prefer the `<slug>.org.<domain>` form).
3. Issue a wildcard TLS certificate for the same names (for example with your proxy or hosting provider).
4. Set `STUDENT_SITES_BASE_DOMAIN=<domain>` and restart the server. Requests whose host matches either pattern are
   answered by the site handler before any other route, whatever the path, so the API is never reachable on a site
   host.
5. On Vercel: add the custom domain and its wildcard to the project that proxies to the API server; Vercel needs the
   domain's nameservers (or a verified wildcard CNAME) to issue the wildcard certificate.
