# Instructions for AI agents updating this site

This is the public website for Kovalenko Creatives, a software studio that builds websites, apps and integrations for businesses, in the "Studio" design. The owner worked six years in the lead-generation industry (four as a data analyst, two as a software developer). Read `README.md` for how the files fit together. These rules apply to every automated change.

## What you may change

- **Project totals:** `BODY_OF_WORK` in `projects.js`.
- **Project cards:** `PROJECTS` in `projects.js`, including adding a new project or changing a status (for example from `'Custom · private'` to `'Available'`).
- **Screenshots:** new files in `images/` that a project's `slides` use.
- **Assistant answers:** `TOPICS` in `chat.js`.
- **Page copy:** `index.html`, when the owner asks for a wording change.

Keep edits as small as the request needs. Do not restructure files, rename sections, change the Studio design tokens in `styles.css`, or add libraries unless the owner asks. The scope panel beside the process steps shows a sample project scope and must stay labelled as a sample.

## Never publish

- Real names of private people, or anyone's finances, health details or addresses.
- Any email address except `kovalenkocreatives@gmail.com`, and no phone numbers.
- Links to claude.ai artifacts or private repositories.
- Screenshots containing someone's own saved data. Take screenshots from a fresh copy of an app with its built-in example data.
- Details of Next Steps beyond its current one-line description and placeholder screens.
- Claims that apps are available to the public while they are marked private, or offers of custom build time on retainer. Retainers are maintenance only; upgrades are requested and quoted one at a time.
- Results presented as real client numbers unless the client agreed to share them.
- Promises of specific lead volumes, conversion rates or turnaround times.
- Offers of lead-generation funnels or lead-gen services. The owner has not built funnels; the lead-gen industry appears only as work background. Add a funnel offer only when the owner asks.

## Before you finish

1. Run `npm test` (site check, security, stress and browser tests) and fix anything it reports.
2. Look at the change in a browser at desktop and phone widths.
3. Describe what changed in the commit message in plain words, starting with what the owner asked for, in a line `Requested: ...`. The release checker compares the change against that line.
4. Push to the `staging` branch, never to the production branch (`claude/elegant-babbage-szpgtj`). The release checker moves staging to production once the tests pass and the change matches the request, or asks the owner in the portal first. See "Releases" in `README.md`.
