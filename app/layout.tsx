import type { Metadata } from "next";
import "./globals.css";
import { ModalProvider } from "@/components/ModalContext";
import TallyModal from "@/components/TallyModal";

const BASE_URL = "https://tnai.xyz";

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),

  title: {
    default: "Tnia — AI Interview Coach | Practice & Get Hired Faster",
    template: "%s | Tnia",
  },
  description:
    "Tnia is an AI-powered interview coaching platform. Paste any job description, practice with a realistic AI interviewer, and get scored feedback on clarity, STAR structure, and impact. For individuals and teams.",

  keywords: [
    // B2C
    "AI interview coach",
    "interview practice",
    "mock interview AI",
    "job interview preparation",
    "behavioral interview practice",
    "STAR method feedback",
    "interview scoring",
    "get a job faster",
    "interview confidence",
    "AI interview feedback",
    // B2B
    "interview training platform",
    "interview coaching for teams",
    "bootcamp interview prep",
    "university career center software",
    "candidate assessment tool",
    "HR interview training software",
    "cohort interview analytics",
    "enterprise interview coaching",
  ],

  authors: [{ name: "Tnia", url: BASE_URL }],
  creator: "Tnia",
  publisher: "Tnia",

  alternates: {
    canonical: BASE_URL,
  },

  openGraph: {
    type: "website",
    locale: "en_US",
    url: BASE_URL,
    siteName: "Tnia",
    title: "Tnia — AI Interview Coach | Practice & Get Hired Faster",
    description:
      "Practice interviews with a realistic AI coach. Get scored feedback tailored to any job description. Used by individuals and teams.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Tnia AI Interview Coach — Practice. Score. Get hired.",
      },
    ],
  },

  twitter: {
    card: "summary_large_image",
    site: "@tnia_ai",
    creator: "@tnia_ai",
    title: "Tnia — AI Interview Coach | Practice & Get Hired Faster",
    description:
      "Paste any job description. Practice with a realistic AI interviewer. Get scored feedback that sharpens every answer.",
    images: ["/og-image.png"],
  },

  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },

  icons: {
    icon: "/favicon.ico",
    shortcut: "/favicon.ico",
  },

  category: "technology",
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      "@id": `${BASE_URL}/#software`,
      name: "Tnia",
      url: BASE_URL,
      description:
        "AI-powered interview coaching platform for individuals and teams. Generate job-specific interview questions, practice with a realistic AI interviewer, and receive scored feedback on clarity, STAR method, impact, and confidence.",
      applicationCategory: "EducationalApplication",
      operatingSystem: "Web",
      offers: [
        {
          "@type": "Offer",
          name: "Free",
          price: "0",
          priceCurrency: "USD",
          description: "3 sessions per month, JD question generation, written feedback.",
        },
        {
          "@type": "Offer",
          name: "Pro",
          price: "19",
          priceCurrency: "USD",
          description:
            "Unlimited sessions, JD + resume analysis, voice + transcripts, STAR scoring, progress dashboard.",
        },
        {
          "@type": "Offer",
          name: "Teams",
          price: "0",
          priceCurrency: "USD",
          description:
            "Custom pricing for bootcamps, universities, and enterprises. Includes cohort analytics, SSO, custom rubrics, and dedicated support.",
        },
      ],
      aggregateRating: {
        "@type": "AggregateRating",
        ratingValue: "4.9",
        ratingCount: "5000",
        bestRating: "5",
        worstRating: "1",
      },
      featureList: [
        "Job description parsing and question generation",
        "Realistic AI interview simulation",
        "STAR method scoring",
        "Voice analysis and transcripts",
        "Progress tracking dashboard",
        "Cohort analytics for teams",
        "Custom interview rubrics",
        "SSO and admin controls",
      ],
    },
    {
      "@type": "Organization",
      "@id": `${BASE_URL}/#organization`,
      name: "Tnia",
      url: BASE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${BASE_URL}/og-image.png`,
      },
      sameAs: ["https://twitter.com/tnia_ai"],
    },
    {
      "@type": "WebSite",
      "@id": `${BASE_URL}/#website`,
      url: BASE_URL,
      name: "Tnia",
      publisher: { "@id": `${BASE_URL}/#organization` },
      potentialAction: {
        "@type": "SearchAction",
        target: { "@type": "EntryPoint", urlTemplate: `${BASE_URL}/?q={search_term_string}` },
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@type": "FAQPage",
      "@id": `${BASE_URL}/#faq`,
      mainEntity: [
        {
          "@type": "Question",
          name: "What is Tnia?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Tnia is an AI-powered interview coaching platform. You paste a job description, and Tnia generates tailored interview questions, conducts a realistic mock interview session, and provides scored feedback on clarity, STAR structure, impact, and confidence.",
          },
        },
        {
          "@type": "Question",
          name: "How does Tnia generate interview questions?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Tnia parses the job description you provide and uses AI to extract key competencies, responsibilities, and role requirements. It then generates a set of behavioral and situational interview questions tailored specifically to that role.",
          },
        },
        {
          "@type": "Question",
          name: "Is Tnia free to use?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Tnia offers a free plan with 3 sessions per month, JD question generation, and written feedback — no credit card required. Pro ($19/mo) unlocks unlimited sessions, voice analysis, and progress tracking.",
          },
        },
        {
          "@type": "Question",
          name: "Can organizations use Tnia for team interview training?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Tnia offers a Teams plan for bootcamps, universities, and enterprises. It includes cohort analytics, custom interview rubrics, SSO, admin controls, and dedicated support. Contact us for custom pricing.",
          },
        },
        {
          "@type": "Question",
          name: "What is the STAR method and does Tnia score it?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "STAR stands for Situation, Task, Action, Result — a structured framework for answering behavioral interview questions. Tnia's AI scores every answer on STAR adherence alongside clarity, impact, and confidence.",
          },
        },
        {
          "@type": "Question",
          name: "Does Tnia support voice interviews?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Pro plan users get voice analysis and full transcripts of their interview sessions, enabling deeper feedback on pacing, filler words, and delivery.",
          },
        },
      ],
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="antialiased">
        <ModalProvider>
          {children}
          <TallyModal />
        </ModalProvider>
      </body>
    </html>
  );
}
