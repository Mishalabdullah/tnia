"use client";

import { useState } from "react";

// ─── Type scale used throughout this component ────────────────────────────────
// Display nums (stats):    Sora 26–28px / 700
// Panel headline:          Sora 22px / 600  tracking-[-0.025em]
// Rail label:              Sora 15px / 600  → active: 600 + color; inactive: 500
// Section h2:              Sora clamp(30,3.5vw,44px) / 600
// Body / description:      Plus Jakarta 14px / 400  leading-[1.75]
// UI labels (overlines):   Plus Jakarta 11px / 600  tracking-[0.1em] uppercase
// Secondary labels:        Plus Jakarta 12px / 500  color #64748B
// Micro labels:            Plus Jakarta 11px / 500  color #94A3B8
// Delta / badge text:      Plus Jakarta 11px / 700
// ─────────────────────────────────────────────────────────────────────────────

// ─── Shared primitives ────────────────────────────────────────────────────────

function Overline({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-['Plus_Jakarta_Sans'] text-[11px] font-semibold tracking-[0.1em] uppercase text-[#94A3B8]">
      {children}
    </span>
  );
}

function StatNum({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <span className={`font-['Sora'] text-[28px] font-bold leading-none tracking-[-0.03em] ${accent ? "text-[#1D4ED8]" : "text-[#0F172A]"}`}>
      {children}
    </span>
  );
}

function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-['Plus_Jakarta_Sans'] text-[11px] font-medium text-[#94A3B8]">{children}</span>
  );
}

function Delta({ children, good = true }: { children: React.ReactNode; good?: boolean }) {
  return (
    <span className={`font-['Plus_Jakarta_Sans'] text-[11px] font-bold ${good ? "text-[#16A34A]" : "text-[#DC2626]"}`}>
      {children}
    </span>
  );
}

// ─── Panel components ─────────────────────────────────────────────────────────

function VoicePanel() {
  const bars = [12, 24, 40, 18, 52, 28, 58, 34, 46, 22, 44, 30, 56, 20, 38, 26, 50, 16, 42, 32];
  return (
    <div className="h-full flex flex-col gap-5 p-8">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#4ADE80] animate-soft-pulse" />
          <Overline>Live session</Overline>
        </div>
        <MicroLabel>Question 2 of 6</MicroLabel>
      </div>

      {/* Question bubble */}
      <div className="bg-[#F8FAFC] border border-gray-200 rounded-[12px] px-4 py-3">
        <p className="font-['Plus_Jakarta_Sans'] text-[13.5px] font-medium text-[#334155] leading-[1.65]">
          "Tell me about a time you led a cross-functional team through a difficult launch."
        </p>
      </div>

      {/* Waveform */}
      <div className="flex items-center justify-center gap-[4px] h-14 px-2">
        {bars.map((h, i) => (
          <span
            key={i}
            className="block rounded-full bg-[#1D4ED8] animate-wave-bar"
            style={{
              width: 3,
              height: h,
              animationDelay: `${i * 0.06}s`,
              opacity: 0.2 + (i / bars.length) * 0.8,
            }}
          />
        ))}
      </div>

      {/* Metric cards */}
      <div className="grid grid-cols-3 gap-3 mt-auto">
        {[
          { label: "Filler words", value: "2", sub: "↓ from 8" },
          { label: "Pace", value: "148", sub: "wpm · ideal" },
          { label: "Confidence", value: "87", sub: "↑ +5 pts" },
        ].map((m) => (
          <div key={m.label} className="flex flex-col gap-1.5 bg-[#F8FAFC] border border-gray-200 rounded-[12px] px-4 py-3">
            <StatNum>{m.value}</StatNum>
            <MicroLabel>{m.label}</MicroLabel>
            <Delta>{m.sub}</Delta>
          </div>
        ))}
      </div>
    </div>
  );
}

function StarPanel() {
  const dims = [
    { l: "Situation", s: 90 },
    { l: "Task",      s: 68 },
    { l: "Action",    s: 82 },
    { l: "Result",    s: 55 },
  ];
  return (
    <div className="h-full flex flex-col gap-5 p-8">
      <div className="flex items-center justify-between">
        <Overline>Answer breakdown</Overline>
        <span className="font-['Plus_Jakarta_Sans'] text-[12px] font-semibold text-[#64748B]">
          Overall: <span className="text-[#0F172A]">74</span> / 100
        </span>
      </div>

      <div className="flex flex-col gap-[18px] flex-1 justify-center">
        {dims.map((d) => (
          <div key={d.l} className="flex items-center gap-4">
            <span className="w-[72px] shrink-0 font-['Plus_Jakarta_Sans'] text-[13px] font-medium text-[#334155]">
              {d.l}
            </span>
            <div className="flex-1 h-2 bg-[#F1F5F9] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#1D4ED8] to-[#60A5FA]"
                style={{ width: `${d.s}%` }}
              />
            </div>
            <span className="w-8 shrink-0 text-right font-['Sora'] text-[15px] font-bold text-[#0F172A]">
              {d.s}
            </span>
          </div>
        ))}
      </div>

      <div className="flex gap-3 items-start p-4 bg-[#FFFBEB] border border-[#FDE68A] rounded-[12px] mt-auto">
        <svg className="shrink-0 mt-0.5" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
        <p className="font-['Plus_Jakarta_Sans'] text-[13px] text-[#92400E] leading-[1.65]">
          <strong className="font-semibold">Result needs work.</strong>{" "}
          Your answer didn't quantify the outcome. Add a specific metric — e.g. "reduced time-to-launch by 3 weeks."
        </p>
      </div>
    </div>
  );
}

function AdaptivePanel() {
  const messages = [
    { role: "ai",   text: "Tell me about a time you handled a difficult stakeholder." },
    { role: "user", text: "We had a VP who kept changing requirements — I set up weekly syncs and reduced scope changes by 60%." },
    { role: "ai",   text: "You mentioned 60% — how did you measure that? What was the baseline before?" },
  ];
  return (
    <div className="h-full flex flex-col gap-4 p-8">
      <div className="flex items-center justify-between">
        <Overline>Live session</Overline>
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] animate-soft-pulse" />
          <MicroLabel>Adapting to your answer</MicroLabel>
        </div>
      </div>

      <div className="flex flex-col gap-2.5 flex-1 justify-center">
        {messages.map((m, i) => (
          <div key={i} className={`flex items-end gap-2 ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            {m.role === "ai" && (
              <div className="w-6 h-6 rounded-full bg-[#1D4ED8] grid place-items-center shrink-0 mb-0.5">
                <svg width="10" height="10" viewBox="0 0 128 128" fill="none">
                  <rect x="20" y="30" width="88" height="18" rx="9" fill="white"/>
                  <rect x="52" y="30" width="18" height="72" rx="9" fill="white"/>
                </svg>
              </div>
            )}
            <div className={`max-w-[78%] rounded-[14px] px-4 py-2.5 font-['Plus_Jakarta_Sans'] text-[13px] leading-[1.6] ${
              m.role === "ai"
                ? "bg-[#F8FAFC] border border-gray-200 text-[#334155] rounded-bl-[4px]"
                : "bg-[#1D4ED8] text-white rounded-br-[4px]"
            }`}>
              {m.text}
            </div>
          </div>
        ))}

        {/* Typing indicator */}
        <div className="flex items-end gap-2">
          <div className="w-6 h-6 rounded-full bg-[#1D4ED8] grid place-items-center shrink-0 mb-0.5">
            <svg width="10" height="10" viewBox="0 0 128 128" fill="none">
              <rect x="20" y="30" width="88" height="18" rx="9" fill="white"/>
              <rect x="52" y="30" width="18" height="72" rx="9" fill="white"/>
            </svg>
          </div>
          <div className="bg-[#F8FAFC] border border-gray-200 rounded-[14px] rounded-bl-[4px] px-4 py-3 flex items-center gap-1.5">
            {[0, 0.2, 0.4].map((d) => (
              <span key={d} className="w-1.5 h-1.5 rounded-full bg-[#CBD5E1] animate-soft-pulse" style={{ animationDelay: `${d}s` }} />
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 mt-auto pt-3 border-t border-gray-100">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="10"/><path d="M12 8v4l3 3"/>
        </svg>
        <MicroLabel>Follow-up generated from your specific answer — not a script</MicroLabel>
      </div>
    </div>
  );
}

function ResumePanel() {
  const gaps = [
    { skill: "System design",               covered: false },
    { skill: "Cross-functional leadership", covered: false },
    { skill: "Roadmapping",                 covered: true  },
    { skill: "Stakeholder management",      covered: true  },
    { skill: "Python / SQL",                covered: false },
  ];
  return (
    <div className="h-full flex flex-col gap-4 p-8">
      <div className="flex items-center justify-between">
        <Overline>JD vs your resume</Overline>
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
            <MicroLabel>Covered</MicroLabel>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#DC2626]" />
            <MicroLabel>Gap</MicroLabel>
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2 flex-1 justify-center">
        {gaps.map((g) => (
          <div key={g.skill} className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-[10px] border ${
            g.covered ? "bg-[#F0FDF4] border-[#BBF7D0]" : "bg-[#FEF2F2] border-[#FECACA]"
          }`}>
            <div className="flex items-center gap-2.5">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${g.covered ? "bg-[#16A34A]" : "bg-[#DC2626]"}`} />
              <span className="font-['Plus_Jakarta_Sans'] text-[13.5px] font-medium text-[#0F172A]">{g.skill}</span>
            </div>
            <span className={`font-['Plus_Jakarta_Sans'] text-[11px] font-bold shrink-0 ${g.covered ? "text-[#16A34A]" : "text-[#DC2626]"}`}>
              {g.covered ? "Covered" : "Gap — prepare this"}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between mt-auto pt-3 border-t border-gray-100">
        <span className="font-['Plus_Jakarta_Sans'] text-[12px] font-medium text-[#64748B]">3 gaps found</span>
        <span className="font-['Plus_Jakarta_Sans'] text-[12px] font-semibold text-[#1D4ED8]">Tnia will probe these →</span>
      </div>
    </div>
  );
}

function ProgressPanel() {
  const sessions = [
    { n: 1, s: 62 }, { n: 2, s: 58 }, { n: 3, s: 67 },
    { n: 4, s: 71 }, { n: 5, s: 69 }, { n: 6, s: 76 },
    { n: 7, s: 74 }, { n: 8, s: 81 }, { n: 9, s: 79 }, { n: 10, s: 88 },
  ];
  const competencies = [
    { label: "Clarity",        score: 84, delta: "+12" },
    { label: "Confidence",     score: 88, delta: "+18" },
    { label: "STAR structure", score: 76, delta:  "+9" },
  ];
  return (
    <div className="h-full flex flex-col gap-4 p-8">
      <div className="flex items-end justify-between">
        <Overline>Score over 10 sessions</Overline>
        <div className="text-right flex items-baseline gap-2">
          <StatNum>88</StatNum>
          <Delta>↑ +18%</Delta>
        </div>
      </div>

      {/* Bar chart */}
      <div className="flex items-end gap-1.5 h-[72px]">
        {sessions.map((s) => (
          <div key={s.n} className="flex-1 flex flex-col items-center gap-1">
            <div
              className="w-full rounded-[3px]"
              style={{
                height: `${(s.s / 100) * 64}px`,
                background: s.n === 10
                  ? "linear-gradient(180deg,#1D4ED8,#3B82F6)"
                  : `rgba(29,78,216,${0.1 + (s.n / 10) * 0.35})`,
              }}
            />
            <span className="font-['Plus_Jakarta_Sans'] text-[9px] font-medium text-[#CBD5E1]">{s.n}</span>
          </div>
        ))}
      </div>

      {/* Competency cards */}
      <div className="grid grid-cols-3 gap-2 mt-auto">
        {competencies.map((c) => (
          <div key={c.label} className="flex flex-col gap-1.5 bg-[#F8FAFC] border border-gray-200 rounded-[10px] px-3 py-3">
            <StatNum accent>{c.score}</StatNum>
            <MicroLabel>{c.label}</MicroLabel>
            <Delta>{c.delta}</Delta>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Feature data ─────────────────────────────────────────────────────────────

const features = [
  {
    id: "voice",    num: "01", label: "Voice practice",
    headline: "Hear how you actually sound under pressure.",
    body: "Most candidates have no idea how they come across. Tnia transcribes every word in real time and flags pace, filler words, and confidence — feedback no human coach catches.",
    panel: <VoicePanel />,
  },
  {
    id: "star",     num: "02", label: "STAR scoring",
    headline: "Every answer graded on the framework interviewers actually use.",
    body: "Situation, Task, Action, Result — broken down per answer with a specific coaching note on the weakest element. Know exactly what to fix before the real interview.",
    panel: <StarPanel />,
  },
  {
    id: "adaptive", num: "03", label: "Adaptive follow-ups",
    headline: "Questions that react to what you just said.",
    body: "Mention a metric and Tnia asks about it. Give a vague answer and it pushes for specifics. Follow-ups come from your actual response — never a preset script.",
    panel: <AdaptivePanel />,
  },
  {
    id: "resume",   num: "04", label: "Resume insights",
    headline: "Find the gaps before the interviewer does.",
    body: "Upload your resume alongside the JD. Tnia cross-references the two and surfaces mismatches — skills the role requires that your resume undersells or skips entirely.",
    panel: <ResumePanel />,
  },
  {
    id: "progress", num: "05", label: "Progress tracking",
    headline: "Watch your scores climb. Know exactly what's moving.",
    body: "Every session is logged. Track your overall score over time and drill into individual competencies — clarity, confidence, STAR. Know which ones to focus on next.",
    panel: <ProgressPanel />,
  },
];

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function Features() {
  const [active, setActive] = useState(0);
  const f = features[active];

  return (
    <section id="features" className="bg-white py-24 px-7 border-t border-gray-100">
      <div className="max-w-[1100px] mx-auto">

        {/* Section header */}
        <div className="mb-14 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] uppercase text-[#1D4ED8] mb-4 before:content-[''] before:w-5 before:h-0.5 before:bg-[#1D4ED8] before:rounded-sm">
              Features
            </div>
            <h2 className="font-['Sora'] text-[clamp(30px,3.5vw,44px)] font-semibold tracking-[-0.03em] text-[#0F172A] leading-[1.08]">
              Built to make you<br />
              <em className="not-italic text-[#1D4ED8]">the strongest candidate</em>
            </h2>
          </div>
          <p className="font-['Plus_Jakarta_Sans'] text-[15px] font-normal text-[#64748B] leading-[1.75] max-w-[260px] sm:text-right shrink-0">
            Built around how real hiring panels evaluate candidates.
          </p>
        </div>

        {/* Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-[288px_1fr] gap-4 items-start">

          {/* Left rail */}
          <div className="flex flex-col">
            {features.map((feat, i) => (
              <button
                key={feat.id}
                onClick={() => setActive(i)}
                className={`group relative text-left px-5 py-4 rounded-[14px] transition-all duration-200 border cursor-pointer ${
                  active === i
                    ? "bg-[#EFF6FF] border-[#BFDBFE]"
                    : "bg-transparent border-transparent hover:bg-[#F8FAFC]"
                }`}
              >
                {/* Active indicator bar */}
                {active === i && (
                  <span className="absolute left-0 top-[14px] bottom-[14px] w-[3px] rounded-full bg-[#1D4ED8]" />
                )}

                <div className="flex items-start gap-3">
                  {/* Number */}
                  <span className={`font-['Sora'] text-[12px] font-semibold pt-[2px] shrink-0 tabular-nums transition-colors duration-150 ${
                    active === i ? "text-[#1D4ED8]" : "text-[#CBD5E1]"
                  }`}>
                    {feat.num}
                  </span>

                  <div className="min-w-0">
                    {/* Label */}
                    <div className={`font-['Sora'] text-[15px] tracking-[-0.01em] leading-[1.3] transition-all duration-150 ${
                      active === i
                        ? "font-semibold text-[#1D4ED8]"
                        : "font-medium text-[#475569] group-hover:text-[#0F172A]"
                    }`}>
                      {feat.label}
                    </div>

                    {/* Expanded description */}
                    {active === i && (
                      <p className="mt-2 font-['Plus_Jakarta_Sans'] text-[13.5px] font-normal text-[#475569] leading-[1.75]">
                        {feat.body}
                      </p>
                    )}
                  </div>
                </div>
              </button>
            ))}

            {/* CTA */}
            <div className="mt-5 px-5">
              <a
                href="#"
                className="inline-flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-[14px] font-semibold text-[#1D4ED8] no-underline hover:gap-3 transition-all duration-150"
              >
                See all features
                <svg width="13" height="13" viewBox="0 0 12 12" fill="none">
                  <path d="M2.5 6h7M6.5 3l3 3-3 3" stroke="#1D4ED8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </a>
            </div>
          </div>

          {/* Right panel */}
          <div className="rounded-[20px] bg-white border border-gray-200 shadow-[0_2px_16px_rgba(0,0,0,.04),0_8px_32px_rgba(0,0,0,.04)] overflow-hidden">

            {/* Panel header */}
            <div className="flex items-start justify-between px-8 pt-7 pb-5 border-b border-gray-100">
              <div className="max-w-[400px]">
                <div className="font-['Plus_Jakarta_Sans'] text-[11px] font-semibold tracking-[0.1em] uppercase text-[#94A3B8] mb-2">
                  {f.num} — {f.label}
                </div>
                <h3 className="font-['Sora'] text-[22px] font-semibold tracking-[-0.025em] text-[#0F172A] leading-[1.25]">
                  {f.headline}
                </h3>
              </div>
              <div className="flex gap-1.5 mt-1 shrink-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[#F1F5F9]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#F1F5F9]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#1D4ED8]" />
              </div>
            </div>

            {/* Panel body */}
            <div className="h-[340px] overflow-hidden">
              {f.panel}
            </div>
          </div>

        </div>
      </div>
    </section>
  );
}
