import { Geist, Geist_Mono } from "next/font/google";
import LandingFooter, { FinalCta } from "@/components/landing/LandingFooter";
import LandingHero from "@/components/landing/LandingHero";
import Navbar from "@/components/landing/Navbar";
import OfflineFlow from "@/components/landing/OfflineFlow";
import ProofStrip from "@/components/landing/ProofStrip";
import RoleTabs from "@/components/landing/RoleTabs";
import SecurityGrid from "@/components/landing/SecurityGrid";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export default function Home() {
  return (
    <div id="top" className={`${geist.variable} ${geistMono.variable} bg-lp-canvas font-landing text-lp-ink`}>
      <Navbar />
      <main>
        <LandingHero />
        <ProofStrip />
        <RoleTabs />
        <OfflineFlow />
        <SecurityGrid />
        <FinalCta />
      </main>
      <LandingFooter />
    </div>
  );
}
