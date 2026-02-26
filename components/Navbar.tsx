"use client";
import { useModal } from "@/components/ModalContext";

export default function Navbar() {
  const { open } = useModal();
  return (
    <nav className="sticky top-0 z-50 bg-white/92 backdrop-blur-[16px] saturate-150 border-b border-gray-200">
      <div className="max-w-[1100px] mx-auto px-7 h-[60px] flex items-center justify-between">
        {/* Brand */}
        <a href="#" className="flex items-center gap-[9px] no-underline text-[#0F172A] font-['Sora'] font-semibold text-[18px] tracking-[-0.02em]">
          <div className="w-7 h-7 rounded-[8px] bg-[#1D4ED8] grid place-items-center">
            <svg width="16" height="16" viewBox="0 0 128 128" fill="none">
              <rect x="20" y="30" width="88" height="18" rx="9" fill="white" />
              <rect x="52" y="30" width="18" height="72" rx="9" fill="white" />
            </svg>
          </div>
          Tnia
        </a>

        {/* Nav links */}
        <ul className="hidden md:flex gap-8 list-none">
          {[
            { label: "How it works", href: "#how" },
            { label: "Features", href: "#features" },
            { label: "Pricing", href: "#pricing" },
            { label: "For Teams", href: "#teams" },
          ].map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="text-[#475569] no-underline text-[14px] font-medium transition-colors duration-150 hover:text-[#0F172A]"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        {/* Nav end */}
        <div className="flex items-center gap-2">
          <button
            onClick={open}
            className="text-[#475569] text-[14px] font-medium px-[14px] py-[7px] rounded-[8px] transition-all duration-150 hover:text-[#0F172A] hover:bg-[#F8FAFC] border-none cursor-pointer bg-transparent"
          >
            Sign in
          </button>
          <button
            onClick={open}
            className="inline-flex items-center gap-[7px] font-['Plus_Jakarta_Sans'] font-semibold bg-[#1D4ED8] text-white px-4 py-2 rounded-[10px] text-[13px] leading-none transition-all duration-200 shadow-[0_1px_3px_rgba(29,78,216,.15),0_4px_12px_rgba(29,78,216,.1)] hover:bg-[#1E40AF] hover:-translate-y-px hover:shadow-[0_4px_20px_rgba(29,78,216,.2)] border-none cursor-pointer"
          >
            Start free
          </button>
        </div>
      </div>
    </nav>
  );
}
