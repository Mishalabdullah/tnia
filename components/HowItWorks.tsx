const steps = [
  {
    num: "01",
    title: "Paste your job description",
    desc: "Drop in any JD. Tnia extracts role, seniority, skills, and company context instantly.",
  },
  {
    num: "02",
    title: "Interview with your AI coach",
    desc: "Tailored questions adapt in real time. Respond by voice or text — follow-ups dig deeper based on your answers.",
  },
  {
    num: "03",
    title: "Receive structured feedback",
    desc: "Scored on clarity, STAR structure, impact, and confidence with actionable coaching on every answer.",
  },
];

export default function HowItWorks() {
  return (
    <section id="how" className="bg-[#F8FAFC] py-24 px-7">
      <div className="max-w-[1100px] mx-auto">
        <div className="text-center mb-[52px]">
          <div className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] uppercase text-[#1D4ED8] mb-[14px] before:content-[''] before:w-5 before:h-0.5 before:bg-[#1D4ED8] before:rounded-sm justify-center">
            How it works
          </div>
          <h2 className="font-['Sora'] text-[clamp(28px,3.2vw,40px)] font-semibold tracking-[-0.02em] text-[#0F172A] leading-[1.15] mb-3">
            From job listing to <em className="not-italic text-[#1D4ED8]">interview-ready</em>
          </h2>
          <p className="text-[16px] text-[#475569] leading-[1.7] max-w-[460px] mx-auto">
            No setup required. Paste, practice, and improve — in under five minutes.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 max-w-[960px] mx-auto">
          {steps.map((step, i) => (
            <div
              key={step.num}
              className={`px-8 py-10 relative ${i > 0 ? "md:before:content-[''] md:before:absolute md:before:left-0 md:before:top-10 md:before:bottom-10 md:before:w-px md:before:bg-gray-200" : ""}`}
            >
              <div className="font-['Sora'] text-[48px] font-light text-gray-200 leading-none mb-[18px] tracking-[-0.04em]">
                {step.num}
              </div>
              <h3 className="font-['Sora'] text-[18px] font-semibold text-[#0F172A] tracking-[-0.02em] mb-2 leading-[1.3]">
                {step.title}
              </h3>
              <p className="text-[14px] text-[#475569] leading-[1.7]">{step.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
