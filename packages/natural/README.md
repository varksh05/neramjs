# @neramjs/natural

Dates in plain words, for [neramjs](https://www.npmjs.com/package/neramjs): "tomorrow at 3pm", "next mon",
"in 3 days", "fri 2–4pm", "dec 24-26", "end of month".

```bash
npm i neramjs @neramjs/natural
```

```js
import { parseDate, findDates } from '@neramjs/natural'

const opts = { ref: '2026-12-10 09:00', zone: 'Asia/Kolkata', locale: 'en-GB' }

parseDate('lunch tomorrow at 1pm', opts)
// { text: 'tomorrow at 1pm', index: 6, date: Neram(2026-12-11 13:00), grain: 'time', ambiguous: false }

parseDate('fri 2–4pm', opts).interval // a neramjs Interval: Fri 11 Dec 14:00 → 16:00

findDates('call Sam next friday at 9', opts).map((r) => [r.text, r.ambiguous])
// [['next friday at 9', true]]: next week's Friday or tomorrow? 9am or 9pm?
```

Each result has the matched `text` and its `index`, a `date` (a moment or a day) or an `interval` (a range), its
`grain` (`instant`, `time`, `day`, `week`, `month` or `year`), and `ambiguous` when the words have another common
reading. Dates are in the zone you give, and follow the locale's week start, weekend and numeric date order.

English for now. A language is an object with a `find(text, context)` method, so more can be added; Tamil is the
natural next one.

Docs: [neramjs.dev/docs/natural](https://neramjs.dev/docs/natural/). MIT licence.
