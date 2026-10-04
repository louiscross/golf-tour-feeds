# golf-tour-feeds

Dependency-free ESM Node.js utilities for PGA Tour and LPGA schedule parsing, GraphQL response schema validation, tournament alias matching, and PostgreSQL advisory locks.

These modules were extracted from a private Node.js monitoring backend, keeping the shared PostgreSQL locking, schema guards, and official tour feed parsers separated from downstream alerting and domain rules.

## What is included

* `src/advisoryLock.js`: distributed PostgreSQL advisory locks (`pg_try_advisory_lock` and `pg_advisory_unlock`) keyed by deterministic 31-bit non-negative hashes (`hashKeyToInt31`), `withAdvisoryLock` for automatic `finally` release, and automatic fallback to an in-process `Set` when no pool is passed or if a query fails.
* `src/schemaValidator.js`: fail-fast contract checks (`validatePgaGraphQLResponse`, `validatePostPayload`) for PGA Tour GraphQL error arrays, missing `data` roots, and malformed player records.
* `src/schedule.js`: pure `parsePgaScheduleHtml` (`__NEXT_DATA__`), `parseTournamentDates` (including New Year rollovers), and `selectActiveSlots` slot selection alongside cached fetching with `AbortSignal.timeout`.
* `src/lpgaScoring.js`: pure `parseActiveSlugFromHtml`, `parseLpgaLeaderboardHtml` (RSC stream parsing), and plain-text `formatLeaderboardTable`.
* `src/tournamentResolver.js`: case-insensitive tournament alias and stop-word scoring (`areSameTournament`, `findBestMatchingTournament`) with ambiguity tie rejection.
* `src/names.js`, `src/logger.js`, and `src/index.d.ts`: display-name normalisation, structured logging, and TypeScript declarations.

## Run

Requires Node.js 20 or newer with zero required npm packages (pass an optional `pg` Pool instance to `createAdvisoryLocker` or `withAdvisoryLock` for distributed Postgres locking).

```bash
node --test
```

Run the self-contained demo with no database or network calls:

```bash
node examples/demo.js
```

Licensed under the MIT License (see [LICENSE](LICENSE)).
