"use client";
import { useModal } from "@/components/ModalContext";

export default function Hero() {
  const { open } = useModal();
  return (
    <section className="relative overflow-hidden bg-white px-7 pt-20 pb-24 before:content-[''] before:absolute before:top-[-40%] before:right-[-10%] before:w-[700px] before:h-[700px] before:rounded-full before:bg-[radial-gradient(circle,rgba(29,78,216,.04)_0%,transparent_70%)] before:z-0 after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-px after:bg-gray-200">
      <div className="relative z-10 max-w-[1100px] mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
        {/* Copy */}
        <div className="max-w-[480px]">
          <div className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] uppercase text-[#1D4ED8] mb-5 before:content-[''] before:w-5 before:h-0.5 before:bg-[#1D4ED8] before:rounded-sm">
            AI interview coaching
          </div>
          <h1 className="font-['Sora'] text-[clamp(44px,5.5vw,68px)] font-semibold tracking-[-0.02em] text-[#0F172A] leading-[1.15] mb-5">
            Interview<br />with <em className="not-italic text-[#1D4ED8]">confidence.</em>
          </h1>
          <p className="text-[16px] text-[#475569] leading-[1.7] max-w-[400px] mb-8">
            Paste any job description. Practice with a realistic AI interviewer. Get scored feedback that sharpens every answer.
          </p>
          <div className="flex gap-2.5 mb-10 flex-wrap">
            <button
              onClick={open}
              className="inline-flex items-center gap-[7px] font-['Plus_Jakarta_Sans'] font-semibold bg-[#1D4ED8] text-white px-7 py-[14px] rounded-[12px] text-[15px] leading-none transition-all duration-200 shadow-[0_1px_3px_rgba(29,78,216,.15),0_4px_12px_rgba(29,78,216,.1)] hover:bg-[#1E40AF] hover:-translate-y-px hover:shadow-[0_4px_20px_rgba(29,78,216,.2)] border-none cursor-pointer"
            >
              Start free — no card needed
            </button>
            <button
              onClick={open}
              className="inline-flex items-center gap-[7px] font-['Plus_Jakarta_Sans'] font-semibold bg-transparent text-[#0F172A] px-[22px] py-[13px] rounded-[12px] text-[15px] leading-none border-[1.5px] border-gray-200 transition-all duration-200 hover:border-[#1D4ED8] hover:text-[#1D4ED8] hover:-translate-y-px cursor-pointer"
            >
              View Demo
            </button>
          </div>

          {/* Trust           <div className="flex items-center gap-[14px]">
            <div className="flex">
              {[
                { initials: "AK", bg: "bg-[#DBEAFE]", color: "text-[#1D4ED8]" },
                { initials: "MS", bg: "bg-[#D1FAE5]", color: "text-[#065F46]" },
                { initials: "PR", bg: "bg-[#FEF3C7]", color: "text-[#92400E]" },
                { initials: "JD", bg: "bg-[#EDE9FE]", color: "text-[#6D28D9]" },
              ].map((av, i) => (
                <span
                  key={av.initials}
                  className={`w-[30px] h-[30px] rounded-full border-[2.5px] border-white text-[10px] font-bold grid place-items-center ${av.bg} ${av.color} ${i !== 0 ? "-ml-2" : ""}`}
                >
                  {av.initials}
                </span>
              ))}
            </div>
            <div className="text-[13px] text-[#64748B]">
              <strong className="text-[#1E293B] font-semibold">5,000+</strong> candidates coached
            </div>
            <span className="w-px h-[14px] bg-gray-200" />
            <div className="text-[13px] text-[#64748B]">
              <strong className="text-[#1E293B] font-semibold">4.9</strong> / 5
            </div>
          </div>
*/}

        </div>

        {/* Visual */}
        <div className="relative flex justify-center min-h-[480px]">
          {/* Floating chip 1 */}
          <div className="hidden lg:flex absolute top-4 -left-5 z-[3] bg-white border border-gray-200 rounded-[12px] shadow-[0_4px_20px_rgba(0,0,0,.07)] px-[15px] py-[11px] items-center gap-2.5 text-[13px] animate-appear" style={{ animationDelay: "0.8s", animationFillMode: "both" }}>
            <div className="w-8 h-8 rounded-[8px] bg-[#DBEAFE] text-[#1D4ED8] grid place-items-center flex-shrink-0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
            </div>
            <div>
              <div className="font-semibold text-[#0F172A]">JD parsed</div>
              <div className="text-[11.5px] text-[#64748B]">Senior PM · Stripe</div>
            </div>
          </div>

          {/* Floating chip 2 */}
          <div className="hidden lg:flex absolute bottom-14 -left-7 z-[3] bg-white border border-gray-200 rounded-[12px] shadow-[0_4px_20px_rgba(0,0,0,.07)] px-[15px] py-[11px] items-center gap-2.5 text-[13px] animate-appear" style={{ animationDelay: "1s", animationFillMode: "both" }}>
            <div className="w-8 h-8 rounded-[8px] bg-[#DCFCE7] text-[#16A34A] grid place-items-center flex-shrink-0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
                <polyline points="17 6 23 6 23 12" />
              </svg>
            </div>
            <div>
              <div className="font-semibold text-[#0F172A]">Score: 88 / 100</div>
              <div className="text-[11.5px] text-[#64748B]">+12 from last session</div>
            </div>
          </div>

          {/* Mock card */}
          <div className="bg-white rounded-[24px] border border-gray-200 w-full max-w-[380px] overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,.04),0_8px_24px_rgba(0,0,0,.06),0_24px_48px_rgba(15,23,42,.06)] animate-float relative z-[2]">
            {/* Card header */}
            <div className="relative bg-gradient-to-br from-[#1E3A8A] to-[#1D4ED8] px-5 pt-[22px] pb-[18px] overflow-hidden">
              <div className="absolute top-0 right-0 bottom-0 w-2/5 bg-[radial-gradient(circle_at_80%_30%,rgba(255,255,255,.07),transparent_60%)]" />
              <div className="relative z-10 flex items-center gap-[13px]">
                <div className="relative w-[52px] h-[52px] flex-shrink-0 rounded-full bg-white/10 grid place-items-center after:content-[''] after:absolute after:inset-[-3px] after:rounded-full after:border after:border-white/12">
                  <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                    <circle cx="16" cy="16" r="16" fill="rgba(255,255,255,.08)" />
                    <circle cx="16" cy="13" r="7" fill="rgba(255,255,255,.2)" />
                    <ellipse cx="16" cy="27" rx="10" ry="5" fill="rgba(255,255,255,.15)" />
                  </svg>
                </div>
                <div>
                  <div className="font-semibold text-[14.5px] text-white tracking-[-0.01em]">Tnia</div>
                  <div className="text-[11.5px] text-white/50 mb-1.5">AI Interview Coach</div>
                  <div className="inline-flex items-center gap-[5px] bg-white/10 border border-white/10 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold text-white/75">
                    <span className="w-[5px] h-[5px] rounded-full bg-[#4ADE80] animate-soft-pulse" />
                    In session
                  </div>
                </div>
                {/* Wave */}
                <div className="ml-auto flex items-center gap-[2.5px] h-[22px]">
                  {[6, 14, 20, 12, 16].map((h, i) => (
                    <span
                      key={i}
                      className="block w-[2.5px] rounded-[1.5px] bg-white/35 animate-wave-bar"
                      style={{ height: `${h}px`, animationDelay: `${i * 0.1}s` }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Card body */}
            <div className="px-[18px] pt-[18px] pb-[14px]">
              <div className="text-[10px] font-bold tracking-[0.1em] uppercase text-[#1D4ED8] mb-1.5">
                Question 3 of 8
              </div>
              <div className="font-['Sora'] text-[13.5px] leading-[1.5] text-[#0F172A] mb-2.5 font-medium">
                Describe a time you used data to drive a product decision. What was the outcome?
              </div>
              <div className="bg-[#F8FAFC] border border-gray-200 rounded-[8px] px-3 py-2.5 text-[12px] text-[#475569] leading-[1.6] mb-3">
                At my previous company, we noticed a significant drop in day-30 retention. I pulled funnel data and identified our onboarding as the primary cause — we were losing 40% of users...
                <span className="inline-block w-[1.5px] h-[10px] bg-[#1D4ED8] align-bottom animate-cursor-blink" />
              </div>

              {/* Scores grid */}
              <div className="grid grid-cols-2 gap-[5px]">
                {[
                  { label: "Clarity", val: 88, width: "88%" },
                  { label: "STAR", val: 74, width: "74%" },
                  { label: "Impact", val: 91, width: "91%" },
                  { label: "Confidence", val: 82, width: "82%" },
                ].map((sc) => (
                  <div key={sc.label} className="bg-[#EFF6FF] rounded-[7px] px-2.5 py-2">
                    <div className="text-[9px] font-bold tracking-[0.06em] uppercase text-[#1D4ED8] mb-1">
                      {sc.label}
                    </div>
                    <div className="h-[3px] rounded-[3px] bg-[rgba(29,78,216,.1)] mb-[3px] overflow-hidden">
                      <div
                        className="h-full rounded-[3px] bg-gradient-to-r from-[#1D4ED8] to-[#3B82F6]"
                        style={{ width: sc.width }}
                      />
                    </div>
                    <div className="text-[14px] font-bold text-[#0F172A]">{sc.val}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Card footer */}
            <div className="border-t border-gray-200 px-[18px] py-3 flex gap-1.5">
              <button className="flex-1 py-[9px] rounded-[8px] text-[13px] font-semibold bg-[#F8FAFC] text-[#475569] transition-colors duration-150 hover:bg-gray-200 hover:text-[#0F172A] border-none cursor-pointer font-['Plus_Jakarta_Sans']">
                End session
              </button>
              <button className="flex-1 py-[9px] rounded-[8px] text-[13px] font-semibold bg-[#1D4ED8] text-white shadow-[0_2px_8px_rgba(29,78,216,.18)] transition-colors duration-150 hover:bg-[#1E40AF] border-none cursor-pointer font-['Plus_Jakarta_Sans']">
                Next question
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
