# Changelog

## 0.3.0 — unreleased

- First release as its own package. cron and Cron moved here from `neramjs/recur`, with the same API and the same
  answers:

  ```diff
  - import { cron } from 'neramjs/recur'
  + import { cron } from '@neramjs/cron'
  ```

  The version starts at 0.3.0 to match neramjs 0.3.0, the first neramjs without `neramjs/recur`.
