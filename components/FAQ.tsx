"use client";

import { useState } from "react";

const faqs = [
  {
    q: "How accurate is the feedback?",
    a: "Tnia's evaluation is calibrated against rubrics used by hiring managers at top companies. Scoring covers clarity, STAR structure, impact, and communication — all with actionable coaching notes. Voice sessions also analyze pace, filler words, and vocal confidence.",
  },
  {
    q: "Can I practice with my voice?",
    a: "Yes. Pro users can answer entirely by voice. Tnia transcribes in real time, analyzes speech patterns, and incorporates everything into feedback. It replicates a real interview without the pressure.",
  },
  {
    q: "Do you store my recordings?",
    a: "Voice recordings are processed for transcription then deleted within 24 hours. Transcripts and scores are saved for progress tracking and you can delete everything from your dashboard at any time.",
  },
  {
    q: "What roles does Tnia support?",
    a: "Any role you can paste a JD for — engineering, product, design, data, sales, marketing, and operations. Over 10,000 questions across all functions and seniority levels.",
  },
  {
    q: "Is there a Pro trial?",
    a: "Yes — 7 days free, no card required. Full access to voice analysis, unlimited sessions, and the progress dashboard. Continue at $19/mo or return to Free.",
  },
];

export default function FAQ() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  function toggle(i: number) {
    setOpenIndex(openIndex === i ? null : i);
  }

  return (
    <section id="faq" className="bg-white py-24 px-7">
      <div className="max-w-[620px] mx-auto">
        <div className="text-center mb-11">
          <div className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] uppercase text-[#1D4ED8] mb-[14px] before:content-[''] before:w-5 before:h-0.5 before:bg-[#1D4ED8] before:rounded-sm justify-center">
            FAQ
          </div>
          <h2 className="font-['Sora'] text-[clamp(28px,3.2vw,40px)] font-semibold tracking-[-0.02em] text-[#0F172A] leading-[1.15]">
            Common questions
          </h2>
        </div>

        <div className="border-t border-gray-200">
          {faqs.map((faq, i) => (
            <div key={i} className="border-b border-gray-200">
              <button
                onClick={() => toggle(i)}
                className="w-full flex items-center justify-between gap-[14px] py-5 bg-none border-none cursor-pointer font-['Plus_Jakarta_Sans'] text-[15px] font-medium text-[#0F172A] text-left transition-colors duration-150 hover:text-[#1D4ED8]"
              >
                {faq.q}
                <span
                  className={`w-[22px] h-[22px] rounded-full border flex-shrink-0 grid place-items-center transition-all duration-200 ${
                    openIndex === i
                      ? "bg-[#1D4ED8] border-[#1D4ED8] text-white rotate-45"
                      : "border-gray-200 text-[#94A3B8]"
                  }`}
                >
                  <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                    <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </span>
              </button>
              {openIndex === i && (
                <div className="pb-5 text-[14px] text-[#475569] leading-[1.75]">
                  {faq.a}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="mt-10 px-[22px] py-4 border border-gray-200 rounded-[12px] bg-white text-[13px] text-[#64748B] text-center">
          Your sessions are private. Delete all data from your account at any time.
        </div>
      </div>
    </section>
  );
}
