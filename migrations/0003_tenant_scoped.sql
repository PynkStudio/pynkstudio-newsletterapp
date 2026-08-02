-- @pynkstudio/newsletterapp — variante multi-tenant.
--
-- Apply INSTEAD of `0001_newsletter_schema.sql` on a host where several tenants
-- share one database. Every newsletter-owned table gains a tenant column and
-- every natural key gains it too: `(tenant_id, email)` rather than `(email)`,
-- so the same person can be on two tenants' lists independently.
--
-- `0002_newsletter_tracking_functions.sql` applies unchanged: the tracking
-- functions match on the delivery id and its token, which are already unique
-- across tenants.
--
-- The host must set `tenantId` on the context and restate the conflict targets:
--
--   resolveNewsletterConfig({
--     …,
--     conflictTargets: {
--       preferences: "tenant_id,email",
--       suppressedEmails: "tenant_id,email",
--       systemAutomations: "tenant_id,key",
--     },
--   })
--
-- Adjust `public.tenants(id)` and its type to the host's tenant table.

-- ============================================================================
-- Subscribers and consent
-- ============================================================================

create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  email text not null,
  profile_id uuid,
  preferred_language text,
  subscribed boolean not null default true,
  source text,
  created_at timestamptz not null default now(),
  unsubscribed_at timestamptz,
  unique (tenant_id, email)
);

create index if not exists newsletter_subscribers_active_idx
  on public.newsletter_subscribers (tenant_id)
  where subscribed;

create table if not exists public.newsletter_confirmation_tokens (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  email text not null,
  -- Globally unique: the confirmation link carries the token alone, so it must
  -- identify the row without the tenant being known yet.
  token text not null unique,
  profile_id uuid,
  preferred_language text,
  source text,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  used_at timestamptz,
  unique (tenant_id, email)
);

create table if not exists public.email_unsubscribe_tokens (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  email text not null,
  -- Globally unique for the same reason as the confirmation token.
  token text not null unique,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  unique (tenant_id, email)
);

create table if not exists public.newsletter_unsubscribe_feedback (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  email text not null,
  profile_id uuid,
  source text,
  reason_code text,
  reason_text text,
  unsubscribe_scope jsonb,
  message_context jsonb,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Preferences and suppression
-- ============================================================================

create table if not exists public.email_notification_preferences (
  tenant_id text not null references public.tenants(id) on delete cascade,
  email text not null,
  newsletter_enabled boolean not null default true,
  digest_enabled boolean not null default true,
  story_notifications_enabled boolean not null default true,
  article_notifications_enabled boolean not null default true,
  like_notifications_frequency text not null default 'instant',
  comment_notifications_frequency text not null default 'instant',
  updated_at timestamptz not null default now(),
  primary key (tenant_id, email)
);

-- Per tenant on purpose: a bounce from one sender's domain says nothing about
-- another's, and one tenant must not be able to suppress an address for all.
create table if not exists public.suppressed_emails (
  tenant_id text not null references public.tenants(id) on delete cascade,
  email text not null,
  reason text not null,
  metadata jsonb,
  created_at timestamptz not null default now(),
  primary key (tenant_id, email)
);

-- ============================================================================
-- Automations
-- ============================================================================

create table if not exists public.system_email_automations (
  tenant_id text not null references public.tenants(id) on delete cascade,
  key text not null,
  enabled boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  last_run_at timestamptz,
  last_sent_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, key)
);

-- ============================================================================
-- Authored messages
-- ============================================================================

create table if not exists public.newsletter_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('campaign', 'automation')),
  status text not null default 'draft',
  automation_trigger text check (automation_trigger in ('subscribed', 'unsubscribed')),
  automation_delay_minutes integer not null default 0,
  scheduled_at timestamptz,
  sent_at timestamptz,
  last_queued_at timestamptz,
  from_name text,
  subject_translations jsonb not null default '{}'::jsonb,
  preheader_translations jsonb not null default '{}'::jsonb,
  body_html_translations jsonb not null default '{}'::jsonb,
  body_json_translations jsonb not null default '{}'::jsonb,
  body_mode_translations jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists newsletter_messages_due_idx
  on public.newsletter_messages (tenant_id, kind, status, scheduled_at);

-- ============================================================================
-- Events and deliveries
-- ============================================================================

create table if not exists public.newsletter_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  subscriber_id uuid references public.newsletter_subscribers(id) on delete set null,
  email text not null,
  event_type text not null check (event_type in ('subscribed', 'unsubscribed')),
  preferred_language text,
  occurred_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_note text
);

create index if not exists newsletter_events_pending_idx
  on public.newsletter_events (tenant_id, occurred_at)
  where processed_at is null;

create table if not exists public.newsletter_deliveries (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  newsletter_message_id uuid not null references public.newsletter_messages(id) on delete cascade,
  newsletter_event_id uuid references public.newsletter_events(id) on delete set null,
  subscriber_id uuid references public.newsletter_subscribers(id) on delete set null,
  delivery_type text not null check (delivery_type in ('campaign', 'automation')),
  recipient_email text not null,
  recipient_language text not null,
  status text not null,
  tracker_token text not null,
  message_id text not null,
  error_message text,
  open_count integer not null default 0,
  click_count integer not null default 0,
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  first_clicked_at timestamptz,
  last_clicked_at timestamptz,
  last_clicked_url text,
  metadata jsonb,
  created_at timestamptz not null default now()
);

-- The dispatcher's dedup lock, per tenant. `newsletter_message_id` already
-- belongs to one tenant, but the column is in the key so the index is usable
-- for the tenant-filtered reads too.
create unique index if not exists newsletter_deliveries_campaign_unique_idx
  on public.newsletter_deliveries (tenant_id, newsletter_message_id, recipient_email)
  where newsletter_event_id is null;

create unique index if not exists newsletter_deliveries_automation_unique_idx
  on public.newsletter_deliveries (tenant_id, newsletter_message_id, newsletter_event_id)
  where newsletter_event_id is not null;

create index if not exists newsletter_deliveries_message_idx
  on public.newsletter_deliveries (tenant_id, newsletter_message_id);

-- The tracking functions look a delivery up by id + token, so that pair must be
-- unique across every tenant.
create unique index if not exists newsletter_deliveries_tracker_idx
  on public.newsletter_deliveries (id, tracker_token);

-- ============================================================================
-- Row level security
-- ============================================================================
--
-- Written by the service role only, and no policies: with RLS on, anon and
-- authenticated get nothing. On a multi-tenant host this matters more than on a
-- single-tenant one — a permissive policy here is a cross-tenant read.

alter table public.newsletter_subscribers enable row level security;
alter table public.newsletter_confirmation_tokens enable row level security;
alter table public.email_unsubscribe_tokens enable row level security;
alter table public.newsletter_unsubscribe_feedback enable row level security;
alter table public.email_notification_preferences enable row level security;
alter table public.suppressed_emails enable row level security;
alter table public.system_email_automations enable row level security;
alter table public.newsletter_messages enable row level security;
alter table public.newsletter_events enable row level security;
alter table public.newsletter_deliveries enable row level security;
