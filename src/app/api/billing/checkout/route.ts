import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const apiKey = process.env.PADDLE_API_KEY;
  const priceId = process.env.PADDLE_PRICE_ID;

  if (!apiKey || !priceId) {
    return NextResponse.json(
      {
        error: "Pro checkout is not configured yet on this server.",
        code: "CHECKOUT_NOT_CONFIGURED",
      },
      { status: 503 }
    );
  }

  const baseUrl =
    process.env.PADDLE_ENV === "sandbox"
      ? "https://sandbox-api.paddle.com"
      : "https://api.paddle.com";
  const origin = new URL(req.url).origin;

  const paddleRes = await fetch(`${baseUrl}/transactions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      items: [{ price_id: priceId, quantity: 1 }],
      custom_data: { user_id: user.id },
      checkout: {
        url: `${origin}/dashboard?checkout=success`,
      },
    }),
  });

  if (!paddleRes.ok) {
    return NextResponse.json(
      { error: "Unable to create checkout session. Please try again." },
      { status: 502 }
    );
  }

  const payload = await paddleRes.json();
  const checkoutUrl = payload?.data?.checkout?.url;
  if (!checkoutUrl) {
    return NextResponse.json(
      { error: "Invalid checkout response from payment provider." },
      { status: 502 }
    );
  }

  return NextResponse.json({ checkoutUrl });
}
