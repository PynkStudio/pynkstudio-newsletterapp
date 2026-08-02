-- @pynkstudio/newsletterapp — canonical schema.
--
-- Apply explicitly; the package never migrates at runtime. Every statement is
-- `if not exists`, so this is safe to run against a database that already grew
-- part of the schema by hand.
--
-- Table names must match `NewsletterConfig.tables`. Override that config rather
-- than renaming here.

-- ============================================================================
-- Subscribers and consent
-- ============================================================================

create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  profile_id uuid references public.profiles(id) on delete set null,
  preferred_language text,
  -- Denormalized reachability flag, derived from email_notification_preferences.
  -- Kept as a column because the dispatcher filters on it for every campaign.
  subscribed boolean not null default true,
  source text,
  created_at timestamptz not null default now(),
  unsubscribed_at timestamptz
);

create index if not exists newsletter_subscribers_subscribed_idx
  on public.newsletter_subscribers (subscribed)
  where subscribed;

-- Double opt-in. One live token per address; the runtime rotates it rather than
-- accumulating rows, so an old link cannot be replayed after confirmation.
create table if not exists public.newsletter_confirmation_tokens (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  token text not null unique,
  profile_id uuid references public.profiles(id) on delete set null,
  preferred_language text,
  source text,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  used_at timestamptz
);

-- Long-lived per-address token embedded in List-Unsubscribe. Stable while
-- unused so every message to the same person carries the same URL.
create table if not exists public.email_unsubscribe_tokens (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  token text not null unique,
  created_at timestamptz not null default now(),
  used_at timestamptz
);

create table if not exists public.newsletter_unsubscribe_feedback (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  profile_id uuid references public.profiles(id) on delete set null,
  source text,
  reason_code text,
  reason_text text,
  -- Snapshot of the preferences at the moment of the opt-out.
  unsubscribe_scope jsonb,
  message_context jsonb,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Preferences and suppression
-- ============================================================================

create table if not exists public.email_notification_preferences (
  email text primary key,
  newsletter_enabled boolean not null default true,
  digest_enabled boolean not null default true,
  story_notifications_enabled boolean not null default true,
  article_notifications_enabled boolean not null default true,
  like_notifications_frequency text not null default 'instant',
  comment_notifications_frequency text not null default 'instant',
  updated_at timestamptz not null default now()
);

-- Bounces, complaints and global opt-outs. One row per address: `reason` records
-- why, and only `unsubscribe` rows are cleared by a later re-subscribe.
create table if not exists public.suppressed_emails (
  email text primary key,
  reason text not null,
  metadata jsonb,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Automations
-- ============================================================================

create table if not exists public.system_email_automations (
  key text primary key,
  enabled boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  last_run_at timestamptz,
  -- Only set when the automation actually queued something; this is what stops
  -- a recurring automation from firing twice in the same local day.
  last_sent_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- Authored messages
-- ============================================================================

create table if not exists public.newsletter_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('campaign', 'automation')),
  status text not null default 'draft',
  automation_trigger text check (automation_trigger in ('subscribed', 'unsubscribed')),
  automation_delay_minutes integer not null default 0,
  scheduled_at timestamptz,
  sent_at timestamptz,
  last_queued_at timestamptz,
  from_name text,
  -- One JSON map per field, keyed by language code.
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
  on public.newsletter_messages (kind, status, scheduled_at);

-- ============================================================================
-- Events and deliveries
-- ============================================================================

-- Subscribe/unsubscribe audit trail. Automations react to unprocessed rows,
-- which is why `processed_at` is the queue cursor rather than a delete.
create table if not exists public.newsletter_events (
  id uuid primary key default gen_random_uuid(),
  subscriber_id uuid references public.newsletter_subscribers(id) on delete set null,
  email text not null,
  event_type text not null check (event_type in ('subscribed', 'unsubscribed')),
  preferred_language text,
  occurred_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_note text
);

create index if not exists newsletter_events_pending_idx
  on public.newsletter_events (occurred_at)
  where processed_at is null;

create table if not exists public.newsletter_deliveries (
  id uuid primary key default gen_random_uuid(),
  newsletter_message_id uuid not null references public.newsletter_messages(id) on delete cascade,
  newsletter_event_id uuid references public.newsletter_events(id) on delete set null,
  subscriber_id uuid references public.newsletter_subscribers(id) on delete set null,
  delivery_type text not null check (delivery_type in ('campaign', 'automation')),
  recipient_email text not null,
  recipient_language text not null,
  status text not null,
  -- Paired with the delivery id in every tracking URL. A click whose token does
  -- not match is refused, which is what stops the click route from being an
  -- open redirect on the sending domain.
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

-- The dispatcher's deduplication lock. Overlapping runs both try to insert; the
-- loser gets 23505 and counts the delivery as skipped instead of sending twice.
create unique index if not exists newsletter_deliveries_campaign_unique_idx
  on public.newsletter_deliveries (newsletter_message_id, recipient_email)
  where newsletter_event_id is null;

create unique index if not exists newsletter_deliveries_automation_unique_idx
  on public.newsletter_deliveries (newsletter_message_id, newsletter_event_id)
  where newsletter_event_id is not null;

create index if not exists newsletter_deliveries_message_idx
  on public.newsletter_deliveries (newsletter_message_id);

-- ============================================================================
-- Row level security
-- ============================================================================
--
-- Everything here is written by the service role. No policies are created, so
-- with RLS enabled anon/authenticated get nothing: read paths for end users go
-- through the package's endpoints, which check a token or a session first.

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
