"use client";
import { useModal } from "@/components/ModalContext";

const CheckIcon = ({ color = "#1D4ED8" }: { color?: string }) => (
  <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
    <path d="M2 6l3 3 5-5" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const CrossIcon = () => (
  <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
    <path d="M3 3l6 6M9 3l-6 6" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const plans = [
  {
    tier: "Free",
    price: "$0",
    per: "/ mo",
    blurb: "Try Tnia before your next interview.",
    pop: false,
    badge: null,
    cta: "Get started free",
    items: [
      { text: "3 sessions / month", included: true },
      { text: "JD question generation", included: true },
      { text: "Written feedback", included: true },
      { text: "Voice analysis", included: false },
      { text: "Progress tracking", included: false },
    ],
  },
  {
    tier: "Pro",
    price: "$19",
    per: "/ mo",
    blurb: "Unlimited coaching for serious candidates.",
    pop: true,
    badge: "Most popular",
    cta: "Start 7-day trial",
    items: [
      { text: "Unlimited sessions", included: true },
      { text: "JD + resume analysis", included: true },
      { text: "Voice + transcripts", included: true },
      { text: "STAR scoring", included: true },
      { text: "Progress dashboard", included: true },
    ],
  },
  {
    tier: "Teams",
    price: "Custom",
    per: null,
    blurb: "For bootcamps, universities, and hiring at scale.",
    pop: false,
    badge: null,
    cta: "Contact sales",
    items: [
      { text: "Everything in Pro", included: true },
      { text: "Custom rubrics", included: true },
      { text: "Cohort analytics", included: true },
      { text: "SSO + admin controls", included: true },
      { text: "Dedicated support", included: true },
    ],
  },
];

export default function Pricing() {
  const { open } = useModal();
  return (
    <section id="pricing" className="bg-[#F8FAFC] py-24 px-7">
      <div className="max-w-[1100px] mx-auto">
        <div className="text-center mb-[52px]">
          <div className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] uppercase text-[#1D4ED8] mb-[14px] before:content-[''] before:w-5 before:h-0.5 before:bg-[#1D4ED8] before:rounded-sm justify-center">
            Pricing
          </div>
          <h2 className="font-['Sora'] text-[clamp(28px,3.2vw,40px)] font-semibold tracking-[-0.02em] text-[#0F172A] leading-[1.15] mb-3">
            Start free. <em className="not-italic text-[#1D4ED8]">Upgrade when ready.</em>
          </h2>
          <p className="text-[16px] text-[#475569] leading-[1.7] max-w-[460px] mx-auto">
            No credit card required. Cancel anytime.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-[880px] mx-auto">
          {plans.map((plan) => (
            <div
              key={plan.tier}
              className={`relative rounded-[16px] border px-6 py-8 transition-all duration-200 hover:-translate-y-[3px] ${
                plan.pop
                  ? "bg-[#1D4ED8] border-[#1D4ED8] shadow-[0_8px_32px_rgba(29,78,216,.2)] hover:shadow-[0_16px_48px_rgba(29,78,216,.28)]"
                  : "bg-white border-gray-200 hover:shadow-[0_8px_28px_rgba(0,0,0,.06)]"
              }`}
            >
              {plan.badge && (
                <div className="absolute -top-[10px] left-1/2 -translate-x-1/2 bg-[#0F172A] text-white text-[11px] font-semibold tracking-[0.04em] px-[14px] py-[3px] rounded-full">
                  {plan.badge}
                </div>
              )}

              <div className={`text-[11px] font-bold tracking-[0.08em] uppercase mb-[14px] ${plan.pop ? "text-white/50" : "text-[#64748B]"}`}>
                {plan.tier}
              </div>

              <div className="flex items-baseline gap-1 mb-2">
                <span className={`font-['Sora'] leading-none font-semibold ${plan.price === "Custom" ? "text-[28px]" : "text-[44px]"} ${plan.pop ? "text-white" : "text-[#0F172A]"}`}>
                  {plan.price}
                </span>
                {plan.per && (
                  <span className={`text-[14px] ${plan.pop ? "text-white/40" : "text-[#64748B]"}`}>{plan.per}</span>
                )}
              </div>

              <div className={`text-[13px] mb-[22px] leading-[1.5] ${plan.pop ? "text-white/45" : "text-[#475569]"}`}>
                {plan.blurb}
              </div>

              <hr className={`border-none border-t h-px mb-5 ${plan.pop ? "bg-white/10" : "bg-gray-200"}`} />

              <div className="flex flex-col gap-[9px] mb-[22px]">
                {plan.items.map((item) => (
                  <div
                    key={item.text}
                    className={`flex items-center gap-2 text-[13px] ${
                      !item.included
                        ? "text-[#94A3B8]"
                        : plan.pop
                        ? "text-white/75"
                        : "text-[#475569]"
                    }`}
                  >
                    <span
                      className={`w-[18px] h-[18px] rounded-[5px] border grid place-items-center flex-shrink-0 ${
                        item.included
                          ? plan.pop
                            ? "bg-white/12 border-white/15"
                            : "bg-[#EFF6FF] border-[#DBEAFE]"
                          : "bg-[#F8FAFC] border-gray-200"
                      }`}
                    >
                      {item.included ? (
                        <CheckIcon color={plan.pop ? "white" : "#1D4ED8"} />
                      ) : (
                        <CrossIcon />
                      )}
                    </span>
                    {item.text}
                  </div>
                ))}
              </div>

              <button
                onClick={open}
                className={`w-full flex items-center justify-center font-['Plus_Jakarta_Sans'] font-semibold px-[22px] py-[11px] rounded-[10px] text-[14px] leading-none border-[1.5px] transition-all duration-200 hover:-translate-y-px cursor-pointer ${
                  plan.pop
                    ? "bg-white/10 text-white border-white/20 hover:bg-white/18"
                    : "bg-transparent text-[#0F172A] border-gray-200 hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                }`}
              >
                {plan.cta}
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
