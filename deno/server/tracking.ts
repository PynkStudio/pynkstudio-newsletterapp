/**
 * Open and click registration.
 *
 * Both counters are incremented by a database function rather than by a
 * read-modify-write: opens arrive concurrently (image proxies, prefetching, the
 * same message open in two clients) and a two-statement update loses an
 * unbounded share of them.
 */
import { parseClickTarget } from "../core/tracking.ts";
import { contextLogger, type NewsletterContext } from "./context.ts";

/** Never throws: a tracking failure must not break the image in the email. */
export async function registerNewsletterOpen(
  context: NewsletterContext,
  input: { deliveryId?: string | null; token?: string | null },
): Promise<boolean> {
  if (!input.deliveryId || !input.token) return false;

  try {
    const { data, error } = await context.db.rpc(context.config.rpc.registerOpen, {
      p_delivery_id: input.deliveryId,
      p_token: input.token,
    });

    if (error) {
      contextLogger(context).error("Failed to register newsletter open", {
        deliveryId: input.deliveryId,
        error,
      });
      return false;
    }

    return data === true;
  } catch (error) {
    contextLogger(context).error("Failed to register newsletter open", error);
    return false;
  }
}

export type ClickResolution = {
  /** Where to send the browser. Never null — falls back to the site root. */
  location: string;
  /** True when the click matched a real delivery and was recorded. */
  registered: boolean;
};

/**
 * Resolves a tracked click, failing closed.
 *
 * If the delivery/token pair does not match a real delivery the visitor goes to
 * the site root, not to the requested URL. Redirecting anyway would make this
 * an open redirect on the sending brand's own domain: usable for phishing and
 * damaging to the domain's reputation.
 */
export async function resolveNewsletterClick(
  context: NewsletterContext,
  input: { deliveryId?: string | null; token?: string | null; url?: string | null },
): Promise<ClickResolution> {
  const fallback = { location: context.config.siteUrl, registered: false };
  const target = parseClickTarget(input.url);

  if (!input.deliveryId || !input.token || !target) {
    return fallback;
  }

  try {
    const { data, error } = await context.db.rpc(context.config.rpc.registerClick, {
      p_delivery_id: input.deliveryId,
      p_token: input.token,
      p_url: target,
    });

    if (error) {
      contextLogger(context).error("Failed to register newsletter click", {
        deliveryId: input.deliveryId,
        error,
      });
      return fallback;
    }

    if (data !== true) {
      contextLogger(context).warn("Rejected newsletter click for unknown delivery/token", {
        deliveryId: input.deliveryId,
      });
      return fallback;
    }

    return { location: target, registered: true };
  } catch (error) {
    contextLogger(context).error("Failed to register newsletter click", error);
    return fallback;
  }
}
