/**
 * The dispatcher: turns authored messages into queued, tracked deliveries.
 *
 * Three jobs in one run, because they share the recipient list and the
 * suppression set:
 *  - due campaigns (`scheduled`/`sending` with `scheduled_at` in the past);
 *  - automations reacting to pending subscribe/unsubscribe events;
 *  - the recurring digest, when its local schedule says it is time.
 *
 * Re-entrancy matters more than throughput here. The runner is expected to
 * fire every few minutes and to overlap with itself occasionally, so
 * deduplication is enforced by a unique constraint on the delivery row rather
 * than by a lock: a duplicate insert comes back as `23505` and is counted as
 * skipped instead of sending twice.
 */
import {
  AUTOMATION_WEEKLY_DIGEST,
  automationNumber,
  automationString,
  normalizeSystemAutomation,
} from "../core/automations.js";
import { rewriteTrackedLinks, stripHtml } from "../core/html.js";
import { resolveTranslatedEntry } from "../core/language.js";
import { buildMergeVariables, renderMergeTags } from "../core/merge-tags.js";
import { isWeeklyScheduleDue } from "../core/schedule.js";
import { normalizeEmail } from "../core/email-address.js";
import {
  contextLogger,
  contextNow,
  contextToken,
  contextUUID,
  enqueueEmail,
  requireRenderer,
  type NewsletterContext,
} from "./context.js";
import { ensureUnsubscribeToken } from "./unsubscribe.js";
import {
  firstEmbedded,
  type NewsletterEventRow,
  type NewsletterMessageRow,
  type NewsletterProfileRow,
  type NewsletterSubscriberRow,
} from "./rows.js";

export type DispatchSummary = {
  campaignsQueued: number;
  automationsQueued: number;
  suppressed: number;
  failed: number;
  skipped: number;
  processedEvents: number;
  digestQueued: number;
};

export type DispatchOptions = {
  /** Dispatch a single message instead of everything that is due. */
  messageId?: string | null;
  /** Drain pending subscribe/unsubscribe events. Defaults to true when no `messageId`. */
  processEvents?: boolean;
  /**
   * Runs the host's digest for a time range. Omit and the digest automation is
   * skipped — the digest's content model belongs to the host, not here.
   */
  runDigest?: (range: { startDate: string; endDate: string }) => Promise<{ queued: number }>;
  /**
   * Called once after a run that queued something, so a host can kick its email
   * worker instead of waiting for the next cron tick.
   */
  afterQueue?: (summary: DispatchSummary) => Promise<void>;
};

type QueueResult = "queued" | "suppressed" | "skipped" | "failed";

const subscriberSelect = (context: NewsletterContext): string =>
  `id, email, profile_id, preferred_language, source, subscribed, ${context.config.subscriberProfileEmbed}`;

export async function dispatchNewsletters(
  context: NewsletterContext,
  options: DispatchOptions = {},
): Promise<DispatchSummary> {
  const { config, db } = context;
  const { tables } = config;
  const log = contextLogger(context);

  const now = contextNow(context);
  const nowIso = now.toISOString();
  const targetMessageId = options.messageId ?? null;
  const processEvents = options.processEvents ?? !targetMessageId;

  const summary: DispatchSummary = {
    campaignsQueued: 0,
    automationsQueued: 0,
    suppressed: 0,
    failed: 0,
    skipped: 0,
    processedEvents: 0,
    digestQueued: 0,
  };

  const { data: suppressedRows } = await db.from(tables.suppressedEmails).select("email");
  const suppressedEmails = new Set<string>(
    (suppressedRows ?? []).map((row: { email: string }) => normalizeEmail(row.email)),
  );

  let dueCampaignsQuery = db
    .from(tables.messages)
    .select("*")
    .eq("kind", "campaign")
    .in("status", ["scheduled", "sending"])
    .lte("scheduled_at", nowIso)
    .order("scheduled_at", { ascending: true });

  if (targetMessageId) {
    dueCampaignsQuery = dueCampaignsQuery.eq("id", targetMessageId);
  }

  const { data: dueCampaigns, error: campaignsError } = await dueCampaignsQuery;
  if (campaignsError) {
    throw new Error(`Failed to load scheduled campaigns: ${String(campaignsError)}`);
  }

  const recipients = await loadActiveRecipients(context);

  for (const campaign of (dueCampaigns ?? []) as NewsletterMessageRow[]) {
    await db
      .from(tables.messages)
      .update({ status: "sending", last_queued_at: nowIso })
      .eq("id", campaign.id);

    // Campaign deliveries are the rows with no originating event; automation
    // deliveries for the same message must not be mistaken for them.
    const { data: existingDeliveries } = await db
      .from(tables.deliveries)
      .select("recipient_email")
      .eq("newsletter_message_id", campaign.id)
      .is("newsletter_event_id", null);

    const alreadyQueued = new Set<string>(
      (existingDeliveries ?? []).map((row: { recipient_email: string }) =>
        normalizeEmail(row.recipient_email),
      ),
    );

    for (const recipient of recipients) {
      const email = normalizeEmail(recipient.email);
      if (alreadyQueued.has(email)) {
        summary.skipped += 1;
        continue;
      }

      const profile = firstEmbedded<NewsletterProfileRow>(recipient.profiles);
      const result = await queueDelivery(context, {
        message: campaign,
        recipientEmail: email,
        recipientLanguage: profile?.preferred_language ?? recipient.preferred_language ?? null,
        secondaryLanguage: profile?.secondary_language ?? null,
        recipientName: profile?.name ?? null,
        subscriberSource: recipient.source ?? null,
        profileId: recipient.profile_id,
        subscriberId: recipient.id,
        eventId: null,
        deliveryType: "campaign",
        suppressedEmails,
      });

      countResult(summary, result, "campaign");
    }

    await db
      .from(tables.messages)
      .update({ status: "sent", sent_at: nowIso, last_queued_at: nowIso })
      .eq("id", campaign.id);
  }

  if (processEvents) {
    await processPendingEvents(context, { now, summary, suppressedEmails });
  }

  if (options.runDigest) {
    try {
      summary.digestQueued = await runDigestAutomation(context, now, options.runDigest);
    } catch (error) {
      log.error("Failed to process digest automation", error);
    }
  }

  if (options.afterQueue && summary.campaignsQueued + summary.automationsQueued > 0) {
    try {
      await options.afterQueue(summary);
    } catch (error) {
      log.warn("Post-queue hook failed (messages stay queued)", error);
    }
  }

  return summary;
}

/* -------------------------------------------------------------------------- */
/* Recipients                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Subscribers whose preferences still allow a campaign.
 *
 * The preference row is authoritative when present; an address with no row is
 * treated as opted in, which is what keeps addresses collected before the
 * preferences table existed reachable.
 */
export async function loadActiveRecipients(
  context: NewsletterContext,
): Promise<NewsletterSubscriberRow[]> {
  const { config, db } = context;

  const { data, error } = await db
    .from(config.tables.subscribers)
    .select(subscriberSelect(context))
    .eq("subscribed", true);

  if (error) throw error;

  const recipients = (data ?? []) as NewsletterSubscriberRow[];
  if (!recipients.length) return recipients;

  const { data: preferenceRows, error: preferenceError } = await db
    .from(config.tables.preferences)
    .select("email, newsletter_enabled")
    .in(
      "email",
      recipients.map((recipient) => normalizeEmail(recipient.email)),
    );

  if (preferenceError) throw preferenceError;

  const enabledByEmail = new Map<string, boolean>(
    (preferenceRows ?? []).map((row: { email: string; newsletter_enabled: boolean }) => [
      normalizeEmail(row.email),
      row.newsletter_enabled,
    ]),
  );

  return recipients.filter((recipient) =>
    enabledByEmail.get(normalizeEmail(recipient.email)) ?? true,
  );
}

/* -------------------------------------------------------------------------- */
/* Delivery                                                                    */
/* -------------------------------------------------------------------------- */

type QueueDeliveryInput = {
  message: NewsletterMessageRow;
  recipientEmail: string;
  recipientLanguage: string | null;
  secondaryLanguage: string | null;
  recipientName: string | null;
  subscriberSource: string | null;
  profileId: string | null;
  subscriberId: string | null;
  eventId: string | null;
  deliveryType: "campaign" | "automation";
  eventType?: string | null;
  suppressedEmails: Set<string>;
};

/**
 * Renders and queues one message for one recipient.
 *
 * A delivery row is written for every outcome, including refusals: "we did not
 * send, and why" is as much a part of the campaign report as a successful send.
 */
async function queueDelivery(
  context: NewsletterContext,
  input: QueueDeliveryInput,
): Promise<QueueResult> {
  const { config } = context;
  const log = contextLogger(context);

  const email = normalizeEmail(input.recipientEmail);
  const deliveryId = contextUUID(context);
  const messageId = contextUUID(context);
  const trackerToken = contextToken(context);
  const tracking = config.trackingUrls(deliveryId, trackerToken);

  if (input.suppressedEmails.has(email)) {
    const inserted = await insertDelivery(context, {
      id: deliveryId,
      newsletter_message_id: input.message.id,
      newsletter_event_id: input.eventId,
      subscriber_id: input.subscriberId,
      delivery_type: input.deliveryType,
      recipient_email: email,
      recipient_language: input.recipientLanguage ?? config.defaultLanguage,
      status: "suppressed",
      tracker_token: trackerToken,
      message_id: messageId,
      error_message: "Recipient is suppressed or unsubscribed.",
      metadata: { reason: "suppressed_recipient" },
    });

    return inserted ? "suppressed" : "skipped";
  }

  const unsubscribeToken = await ensureUnsubscribeToken(context, email);
  const unsubscribeUrl = config.unsubscribeUrl(
    unsubscribeToken,
    `newsletter:${input.message.id}`,
  );

  const subjectEntry = resolveTranslatedEntry(
    config,
    input.message.subject_translations,
    input.recipientLanguage,
    input.secondaryLanguage,
  );
  const preheaderEntry = resolveTranslatedEntry(
    config,
    input.message.preheader_translations,
    input.recipientLanguage,
    input.secondaryLanguage,
  );
  const bodyEntry = resolveTranslatedEntry(
    config,
    input.message.body_html_translations,
    input.recipientLanguage,
    input.secondaryLanguage,
  );

  const variables = buildMergeVariables(config, {
    userName: input.recipientName,
    userEmail: email,
    preferredLanguage: input.recipientLanguage,
    profileId: input.profileId,
    siteUrl: config.localizedUrl(input.recipientLanguage, "/"),
    unsubscribeUrl,
    messageName: input.message.name,
    deliveryType: input.deliveryType,
    eventType: input.eventType,
    subscriberSource: input.subscriberSource,
    now: contextNow(context),
  });

  const subject = renderMergeTags(subjectEntry.value, variables);
  const preheader = renderMergeTags(preheaderEntry.value, variables);
  const body = renderMergeTags(bodyEntry.value, variables);

  if (!subject.trim() || !body.trim()) {
    const inserted = await insertDelivery(context, {
      id: deliveryId,
      newsletter_message_id: input.message.id,
      newsletter_event_id: input.eventId,
      subscriber_id: input.subscriberId,
      delivery_type: input.deliveryType,
      recipient_email: email,
      recipient_language: bodyEntry.language,
      status: "failed",
      tracker_token: trackerToken,
      message_id: messageId,
      error_message: "Missing translated subject or body for recipient language.",
      metadata: { reason: "missing_translation" },
    });

    return inserted ? "failed" : "skipped";
  }

  const rendered = await requireRenderer(context)({
    language: bodyEntry.language,
    subject,
    preheader,
    bodyHtml: rewriteTrackedLinks(body, tracking.clickBase),
    unsubscribeUrl,
    trackingPixelUrl: tracking.open,
    messageName: input.message.name,
    recipientEmail: email,
  });

  // Plain text is built from the untracked body: a text part full of redirect
  // URLs reads as a phishing attempt.
  const text = rendered.text ?? `${stripHtml(body)}\n\n${unsubscribeUrl}`;

  const inserted = await insertDelivery(context, {
    id: deliveryId,
    newsletter_message_id: input.message.id,
    newsletter_event_id: input.eventId,
    subscriber_id: input.subscriberId,
    delivery_type: input.deliveryType,
    recipient_email: email,
    recipient_language: bodyEntry.language,
    status: "queued",
    tracker_token: trackerToken,
    message_id: messageId,
    metadata: { subject, preheader },
  });

  // Lost the race: another run already queued this one.
  if (!inserted) return "skipped";

  const { error: enqueueError } = await enqueueEmail(context, {
    run_id: contextUUID(context),
    to: email,
    from: config.fromAddress(input.message.from_name),
    sender_domain: config.senderDomain,
    subject,
    html: rendered.html,
    text,
    purpose: config.emailPurpose,
    label: `newsletter:${input.message.name}`,
    idempotency_key: deliveryId,
    unsubscribe_token: unsubscribeToken,
    message_id: messageId,
    metadata: {
      newsletter_delivery_id: deliveryId,
      newsletter_message_id: input.message.id,
    },
    queued_at: contextNow(context).toISOString(),
  });

  if (enqueueError) {
    log.error("Failed to enqueue newsletter email", enqueueError);
    await context.db
      .from(config.tables.deliveries)
      .update({ status: "failed", error_message: "Failed to enqueue email." })
      .eq("id", deliveryId);

    return "failed";
  }

  return "queued";
}

/** False when the row already existed — the unique constraint is the dedup lock. */
async function insertDelivery(
  context: NewsletterContext,
  values: Record<string, unknown>,
): Promise<boolean> {
  const { error } = await context.db.from(context.config.tables.deliveries).insert(values);
  if (!error) return true;

  // unique_violation
  if ((error as { code?: string }).code === "23505") return false;

  throw error;
}

/* -------------------------------------------------------------------------- */
/* Automations driven by events                                                */
/* -------------------------------------------------------------------------- */

async function processPendingEvents(
  context: NewsletterContext,
  params: { now: Date; summary: DispatchSummary; suppressedEmails: Set<string> },
): Promise<void> {
  const { config, db } = context;
  const { tables } = config;
  const { now, summary, suppressedEmails } = params;

  const { data: activeAutomations, error: automationError } = await db
    .from(tables.messages)
    .select("*")
    .eq("kind", "automation")
    .eq("status", "active");

  if (automationError) {
    throw new Error(`Failed to load newsletter automations: ${String(automationError)}`);
  }

  const { data: pendingEvents, error: eventsError } = await db
    .from(tables.events)
    .select("id, subscriber_id, email, event_type, preferred_language, occurred_at")
    .is("processed_at", null)
    .order("occurred_at", { ascending: true })
    .limit(config.eventBatchSize);

  if (eventsError) {
    throw new Error(`Failed to load pending newsletter events: ${String(eventsError)}`);
  }

  for (const event of (pendingEvents ?? []) as NewsletterEventRow[]) {
    const email = normalizeEmail(event.email);
    const matching = ((activeAutomations ?? []) as NewsletterMessageRow[]).filter(
      (automation) => automation.automation_trigger === event.event_type,
    );

    if (matching.length === 0) {
      await markEventProcessed(context, event.id, "No active automation.");
      summary.processedEvents += 1;
      continue;
    }

    const { data: existingEventDeliveries } = await db
      .from(tables.deliveries)
      .select("newsletter_message_id")
      .eq("newsletter_event_id", event.id);

    const alreadyHandled = new Set<string>(
      (existingEventDeliveries ?? []).map(
        (delivery: { newsletter_message_id: string }) => delivery.newsletter_message_id,
      ),
    );

    const { data: subscriber } = await db
      .from(tables.subscribers)
      .select(subscriberSelect(context))
      .eq("email", email)
      .maybeSingle();

    const { data: preferenceRow } = await db
      .from(tables.preferences)
      .select("newsletter_enabled")
      .eq("email", email)
      .maybeSingle();

    const canReceiveNewsletter = preferenceRow ? preferenceRow.newsletter_enabled : true;

    let hasPendingAutomation = false;
    let processedForEvent = 0;

    for (const automation of matching) {
      if (alreadyHandled.has(automation.id)) {
        processedForEvent += 1;
        continue;
      }

      // A delayed automation is not due yet. The event stays unprocessed so a
      // later run picks it up — that is why the whole event is only closed when
      // nothing is still pending.
      const scheduledFor = new Date(event.occurred_at);
      scheduledFor.setMinutes(scheduledFor.getMinutes() + (automation.automation_delay_minutes ?? 0));
      if (scheduledFor > now) {
        hasPendingAutomation = true;
        continue;
      }

      // The state may have changed between the event and its delay elapsing:
      // re-check sendability now rather than trusting the event.
      const notSendable =
        event.event_type === "unsubscribed" ||
        suppressedEmails.has(email) ||
        !subscriber?.subscribed ||
        !canReceiveNewsletter;

      if (notSendable) {
        const inserted = await insertDelivery(context, {
          id: contextUUID(context),
          newsletter_message_id: automation.id,
          newsletter_event_id: event.id,
          subscriber_id: subscriber?.id ?? null,
          delivery_type: "automation",
          recipient_email: email,
          recipient_language:
            subscriber?.preferred_language ?? event.preferred_language ?? config.defaultLanguage,
          status: "suppressed",
          tracker_token: contextToken(context),
          message_id: contextUUID(context),
          error_message: "Automation skipped for unsubscribed or suppressed recipient.",
          metadata: { reason: "recipient_not_sendable" },
        });

        if (inserted) {
          summary.suppressed += 1;
          processedForEvent += 1;
        }
        continue;
      }

      const profile = firstEmbedded<NewsletterProfileRow>(subscriber.profiles);
      const result = await queueDelivery(context, {
        message: automation,
        recipientEmail: email,
        recipientLanguage:
          profile?.preferred_language ??
          subscriber.preferred_language ??
          event.preferred_language,
        secondaryLanguage: profile?.secondary_language ?? null,
        recipientName: profile?.name ?? null,
        subscriberSource: subscriber.source ?? null,
        profileId: subscriber.profile_id,
        subscriberId: subscriber.id,
        eventId: event.id,
        deliveryType: "automation",
        eventType: event.event_type,
        suppressedEmails,
      });

      countResult(summary, result, "automation");
      processedForEvent += 1;
    }

    if (!hasPendingAutomation) {
      await markEventProcessed(context, event.id, `Processed ${processedForEvent} automation(s).`);
      summary.processedEvents += 1;
    }
  }
}

async function markEventProcessed(
  context: NewsletterContext,
  eventId: string,
  note: string,
): Promise<void> {
  await context.db
    .from(context.config.tables.events)
    .update({ processed_at: contextNow(context).toISOString(), processing_note: note })
    .eq("id", eventId);
}

/* -------------------------------------------------------------------------- */
/* Digest automation                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Fires the host's digest when its local schedule is due.
 *
 * `last_run_at` is written on every pass and `last_sent_at` only after the
 * digest actually queued something, so an empty week does not consume the
 * slot — the next run still tries.
 */
async function runDigestAutomation(
  context: NewsletterContext,
  now: Date,
  runDigest: NonNullable<DispatchOptions["runDigest"]>,
): Promise<number> {
  const { config, db } = context;

  const { data: automationRow, error } = await db
    .from(config.tables.systemAutomations)
    .select("*")
    .eq("key", AUTOMATION_WEEKLY_DIGEST)
    .maybeSingle();

  if (error) throw error;

  const automation = normalizeSystemAutomation(
    automationRow,
    AUTOMATION_WEEKLY_DIGEST,
    context.automationDefaults,
  );

  const writeAutomation = (lastSentAt: string | null) =>
    db.from(config.tables.systemAutomations).upsert({
      key: automation.key,
      enabled: automation.enabled,
      config: automation.config,
      last_run_at: now.toISOString(),
      last_sent_at: lastSentAt,
      updated_at: now.toISOString(),
    });

  await writeAutomation(automation.last_sent_at ?? null);

  if (!automation.enabled) return 0;

  const due = isWeeklyScheduleDue({
    now,
    timeZone: automationString(automation, "timezone", context.automationDefaults),
    weekday: automationNumber(automation, "weekday", context.automationDefaults),
    hourLocal: automationNumber(automation, "hour_local", context.automationDefaults),
    minuteLocal: automationNumber(automation, "minute_local", context.automationDefaults),
    lastSentAt: automation.last_sent_at,
  });

  if (!due) return 0;

  // Cover the window since the last successful digest, so a skipped run does
  // not leave a gap in what subscribers were told about.
  const startDate =
    automation.last_sent_at ?? new Date(now.getTime() - 7 * 24 * 3_600_000).toISOString();

  const { queued } = await runDigest({ startDate, endDate: now.toISOString() });

  if (queued > 0) {
    await writeAutomation(now.toISOString());
  }

  return queued;
}

function countResult(
  summary: DispatchSummary,
  result: QueueResult,
  kind: "campaign" | "automation",
): void {
  switch (result) {
    case "queued":
      if (kind === "campaign") summary.campaignsQueued += 1;
      else summary.automationsQueued += 1;
      break;
    case "suppressed":
      summary.suppressed += 1;
      break;
    case "failed":
      summary.failed += 1;
      break;
    case "skipped":
      summary.skipped += 1;
      break;
  }
}
