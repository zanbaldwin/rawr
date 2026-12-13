# AGENTS.md: rawr web UI

This file is the guide for agents and developers who work on the web UI in `app/ui`. Read it before you
change code. The design decisions and the mockups are in `../docs/IDEAS.md` and `../docs/mockups/`. Mockup
`7-catalogue.html` is the design that this app implements.

## 1. Hard rules

- **rawr never gets data from AO3.** Each feature uses only the index, the read log and the other `/api/v1`
  endpoints. "Likely updated" is an estimate from a work's own dates.
- **The whole index stays in the browser.** The app loads `GET /api/v1/index` once, keeps it in IndexedDB and
  filters it in memory. The summaries come apart from the index, in buckets that the app also keeps (section 4.2).
  There is no server-side search or paging.
- **Never render the whole library.** The results show one page of 25 or 50 cards. Every other list is short or
  has a "show all" control.
- **The repository is public.** Sample and test data stay safe for work, with invented work IDs from 900,000,000.
- **British English** in all text that a person reads. The name is `rawr`, in lowercase.

## 2. Commands

Run these from `app/ui`, or use the `make` targets from the repository root.

| Command          | What it does                                                               |
| ---------------- | -------------------------------------------------------------------------- |
| `npm run dev`    | Starts Vite with hot reload. It sends `/api` to `http://127.0.0.1:8080`.   |
| `npm run build`  | Type-checks, then builds into `dist/`. `make assets` runs it.              |
| `npm test`       | Runs the Vitest tests once.                                                |
| `npm run check`  | Runs the type check, Biome and the tests. Run it before you report a task. |
| `npm run format` | Formats and fixes with Biome.                                              |

To develop against real data, start a server in another terminal, then run `npm run dev`:

```sh
cargo run -- --dry-run serve --bind 127.0.0.1:8080
```

`--dry-run` stops the server from changing the library, so an export or a read does not write files.

## 3. Stack

- **React 19** with the **React Compiler**, **Vite 8**, **TypeScript** in strict mode, **Vitest**, **Biome**.
- The compiler memoises components. Do not add `useMemo` or `useCallback` for speed. Keep components pure and
  state immutable. One exception: a value that `useDeferredValue` makes stale on purpose can need `useMemo`.
- The compiler runs with `panicThreshold: "all_errors"` (`vite.config.ts`), so `npm run build` fails when it cannot
  compile a component. Do not lower the threshold: change the code that it cannot compile. For example, it does not
  accept a default value in a destructured prop (`{ short = false }`).
- **Plain CSS** with the `@rawr/theme` package (`../theme`). A later task can convert the style sheet to Tailwind.
- **Types from Rust:** the wire types are in `../types` (`@rawr/types`), made by ts-rs from
  `crates/web/src/dto.rs`. Import each type from its own file. Never edit them by hand: run `make types`.
- `erasableSyntaxOnly` is on: no `enum`, `namespace` or constructor parameter properties. Use string-literal unions.
- Biome: 4-space indent, line width 120, the recommended rules and `useExhaustiveSwitchCases`. `noNonNullAssertion` is
  off: with `noUncheckedIndexedAccess`, a `!` on a typed-array index is the normal idiom. Biome also formats
  Markdown, so run `npm run format` after you edit a table in this file.

## 4. Architecture

### 4.1 Layers

A layer can import only from the layers below it.

| Layer    | Location                     | Can import                        | Contents                                                                                                             |
| -------- | ---------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Entry    | `src/main.tsx`               | everything                        | Wiring only: create the adapters and give them to the core.                                                          |
| UI       | `src/ui/`                    | core, React                       | Components that show state and send commands.                                                                        |
| Adapters | `src/lib/platform/`          | core, browser APIs                | One adapter per core interface, and the browser wiring (sync triggers, the service worker). Thin. No business rules. |
| Core     | `src/lib/` (all other parts) | other core modules, `@rawr/types` | Decoding, sync, search, facets, the queue, health. No browser APIs.                                                  |

- **The core has no browser APIs.** It does not call `fetch`, `indexedDB`, `sessionStorage`, `setTimeout`,
  `document` or `window`, and it does not read the clock with `Date.now()`. It gets these through parameters, so
  that tests can control them. Biome blocks the globals in `src/lib/**`, except in `src/lib/platform/**` and tests.
  Biome does not block `Date`, because the core uses it to convert days. Code review catches `Date.now()` and
  `new Date()` with no argument.
- **The UI has no I/O.** Components do not call `fetch` or storage APIs. They call the commands of the core objects
  that `main.tsx` creates. Biome blocks `fetch`, `indexedDB`, `localStorage` and `sessionStorage` in `src/ui/**`.
- **Expected outcomes are values.** A failed export or an offline server is a tagged union, not an exception. Every
  `switch` on a union handles each case, with `return assertNever(value)` (`src/lib/result.ts`) in `default`.

### 4.2 Data flow

1. **Sync** (`lib/sync/`): `createSync` loads the cached `Library` from IndexedDB, then revalidates the index with
   its ETag. When the library changes, the server keeps sending the last index and rebuilds it in the background,
   at most once every 5 minutes. "Refresh now" sends `?refresh=1`, and the server then builds the index before it
   answers. Do not use `Cache-Control: no-cache` for that: browsers add that header to every `no-store` fetch. The revalidation timeout
   stops when the response headers arrive, because a phone can need longer to read the body while it prepares the
   cached library. `createReads` does the same for the read log. Both are stores (section 4.3).
2. **Summaries** (`lib/sync/summaries.ts`): the index holds one hash for each of 256 summary buckets. The summary of
   a work is in bucket `id % 256`. The app keeps each bucket in IndexedDB, with the search text of its summaries.
   When the index changes, it asks `GET /api/v1/summaries?b=…` for the buckets whose hash changed. A first visit
   asks for all of them. Until a bucket arrives, the summary of each of its works is `undefined`, and the search
   does not see it. `summaryText` (`lib/catalogue/summary-text.ts`) gets the text without a DOM, because the
   server's sanitiser escapes each `<` and `>`.
3. **Decode** (`lib/library/decode.ts`): the wire payload becomes a `Library`, a struct of typed arrays over all
   works. Multi-value columns are compressed sparse rows (`Csr`). The decoder checks the payload's shape once. It
   also builds the search fields of the titles, authors and tags, which go into IndexedDB with the library, so
   that a reload does not build them again. A worker (`lib/platform/decoder.ts`) parses and decodes the index and
   the summary buckets off the main thread. If the worker cannot start, the same work runs on the main thread.
4. **Catalogue** (`lib/catalogue/`): the build has two steps. `prepareLibrary` derives what depends on the library
   alone: most facets. `buildCatalogue` adds what the read log, today's date and the summary buckets give: each
   work's status, read state and cadence estimate, four facets, and the summaries by row. The catalogue store
   (`catalogue-store.ts`) runs the build after the page paints, and again when an input changes. A new read or a
   new day keeps the prepared library and the summary fields. For 30,000 works, a reload is ready in about 0.7 s on
   a desktop and 2.5 s with the CPU slowed four times.
5. **Query** (`lib/catalogue/query.ts`): the catalogue state (search words, facet choices, ranges, sort) gives the
   matching works in order, the count of each facet value, and how many hidden works matched.
6. **UI** (`ui/`): the results show one page of cards. The entry drawer, the queue and the Stats page read the same
   catalogue. The query follows the address a step behind (`useDeferredValue`), so a keystroke renders only the
   search field.

### 4.3 State

- **Stores.** `createStore` (`lib/store.ts`) holds a value and tells listeners when it changes. The value keeps its
  identity until it changes. `useStore` (`ui/use-store.ts`) reads a store into React with `useSyncExternalStore`.
- **One context.** `main.tsx` creates every core object and adapter once. The UI gets them as one `AppContext`
  (`lib/app.ts`) from `useApp()` (`ui/app-context.tsx`).
- **The address holds the view.** The hash router (`lib/platform/router.ts`) keeps the route in a store. The
  catalogue state (search, filters, sort, page) and the open entry live in the hash query, so back, forward, a
  reload and a bookmark keep them. `lib/catalogue/catalogue-url.ts` converts both ways and tolerates junk: a
  hand-typed address must never break the page. Values travel by name, never by dictionary index. The queue's address
  keeps the catalogue state too, so that its way back finds the same results.
- **The session holds the queue.** The consideration queue, the hidden works and the chosen work are in
  `sessionStorage` through the `ValueStore` interface. They stay after a reload and end when the tab closes.
  "Reset" clears them.
- **Page state on `<body>`.** `useBodyState` sets `data-*` attributes on `<body>` (the view and the folded panes).
  The style sheet reads them.

### 4.4 Modules

| Path                               | Contents                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| `lib/api/client.ts`                | The typed client for the server's endpoints. Each outcome is an `ApiResult`.            |
| `lib/fetch.ts`                     | The `Fetch` type that sync, the read log and the client take.                           |
| `lib/sync/reads.ts`                | The read log as a store, revalidated with its ETag, and the reads of one work.          |
| `lib/sync/summaries.ts`            | The summary buckets as a store: kept on the device, fetched when their hash changes.    |
| `lib/catalogue/summary-text.ts`    | The plain text of a summary, for search, without a DOM.                                 |
| `lib/days.ts`                      | Calendar days as the index sends them: days since the Unix epoch, in UTC.               |
| `lib/catalogue/catalogue-store.ts` | The catalogue as a store, rebuilt when the library, the read log or the day changes.    |
| `lib/catalogue/query.ts`           | The catalogue state, and one pass over every work: the matches in order and the counts. |
| `lib/catalogue/search.ts`          | Text search: each word must start a word in a field, and the field sets its weight.     |
| `lib/catalogue/facets.ts`          | Each facet: its values, and the values that each work holds.                            |
| `lib/catalogue/presets.ts`         | The quick views: the facet values that each includes, and the sort that it sets.        |
| `lib/catalogue/cadence.ts`         | "Likely updated": the estimate from a work's own dates, and when a work is stale.       |
| `lib/catalogue/work-states.ts`     | Each work's status and read state, from the read log and today.                         |
| `lib/catalogue/work.ts`            | One work as the page shows it, and the slips a card has room for.                       |
| `lib/catalogue/applied.ts`         | The filters in force, as the buttons over the results.                                  |
| `lib/catalogue/facet-values.ts`    | Which values a facet's group shows, and in what order.                                  |
| `lib/queue/session.ts`             | The queue, the hidden works and the chosen work, kept for the tab's lifetime.           |
| `lib/theme.ts`                     | Light or dark, as the reader chose; light by default, kept in `localStorage`.           |
| `lib/queue/compare.ts`             | Which facts are the same for all candidates, and what sets one apart.                   |
| `ui/breakpoints.ts`                | The widths where the layout changes. The style sheet repeats them.                      |
| `ui/catalogue/`                    | The filters, the quick views, the cards, the landing view and the pager.                |
| `ui/entry/`                        | The entry drawer.                                                                       |
| `ui/entry/get-work.tsx`            | Download EPUB and Export to target, for the entry and the queue.                        |
| `ui/queue/`                        | The queue view: the line-up, the choice and the comparison.                             |
| `ui/use-fold.ts`                   | A side sheet that folds into a rail: the filters and the line-up.                       |
| `lib/health/health.ts`             | The archive's health for the Stats page, from the catalogue alone.                      |
| `lib/stats/charts.ts`              | The bins of the library charts, and the bins of each work, built once per catalogue.    |
| `lib/stats/selection.ts`           | The choices in the library charts, their commands, and the matching catalogue state.    |
| `lib/stats/recount.ts`             | The library's count of each bin, and one pass over the works for each choice.           |
| `lib/stats/chart-library-store.ts` | The columns and the library's counts as a store, built when first asked for.            |
| `lib/stats/scale.ts`               | When a chart fits its scale to the works that match.                                    |
| `lib/stats/years.ts`               | The year bins: one bin for every date before AO3 opened, then one per year.             |
| `lib/stats/treemap.ts`             | The squarified treemap layout of the fandom chart.                                      |
| `lib/scan.ts`                      | The library scan: starts one, follows it while it runs, asks for a sync.                |
| `lib/upload.ts`                    | Uploads, two at a time, and a sync when one changed the library.                        |
| `lib/platform/upload.ts`           | The upload adapter: one XHR per file, for its progress events.                          |
| `lib/platform/decoder.ts`          | Parses and decodes the index and the summary buckets in a worker (`decode-job.ts`).     |
| `lib/platform/device-storage.ts`   | The browser storage used on this device, and Clear cache and refetch.                   |
| `ui/stats/`                        | The Stats view: totals, library charts, Health, the scan, this device.                  |
| `ui/status-line.tsx`               | A view's one live region, for what its last command came to.                            |
| `ui/said.tsx`                      | The app-level live region: what just happened to a work, with a way back.               |
| `ui/time.tsx`                      | `Time` and `Moment`: a day or a moment as `<time>` with its ISO `dateTime`.             |
| `ui/summary.tsx`                   | A work's summary, with the search words marked, or a note that it has none.             |
| `ui/use-confirm.ts`                | The inline ask-then-confirm before a command that cannot be undone.                     |

The read log's writes (`reads.record`, `reads.undo`) and the upload adapter also return an `ApiResult`; nothing in
the client throws.

Each bar and row of Health carries the catalogue state that shows its works (`Tally` in `lib/health/health.ts`). Health
counts hidden works too, so each state shows them. A press writes that state to the address with `catalogueHash`, so
the catalogue shows the works that the bar counts.

The library charts on the Stats page are linked: each chart counts the works that pass the choices of all the other
charts (`recount`), so that its own bars still show what another choice would give. The charts leave hidden works
out, as the catalogue does. `chartLibraryStore` builds the columns once per catalogue, and the library's counts (the
hatching) once per catalogue and set of hidden works. Do not build them in a component: a drag across the bars
renders once per frame. The choices are in the `chartSelection` store, not in the address, so they stay when you go
to the catalogue and come back. They hold length bins, year bins and facet value keys, which stay correct when the
catalogue is built again. The charts that count by year (the library's Year, Health's stale years) put every date
before AO3 opened in one "pre-AO3" bin, the year 2007 (`lib/stats/years.ts`), so that the bins stay one run of whole
numbers and a few works imported from older archives do not stretch the axis back decades. A command that changes nothing returns the same selection, so nothing renders again.
"Show these works" writes `selectionState` to the address; a test checks that the catalogue then counts the same
works as the charts. When the fandoms that are not chosen are fewer and that gives the same works, the address
leaves them out instead of listing the chosen ones. The count in the head is not a live region; the status line says
it when a press or a drag ends.

Whether the server answers is `serverState` (`lib/sync/sync.ts`): `reachable`, `checking` (not asked yet on this
visit, or asking now) or `offline`. Every control that needs the server reads it; none decides on its own.

A view says what a command came to in its own status line (`useStatusLine`), one live region per view. A line that
must outlive the view, such as a scan that ends after you leave, goes to the app-level said (`useSay`).

Commands in the UI are functional updates (`Update` in `ui/catalogue/use-catalogue-state.ts`). They change the
latest state in the address, not the state that a deferred render shows.

### 4.5 Routes

| Hash        | View                                                            |
| ----------- | --------------------------------------------------------------- |
| `#/`        | The catalogue. Its query holds the catalogue state.             |
| `#/queue`   | The queue. Its query keeps the catalogue state.                 |
| `#/stats`   | Stats: the totals, the library charts, Health, this device.     |
| `upload=1`  | The upload dialog, over any view. The banner's Upload opens it. |
| `work=<id>` | The entry drawer for one work, over the catalogue or the queue. |

Old addresses: `#/works/<id>` opens that entry over the catalogue, `#/upload` opens Stats with the upload dialog, and
`#/about` opens Stats.

## 5. Markup and style

The markup follows the semantic rules of the mockups:

- **No `<div>`.** Use `<span>` only as a neutral inline wrapper.
- **Classes only on buttons:** `primary`, `quiet`, `danger`. No other `class` or `className`.
- **`data-*` holds state or a variant value** (`data-state`, `data-view`, `data-rating`, `data-kind`,
  `data-status`), never a renamed class. Prefer native and ARIA state: `hidden`, `open`, `disabled`,
  `aria-current`, `aria-pressed`, `aria-expanded`, `aria-sort`.
- **`id` marks a component root** or a unique part. CSS selects repeated parts by element inside their root.
- **Inline `style` carries data custom properties only**, for example `style={{ "--n": 42 }}` for a share bar.
- **Element meanings:** `<cite>` a work title, `<data value>` IDs and counts, `<time dateTime>` dates, `<mark>` a
  rubber stamp, `<menu><li><button>` a group of buttons, `<dl>` facts, `<dialog>` overlays, `<search>` the search
  region, `<output>` computed values, `<small>` side notes, `<article>` one work, `<details>` a collapsible group.
- **`<output>` is a live region** (role `status`) by default. Use it only for a message that a screen reader must
  announce. For a computed value that changes while you drag or type, add `aria-live="off"`, or use `<data>`.
- **One word, one meaning.** A _slip_ is a tag on a card. A _filter_ is a choice in force, as a removable button over
  the results or over the Stats charts. The _tooltip_ (`#tip`) is the label of a chart mark.
- **The style sheet** (`src/assets/app.css`) imports `@rawr/theme`, then has one block per component, in page
  order, each with its own `@media` rules. Use the theme's tokens, never fixed colours, so both themes work. Write a
  fixed colour only in the definition of a token, once for each theme.
- **Breakpoints:** 760px (`NARROW`) and 1099px (`MEDIUM`) are behaviour breakpoints. The style sheet copies them from
  `ui/breakpoints.ts`, and scripts read them, so change both places together. The style sheet's other widths (1299px,
  1199px, 520px) are layout only: each reflows one component, and no script depends on them.
- **Icons** are symbols in `@rawr/theme/icons.svg`. `Icon` (`ui/icon.tsx`) shows one with `<use>`.
- **The theme** is light unless the reader chooses dark with the banner's toggle. `lib/theme.ts` keeps the choice
  in `localStorage`, and `lib/platform/theme.ts` sets `data-theme` on `<html>`.
- **Words and numbers:** format them with the helpers in `lib/wording.ts`. Show each date with `Time`
  (`ui/time.tsx`), which renders `<time>` with its ISO `dateTime`.

## 6. Tests

- Tests live next to the code as `*.test.ts`. They run in Node. A test that needs a DOM starts with the comment
  `// @vitest-environment happy-dom`.
- Test the core: decoding, search, facets, queries, the URL conversion, the queue session, health and the cadence
  estimate. Each test protects behaviour that a person relies on. Do not test that a function calls another, and do
  not test cases that cannot happen.
- `lib/library/fixture.ts` builds small synthetic indexes for tests.
