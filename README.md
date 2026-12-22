# Kovalenko Creatives

The website for Kovalenko Creatives, a software studio that builds websites, apps and integrations for businesses. It uses the "Studio" design: a light, roomy layout with real project screenshots at the top, one green accent, and plain words instead of technical ones. It shows what the studio builds (with optional maintenance and upgrades), selected work with real app screenshots, how a project runs, the company background and toolkit, and how to get in touch.

It is a plain static site. There is no build step, no framework, no server and no third-party scripts.

## Files

| File | What it holds |
|---|---|
| `index.html` | Page structure and all fixed copy: hero with project screenshots, services, work, process with the sample project panel, about, contact |
| `styles.css` | All styling for the Studio design. Colours and fonts are tokens at the top, with light and dark versions |
| `projects.js` | The data the page renders: project totals (`BODY_OF_WORK`) and the project cards (`PROJECTS`) |
| `app.js` | Renders the project cards and their screenshot carousels, the project total and the copy-email button |
| `stories.js` | The row of project circles above the work cards and the full-screen stories viewer (tap or swipe through screens, Esc or swipe down to close). Built from `PROJECTS`; any project with screenshots gets a circle |
| `motion.js` | Scroll reveals, the project count-up and the service-card glow; skipped for visitors who ask for less motion |
| `chat.js` | The "Questions?" assistant: answers common questions from a fixed list and leads visitors to email. Runs entirely in the browser |
| `images/` | Screenshots used in the project carousels |
| `fonts/` | The typeface (Inter Tight), self-hosted, with its SIL Open Font License file |
| `tools/check.mjs` | Site check: data loads, screenshots and links exist, no private details, no risky claims. Run `npm run check` |
| `tools/browser-test.mjs` | Browser tests: loads the page at five screen sizes and checks layout, accessibility, keyboard use, screenshots, assistant, security and search basics. Run `npm test` |
| `package.json` | Test tools only (Playwright and axe). The site itself needs nothing installed |
| `CLAUDE.md` | Rules for AI agents that update the site |
| `.github/workflows/pages.yml` | Runs the site check and browser tests on every push and pull request |
| `tools/preview.py` | Builds the one-file review copy published to claude.ai for invited reviewers: `python3 tools/preview.py OUT.html` |
| `review/` | The review copy's feedback section (`feedback.js`, `feedback.css`), where invited reviewers comment on what each part needs. Never part of the live site |
| `tools/build.sh` | Collects only the website files into `_site/` for Cloudflare Pages to publish |

## Previewing locally

Serve the folder and open it in a browser:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `index.html` straight from disk also works.

## Common edits

**Change the project total.** Edit `BODY_OF_WORK` at the top of `projects.js`. The "projects built" number in the hero adds it up. Only the total is shown, never project names.

**Add, remove or reorder a project.** Edit the `PROJECTS` list in `projects.js`. The first entry is the large featured one; with seven entries the rest fill an even grid. Each entry has:

- `title`, `description`
- `kind`: what it is, shown above the title, such as `Church app`
- `status`: shown after the kind, such as `Custom · private` or `In development`
- `slides`: screenshot paths (`'images/app-1.webp'`) that visitors swipe through. Leave it empty (`[]`) to show the title on the dark top instead
- `url` (optional): adds an "Open app" button

**Add screenshots.** Put them in `images/` and list them in the project's `slides`. Portrait phone screenshots cropped to about 9:13 fit the cards best; WebP keeps them small.

**Change what the assistant says.** Edit `TOPICS` in `chat.js`. Each topic has a button label, an answer, and the follow-up topics offered after it. The `email` topic shows the email buttons. Nothing visitors click is sent anywhere.

**Change the copy.** Everything else lives in `index.html`.

## Testing

Run everything with:

```sh
npm install        # once, installs the test tools
npm test           # site check, then browser tests
```

On a machine that already has Chromium, point the tests at it with `CHROMIUM_PATH=/path/to/chromium npm test`; otherwise run `npx playwright install chromium` once.

**Site check** (`tools/check.mjs`, no install needed):
- Project data loads and every screenshot file exists
- Every file the page loads exists and every in-page link has a target
- No private claude.ai links, no email except the studio's, no phone numbers
- No risky claims in the page or assistant: guarantees, funnel or lead-gen service offers, promises about every device, promised lead numbers or turnaround times, "best" claims, or saying private apps are available
- The scope panel stays labelled as a sample
- The live build (`tools/build.sh`) publishes only website files, with developer comments stripped and no links to anything outside the site, so search engines and AI crawlers read only the page itself

**Browser tests** (`tools/browser-test.mjs`), at small phone, phone, tablet, desktop and dark mode:
- No sideways scrolling; all screenshots and both fonts load; no missing files or page errors
- No requests to any other company
- Carousels work by dots and by swipe; the assistant fits on screen and ends at the studio email
- Zero accessibility issues in axe, with the assistant open
- Keyboard only: every main control and carousel is reachable, with a visible focus ring
- 200% zoom, reduced motion, and JavaScript turned off all still work
- The page's security policy blocks injected scripts
- Search basics: title, description length, language, one main headline, only the studio email

The check workflow runs both on every push and pull request.

## Automated updates

The site is set up so AI agents can make routine updates safely. `CLAUDE.md` tells them what they may change and what must never be published. `npm test` enforces the mechanical parts (see Testing above). The check workflow runs it on every push and pull request. Cloudflare publishes whatever reaches the production branch, so updates go to the `staging` branch first and the release checker moves them live (see Releases).

## Accessibility

The page is checked with axe (the standard automated accessibility checker) in light mode, dark mode and on a phone, with no issues. Every image has a text description, all content sits in page landmarks, the screenshot carousels can be reached and scrolled with the keyboard, focus is always visible, the layout holds at 200% zoom, and animation is off for visitors who ask their device to reduce motion. Without JavaScript the page still shows all its text, and a short list replaces the project cards.

## Privacy checklist for new content

This site is public. Before adding a project or screenshot, check that it shows none of the following:

- Real names of private people (clients, friends, family, church members)
- Personal finances, health information or addresses
- Your own saved data from an app. Take screenshots from a fresh copy with example data instead
- Unreleased details of projects that are meant to stay private (Next Steps is kept to a short description and placeholder screens on purpose)
- Links to private claude.ai artifacts or private repositories

## Security

- **Content Security Policy.** `index.html` only allows the site's own scripts, styles, images and fonts. Inline and third-party scripts are blocked, the page cannot be used to post forms anywhere, and plugins are disabled.
- **No third-party requests.** Fonts are self-hosted, so loading the page sends nothing to Google or anyone else. That keeps the site clear of privacy rules on sharing visitors' IP addresses, and means no cookie banner or privacy policy is needed for the site itself.
- **No secrets.** The site has no API keys, tokens or backend. Nothing here needs to be kept secret, and nothing secret should ever be added.
- **No visitor data.** There are no forms, cookies, analytics or trackers. The contact section and the assistant both lead to an email address; the assistant runs in the browser and sends nothing.
- **Text only.** `app.js` and `chat.js` build every element with `textContent`, never as raw HTML, so project data and assistant answers cannot inject markup.
- **External links** open in a new tab with `rel="noopener"`.

## Review copy and feedback

Before launch, a one-file review copy is published to claude.ai (`tools/preview.py`). It adds a `/feedback` section where invited reviewers, signed in with their Claude account, open claude.ai's comment box on any section of the page. Comments are stored by claude.ai, not by the site. The live site never includes this section: `tools/build.sh` copies only the website files.

## Deploying

The site is published by Cloudflare Pages, connected to this (private) repository. Cloudflare publishes only the website files, never the repository's history, docs or tests. Every push to the production branch goes live automatically.

Cloudflare Pages settings:

- **Production branch:** the branch the site is published from
- **Build command:** `sh tools/build.sh` (copies only the website files into `_site/`)
- **Build output directory:** `_site`
- **Preview deployments:** off, so unfinished branches never get a public link

The workflow in `.github/workflows/pages.yml` runs the site check and browser tests on every push and pull request. Run `npm test` before pushing to the production branch, since Cloudflare publishes whatever is pushed there.

To use a custom domain, add it in the Cloudflare Pages project under **Custom domains**.

## Client portal: sign in with Google

People can sign in to `/portal/` with their Google account. The first time, they enter the project code you sent them; it is saved to their account, so next time they go straight to their project. They can add more projects with more codes (My projects > Add a project). Their messages always carry their Google name. The name-and-code sign-in still works alongside it.

Setup (once):

1. Google Cloud Console > APIs & Services > OAuth consent screen: External, app name "Kovalenko Creatives", scopes `openid`, `email`, `profile`.
2. Credentials > Create OAuth client ID > Web application. Authorized redirect URI: `https://kovalenko-creatives.pages.dev/api/auth/callback` (add one for any custom domain too).
3. Cloudflare Pages project > Settings > Variables and secrets: `GOOGLE_CLIENT_ID` (text), `GOOGLE_CLIENT_SECRET` (secret), `OWNER_EMAILS` (text, your Google address; that account gets the admin view without the password).
4. Redeploy. Until these are set, the portal shows only the name-and-code sign-in.

Accounts, the projects they added, and sign-in sessions are stored in D1 (`portal_members`, `portal_member_projects`, `portal_sessions`; only a hash of each session is kept). Sessions last 60 days; signing out ends them.

## Meeting reminders

On a project's Plan tab, the Meetings card shows upcoming meetings with a Join button. Signed in as the
owner, open **Add a meeting**: title, date and time, Zoom link, who to email, and an optional note.
With "Email a reminder the day before at 9 AM" ticked, the reminder is due at 9 AM (your time) the day before.

Clients see the time, title, note and link. Only the owner sees the reminder emails. Meetings are stored in
the `portal_meetings` table (created on first use).

Reminders are sent by an hourly Claude scheduled task with the Gmail and Cloudflare connectors. It looks for
`status = 'scheduled' AND reminded_at IS NULL AND remind_at <= now`, emails each attendee from the owner's
Gmail, then sets `reminded_at`. Changing a meeting's time queues the reminder again; cancelling stops it.

## Project requests and the studio assistant

Anyone who signs in to the portal with Google can send a project request from **Start a new project**:
the kind of project (church website, ministry or network platform, app or integration, something else),
their organization, what they need, and an optional timeline and budget. Each account can have at most
three requests waiting.

Requests appear at the top of the owner dashboard under **New project requests**:

- **Accept and start project** asks for the project name, then creates the project with a long random code
  (KC-XXXX-XXXX). It adds the starter plan for that kind of project (`functions/api/_templates.js`) and links
  the project to the requester's account. It also queues a planning job for the studio assistant.
- **Decline** takes an optional short note, which the requester sees.

**Changes to an existing project** use the same form (**New project or request** > **A change to a project**).
A client's change becomes a task in that project's plan and waits for approval under **Needs your attention**.
The owner has the same form behind **New request** on the dashboard: a change goes straight into the plan, and a new project can
include the client's name and email.

**From Claude Code**, type `/new-request` and say what is needed. It runs `tools/new-request.mjs`, which posts
to `/api/requests` with the studio key. Everything it creates waits for the owner, and clients can't see its
changes until they are approved. The key can only create requests and read project names. Setup (once):

1. Make a long random key: `openssl rand -hex 32`.
2. Cloudflare Pages project > Settings > Variables and secrets: add it as the secret `STUDIO_KEY`, then redeploy.
3. In the Claude Code environment, save the same key as the network secret for `kovalenko-creatives.pages.dev`
   (header `Authorization`, prefix `Bearer`). On your own computer, set `STUDIO_KEY` in your shell instead.

New projects are stored in `portal_projects`, requests in `portal_requests`, and assistant jobs in
`portal_agent_jobs`. The fixed projects in `functions/api/_projects.js` still work as before.

The studio assistant is an hourly Claude scheduled task that uses the Cloudflare connector. For each queued
`draft-plan` job, it reads the request brief and adds project-specific tasks as **pending** tasks by
"Studio assistant". These suggestions are hidden from clients by the API until the owner approves them in
the project or from **Needs your attention**. The assistant never messages clients, never changes or
deletes existing rows, and never approves anything itself.

## Project inquiry form

The contact section of the public website has a form: name, email, business (optional), what they need (website, app, integration or something else), a description, and optional timeline and budget. It sends to `/api/inquiry` on this same site (`functions/api/inquiry.js`), which saves it in the portal's request list (`portal_requests` in D1). Nothing goes to any other service, and the email address stays as a second way to get in touch.

In the portal it shows under **New project requests** on All projects, with **Accept and start project** and **Decline**. Accepting creates the project with a starter plan (a website gets the new `website` template), and then offers to email the person their project link: OK opens your email app with a welcome message and the link written out; Cancel copies the message instead.

Spam and floods: only this site's own pages can post, a hidden field catches simple bots (they are thanked but not saved), one email address can have three inquiries waiting at most, and there is a ceiling of 30 new requests an hour.

## Review links (two levels of access)

- **Collaborators** open a project with its project code or invite link. They see the essentials:
  **Website** (the first screen: the live site to tap, **Edits**, and **General comments**) and **Plan** (progress,
  what is waiting on them, the plan to read, meetings, the latest update and links). They tick off only their own
  items. Ideas, history and item requests are only on the owner's screen; this is a simpler view, not a
  permission, so the API still allows them.

The picture on the first screen is the project's real website, small and live (a sandboxed frame of its address in
`PROJECT_SITES`), with a sample note on it. Tapping it opens the site to pin notes. A site that refuses to be framed
shows an empty picture, but the link still works. On the plan, the circle finishes an item and tapping the item opens
its notes (and **Remove this item** for the owner). **History** and **Copy for Claude** are at the end of the plan.

- **Reviewers** open a project with a review link (code `R-XXXX-XXXX-XXXX`). They see only the website and
  the **Website** page. They can pin notes on the website, add edits, reply to notes, and comment in
  **General comments** (messages with task_id `review`, which the whole project team also sees). The API
  refuses everything else: tasks, chat, updates, history, ideas, links and meetings.

Each project has one reviewer link that all reviewers share. Use **Share link ▾** on a project (on the
dashboard, or next to the project name inside it): **Collaborator link** copies the full-access invite, and
**Reviewer link** copies the reviewer link, making it the first time. It also appears inside the project under
**Plan → Reviewer link**, where **Turn off** stops it straight away (every request checks that the
link is still active). After turning it off, the next **Reviewer link** makes a new one.
Links are stored in `portal_share_links`.

## No Place Left SoCal API

`functions/api/npl/` is a small API for the No Place Left SoCal app (a separate static site). It keeps
daily field reports, outreach places and prayer-hour sign-ups in their own D1 database (`nplsocal`,
binding `NPL_DB` in `wrangler.toml`), apart from the portal's data. Reads return only totals, places and
counts; names, stories and prayer notes are stored but never returned. Prayer hours are cancelled with a
private token kept on the person's phone; only its hash is stored. Tests: `tools/npl-test.mjs`.

## Releases (staging and the release checker)

Updates are pushed to the `staging` branch, never straight to the production branch
(`claude/elegant-babbage-szpgtj`). GitHub runs the full checks on every push to staging: site check,
security tests, stress test and browser tests.

The **release checker** is an hourly Claude scheduled task. When staging has commits that are not live yet, it:

1. Waits for GitHub's checks on staging to pass. If they fail, nothing goes live.
2. Reads each commit's `Requested: ...` line and the change itself, and checks that the change does what
   was asked, keeps to `CLAUDE.md`, and doesn't touch anything else.
3. If everything is clear, it fast-forwards the production branch to staging (Cloudflare then publishes it)
   and records the release as an **update** in the portal project *Kovalenko Creatives site and portal*
   (`kc-site`).
4. If something is unclear or needs the owner, it does not release. It adds a **pending** task by
   "Studio assistant" to `kc-site` with its question, which shows under **Needs your attention**. Approving
   the task (or answering in its thread) tells the checker to go ahead on its next run; deleting it means
   don't release.

The checker never force-pushes, never rewrites history, never edits code itself, and never messages clients.
`kc-site` is the studio's own project: its code is not given to anyone, so only the owner sees it. It is
left off the All projects list; its questions still show under **Needs your attention**.

**Stress test.** `tools/stress-test.mjs` runs the real portal functions against an in-memory database with
many people at once: 60 simultaneous sign-ins, a burst of 300 messages, 150 unauthorised requests, 40 code
guesses, a review link turned off mid-traffic, and floods of inquiries and project requests. It checks that
nobody gets access they shouldn't, nothing is lost or duplicated, and the limits hold. It never touches the
live site. Run `npm run stress`.
