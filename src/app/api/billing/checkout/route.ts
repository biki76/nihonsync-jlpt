import { NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";

const ALLOWED_PLANS = new Set(["N5", "N4", "N3", "N2", "N1", "ALL"]);

export async function POST(req: Request) {
  const { userId } = await auth();
  const clerkUser = userId ? await currentUser() : null;
  const user = userId ? { id: userId, email: clerkUser?.primaryEmailAddress?.emailAddress ?? null } : null;
  const authError = null;

  if (authError || !user) {
    return NextResponse.json(
      { error: "Please sign in first to unlock mock exams." },
      { status: 401 }
    );
  }

  let planId = "ALL";
  try {
    const body = await req.json();
    const candidate = String(body?.plan_id || "ALL").trim().toUpperCase();
    if (ALLOWED_PLANS.has(candidate)) planId = candidate;
  } catch {
    // Default to ALL
  }

  const polarToken = process.env.POLAR_ACCESS_TOKEN;
  const productId = process.env[`POLAR_PRODUCT_${planId}`];

  if (!polarToken || !productId) {
    return NextResponse.json(
      {
        error:
          "International card checkout is being finalized. Bangladesh learners can unlock instantly with bKash or Rocket below.",
        code: "CHECKOUT_NOT_CONFIGURED",
      },
      { status: 503 }
    );
  }

  const baseUrl =
    process.env.POLAR_ENV === "sandbox"
      ? "https://sandbox-api.polar.sh"
      : "https://api.polar.sh";
  const origin = new URL(req.url).origin;

  const polarRes = await fetch(`${baseUrl}/v1/checkouts/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${polarToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      products: [productId],
      external_customer_id: user.id,
      customer_email: user.email || undefined,
      metadata: { user_id: user.id, plan_id: planId },
      success_url: `${origin}/dashboard?checkout=success&checkout_id={CHECKOUT_ID}`,
      return_url: `${origin}/dashboard`,
    }),
  });

  const data = await polarRes.json().catch(() => ({}));
  if (!polarRes.ok || !data?.url) {
    return NextResponse.json(
      { error: data?.detail || "Unable to start Polar checkout right now." },
      { status: 502 }
    );
  }

  return NextResponse.json({ checkoutUrl: data.url });
}
