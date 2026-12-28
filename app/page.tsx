import Header from "@/components/Header";
import Hero from "@/components/Hero";
import Problem from "@/components/Problem";
import HowItWorks from "@/components/HowItWorks";
import Principle from "@/components/Principle";
import Roles from "@/components/Roles";
import Comparison from "@/components/Comparison";
import Faq from "@/components/Faq";
import CtaFooter from "@/components/CtaFooter";
import Reveal from "@/components/Reveal";

export default function Home() {
  return (
    <main>
      <Header />
      <Hero />
      <Reveal>
        <Problem />
      </Reveal>
      <Reveal>
        <HowItWorks />
      </Reveal>
      <Reveal>
        <Principle />
      </Reveal>
      <Reveal>
        <Roles />
      </Reveal>
      <Reveal>
        <Comparison />
      </Reveal>
      <Reveal>
        <Faq />
      </Reveal>
      <Reveal>
        <CtaFooter />
      </Reveal>
    </main>
  );
}
