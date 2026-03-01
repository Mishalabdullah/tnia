"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

type InterviewType = {
  id: string;
  title: string;
  description: string;
  icon: JSX.Element;
  color: string;
  bgColor: string;
};

type CompanyType = "startup" | "corporate";

export default function ChooseInterviewer() {
  const router = useRouter();
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [companyType, setCompanyType] = useState<CompanyType>("startup");

  const interviewTypes: InterviewType[] = [
    {
      id: "hr",
      title: "HR Interview",
      description: "Behavioral questions, culture fit, and company values assessment",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
          <circle cx="12" cy="7" r="4"></circle>
        </svg>
      ),
      color: "#1D4ED8",
      bgColor: "#DBEAFE",
    },
    {
      id: "technical",
      title: "Technical Interview",
      description: "Coding challenges, system design, and technical problem-solving",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="16 18 22 12 16 6"></polyline>
          <polyline points="8 6 2 12 8 18"></polyline>
        </svg>
      ),
      color: "#7C3AED",
      bgColor: "#EDE9FE",
    },
    {
      id: "founder",
      title: "Founder Interview",
      description: "Vision alignment, strategic thinking, and direct founder conversation",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
          <path d="M2 17l10 5 10-5"></path>
          <path d="M2 12l10 5 10-5"></path>
        </svg>
      ),
      color: "#DC2626",
      bgColor: "#FEE2E2",
    },
    {
      id: "behavioral",
      title: "Behavioral Interview",
      description: "STAR method scenarios, leadership examples, and team collaboration",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
          <circle cx="9" cy="7" r="4"></circle>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
        </svg>
      ),
      color: "#16A34A",
      bgColor: "#DCFCE7",
    },
    {
      id: "system-design",
      title: "System Design",
      description: "Architecture discussions, scalability, and infrastructure planning",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="9" y1="3" x2="9" y2="21"></line>
          <line x1="15" y1="3" x2="15" y2="21"></line>
          <line x1="3" y1="9" x2="21" y2="9"></line>
          <line x1="3" y1="15" x2="21" y2="15"></line>
        </svg>
      ),
      color: "#0891B2",
      bgColor: "#CFFAFE",
    },
    {
      id: "case",
      title: "Case Interview",
      description: "Business problems, market analysis, and consulting frameworks",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 12h-4l-3 9L9 3l-3 9H2"></path>
        </svg>
      ),
      color: "#EA580C",
      bgColor: "#FFEDD5",
    },
    {
      id: "product",
      title: "Product Interview",
      description: "Product sense, prioritization, and roadmap planning discussions",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="2" y1="12" x2="22" y2="12"></line>
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
        </svg>
      ),
      color: "#9333EA",
      bgColor: "#F3E8FF",
    },
    {
      id: "managerial",
      title: "Managerial Round",
      description: "Leadership style, team management, and conflict resolution",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
        </svg>
      ),
      color: "#CA8A04",
      bgColor: "#FEF3C7",
    },
  ];

  const handleStart = () => {
    if (!selectedType) return;
    // Navigate to interview session with query params
    router.push(`/interview?type=${selectedType}&company=${companyType}`);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-white via-[#F8FAFC] to-[#EFF6FF] px-6 py-12">
      <div className="max-w-[1200px] mx-auto">
        {/* Header */}
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] uppercase text-[#1D4ED8] mb-5 before:content-[''] before:w-5 before:h-0.5 before:bg-[#1D4ED8] before:rounded-sm">
            Choose your path
          </div>
          <h1 className="font-['Sora'] text-[clamp(36px,4.5vw,56px)] font-semibold tracking-[-0.02em] text-[#0F172A] leading-[1.15] mb-4">
            Which interview would you like to <span className="text-[#1D4ED8]">practice?</span>
          </h1>
          <p className="text-[16px] text-[#475569] leading-[1.7] max-w-[580px] mx-auto">
            Select the type of interview you want to prepare for. Each type is tailored with role-specific questions and feedback.
          </p>
        </div>

        {/* Company Type Toggle */}
        <div className="flex justify-center mb-10">
          <div className="inline-flex items-center gap-3 bg-white border border-gray-200 rounded-[14px] p-2 shadow-sm">
            <span className="text-[13px] font-semibold text-[#64748B] pl-2">Company type:</span>
            <button
              onClick={() => setCompanyType("startup")}
              className={`px-5 py-2.5 rounded-[10px] text-[14px] font-semibold transition-all duration-200 ${
                companyType === "startup"
                  ? "bg-[#1D4ED8] text-white shadow-[0_2px_8px_rgba(29,78,216,.2)]"
                  : "bg-transparent text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              🚀 Startup
            </button>
            <button
              onClick={() => setCompanyType("corporate")}
              className={`px-5 py-2.5 rounded-[10px] text-[14px] font-semibold transition-all duration-200 ${
                companyType === "corporate"
                  ? "bg-[#1D4ED8] text-white shadow-[0_2px_8px_rgba(29,78,216,.2)]"
                  : "bg-transparent text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              🏢 Corporate
            </button>
          </div>
        </div>

        {/* Interview Types Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 mb-10">
          {interviewTypes.map((type) => (
            <button
              key={type.id}
              onClick={() => setSelectedType(type.id)}
              className={`relative bg-white border-2 rounded-[16px] p-6 text-left transition-all duration-200 cursor-pointer group hover:-translate-y-1 hover:shadow-[0_8px_30px_rgba(0,0,0,.08)] ${
                selectedType === type.id
                  ? `border-[${type.color}] shadow-[0_8px_30px_rgba(0,0,0,.08)]`
                  : "border-gray-200 hover:border-gray-300"
              }`}
              style={{
                borderColor: selectedType === type.id ? type.color : undefined,
              }}
            >
              {/* Selected indicator */}
              {selectedType === type.id && (
                <div
                  className="absolute top-4 right-4 w-6 h-6 rounded-full grid place-items-center text-white"
                  style={{ backgroundColor: type.color }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                </div>
              )}

              {/* Icon */}
              <div
                className="w-12 h-12 rounded-[12px] grid place-items-center mb-4 transition-all duration-200 group-hover:scale-110"
                style={{ backgroundColor: type.bgColor, color: type.color }}
              >
                {type.icon}
              </div>

              {/* Content */}
              <h3 className="font-['Sora'] text-[17px] font-semibold text-[#0F172A] mb-2 leading-tight">
                {type.title}
              </h3>
              <p className="text-[13px] text-[#64748B] leading-[1.6]">
                {type.description}
              </p>
            </button>
          ))}
        </div>

        {/* CTA */}
        <div className="flex justify-center">
          <button
            onClick={handleStart}
            disabled={!selectedType}
            className={`inline-flex items-center gap-2 font-['Plus_Jakarta_Sans'] font-semibold px-8 py-4 rounded-[14px] text-[16px] transition-all duration-200 ${
              selectedType
                ? "bg-[#1D4ED8] text-white shadow-[0_4px_20px_rgba(29,78,216,.2)] hover:bg-[#1E40AF] hover:-translate-y-px hover:shadow-[0_8px_30px_rgba(29,78,216,.3)] cursor-pointer"
                : "bg-gray-200 text-gray-400 cursor-not-allowed"
            }`}
          >
            Start Interview Practice
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="5" y1="12" x2="19" y2="12"></line>
              <polyline points="12 5 19 12 12 19"></polyline>
            </svg>
          </button>
        </div>

        {/* Back link */}
        <div className="text-center mt-8">
          <button
            onClick={() => router.push("/")}
            className="text-[14px] text-[#64748B] hover:text-[#1D4ED8] transition-colors duration-150 font-medium"
          >
            ← Back to home
          </button>
        </div>
      </div>
    </div>
  );
}
