"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Show,
  SignInButton,
  SignUpButton,
  UserButton,
} from "@clerk/nextjs";
import {
  ArrowLeft,
  Check,
  Globe,
  Moon,
  Settings,
  Sun,
} from "lucide-react";
import { usePreferences } from "@/context/PreferencesContext";
import { SUPPORTED_LANGUAGES, type SupportedLang } from "@/types/jlpt";

interface GlobalHeaderProps {
  userEmail?: string | null;
  userId?: string | null;
  backHref?: string;
  backLabel?: string;
  subtitle?: string;
  showAuthActions?: boolean;
  showFuriganaOption?: boolean;
}

export function GlobalHeader({
  userEmail,
  backHref,
  backLabel,
  subtitle,
  showAuthActions = true,
  showFuriganaOption = true,
}: GlobalHeaderProps) {
  const router = useRouter();
  const { lang, setLang, theme, toggleTheme, furigana, toggleFurigana } =
    usePreferences();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setSettingsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  function handleSelectLang(nextLang: SupportedLang) {
    setLang(nextLang);
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#E5E2DC] bg-white/95 backdrop-blur dark:border-[#27272A] dark:bg-[#18181B]/95">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 sm:py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href={userEmail ? "/dashboard" : "/"}
            aria-label="NihonSync Home"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5E2DC] bg-white p-1 shadow-xs dark:border-[#27272A] dark:bg-[#18181B]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo-light.png"
              alt="NihonSync"
              className="h-7 w-7 object-contain dark:hidden"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo-dark.png"
              alt="NihonSync"
              className="hidden h-7 w-7 object-contain dark:block"
            />
          </Link>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Link
                href={userEmail ? "/dashboard" : "/"}
                className="truncate text-base font-extrabold tracking-tight text-[#0F172A] dark:text-[#F4F4F5]"
              >
                NihonSync
              </Link>
              <span className="hidden shrink-0 rounded-md border border-[#E04F33]/35 bg-[#FDF2EF] px-2 py-0.5 text-[10px] font-bold text-[#E04F33] dark:bg-[#E04F33]/15 sm:inline-block">
                JLPT N5–N1
              </span>
            </div>

            {backHref ? (
              <Link
                href={backHref}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#475569] transition hover:text-[#E04F33] dark:text-[#A1A1AA]"
              >
                <ArrowLeft className="h-3 w-3 shrink-0" />
                <span className="truncate">{backLabel || "Back"}</span>
              </Link>
            ) : subtitle ? (
              <p className="truncate text-xs text-[#475569] dark:text-[#A1A1AA]">
                {subtitle}
              </p>
            ) : userEmail ? (
              <p className="truncate text-xs text-[#475569] dark:text-[#A1A1AA]">
                {userEmail}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {showAuthActions && (
            <Suspense>
              <Show when="signed-out">
                <SignInButton mode="modal">
                  <button
                    type="button"
                    className="inline-flex h-10 items-center justify-center rounded-xl border border-[#E5E2DC] bg-white px-3.5 text-xs font-semibold text-[#0F172A] transition hover:border-[#E04F33] hover:text-[#E04F33] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#F4F4F5]"
                  >
                    Sign In
                  </button>
                </SignInButton>
                <SignUpButton mode="modal">
                  <button
                    type="button"
                    className="inline-flex h-10 items-center justify-center rounded-xl bg-[#E04F33] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-[#C83E23]"
                  >
                    Sign Up
                  </button>
                </SignUpButton>
              </Show>
              <Show when="signed-in">
                <UserButton />
              </Show>
            </Suspense>
          )}

          <div className="relative" ref={popoverRef}>
            <button
              type="button"
              onClick={() => setSettingsOpen((prev) => !prev)}
              aria-expanded={settingsOpen}
              aria-label="Open Display and Language Settings"
              title="Preferences (Language, Theme, Furigana)"
              className={`flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                settingsOpen
                  ? "border-[#E04F33] bg-[#FDF2EF] text-[#E04F33] dark:bg-[#E04F33]/15"
                  : "border-[#E5E2DC] bg-[#FAF9F7] text-[#0F172A] hover:border-[#E04F33] hover:text-[#E04F33] dark:border-[#27272A] dark:bg-[#111113] dark:text-[#F4F4F5]"
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>

            {settingsOpen && (
              <div className="absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-[16px] border border-[#E5E2DC] bg-white p-3.5 shadow-xl dark:border-[#27272A] dark:bg-[#18181B]">
                <div className="space-y-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#A1A1AA]">
                    Display Preferences
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-[#E5E2DC] bg-[#FAF9F7] p-2 dark:border-[#27272A] dark:bg-[#111113]">
                    <span className="pl-1 text-xs font-semibold text-[#0F172A] dark:text-[#F4F4F5]">
                      Theme
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#ECEAE4] p-0.5 dark:bg-[#222226]">
                      <button
                        type="button"
                        onClick={() => theme === "dark" && toggleTheme()}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                          theme === "light"
                            ? "bg-white text-[#E04F33] shadow-xs"
                            : "text-[#475569] dark:text-[#A1A1AA]"
                        }`}
                      >
                        <Sun className="h-3 w-3" />
                        <span>Light</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => theme === "light" && toggleTheme()}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                          theme === "dark"
                            ? "bg-[#18181B] text-[#E04F33] shadow-xs"
                            : "text-[#475569] dark:text-[#A1A1AA]"
                        }`}
                      >
                        <Moon className="h-3 w-3" />
                        <span>Dark</span>
                      </button>
                    </div>
                  </div>

                  {showFuriganaOption && (
                    <div className="flex items-center justify-between rounded-xl border border-[#E5E2DC] bg-[#FAF9F7] px-3 py-2.5 dark:border-[#27272A] dark:bg-[#111113]">
                      <div>
                        <p className="text-xs font-semibold text-[#0F172A] dark:text-[#F4F4F5]">
                          Furigana (<span className="font-jp">ふりがな</span>)
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
                          Reading hints above kanji
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={furigana}
                        onClick={toggleFurigana}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                          furigana
                            ? "bg-[#E04F33]"
                            : "bg-[#D6D2C9] dark:bg-[#3F3F46]"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                            furigana ? "translate-x-6" : "translate-x-1"
                          }`}
                        />
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-3.5 border-t border-[#E5E2DC] pt-3 dark:border-[#27272A]">
                  <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#A1A1AA]">
                    <Globe className="h-3 w-3 text-[#E04F33]" />
                    <span>Interface &amp; Explanations (8)</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SUPPORTED_LANGUAGES.map((item) => {
                      const active = item.code === lang;
                      return (
                        <button
                          key={item.code}
                          type="button"
                          onClick={() => handleSelectLang(item.code)}
                          className={`flex min-h-[40px] items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs font-semibold transition ${
                            active
                              ? "bg-[#FDF2EF] text-[#E04F33] ring-1 ring-[#E04F33] dark:bg-[#E04F33]/15"
                              : "text-[#0F172A] hover:bg-[#F3F2EE] dark:text-[#F4F4F5] dark:hover:bg-[#222226]"
                          }`}
                        >
                          <span className="leading-snug">{item.native}</span>
                          {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
