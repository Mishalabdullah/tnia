const stats = [
  { num: "5K+", desc: "Candidates coached" },
  { num: "92%", desc: "Feel more confident" },
  { num: "+18%", desc: "Score improvement" },
  { num: "4.9", desc: "User rating" },
];

const testimonials = [
  {
    quote:
      "I pasted the Stripe PM JD and had 8 perfectly relevant questions in under a minute. The STAR feedback was more detailed than any human mock interview I'd done.",
    name: "Arya Kiran",
    role: "PM, now at Stripe",
    initials: "AK",
    avBg: "bg-[#DBEAFE]",
    avColor: "text-[#1D4ED8]",
  },
  {
    quote:
      "Voice analysis caught I was saying \"um\" constantly. Three sessions later, nearly gone. Tnia showed me things about my speech I had no idea about.",
    name: "Maya Singh",
    role: "SWE, now at Google",
    initials: "MS",
    avBg: "bg-[#D1FAE5]",
    avColor: "text-[#065F46]",
  },
  {
    quote:
      "48 hours before a Director interview. Tnia analyzed the JD, gave targeted questions, and coached weak areas. I got the offer the following week.",
    name: "Priya Rao",
    role: "Design Director, now at Figma",
    initials: "PR",
    avBg: "bg-[#EDE9FE]",
    avColor: "text-[#6D28D9]",
  },
];

export default function SocialProof() {
  return (
    <section className="bg-[#F8FAFC] py-24 px-7">
      <div className="max-w-[1100px] mx-auto">
        {/* Stats */}
        <div className="flex flex-wrap border border-gray-200 rounded-[16px] overflow-hidden bg-white mb-[72px]">
          {stats.map((s, i) => (
            <div
              key={s.desc}
              className={`flex-1 basis-1/2 md:basis-auto py-8 px-6 text-center transition-colors duration-200 hover:bg-[#EFF6FF] ${i < stats.length - 1 ? "border-r border-gray-200" : ""}`}
            >
              <div className="font-['Sora'] text-[36px] font-semibold tracking-[-0.03em] text-[#1D4ED8] leading-none mb-1">
                {s.num}
              </div>
              <div className="text-[13px] text-[#64748B]">{s.desc}</div>
            </div>
          ))}
        </div>

        {/* Testimonials header */}
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] uppercase text-[#1D4ED8] mb-[14px] before:content-[''] before:w-5 before:h-0.5 before:bg-[#1D4ED8] before:rounded-sm justify-center">
            Testimonials
          </div>
          <h2 className="font-['Sora'] text-[clamp(28px,3.2vw,40px)] font-semibold tracking-[-0.02em] text-[#0F172A] leading-[1.15]">
            What candidates say
          </h2>
        </div>

        {/* Testimonials grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {testimonials.map((t) => (
            <div
              key={t.name}
              className="bg-white rounded-[16px] border border-gray-200 p-7 transition-all duration-200 hover:-translate-y-[3px] hover:shadow-[0_8px_28px_rgba(0,0,0,.06)] hover:border-[rgba(29,78,216,.15)]"
            >
              <div className="font-['Sora'] text-[36px] text-[#DBEAFE] leading-none mb-1 font-semibold">"</div>
              <p className="text-[14px] leading-[1.75] text-[#475569] mb-5">{t.quote}</p>
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-[34px] h-[34px] rounded-full text-[11px] font-bold grid place-items-center flex-shrink-0 ${t.avBg} ${t.avColor}`}
                >
                  {t.initials}
                </div>
                <div>
                  <div className="font-semibold text-[13px] text-[#0F172A]">{t.name}</div>
                  <div className="text-[12px] text-[#64748B]">{t.role}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
