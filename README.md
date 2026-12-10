<p align="center">
  <a href="https://neramjs.dev/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/varksh05/neramjs/main/assets/wordmark-dark.svg">
      <img src="https://raw.githubusercontent.com/varksh05/neramjs/main/assets/wordmark-light.svg" alt="neramjs logo: the Tamil word நேரம் (time) with an orange dot" height="96">
    </picture>
  </a>
</p>

<p align="center">Dates and time zones for JavaScript. <b>Recurring events and booking slots when you need them.</b></p>

<p align="center">
  <a href="https://github.com/varksh05/neramjs"><picture><source media="(prefers-color-scheme: dark)" srcset="https://badgely.dev/github/star/varksh05/neramjs?animate&theme=dark"><img src="https://badgely.dev/github/star/varksh05/neramjs?animate&theme=light" alt="Star neramjs on GitHub"></picture></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/neramjs"><picture><source media="(prefers-color-scheme: dark)" srcset="https://badgely.dev/npm/v/neramjs?theme=dark&radius=4"><img src="https://badgely.dev/npm/v/neramjs?theme=light&radius=4" alt="npm version"></picture></a>
  <a href="https://github.com/varksh05/neramjs/actions/workflows/ci.yml"><picture><source media="(prefers-color-scheme: dark)" srcset="https://badgely.dev/github/actions/varksh05/neramjs/ci.yml?label=tests&theme=dark&radius=4"><img src="https://badgely.dev/github/actions/varksh05/neramjs/ci.yml?label=tests&theme=light&radius=4" alt="Tests"></picture></a>
  <a href="https://www.npmjs.com/package/neramjs"><picture><source media="(prefers-color-scheme: dark)" srcset="https://badgely.dev/npm/types/neramjs?theme=dark&radius=4"><img src="https://badgely.dev/npm/types/neramjs?theme=light&radius=4" alt="TypeScript types included"></picture></a>
  <a href="https://neramjs.dev/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://badgely.dev/badge/docs-neramjs.dev-FF6A13?icon=book-open&theme=dark&radius=4"><img src="https://badgely.dev/badge/docs-neramjs.dev-FF6A13?icon=book-open&theme=light&radius=4" alt="Docs"></picture></a>
  <a href="./LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://badgely.dev/github/license/varksh05/neramjs?theme=dark&radius=4"><img src="https://badgely.dev/github/license/varksh05/neramjs?theme=light&radius=4" alt="License: MIT"></picture></a>
</p>

<p align="center">
  <a href="https://github.com/varksh05/neramjs/actions/workflows/ci.yml">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/varksh05/neramjs/main/assets/browsers-dark.svg">
      <img src="https://raw.githubusercontent.com/varksh05/neramjs/main/assets/browsers-light.svg" alt="Supported: Chrome 92+, Edge 92+, Firefox 90+, Safari 15.4+, iOS Safari 15.4+, Chrome Android 92+, Node.js 20.19+. Tested on every push in Chromium, Firefox and WebKit." width="792">
    </picture>
  </a>
</p>

> neramjs is a date library for JavaScript and TypeScript with a small, chainable API, real time zones,
> every language, and calendar repeat rules that give the same answer on the server and in the browser.
> *neram (நேரம்) means "time" in Tamil.*

```js
import { neram } from 'neramjs'

neram('2026-12-04T09:00:00Z').tz('Asia/Kolkata').format('dddd, D MMM YYYY h:mm A') // → 'Friday, 4 Dec 2026 2:30 PM'
```

- 🕒 **Familiar, chainable API**, immutable values
- 🌍 **Real time zones**: every IANA zone, daylight saving handled the way Temporal does it
- 🌐 **Every language** the runtime knows, with no locale files to import
- 🔁 **Recurring events, cron, booking slots, calendars, `.ics` files and plain-word dates** in optional packages: `@neramjs/recur`, `@neramjs/cron`, `@neramjs/slots`, `@neramjs/calendar`, `@neramjs/ical` and `@neramjs/natural`
- 🤝 **Same answer on server and browser**, so what you store never depends on the runtime
- 📦 **Zero dependencies**, about 15 KB gzipped; ESM, CommonJS and a script tag, with TypeScript types

---

## Getting started

### Documentation

Guides, the full API and a playground to run code in your browser are at
**[neramjs.dev](https://neramjs.dev/)**.
For AI agents, the docs are also available as plain text:
[llms.txt](https://neramjs.dev/llms.txt) and [llms-full.txt](https://neramjs.dev/llms-full.txt).

### Installation

```bash
npm i neramjs
```

```cjs
const neram = require('neramjs') // CommonJS works too
```

```html
<script src="https://unpkg.com/neramjs"></script> <!-- window.neram -->
```

📚 [Installation guide](https://neramjs.dev/docs/installation/)

### API

Parse, show, change and compare dates. Time zones, relative time and locales are built in, with nothing to configure.

```js
import { neram } from 'neramjs'

const d = neram.utc('2026-12-04 14:30')

d.add(1, 'month').startOf('month').format('YYYY-MM-DD') // → '2027-01-01'
d.isBefore('2027-01-01')                                // → true
d.subtract(3, 'hour').from(d)                           // → '3 hours ago'
d.locale('ta').format('dddd, D MMMM YYYY')              // → 'வெள்ளி, 4 டிசம்பர் 2026'
```

📚 [API reference](https://neramjs.dev/docs/api/)

### Time zones

Show a stored time in the user's zone, and save a time they picked in theirs.

```js
import { neram } from 'neramjs'

neram('2026-12-04T09:00:00.000Z').tz('America/New_York').format('ddd, MMM D [at] h:mm A z') // → 'Fri, Dec 4 at 4:00 AM EST'
neram.tz('2026-12-04 18:30', 'Asia/Kolkata').toISOString()                                // → '2026-12-04T13:00:00.000Z'
```

📚 [Time zones](https://neramjs.dev/docs/time-zones/)

### Recurring events: `@neramjs/recur`

RFC 5545 repeat rules, as in Google Calendar and iCalendar files. A separate package, so apps that don't need it
don't install it.

```bash
npm i neramjs @neramjs/recur
```

```js
import { rrule } from '@neramjs/recur'

const standup = rrule({ freq: 'weekly', byDay: ['MO', 'WE', 'FR'], dtstart: '2026-12-07 09:00', tz: 'Asia/Kolkata' })
standup.take(2, { from: '2026-12-01', as: 'local' }) // → ['2026-12-07T09:00:00', '2026-12-09T09:00:00']
```

📚 [Recurring events](https://neramjs.dev/docs/recur/) ·
[Storing rules in a database](https://neramjs.dev/docs/recur/storing-rules/)

### Cron: `@neramjs/cron`

Cron schedules in any zone, with the right runs across daylight saving.

```bash
npm i neramjs @neramjs/cron
```

```js
import { cron } from '@neramjs/cron'

cron('0 9 * * MON-FRI', { tz: 'Asia/Kolkata' }).after('2026-12-04 10:00', { as: 'iso' }) // → '2026-12-07T03:30:00.000Z'
```

📚 [Cron](https://neramjs.dev/docs/cron/)

### Booking slots: `@neramjs/slots`

Turn opening hours into bookable slots, check a time in under a microsecond, and keep the browser and the server in
step with one config.

```bash
npm i neramjs @neramjs/slots
```

📚 [Booking slots](https://neramjs.dev/docs/slots/)

### Month grids and zone facts: `@neramjs/calendar`

Months as weeks × days for calendar UIs, and a zone's offsets, daylight saving and next clock change.

```bash
npm i neramjs @neramjs/calendar
```

📚 [Calendar grids and zones](https://neramjs.dev/docs/calendar/)

### iCalendar files: `@neramjs/ical`

Read and write `.ics` files from Google Calendar, Outlook and Apple Calendar, with repeating events, moved
occurrences and Windows time-zone names.

```bash
npm i neramjs @neramjs/recur @neramjs/calendar @neramjs/ical
```

📚 [iCalendar](https://neramjs.dev/docs/ical/)

### Dates in plain words: `@neramjs/natural`

"tomorrow at 3pm", "next mon", "fri 2–4pm": the date, the words matched, and whether they were ambiguous.

```bash
npm i neramjs @neramjs/natural
```

📚 [Natural-language dates](https://neramjs.dev/docs/natural/)

### More

📚 [Compared with other libraries](https://neramjs.dev/docs/comparison/) ·
[Performance](https://neramjs.dev/docs/performance/)

## Stability

Every package is before 1.0. A patch release never breaks anything; a minor release can, with a migration note.
Until 1.0, fixes go to each package's latest minor version.

| Package | Status |
|---|---|
| `neramjs` 0.5 | stable API, pre-1.0 |
| `@neramjs/recur`, `@neramjs/cron`, `@neramjs/slots` 0.3 | established, pre-1.0 |
| `@neramjs/calendar`, `@neramjs/ical`, `@neramjs/natural` 0.1 | new: the API can change in 0.2 |

Details: [Stability and support](https://neramjs.dev/docs/stability/).

## Playground

Try neramjs without installing it: **[open the playground](https://neramjs.dev/playground/)**.

## Sponsor

If neramjs saves you time, you can support its development on
**[GitHub Sponsors](https://github.com/sponsors/varksh05)**. Sponsorships pay for bug fixes, new features, docs and
keeping up with time-zone data and `Intl` changes.

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md) for running the tests and the docs site.

## License

neramjs is licensed under the [MIT License](./LICENSE).
