const teamsList = [
  "Role-based rubrics and shared analytics",
  "Cohort bootcamps with individual tracking",
  "Structured, bias-aware scoring",
  "Custom question banks for exact roles",
  "SSO, privacy controls, enterprise support",
];

const candidates = [
  { initials: "AK", name: "Arya K.", role: "Senior PM", score: 91, width: "91%", avBg: "bg-[#DBEAFE]", avColor: "text-[#1D4ED8]" },
  { initials: "MS", name: "Maya S.", role: "SWE — Backend", score: 86, width: "86%", avBg: "bg-[#D1FAE5]", avColor: "text-[#065F46]" },
  { initials: "PR", name: "Priya R.", role: "Design Lead", score: 79, width: "79%", avBg: "bg-[#EDE9FE]", avColor: "text-[#6D28D9]" },
  { initials: "JD", name: "James D.", role: "Senior PM", score: 73, width: "73%", avBg: "bg-[#FEF3C7]", avColor: "text-[#92400E]" },
];

const kpis = [
  { val: "82", label: "Avg. score", accent: true },
  { val: "94%", label: "Completion", accent: false },
  { val: "+21%", label: "Improvement", accent: true },
];

export default function Teams() {
  return (
    <section id="teams" className="bg-white py-24 px-7">
      <div className="max-w-[1100px] mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
        {/* Copy */}
        <div>
          <div className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] uppercase text-[#1D4ED8] mb-[14px] before:content-[''] before:w-5 before:h-0.5 before:bg-[#1D4ED8] before:rounded-sm">
            For teams
          </div>
          <h2 className="font-['Sora'] text-[clamp(28px,3.2vw,40px)] font-semibold tracking-[-0.02em] text-[#0F172A] leading-[1.15] mb-3">
            Scale hiring with<br /><em className="not-italic text-[#1D4ED8]">consistent scoring.</em>
          </h2>
          <p className="text-[16px] text-[#475569] leading-[1.7] max-w-[460px]">
            Run bootcamps, assessments, and cohort prep — all scored against the same rubric.
          </p>

          <div className="my-6">
            {teamsList.map((item) => (
              <div
                key={item}
                className="flex items-baseline gap-3 py-[11px] border-b border-gray-200 last:border-none text-[14px] text-[#475569] leading-[1.5] before:content-[''] before:w-[5px] before:h-[5px] before:rounded-full before:bg-[#1D4ED8] before:flex-shrink-0 before:mt-2"
              >
                {item}
              </div>
            ))}
          </div>

          <a
            href="#"
            className="inline-flex items-center gap-[7px] font-['Plus_Jakarta_Sans'] font-semibold no-underline bg-[#1D4ED8] text-white px-7 py-[14px] rounded-[12px] text-[15px] leading-none transition-all duration-200 shadow-[0_1px_3px_rgba(29,78,216,.15),0_4px_12px_rgba(29,78,216,.1)] hover:bg-[#1E40AF] hover:-translate-y-px hover:shadow-[0_4px_20px_rgba(29,78,216,.2)]"
          >
            View Demo
          </a>
        </div>

        {/* Dashboard card */}
        <div className="bg-white rounded-[24px] border border-gray-200 shadow-[0_8px_32px_rgba(0,0,0,.06)] overflow-hidden">
          <div className="bg-[#F8FAFC] border-b border-gray-200 px-[18px] py-[14px] flex items-center justify-between">
            <span className="font-semibold text-[14px] text-[#0F172A]">Cohort Analytics — Spring 2025</span>
            <span className="bg-[#EFF6FF] text-[#1D4ED8] text-[11px] font-semibold px-2.5 py-[3px] rounded-full border border-[#DBEAFE]">
              Teams
            </span>
          </div>

          <div className="p-4">
            <div className="flex justify-between items-center mb-2.5 text-[11px] font-bold tracking-[0.06em] uppercase text-[#94A3B8]">
              <span>Candidates</span>
              <span className="font-normal normal-case tracking-normal">12 candidates · 3 roles</span>
            </div>

            <div className="flex flex-col gap-1.5 mb-3">
              {candidates.map((c) => (
                <div
                  key={c.initials}
                  className="flex items-center gap-2.5 px-3 py-2.5 rounded-[10px] bg-[#F8FAFC] transition-colors duration-150 hover:bg-[#EFF6FF]"
                >
                  <div
                    className={`w-[30px] h-[30px] rounded-full text-[10px] font-bold grid place-items-center flex-shrink-0 ${c.avBg} ${c.avColor}`}
                  >
                    {c.initials}
                  </div>
                  <div className="flex-1">
                    <div className="font-medium text-[13px] text-[#0F172A]">{c.name}</div>
                    <div className="text-[11px] text-[#64748B]">{c.role}</div>
                  </div>
                  <div className="w-16 h-[3px] rounded-[3px] bg-gray-200 overflow-hidden flex-shrink-0">
                    <div
                      className="h-full rounded-[3px] bg-gradient-to-r from-[#1D4ED8] to-[#3B82F6]"
                      style={{ width: c.width }}
                    />
                  </div>
                  <div className="text-[13px] font-bold text-[#1D4ED8] w-6 text-right flex-shrink-0">
                    {c.score}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {kpis.map((k) => (
                <div key={k.label} className="bg-[#F8FAFC] rounded-[10px] p-[14px] text-center">
                  <div className={`font-['Sora'] text-[22px] font-semibold mb-0.5 ${k.accent ? "text-[#1D4ED8]" : "text-[#0F172A]"}`}>
                    {k.val}
                  </div>
                  <div className="text-[11px] text-[#64748B]">{k.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
