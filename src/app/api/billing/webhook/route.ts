import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

function verifyPaddleSignature(
  rawBody: string,
  header: string | null,
  secret: string
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(";").map((kv) => {
      const [k, v] = kv.trim().split("=");
      return [k, v ?? ""];
    })
  );
  const ts = parts.ts;
  const h1 = parts.h1;
  if (!ts || !h1) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${ts}:${rawBody}`, "utf8")
    .digest("hex");

  const sigBuf = Buffer.from(h1, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function POST(req: Request) {
  const secret = process.env.PADDLE_WEBHOOK_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!secret || !supabaseUrl || !serviceKey) {
    return NextResponse.json(
      { error: "Webhook handler not configured." },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const signature = req.headers.get("paddle-signature");

  if (!verifyPaddleSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let payload: Record<string, any>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed JSON." }, { status: 400 });
  }

  const eventType: string = payload?.event_type ?? "unknown";
  const eventId: string = String(
    payload?.event_id ?? `paddle:${eventType}:${payload?.occurred_at ?? ""}`
  );
  const data = payload?.data ?? {};
  const userId: string | undefined = data?.custom_data?.user_id;

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const totalStr = data?.details?.totals?.total;
  const amountCents =
    typeof totalStr === "string" && /^\d+$/.test(totalStr)
      ? Number(totalStr)
      : null;

  const { error: eventErr } = await admin.from("payment_events").insert({
    event_id: eventId,
    provider: "paddle",
    user_id: userId ?? null,
    event_type: eventType,
    amount_cents: amountCents,
    currency: typeof data?.currency_code === "string" ? data.currency_code : null,
    raw_payload: payload,
  });

  if (eventErr) {
    if (eventErr.code === "23505") {
      return NextResponse.json({ received: true, duplicate: true });
    }
    return NextResponse.json({ error: "Audit log failed." }, { status: 500 });
  }

  if (!userId) {
    return NextResponse.json({ received: true, skipped: "no_user_id" });
  }

  const subId = String(data?.subscription_id ?? data?.id ?? "");
  const periodEnd: string | null =
    data?.current_billing_period?.ends_at ?? data?.next_billed_at ?? null;
  const rawStatus: string = data?.status ?? "active";

  const grantEvents = [
    "subscription.created",
    "subscription.activated",
    "subscription.updated",
    "subscription.resumed",
    "transaction.completed",
  ];
  const activeStatuses = ["active", "trialing", "completed", "paid"];
  const isActive =
    grantEvents.includes(eventType) && activeStatuses.includes(rawStatus);

  if (subId) {
    await admin.from("subscriptions").upsert(
      {
        user_id: userId,
        provider: "paddle",
        provider_customer_id: data?.customer_id
          ? String(data.customer_id)
          : null,
        provider_subscription_id: subId,
        plan_code: String(data?.items?.[0]?.price?.id ?? "pro"),
        status: isActive ? "active" : rawStatus,
        current_period_end: periodEnd,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "provider,provider_subscription_id" }
    );
  }

  await admin
    .from("profiles")
    .update({
      is_pro: isActive,
      pro_expires_at: isActive ? periodEnd : new Date().toISOString(),
      subscription_provider: "paddle",
      subscription_id: subId || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId);

  return NextResponse.json({ received: true });
}
