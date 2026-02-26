"use client";

import { useState } from "react";

const bullets = [
  {
    title: "Smart JD parsing",
    desc: "Extracts role, seniority, tech stack, and soft skills from any format.",
  },
  {
    title: "Realistic AI interviewer",
    desc: "Adapts follow-ups based on how you answer — like a real hiring manager.",
  },
  {
    title: "Role-calibrated scoring",
    desc: "Benchmarked against what hiring panels actually look for in that role.",
  },
];

const tags = ["Senior PM", "Payments", "Stakeholder mgmt", "Data-driven", "Roadmapping"];

type State = "idle" | "parsing" | "ready";

export default function JDSection() {
  const [value, setValue] = useState("");
  const [state, setState] = useState<State>("idle");
  const [borderError, setBorderError] = useState(false);

  function handleAnalyze() {
    if (!value.trim()) {
      setBorderError(true);
      setTimeout(() => setBorderError(false), 1400);
      return;
    }
    setState("parsing");
    setTimeout(() => {
      setState("ready");
      setTimeout(() => setState("idle"), 2200);
    }, 1800);
  }

  return (
    <section id="jd" className="bg-[#0F172A] text-white py-24 px-7">
      <div className="max-w-[1100px] mx-auto grid grid-cols-1 lg:grid-cols-2 gap-[72px] items-center">
        {/* Copy */}
        <div>
          <div className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] uppercase text-white/35 mb-[14px] before:content-[''] before:w-5 before:h-0.5 before:bg-white/20 before:rounded-sm">
            Powered by AI
          </div>
          <h2 className="font-['Sora'] text-[clamp(28px,3.2vw,40px)] font-semibold tracking-[-0.02em] text-white leading-[1.15] mb-3">
            Your JD becomes<br />your <em className="not-italic text-[#60A5FA]">interview.</em>
          </h2>
          <p className="text-[16px] text-white/45 leading-[1.7] max-w-[460px] mb-7">
            Tnia reads any job description and generates a full interview — tailored questions, evaluation rubric, and all.
          </p>

          <div className="mb-8">
            {bullets.map((b) => (
              <div
                key={b.title}
                className="flex items-start gap-3 py-[13px] border-b border-white/6 last:border-none"
              >
                <div className="w-[6px] h-[6px] rounded-full bg-[#60A5FA] flex-shrink-0 mt-[7px]" />
                <div>
                  <h4 className="text-[14px] font-medium text-white/85">{b.title}</h4>
                  <p className="text-[13px] text-white/35 leading-[1.5] mt-0.5">{b.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Editor mockup */}
        <div>
          <div className="bg-white rounded-[24px] shadow-[0_24px_64px_rgba(0,0,0,.35)] overflow-hidden">
            {/* Editor bar */}
            <div className="bg-[#F9FAFB] px-4 py-3 flex items-center gap-[7px] border-b border-gray-200">
              <div className="flex gap-[5px]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F57]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#FFBD2E]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#28CA41]" />
              </div>
              <span className="text-[12px] text-[#94A3B8] ml-2">Tnia — New session</span>
            </div>

            {/* Editor body */}
            <div className="p-5">
              <div className="text-[11px] font-bold tracking-[0.08em] uppercase text-[#1D4ED8] mb-2">
                Paste your Job Description
              </div>
              <textarea
                className={`w-full bg-[#F8FAFC] border rounded-[10px] px-4 py-[14px] font-['Plus_Jakarta_Sans'] text-[13px] text-[#1E293B] leading-[1.6] resize-none outline-none min-h-[100px] transition-all duration-200 placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:shadow-[0_0_0_3px_rgba(29,78,216,.08)] ${borderError ? "border-[#EF4444] shadow-[0_0_0_3px_rgba(239,68,68,.1)]" : "border-gray-200"}`}
                placeholder="e.g. Senior Product Manager at Stripe — Own the payments infrastructure roadmap, collaborate with engineering leads across 3 time zones..."
                value={value}
                onChange={(e) => setValue(e.target.value)}
                disabled={state !== "idle"}
              />

              {/* Parsing indicator */}
              {state === "parsing" && (
                <div className="flex items-center gap-2 bg-[#EFF6FF] border border-[#DBEAFE] rounded-[8px] px-[14px] py-2.5 my-2 text-[13px] text-[#1D4ED8] font-medium">
                  <div className="w-[13px] h-[13px] rounded-full border-2 border-[#DBEAFE] border-t-[#1D4ED8] animate-spin-slow flex-shrink-0" />
                  Analyzing your job description...
                </div>
              )}

              {/* Tags */}
              {state === "ready" && (
                <div className="flex flex-wrap gap-[5px] my-2">
                  {tags.map((tag, i) => (
                    <span
                      key={tag}
                      className="bg-[#EFF6FF] text-[#1D4ED8] border border-[#DBEAFE] text-[12px] font-medium px-3 py-1 rounded-full animate-slide-tag"
                      style={{ animationDelay: `${i * 0.06}s` }}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* CTA button */}
              <button
                onClick={handleAnalyze}
                disabled={state === "parsing"}
                className={`w-full mt-2.5 flex items-center justify-center gap-[7px] font-['Plus_Jakarta_Sans'] font-semibold text-[14px] py-[13px] rounded-[10px] border-none cursor-pointer transition-all duration-200 shadow-[0_2px_12px_rgba(29,78,216,.18)] hover:-translate-y-px hover:shadow-[0_6px_20px_rgba(29,78,216,.25)] disabled:opacity-60 disabled:cursor-not-allowed disabled:translate-y-0 ${state === "ready" ? "bg-[#16A34A] text-white" : "bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"}`}
              >
                {state === "ready" ? (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    Interview ready
                  </>
                ) : (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <polygon points="5 3 19 12 5 21 5 3" />
                    </svg>
                    Analyze &amp; start interview
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
