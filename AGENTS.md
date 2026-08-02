# AGENTS.md — PynkStudio Newsletterapp

This repository is the shared newsletter dependency for PynkStudio projects. It
is a library, not an application.

Read this before changing any code.

## Purpose

`@pynkstudio/newsletterapp` owns the newsletter lifecycle: subscription and
double opt-in, preferences, unsubscribe and suppression, campaign/automation
dispatch, digests, tracking, and the admin-console logic that must not drift
from the dispatcher.

Host applications provide:

- the Supabase (or Supabase-shaped) client;
- auth and role checks;
- the email renderer — brand, fonts, colours, footer copy;
- the transactional sender and the email queue;
- their own content model for digests;
- route mounting and scheduling.

## Where new newsletter work goes

**Default: here.** A change to how the newsletter behaves belongs in this
package, not in a consumer repo. That includes subscription rules, consent and
anti-abuse, preference semantics, suppression handling, dispatch and
deduplication, automation triggers and delays, digest scheduling, tracking,
merge tags, and admin validation or metrics.

Keep it in the consumer only when it is genuinely not reusable:

- brand markup, CSS, fonts, email shells;
- user-facing copy and translations;
- the host's content model (which articles, which products);
- host-specific channels and integrations that no other project would mount;
- one-off operational glue, e.g. calling another edge function that only exists
  in that project.

When something is *nearly* reusable, add an optional field or callback with a
sensible default instead of forking the logic into the consumer.

## Dependency Boundary

Do not import from any consumer repo. Do not add runtime dependencies.

Supabase, the mailer and the push/queue transports are typed structurally and
injected through `NewsletterContext`. If a new host capability is needed, extend
the context in a backward-compatible way.

## Never query a table directly

The server modules must not call `db.from()`. They go through `src/server/scope.ts`
— `selectFrom` / `insertInto` / `upsertInto` / `updateIn` / `deleteFrom` — passing
the **logical** table key, which is what derives both the real table name and the
tenant filter.

This is the package's single most dangerous invariant. On a multi-tenant host one
forgotten `.eq(tenant_id, …)` sends one tenant's campaign to another tenant's
list, and nothing fails loudly when it happens. Keeping enforcement in one file
is what makes that reviewable.

When you touch a server module, check afterwards that nothing leaked:

```bash
grep -rn "\.from(" src/server/*.ts | grep -v "^src/server/scope.ts"
```

That must print nothing. New tables go in `NewsletterTableMap` and, unless they
belong to the host, in `DEFAULT_TENANT_SCOPED_TABLES`.

Counters and keys that live outside those tables need their own separation —
see `scopedBucket()` for the rate limiter.

## No project values in code

Domains, brands, table names, RPC names, languages, paths, queue names, rate
limits and URL shapes all come from `NewsletterConfig`. If something
project-specific is needed, add an optional field with a default — never inline
it.

## The browser/server split

`src/core` and `src/admin` must stay importable from a client bundle: no
database access, no `node:*`, no network I/O. Anything else belongs under
`src/server`, `src/http` or `src/node`.

`src/index.ts` re-exports only `core`. Keep it that way — a consumer's admin UI
imports merge-tag and preference logic from the root, and pulling the dispatcher
into that bundle would be a regression.

## Explicit `.js` extensions on relative imports

`tsc` emits specifiers verbatim, and `dist/` is loaded directly by Node ESM,
which does not resolve extensionless paths. Always write `./config.js`.

`scripts/build-deno.mjs` generates the `deno/` tree by rewriting those
specifiers to `.ts`, because Deno resolves them literally and will not fall back
from `.js` to `.ts`. Both trees are committed.

## Public API Stability

Treat these as public API:

- `@pynkstudio/newsletterapp`
- `@pynkstudio/newsletterapp/core`
- `@pynkstudio/newsletterapp/admin`
- `@pynkstudio/newsletterapp/server`
- `@pynkstudio/newsletterapp/http`
- `@pynkstudio/newsletterapp/node`
- `@pynkstudio/newsletterapp/migrations/*`
- the `deno/` tree, imported by tag URL

Do not remove or rename exports without a major bump and a consumer migration
plan. Prefer optional additions over breaking changes.

## Behavioural invariants

These are not style preferences; changing them has caused incidents in the
projects this code came from.

- **The subscribe endpoint never reveals whether an address is on the list.**
  Every outcome involving a real address is reported as plain success.
- **Rate limit by IP, not only by address.** An address cooldown alone lets an
  attacker iterate addresses and use the brand's domain to deliver unsolicited
  confirmation mail.
- **The click route fails closed.** An unknown delivery/token pair redirects to
  the site root. Redirecting anyway makes the brand's domain an open redirect.
- **Tracking and `List-Unsubscribe` URLs live on the sending brand's domain.**
  `rewriteTrackedLinks` rewrites every href, so hosting the tracker elsewhere
  makes 100% of a newsletter's links mismatch the From domain.
- **Tracking counters are incremented in the database.** Opens arrive
  concurrently; a read-then-write from the route loses an unbounded share.
- **Dispatch deduplicates through a unique constraint**, not a lock. A `23505`
  is a skipped delivery, not an error.
- **A delivery row is written for every outcome, including refusals.** "We did
  not send, and why" is part of the campaign report.
- **Opting out of the newsletter is not opting out of everything.** Global
  suppression happens only when no email channel is left enabled.
- **Only `unsubscribe` suppressions are cleared on re-subscribe.** Bounces and
  complaints are provider verdicts and survive.
- **Never build a PostgREST filter by concatenating an address.** Interpolated
  filter values are not parameterized; use separate queries.

## Database And Migrations

Migrations live in `migrations/`. No runtime auto-migration.

Schema changes must be backward-compatible when possible; when a consumer
migration is required, say so in the release notes or commit message.

## Build Artifacts

`dist/` and `deno/` are intentionally committed, because consumers install from
GitHub tag tarballs (which do not build) and edge functions fetch `deno/`
directly by raw URL.

Whenever source changes:

```bash
npm run typecheck
npm test
npm run build
git add src dist deno package.json package-lock.json
```

Never tag a release unless `dist/` and `deno/` match `src/`.

## Versioning

SemVer. Patch for bugfixes, minor for backward-compatible additions, major for
breaking exports or incompatible schema changes.

Consumers pin exact tag tarballs:

```json
"@pynkstudio/newsletterapp": "https://github.com/PynkStudio/pynkstudio-newsletterapp/archive/refs/tags/v0.2.0.tar.gz"
```

Do not recommend `github:owner/repo#tag` for Vercel consumers — npm may resolve
it over SSH.

## Verification

```bash
npm run typecheck
npm test
npm run build
```

Then confirm the entrypoints still resolve under plain Node ESM — this is what
catches an extensionless relative import that `tsc` accepted:

```bash
node --input-type=module -e 'import("./dist/server/index.js").then(() => console.log("ok"))'
```

If Deno is available, typecheck the generated tree as well:

```bash
deno check deno/http/index.ts
```

Tests live in `src/**/__tests__/` and are excluded from `dist` and `deno`.
`src/server/__tests__/fake-db.ts` is a minimal in-memory PostgREST stand-in;
extend it rather than mocking individual calls, so tests exercise the real code
paths.
