"use client";

import { useEffect, useRef } from "react";
import { useModal } from "./ModalContext";

const benefits = [
  {
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/>
      </svg>
    ),
    text: "AI-tailored questions from any job description",
  },
  {
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
      </svg>
    ),
    text: "Scored feedback on clarity, STAR structure & impact",
  },
  {
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>
      </svg>
    ),
    text: "Track improvement session over session",
  },
];

export default function TallyModal() {
  const { isOpen, close } = useModal();
  const overlayRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => { document.body.style.overflow = ""; };
  }, [isOpen]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [close]);

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (typeof e.data === "string") {
        try {
          const msg = JSON.parse(e.data);
          if (msg.event === "Tally.FormLoaded" || msg.event === "Tally.FormHeightChanged") {
            if (iframeRef.current && msg.payload?.embedId) {
              iframeRef.current.style.height = `${msg.payload.height}px`;
            }
          }
        } catch { /* not JSON */ }
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  if (!isOpen) return null;

  return (
    <div
      ref={overlayRef}
      onClick={(e) => { if (e.target === overlayRef.current) close(); }}
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 sm:p-6"
      style={{ background: "rgba(10,18,40,0.72)", backdropFilter: "blur(10px)" }}
    >
      <div
        className="relative w-full max-w-[820px] rounded-[28px] overflow-hidden flex animate-appear shadow-[0_40px_100px_rgba(0,0,0,.4),0_0_0_1px_rgba(255,255,255,.06)]"
        style={{ maxHeight: "calc(100dvh - 48px)" }}
      >

        {/* ── Left panel ── */}
        <div className="relative hidden md:flex flex-col justify-between w-[320px] flex-shrink-0 bg-gradient-to-b from-[#1a3580] to-[#1D4ED8] px-8 py-9 overflow-hidden">

          {/* Background texture dots */}
          <div
            className="absolute inset-0 opacity-[0.07] pointer-events-none"
            style={{
              backgroundImage: "radial-gradient(circle, white 1px, transparent 1px)",
              backgroundSize: "22px 22px",
            }}
          />
          {/* Glow orb top-right */}
          <div className="absolute -top-16 -right-16 w-56 h-56 rounded-full bg-[radial-gradient(circle,rgba(147,197,253,.35),transparent_65%)] pointer-events-none" />
          {/* Glow orb bottom-left */}
          <div className="absolute -bottom-12 -left-10 w-48 h-48 rounded-full bg-[radial-gradient(circle,rgba(30,58,138,.8),transparent_65%)] pointer-events-none" />

          {/* Top: brand */}
          <div>
            <div className="flex items-center gap-[10px] mb-10">
              <div className="w-8 h-8 rounded-[9px] bg-white/15 border border-white/20 grid place-items-center">
                <svg width="16" height="16" viewBox="0 0 128 128" fill="none">
                  <rect x="20" y="30" width="88" height="18" rx="9" fill="white" />
                  <rect x="52" y="30" width="18" height="72" rx="9" fill="white" />
                </svg>
              </div>
              <span className="font-['Sora'] font-semibold text-[15px] text-white tracking-[-0.01em]">Tnia</span>
            </div>

            <h2 className="font-['Sora'] text-[26px] font-semibold tracking-[-0.03em] text-white leading-[1.2] mb-3">
              Interview with<br /><em className="not-italic text-white/60">confidence.</em>
            </h2>
            <p className="text-[13.5px] text-white/50 leading-[1.65] mb-8">
              Join the waitlist and be first to access AI coaching tailored to your exact role.
            </p>

            {/* Benefits */}
            <div className="flex flex-col gap-4">
              {benefits.map((b, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="w-[30px] h-[30px] rounded-[8px] bg-white/10 border border-white/12 grid place-items-center flex-shrink-0 text-white/70 mt-[1px]">
                    {b.icon}
                  </div>
                  <span className="text-[13px] text-white/60 leading-[1.55]">{b.text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Bottom: social proof */}
          <div className="mt-10 pt-6 border-t border-white/10">
            <div className="flex items-center gap-2 mb-1">
              {[...Array(5)].map((_, i) => (
                <svg key={i} width="11" height="11" viewBox="0 0 12 12" fill="rgba(250,204,21,0.9)">
                  <path d="M6 1l1.39 2.82L10.5 4.27l-2.25 2.19.53 3.09L6 8.02 3.22 9.55l.53-3.09L1.5 4.27l3.11-.45L6 1z"/>
                </svg>
              ))}
              <span className="text-[11.5px] text-white/35 ml-1">4.9 / 5</span>
            </div>
            <p className="text-[12px] text-white/35 leading-[1.5]">
              "Tnia helped me land my PM role at Stripe in 3 weeks."
            </p>
            <div className="text-[11px] text-white/25 mt-1">— Arjun K., Product Manager</div>
          </div>
        </div>

        {/* ── Right panel: form ── */}
        <div className="flex-1 flex flex-col bg-white min-w-0">

          {/* Form header bar */}
          <div className="flex items-center justify-between px-7 py-5 border-b border-gray-100">
            {/* Mobile-only brand (hidden on md+) */}
            <div className="flex items-center gap-2 md:hidden">
              <div className="w-6 h-6 rounded-[7px] bg-[#1D4ED8] grid place-items-center">
                <svg width="13" height="13" viewBox="0 0 128 128" fill="none">
                  <rect x="20" y="30" width="88" height="18" rx="9" fill="white" />
                  <rect x="52" y="30" width="18" height="72" rx="9" fill="white" />
                </svg>
              </div>
              <span className="font-['Sora'] font-semibold text-[14px] text-[#0F172A]">Tnia</span>
            </div>

            <div className="hidden md:block">
              <div className="text-[15px] font-semibold text-[#0F172A] font-['Sora'] tracking-[-0.01em]">Get early access</div>
              <div className="text-[12.5px] text-[#94A3B8] mt-[2px]">Free to start · No credit card</div>
            </div>

            <button
              onClick={close}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] grid place-items-center transition-colors duration-150 cursor-pointer border-none ml-auto"
            >
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                <path d="M1 1l10 10M11 1L1 11" stroke="#64748B" strokeWidth="1.8" strokeLinecap="round"/>
              </svg>
            </button>
          </div>

          {/* Iframe */}
          <div className="flex-1 overflow-y-auto">
            <iframe
              ref={iframeRef}
              src="https://tally.so/embed/GxrpDp?hideTitle=1&transparentBackground=1&dynamicHeight=1"
              loading="eager"
              width="100%"
              frameBorder={0}
              marginHeight={0}
              marginWidth={0}
              title="Get early access"
              className="block w-full transition-[height] duration-200"
              style={{ height: 600 }}
            />
          </div>
        </div>

      </div>
    </div>
  );
}
