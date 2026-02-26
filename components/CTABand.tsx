"use client";
import { useModal } from "@/components/ModalContext";

export default function CTABand() {
  const { open } = useModal();
  return (
    <section className="relative bg-[#1D4ED8] py-24 px-7 overflow-hidden before:content-[''] before:absolute before:top-[-50%] before:left-1/2 before:-translate-x-1/2 before:w-[600px] before:h-[600px] before:rounded-full before:bg-[radial-gradient(circle,rgba(96,165,250,.3),transparent_65%)]">
      <div className="relative z-10 max-w-[560px] mx-auto text-center">
        <h2 className="font-['Sora'] text-[clamp(28px,3.2vw,40px)] font-semibold tracking-[-0.02em] text-white leading-[1.15] mb-[14px]">
          Ready to interview<br />with <em className="not-italic text-white/55">confidence?</em>
        </h2>
        <p className="text-[16px] text-white/50 leading-[1.7] max-w-full mx-auto mb-8 text-center">
          Join 5,000+ candidates who leveled up with Tnia.
        </p>
        <div className="flex justify-center gap-2.5 flex-wrap">
          <button
            onClick={open}
            className="inline-flex items-center gap-[7px] font-['Plus_Jakarta_Sans'] font-semibold bg-white text-[#1D4ED8] px-7 py-[14px] rounded-[12px] text-[15px] leading-none transition-all duration-200 hover:bg-[#EFF6FF] hover:-translate-y-px border-none cursor-pointer"
          >
            Start free — no card needed
          </button>
          <button
            onClick={open}
            className="inline-flex items-center gap-[7px] font-['Plus_Jakarta_Sans'] font-semibold bg-white/10 text-white/85 border border-white/18 px-[26px] py-[13px] rounded-[12px] text-[15px] leading-none transition-all duration-200 hover:bg-white/18 hover:-translate-y-px cursor-pointer"
          >
            View Demo
          </button>
        </div>
      </div>
    </section>
  );
}
