# Contributing to neramjs

Thanks for helping. Bug reports with a failing example are the most useful thing you can send:
open an issue at https://github.com/varksh05/neramjs/issues.

## Library

Node 24 runs the TypeScript sources directly; the tests set `TZ=UTC` unless you pass another zone.

```bash
npm install
npm test          # runs the TypeScript sources directly, including every README example
npm run build     # dist/ with .js, .d.ts and minified builds
npm run test:dist # build, then run the tests against dist/
npm run bench     # speed benchmarks (npm i --no-save dayjs first to compare with Day.js)
npm run test:package  # pack, install in an empty project, check ESM, CommonJS, script tags, TypeScript and a bundler
npm run test:coverage # coverage report in coverage/lcov.info
```

Every README example with a `// → value` comment is checked by `test/readme.test.ts`.

## Docs site

The docs site and playground live in their own repository,
[varksh05/neramjs-website](https://github.com/varksh05/neramjs-website). Its examples and playground use the
published npm package. To check docs for an unreleased feature against this repository's source, clone it next to
this one and run:

```bash
cd ../neramjs-website
NERAM_DIR=../neram npm run check:examples   # runs every ```js block in the docs against ../neram/src
NERAM_DIR=../neram npm run dev              # http://localhost:3000, playground built from ../neram/src
```

A docs example with a `// → value` comment is an assertion, so the docs cannot drift from the library.

## Releases

- Publish to npm only when code or types change. A README, badge or link change waits for the next real release;
  docs changes go to the docs site.
- Every release gets a changelog entry that says what changed for users.
- Until 1.0, a core minor (0.x.0) may break, so the add-ons accept core minors one by one. Release the add-ons
  that need it alongside each core minor, with the new minor added to their `neramjs` peer range, so nobody is
  left with a conflict.
- Before publishing, run `npm run typecheck`, `npm run test:package` (which also checks the core's gzipped size)
  and each add-on's tests against the new core.
