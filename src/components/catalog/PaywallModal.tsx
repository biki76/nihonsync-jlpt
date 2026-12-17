"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Coffee, Crown, Lock, Sparkles, X } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import type { Exam, JlptLevel } from "@/types/jlpt";

type PlanCode = JlptLevel | "ALL";

interface PaywallModalProps {
  exam: Exam | null;
  badge: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  laterLabel: string;
  onClose: () => void;
}

const PLANS: { code: PlanCode; label: string; sub: string; bdt: number; usd: number; tag?: string }[] = [
  { code: "ALL", label: "All-Level Lifetime Pass", sub: "All 100 sets (N5–N1)", bdt: 499, usd: 4.99, tag: "SAVE 35%" },
  { code: "N5", label: "JLPT N5 Pack", sub: "20 full mock exams", bdt: 99, usd: 0.99, tag: "1 COFFEE" },
  { code: "N4", label: "JLPT N4 Pack", sub: "20 full mock exams", bdt: 129, usd: 1.49 },
  { code: "N3", label: "JLPT N3 Pack", sub: "20 full mock exams", bdt: 149, usd: 1.99 },
  { code: "N2", label: "JLPT N2 Pack", sub: "20 full mock exams", bdt: 179, usd: 2.49 },
  { code: "N1", label: "JLPT N1 Pack", sub: "20 full mock exams", bdt: 199, usd: 2.99 },
];

const BD_ACCOUNTS = {
  bkash: { label: "bKash (Send Money)", number: "01856872576", note: "bKash Personal · Send Money" },
  rocket: { label: "Rocket / DBBL", number: "017770781253", note: "Dutch-Bangla Bank · MD BIKI AKRAM" },
};

export function PaywallModal({ exam, onClose }: PaywallModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const isBangladeshDefault = useMemo(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      const loc = Intl.DateTimeFormat().resolvedOptions().locale || "";
      return tz.includes("Dhaka") || loc.endsWith("-BD") || loc.startsWith("bn");
    } catch {
      return false;
    }
  }, []);

  const [selectedPlan, setSelectedPlan] = useState<PlanCode>("ALL");
  const [showBdPay, setShowBdPay] = useState<boolean>(isBangladeshDefault);
  const [bdMethod, setBdMethod] = useState<"bkash" | "rocket">("bkash");
  const [trxId, setTrxId] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!exam) return;
    setSelectedPlan(exam.level || "ALL");
    setStatusMsg(null);
    setSuccessMsg(null);
    setTrxId("");
  }, [exam]);

  if (!exam) return null;

  const activePlan = PLANS.find((p) => p.code === selectedPlan) || PLANS[0];
  const priceLabel = showBdPay ? `৳${activePlan.bdt}` : `$${activePlan.usd.toFixed(2)}`;
  const account = BD_ACCOUNTS[bdMethod];

  const handleVerifyTrx = async () => {
    const clean = trxId.trim().toUpperCase();
    if (!/^[A-Z0-9]{6,20}$/.test(clean)) {
      setStatusMsg("Please enter a valid Transaction ID (TrxID / TxnId) from your SMS.");
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.functions.invoke("claim-sms-payment", {
        body: { trx_id: clean, plan_id: selectedPlan },
      });
      if (error || !data?.unlocked) {
        let msg = "Payment SMS not received yet. Wait 10–15 seconds and try again.";
        try {
          const ctx = (error as { context?: Response } | null)?.context;
          if (ctx) {
            const payload = await ctx.json();
            if (payload?.error) msg = String(payload.error);
          }
        } catch {}
        setStatusMsg(data?.error || msg);
        return;
      }
      setSuccessMsg(`${activePlan.label} unlocked! Reloading your exams...`);
      setTimeout(() => window.location.reload(), 1200);
    } catch {
      setStatusMsg("Network error verifying payment. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handlePolarCheckout = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan_id: selectedPlan }),
      });
      const data = await res.json();
      if (!res.ok || !data?.checkoutUrl) {
        setStatusMsg(data?.error || "Card checkout is being finalized.");
        return;
      }
      window.location.href = data.checkoutUrl;
    } catch {
      setStatusMsg("Network error starting checkout. Please retry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E5E2DC] bg-white p-5 shadow-2xl dark:border-[#27272A] dark:bg-[#18181B]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full border border-[#E5E2DC] text-[#52525B] dark:border-[#2E2E32] dark:text-[#A1A1AA]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF2EF] px-3 py-1 text-[11px] font-bold text-[#E04F33] dark:bg-[#E04F33]/15">
          <Coffee className="h-3.5 w-3.5" />
          <span>Unlock for the price of a cup of coffee</span>
        </div>

        <h3 className="mt-3 text-lg font-extrabold text-[#0F172A] dark:text-[#F4F4F5]">
          Unlock Full JLPT Mock Tests
        </h3>
        <p className="mt-1 text-xs text-[#475569] dark:text-[#A1A1AA]">
          Set #01 of every level is free. Unlock once — no monthly subscription.
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          {PLANS.map((plan) => {
            const active = plan.code === selectedPlan;
            return (
              <button
                key={plan.code}
                type="button"
                onClick={() => setSelectedPlan(plan.code)}
                className={`rounded-xl border p-2.5 text-left transition ${
                  active
                    ? "border-[#E04F33] bg-[#FDF2EF] dark:bg-[#E04F33]/15"
                    : "border-[#E5E2DC] bg-[#FAF9F7] dark:border-[#2E2E32] dark:bg-[#111113]"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-extrabold text-[#0F172A] dark:text-[#F4F4F5]">
                    {plan.code === "ALL" ? "All Levels" : plan.code}
                  </span>
                  <span className="text-xs font-extrabold text-[#E04F33]">
                    {showBdPay ? `৳${plan.bdt}` : `$${plan.usd.toFixed(2)}`}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[10px] text-[#52525B] dark:text-[#A1A1AA]">
                  {plan.sub}
                </p>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-xl border border-[#E5E2DC] bg-[#FAF9F7] p-3.5 dark:border-[#2E2E32] dark:bg-[#111113]">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] dark:text-[#F4F4F5]">
            <Sparkles className="h-3.5 w-3.5 text-[#E04F33]" />
            <span>
              {activePlan.label} · {priceLabel}
            </span>
          </div>

          {showBdPay ? (
            <div className="mt-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                {(["bkash", "rocket"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBdMethod(m)}
                    className={`rounded-lg border py-1.5 text-xs font-bold ${
                      bdMethod === m
                        ? "border-[#E04F33] bg-[#FDF2EF] text-[#E04F33] dark:bg-[#E04F33]/15"
                        : "border-[#E5E2DC] bg-white text-[#475569] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#A1A1AA]"
                    }`}
                  >
                    {m === "bkash" ? "bKash" : "Rocket / DBBL"}
                  </button>
                ))}
              </div>

              <div className="rounded-lg border border-[#E5E2DC] bg-white p-2.5 dark:border-[#2E2E32] dark:bg-[#18181B]">
                <p className="text-[11px] text-[#475569] dark:text-[#A1A1AA]">
                  1. Send Money <strong>{priceLabel}</strong> to:
                </p>
                <p
                  data-selectable="true"
                  className="mt-0.5 text-base font-extrabold tracking-wide text-[#0F172A] dark:text-[#F4F4F5]"
                >
                  {account.number}
                </p>
                <p className="text-[10px] text-[#64748B] dark:text-[#A1A1AA]">{account.note}</p>
              </div>

              <input
                type="text"
                value={trxId}
                onChange={(e) => setTrxId(e.target.value)}
                placeholder="2. Paste TrxID / TxnId (e.g. 9AB12CD34E)"
                className="w-full rounded-xl border border-[#E5E2DC] bg-white px-3 py-2.5 text-xs font-bold uppercase text-[#0F172A] outline-none focus:border-[#E04F33] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#F4F4F5]"
              />

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleVerifyTrx()}
                className="w-full rounded-xl bg-[#E04F33] py-2.5 text-xs font-extrabold text-white transition hover:bg-[#C83E24] disabled:opacity-60"
              >
                {busy ? "Verifying..." : "Verify & Unlock Instantly"}
              </button>

              <button
                type="button"
                onClick={() => setShowBdPay(false)}
                className="w-full text-center text-[11px] font-bold text-[#E04F33]"
              >
                Pay with International Card / Apple Pay instead
              </button>
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePolarCheckout()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#E04F33] py-2.5 text-xs font-extrabold text-white transition hover:bg-[#C83E24] disabled:opacity-60"
              >
                <Crown className="h-3.5 w-3.5" />
                <span>{busy ? "Opening Checkout..." : `Pay ${priceLabel} by Card / Apple Pay`}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBdPay(true)}
                className="w-full text-center text-[11px] font-bold text-[#E04F33]"
              >
                Pay with bKash / Rocket (BDT) instead
              </button>
            </div>
          )}
        </div>

        {statusMsg && (
          <p className="mt-2.5 rounded-lg border border-[#E04F33]/30 bg-[#FDF2EF] px-3 py-2 text-xs font-semibold text-[#C83E24] dark:bg-[#E04F33]/15 dark:text-[#FCA5A5]">
            {statusMsg}
          </p>
        )}
        {successMsg && (
          <p className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
            <Check className="h-4 w-4" />
            {successMsg}
          </p>
        )}

        <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
          <Lock className="h-3 w-3 shrink-0" />
          <span>One-time unlock · Synced across Web & Android · Bound to your account</span>
        </div>
      </div>
    </div>
  );
}
