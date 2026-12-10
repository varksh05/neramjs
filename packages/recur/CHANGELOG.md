# Changelog

## 0.3.4 — 2026-12-10

- Works with neramjs 0.5.0: the `neramjs` peer dependency now allows `^0.5.0` as well. No code changes.

## 0.3.3 — 2026-12-10

- Works with neramjs 0.4.0: the `neramjs` peer dependency now allows `^0.4.0` as well. No code changes.

## 0.3.2 — 2026-12-10

- The docs moved to https://neramjs.dev. The README, the docs badge and the package homepage now link there. No code
  changes.

## 0.3.1 — 2026-12-06

- Add a `funding` link to GitHub Sponsors, shown on npm and by `npm fund`. No code changes.

## 0.3.0 — 2026-12-06

- First release as its own package. rrule, parseRRule and RRule moved here from `neramjs/recur`, with the same API and the same
  answers:

  ```diff
  - import { rrule } from 'neramjs/recur'
  + import { rrule } from '@neramjs/recur'
  ```

  The version starts at 0.3.0 to match neramjs 0.3.0, the first neramjs without `neramjs/recur`.
