# PynkStudio Newsletterapp

Reusable newsletter runtime for PynkStudio projects. Sibling of
[`@pynkstudio/mailapp`](https://github.com/PynkStudio/pynkstudio-mailapp): that
package owns the mailbox, this one owns the list.

It contains the whole newsletter lifecycle:

- **subscription** — double opt-in with honeypot, mandatory consent, per-IP rate
  limiting and per-address resend cooldown; direct activation for a signed-in
  address owner;
- **confirmation** — TTL-checked tokens, idempotent on a second click;
- **preferences** — per-address channel switches, with the distinction between
  "stop the newsletter" and "never write to me again";
- **unsubscribe** — RFC 8058 one-click plus a granular preference centre with
  reason capture;
- **suppression** — bounce/complaint/opt-out webhook handling;
- **dispatch** — scheduled campaigns, event-driven automations with delays, and
  recurring digests, with per-recipient language resolution and merge tags;
- **tracking** — open pixel and click redirect, atomic counters, fail-closed
  redirects;
- **admin logic** — translation maps, readiness validation, saved payload,
  delivery metrics;
- **migrations** — the canonical schema and the tracking functions.

The package provides behaviour and structure. The host provides the database
client, auth, the email renderer (brand, fonts, colours, footer copy), the
transactional sender, and its own content model for digests.

## What is not here, on purpose

- **Visual identity.** The package never emits markup. `renderNewsletter` is a
  host callback; CSS, fonts and email shells stay in the consumer.
- **Copy.** Labels and statuses are returned as keys and structured values, not
  as sentences, so each host localizes in its own i18n layer.
- **Content models.** The digest asks the host what to include (`loadItems`) and
  what the template payload looks like (`buildTemplateData`). Articles, stories,
  products — none of that is the package's business.

## Installation

For public GitHub tarball installs, pin a release tag:

```json
{
  "dependencies": {
    "@pynkstudio/newsletterapp": "https://github.com/PynkStudio/pynkstudio-newsletterapp/archive/refs/tags/v0.2.0.tar.gz"
  }
}
```

Do not use the GitHub shorthand (`github:PynkStudio/pynkstudio-newsletterapp#v0.2.0`)
in Vercel projects: npm may resolve that form over SSH, which fails on Vercel
unless deploy keys are configured.

## Entrypoints

| Entrypoint | Browser-safe | Contents |
| --- | --- | --- |
| `@pynkstudio/newsletterapp` | yes | re-exports `/core` |
| `@pynkstudio/newsletterapp/core` | yes | config, language, merge tags, preferences, automations, tracking primitives |
| `@pynkstudio/newsletterapp/admin` | yes | composer state, validation, payload building, delivery metrics |
| `@pynkstudio/newsletterapp/server` | no | every flow that touches the database |
| `@pynkstudio/newsletterapp/http` | no | `(Request) => Response` handler factories |
| `@pynkstudio/newsletterapp/node` | no | `(req, res)` handlers for Vercel-style functions |
| `@pynkstudio/newsletterapp/migrations/*` | — | SQL |

Deno hosts (Supabase Edge Functions) import the generated `deno/` tree by URL —
see below.

## Configuration

Everything project-specific lives in one object. Nothing in the package
hard-codes a domain, a table name, an RPC name, a language or a URL shape.

```ts
import { resolveNewsletterConfig } from "@pynkstudio/newsletterapp/core";

export const newsletterConfig = resolveNewsletterConfig({
  siteUrl: "https://example.com",
  siteName: "Example",
  senderDomain: "mail.example.com",
  supportedLanguages: ["it", "en", "fr", "de", "es", "pt"],
  defaultLanguage: "it",
  siteLanguages: ["it", "en"],
  defaultSiteLanguage: "en",
});
```

Table names, RPC names, the profile embed, paths, the queue name, the rate-limit
bucket, the event batch size and every URL builder all have defaults and are
overridable — see `NewsletterInput` in `src/core/config.ts`.

## Context

Server functions take an explicit context rather than a configured global, so
several newsletters can coexist in one process and nothing has to be initialized
at import time.

```ts
import type { NewsletterContext } from "@pynkstudio/newsletterapp/server";

export const newsletterContext: NewsletterContext = {
  config: newsletterConfig,
  db: createServiceRoleClient(),

  // The brand's email shell. This is where fonts, colours and footer copy live.
  renderNewsletter: async ({ language, bodyHtml, unsubscribeUrl, trackingPixelUrl, preheader }) => ({
    html: await renderBrandShell({ language, bodyHtml, unsubscribeUrl, trackingPixelUrl, preheader }),
  }),

  // The host's transactional mailer. The package only names templates.
  sendTemplate: async ({ templateName, recipientEmail, idempotencyKey, templateData }) => {
    await sendTransactionalEmail({ templateName, recipientEmail, idempotencyKey, templateData });
  },

  getUserFromToken: async (token) => (await auth.getUser(token)).data.user ?? null,
  isServiceToken: (token) => token === process.env.SERVICE_ROLE_KEY,
  cronSecret: () => process.env.NEWSLETTER_CRON_SECRET,

  // Extra boolean channels stored on the same preferences row.
  preferenceDefaults: { push_mail_enabled: true },
  preferenceColumns: ["push_mail_enabled"],
};
```

Supabase is typed structurally and passed in, so the package depends on neither
`@supabase/supabase-js` nor any email library. Keep it that way.

`renderNewsletter` and `sendTemplate` are optional: a tracking-only host — the
routes that have to sit on the brand domain — can build a context with just
`config` and `db`. Dispatching or sending without them throws a clear error.

Every handler factory also accepts a **function** returning a context, so a
serverless route module can be imported without constructing a database client:

```ts
let cached: NewsletterContext | null = null;
export const getNewsletterContext = () => (cached ??= buildContext());

export default createNodeClickHandler(getNewsletterContext);
```

The factory is called per request, so memoize if creating the client is not
cheap.

## Multi-tenant hosts

Set `tenantId` on the context and every query the server modules run is filtered
to that tenant, and every row they write is stamped with it:

```ts
export function newsletterContextFor(tenantId: string): NewsletterContext {
  return { config: newsletterConfig, db: serviceClient(), tenantId, /* … */ };
}
```

A context is a **binding, not a switch** — build one per tenant rather than
mutating `tenantId` between calls.

Three things to configure alongside it:

```ts
resolveNewsletterConfig({
  …,
  tenantColumn: "tenant_id",              // default
  conflictTargets: {                      // natural keys gain the tenant column
    preferences: "tenant_id,email",
    suppressedEmails: "tenant_id,email",
    systemAutomations: "tenant_id,key",
  },
});
```

`tenantScopedTables` decides which tables carry the column; it defaults to every
newsletter-owned table and excludes `profiles` and `storySubscriptions`, which
belong to the host.

Apply `migrations/0003_tenant_scoped.sql` **instead of** `0001`. `0002` applies
unchanged.

The enforcement lives in one place — `src/server/scope.ts`. The server modules
never call `db.from()`; they call `selectFrom` / `insertInto` / `upsertInto` /
`updateIn` / `deleteFrom` with the *logical* table key, and the scope is derived
from it. That is deliberate: on a multi-tenant host a single forgotten filter
sends one tenant's campaign to another tenant's list, and the failure is silent.
`src/server/__tests__/tenant-isolation.test.ts` seeds two tenants into the same
tables and asserts nothing crosses.

Leave `tenantId` unset and all of this disappears — the single-tenant behaviour
is unchanged, which is what keeps existing consumers working.

## Mounting the endpoints

Fetch-API hosts (Supabase Edge Functions):

```ts
import { createSubscribeHandler } from "@pynkstudio/newsletterapp/http";
import { newsletterContext } from "../_shared/newsletter-context.ts";

Deno.serve(createSubscribeHandler(newsletterContext));
```

Available factories: `createSubscribeHandler`, `createConfirmHandler`,
`createMySubscriptionHandler`, `createUnsubscribeHandler`,
`createSuppressionHandler`, `createDispatchHandler`, `createDigestHandler`,
`createOpenTrackingHandler`, `createClickTrackingHandler`.

Node/Vercel routes:

```ts
// api/t/click.ts
import { createNodeClickHandler } from "@pynkstudio/newsletterapp/node";
import { newsletterContext } from "../../src/server/newsletter.js";

export default createNodeClickHandler(newsletterContext);
```

`createNodeOpenHandler`, `createNodeClickHandler` and
`createNodeUnsubscribeHandler` exist as Node routes for a specific reason: the
open pixel, the click redirect and the `List-Unsubscribe` target appear *inside*
the message, and must live on the sending brand's own domain. Serving them from
a provider subdomain makes every link in the newsletter mismatch the From
domain — one of the strongest spam signals a bulk sender can carry.

## Deno / Supabase Edge Functions

Deno resolves relative specifiers literally, so `dist/` (which uses `.js`
specifiers for Node ESM) is not importable there. The build generates a `.ts`
twin under `deno/`, imported by tag URL:

```ts
import { createSubscribeHandler } from
  "https://raw.githubusercontent.com/PynkStudio/pynkstudio-newsletterapp/v0.2.0/deno/http/index.ts";
```

Pin the tag, never `main`: edge functions are deployed independently of the web
app, and an unpinned URL changes behaviour without a deploy.

## Digests

The package owns the window, the eligibility rules, the per-recipient language
and the idempotency key. The host owns what goes in:

```ts
await runNewsletterDigest(newsletterContext, {
  loadItems: ({ startDate, endDate }) => loadPublishedArticles(startDate, endDate),
  buildTemplateData: ({ recipient, issueLabel, periodLabel, items }) => ({
    language: recipient.language,
    recipientName: recipient.name,
    issueLabel,
    periodLabel,
    articles: items.map((article) => localizeArticle(article, recipient.language)),
  }),
});
```

`dispatchNewsletters` calls it through `runDigest` when the digest automation's
local schedule says it is due.

## Migrations

SQL lives in `migrations/` and must be applied explicitly; the package never
migrates at runtime. Every statement is `if not exists`, so it is safe against a
database that already grew part of the schema by hand.

- `0001_newsletter_schema.sql` — tables, indexes, the delivery dedup constraints
- `0002_newsletter_tracking_functions.sql` — atomic open/click counters

Scheduling the dispatcher is host-specific (pg_cron, Vercel Cron, an external
scheduler) and is not shipped here.

## Release workflow

1. Make changes in `src/`.
2. Run:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```
3. Bump `package.json`.
4. Commit `src/`, `dist/` and `deno/` together.
5. Tag and push:
   ```bash
   git tag v0.2.0
   git push origin main
   git push origin v0.2.0
   ```
6. Update consumer repos to the new tarball URL, and any edge-function raw URLs
   to the new tag.

`dist/` and `deno/` are intentionally committed: GitHub tarball installs do not
build the package before resolving `exports`, and Deno fetches the source
directly.
