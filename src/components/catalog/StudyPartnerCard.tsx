"use client";

import { BookOpen, ExternalLink } from "lucide-react";

const PARTNERS = [
  {
    id: "italki",
    tag: "RECOMMENDED FOR JLPT",
    title: "Practice Speaking with Native Japanese Tutors",
    subtitle: "1-on-1 JLPT prep lessons tailored to N5–N1 learners.",
    cta: "Explore Lessons",
    url: "https://www.italki.com/en/teachers/japanese",
  },
  {
    id: "bunpro",
    tag: "STUDY PARTNER",
    title: "Master JLPT Grammar & Spaced Repetition",
    subtitle: "Structured N5–N1 grammar drills that pair with your mock exams.",
    cta: "Try Free",
    url: "https://bunpro.jp/",
  },
];

export function StudyPartnerCard({ hidden = false }: { hidden?: boolean }) {
  if (hidden) return null;
  const partner = PARTNERS[new Date().getDate() % PARTNERS.length];

  return (
    <a
      href={partner.url}
      target="_blank"
      rel="noopener noreferrer sponsored"
      className="group block rounded-2xl border border-[#E5E2DC] bg-white p-4 transition hover:border-[#E04F33]/50 dark:border-[#27272A] dark:bg-[#18181B]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF2EF] px-2.5 py-0.5 text-[10px] font-extrabold tracking-wide text-[#E04F33] dark:bg-[#E04F33]/15">
          <BookOpen className="h-3 w-3" aria-hidden="true" />
          {partner.tag}
        </span>
        <ExternalLink
          className="h-3.5 w-3.5 text-[#64748B] transition group-hover:text-[#E04F33] dark:text-[#A1A1AA]"
          aria-hidden="true"
        />
      </div>
      <h4 className="mt-2 text-sm font-bold text-[#0F172A] dark:text-[#F4F4F5]">
        {partner.title}
      </h4>
      <p className="mt-0.5 text-xs leading-relaxed text-[#475569] dark:text-[#A1A1AA]">
        {partner.subtitle}
      </p>
      <span className="mt-2 inline-block text-xs font-bold text-[#E04F33]">
        {partner.cta} →
      </span>
    </a>
  );
}
