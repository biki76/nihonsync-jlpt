"use client";

import { useEffect, useRef, useState } from "react";
import {
  Award,
  Check,
  Clock,
  Crown,
  Info,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import type { Exam } from "@/types/jlpt";

interface PaywallModalProps {
  exam: Exam | null;
  badge: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  laterLabel: string;
  onClose: () => void;
}

function formatMinLabel(key: string): string {
  return key
    .split("_")
    .map((w) => (w === "and" ? "&" : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export function PaywallModal({
  exam,
  badge,
  title,
  subtitle,
  ctaLabel,
  laterLabel,
  onClose,
}: PaywallModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);

  useEffect(() => {
    setCheckoutMessage(null);
    setCheckoutLoading(false);
  }, [exam]);

  useEffect(() => {
    if (!exam) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const container = dialogRef.current;
    const focusables = container?.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    focusables?.[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "Tab" && focusables && focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus();
    };
  }, [exam, onClose]);

  if (!exam) return null;

  const handleStartCheckout = async () => {
    setCheckoutLoading(true);
    setCheckoutMessage(null);
    try {
      const res = await fetch("/api/billing/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan_id: "ALL" }) });
      const data = await res.json();
      if (!res.ok || !data?.checkoutUrl) {
        setCheckoutMessage(
          data?.error ||
            "Checkout is currently unavailable. Free Mock Tests 1–2 remain unlocked."
        );
        return;
      }
      window.location.href = data.checkoutUrl;
    } catch {
      setCheckoutMessage(
        "Network error starting checkout. Please check your connection and retry."
      );
    } finally {
      setCheckoutLoading(false);
    }
  };

  const minEntries = Object.entries(exam.sectional_minimums || {});
  const benefits = [
    "Unlock all 100 JLPT mock exams (N5–N1) · One-time payment",
    "Sectional JLPT scoring analytics & weak-point tracking",
    "Full Listening transcripts & 8-language answer explanations",
    "Set #01 free · Sets #02–#03 unlockable via 3 short videos on the Android app",
  ];

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[16px] border border-[#E5E2DC] bg-white p-5 shadow-2xl dark:border-[#27272A] dark:bg-[#18181B] sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-[#52525B] transition hover:bg-[#F3F2EE] hover:text-[#18181B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E04F33] dark:text-[#A1A1AA] dark:hover:bg-[#222226] dark:hover:text-[#F4F4F5]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E04F33]/30 bg-[#FDF2EF] px-3 py-1 text-xs font-bold text-[#E04F33] dark:border-[#E04F33]/40 dark:bg-[#241614]">
          <Crown className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{badge}</span>
        </div>

        <h3
          id="paywall-modal-title"
          className="mt-3.5 text-xl font-bold tracking-tight text-[#18181B] dark:text-[#F4F4F5]"
        >
          {title}
        </h3>

        <p className="mt-1.5 text-sm leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
          <span className="font-semibold text-[#E04F33]">{exam.exam_code}</span>{" "}
          — {subtitle}
        </p>

        {/* Contextual Exam Blueprint Preview */}
        <div className="mt-4 rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] p-3.5 dark:border-[#2E2E32] dark:bg-[#111113]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#52525B] dark:text-[#A1A1AA]">
              Exam Blueprint Preview
            </span>
            <span className="rounded-md bg-[#18181B] px-2 py-0.5 text-[10px] font-bold text-white dark:bg-[#F4F4F5] dark:text-[#18181B]">
              JLPT {exam.level} • #{String(exam.test_number).padStart(2, "0")}
            </span>
          </div>

          <p className="mt-1.5 text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
            {exam.title}
          </p>

          <div className="mt-2.5 grid grid-cols-2 gap-2 tabular-nums">
            <div className="flex items-center gap-1.5 rounded-lg border border-[#E6E2DA] bg-white px-2.5 py-1.5 text-xs dark:border-[#2E2E32] dark:bg-[#18181B]">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#E04F33]" aria-hidden="true" />
              <span className="font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                {exam.total_time_minutes} min · 3 Sec
              </span>
            </div>
            <div className="flex items-center gap-1.5 rounded-lg border border-[#E6E2DA] bg-white px-2.5 py-1.5 text-xs dark:border-[#2E2E32] dark:bg-[#18181B]">
              <Award className="h-3.5 w-3.5 shrink-0 text-[#E04F33]" aria-hidden="true" />
              <span className="font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                Pass {exam.total_score_required}/{exam.max_total_score}
              </span>
            </div>
          </div>

          {minEntries.length > 0 && (
            <div className="mt-2 flex items-start gap-1.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
              <ShieldAlert
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E04F33]"
                aria-hidden="true"
              />
              <span>
                Sectional mins:{" "}
                {minEntries
                  .map(([k, v]) => `${formatMinLabel(k)} ≥${v}`)
                  .join(" • ")}
              </span>
            </div>
          )}
        </div>

        <ul className="mt-4 space-y-2">
          {benefits.map((item) => (
            <li
              key={item}
              className="flex items-start gap-2.5 text-xs text-[#18181B] dark:text-[#F4F4F5] sm:text-sm"
            >
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#E04F33] text-white sm:h-5 sm:w-5">
                <Check className="h-2.5 w-2.5 stroke-[2.5] sm:h-3 sm:w-3" aria-hidden="true" />
              </span>
              <span className="leading-snug">{item}</span>
            </li>
          ))}
        </ul>

        {checkoutMessage && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 flex items-start gap-2 rounded-xl border border-[#E04F33]/35 bg-[#FDF2EF] p-3 text-xs leading-relaxed text-[#18181B] dark:border-[#E04F33]/40 dark:bg-[#241614] dark:text-[#F4F4F5]"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#E04F33]" aria-hidden="true" />
            <span>{checkoutMessage}</span>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleStartCheckout}
            disabled={checkoutLoading}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#E04F33] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#C83E24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E04F33] focus-visible:ring-offset-2"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>{checkoutLoading ? "Starting secure checkout..." : ctaLabel}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] w-full rounded-xl border border-[#E5E2DC] bg-transparent px-4 py-2 text-sm font-semibold text-[#52525B] transition hover:bg-[#F3F2EE] hover:text-[#18181B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E04F33] dark:border-[#27272A] dark:text-[#A1A1AA] dark:hover:bg-[#222226]"
          >
            {laterLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
