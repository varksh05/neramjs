# Changelog

## 0.3.0 — unreleased

- First release as its own package. rrule, parseRRule and RRule moved here from `neramjs/recur`, with the same API and the same
  answers:

  ```diff
  - import { rrule } from 'neramjs/recur'
  + import { rrule } from '@neramjs/recur'
  ```

  The version starts at 0.3.0 to match neramjs 0.3.0, the first neramjs without `neramjs/recur`.
