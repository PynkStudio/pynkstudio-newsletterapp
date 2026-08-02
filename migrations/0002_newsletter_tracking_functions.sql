-- @pynkstudio/newsletterapp — atomic tracking counters.
--
-- The counters live in the database rather than in the tracking routes because
-- opens arrive concurrently: image proxies, prefetching, the same message open
-- in two clients. A read-then-write from the route loses an unbounded share of
-- them.
--
-- Both functions return whether they matched a real delivery. The click route
-- depends on that: a false means the delivery/token pair is unknown and the
-- redirect must be refused, otherwise the endpoint is an open redirect on the
-- sending brand's own domain.

create or replace function public.newsletter_register_open(
  p_delivery_id uuid,
  p_token text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  update public.newsletter_deliveries
     set open_count = coalesce(open_count, 0) + 1,
         first_opened_at = coalesce(first_opened_at, now()),
         last_opened_at = now(),
         -- A recorded click is a later state than an open; do not walk it back.
         status = case when status = 'clicked' then 'clicked' else 'opened' end
   where id = p_delivery_id
     and tracker_token = p_token;

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

comment on function public.newsletter_register_open(uuid, text) is
  'Atomically increments a newsletter delivery open counter. Returns false when delivery/token do not match.';

create or replace function public.newsletter_register_click(
  p_delivery_id uuid,
  p_token text,
  p_url text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  update public.newsletter_deliveries
     set click_count = coalesce(click_count, 0) + 1,
         first_clicked_at = coalesce(first_clicked_at, now()),
         last_clicked_at = now(),
         last_clicked_url = p_url,
         status = 'clicked'
   where id = p_delivery_id
     and tracker_token = p_token;

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

comment on function public.newsletter_register_click(uuid, text, text) is
  'Atomically increments a newsletter delivery click counter. Returns false when delivery/token do not match: the caller must refuse the redirect.';

-- security definer, so only the service role may call these directly.
revoke execute on function public.newsletter_register_open(uuid, text) from public, anon, authenticated;
revoke execute on function public.newsletter_register_click(uuid, text, text) from public, anon, authenticated;
grant execute on function public.newsletter_register_open(uuid, text) to service_role, postgres;
grant execute on function public.newsletter_register_click(uuid, text, text) to service_role, postgres;
