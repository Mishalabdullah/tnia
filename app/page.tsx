import Navbar from "@/components/Navbar";
import Hero from "@/components/Hero";
import HowItWorks from "@/components/HowItWorks";
import JDSection from "@/components/JDSection";
import Features from "@/components/Features";
import SocialProof from "@/components/SocialProof";
import Teams from "@/components/Teams";
import Pricing from "@/components/Pricing";
import FAQ from "@/components/FAQ";
import CTABand from "@/components/CTABand";
import Footer from "@/components/Footer";

export default function Home() {
  return (
    <>
      <Navbar />
      <main>
        <Hero />
        <HowItWorks />
        <JDSection />
        <Features />
        <Teams />
        <Pricing />
        <FAQ />
        <CTABand />
      </main>
      <Footer />
    </>
  );
}
