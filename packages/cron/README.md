# @neramjs/cron

Cron schedules in any time zone, with the right runs across daylight saving.

- five-field cron (`'0 9 * * MON-FRI'`), names and ranges, and `@daily`-style shortcuts
- the next run, the next 20 runs, or every run between two dates
- clear rules for the hour the clocks skip and the hour that happens twice

Dates and zones come from [neramjs](https://www.npmjs.com/package/neramjs). For calendar-style repeat rules (RRULE),
use [@neramjs/recur](https://www.npmjs.com/package/@neramjs/recur).

```bash
npm i neramjs @neramjs/cron
```

```js
import { cron } from '@neramjs/cron'

const job = cron('0 9 * * MON-FRI', { tz: 'Asia/Kolkata' })
job.after('2026-12-04 10:00', { as: 'iso' })           // '2026-12-07T03:30:00.000Z'
job.take(3, { from: '2026-12-04', as: 'local' })       // ['2026-12-04T09:00:00', '2026-12-07T09:00:00', ...]
job.between('2026-12-01', '2027-01-01', { as: 'epoch' })
```

`as` picks how times come back: `'neram'` (the default), `'date'`, `'epoch'`, `'unix'`, `'iso'`, `'zoned'`,
`'local'`, `'record'`, or a function.

**Docs:** [Cron](https://neramjs-website.vercel.app/docs/cron/)

## Script tag

```html
<script src="https://cdn.jsdelivr.net/npm/neramjs/dist/neram.global.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@neramjs/cron/dist/cron.global.js"></script>
<script>
  neram.recur.cron('0 9 * * *', { tz: 'Asia/Kolkata' }).after()
</script>
```

Load `neram.global.js` first. The cron and recur script builds both add to `neram.recur`, so a page can load either
or both.

## Versions

`@neramjs/cron` uses building blocks inside neramjs, so install matching versions: `@neramjs/cron` 0.3 needs
`neramjs` 0.3. A mismatch throws a clear error when the package loads, rather than giving wrong times.

## License

MIT
