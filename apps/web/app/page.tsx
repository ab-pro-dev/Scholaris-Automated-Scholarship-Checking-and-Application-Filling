import Link from 'next/link';
import { ArrowRight, FileCheck2, ShieldCheck, UserRoundCheck } from 'lucide-react';
import { LandingHeader } from '@/components/landing/landing-header';
import { HeroChecker } from '@/components/landing/hero-checker';
import { FaqSection } from '@/components/landing/faq-section';
import { LandingFooter } from '@/components/landing/landing-footer';

const steps = [
  { icon: ShieldCheck, title: 'Check the source', detail: 'See what the website reveals about the provider, including warning signs like requests for upfront payment.' },
  { icon: FileCheck2, title: 'Prepare your draft', detail: 'Reuse your profile and documents to answer questions. Check where each answer came from and edit any suggestions.' },
  { icon: UserRoundCheck, title: 'Make the final call', detail: 'Review your application before giving explicit approval. A link check or a saved draft never submits an application.' },
];

export default function HomePage() {
  return (
    <>
      <LandingHeader />
      <main id="main-content" tabIndex={-1} className="focus:outline-none">
        <HeroChecker />
        <section id="workflow" className="orbit-band scroll-mt-20">
          <div className="orbit-wrap orbit-split">
            <div>
              <h2>From link to<br />application</h2>
              <p>Start with a public link. Sign in when you’re ready to prepare your answers.</p>
              <Link href="/register" className="orbit-link">Create an account <ArrowRight size={18} /></Link>
            </div>
            <ol>
              {steps.map(({ icon: Icon, title, detail }) => (
                <li key={title}>
                  <Icon aria-hidden="true" className="mt-1 shrink-0 text-[var(--accent-ink)]" />
                  <div><h3>{title}</h3><p>{detail}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section id="safeguards" className="orbit-wrap orbit-split scroll-mt-20">
          <h2>When to pause</h2>
          <div>
            <h3>If a link looks suspicious</h3>
            <p>Scholaris blocks application creation and form filling. Check with the institution through its official website before sharing any documents.</p>
            <h3 className="mt-7">If a portal asks you to sign in</h3>
            <p>Complete verification on the provider’s own site. Keep your password, personal invitation links and security codes private.</p>
            <a href="#verify" className="orbit-link">Check a public link <ArrowRight size={18} /></a>
          </div>
        </section>
        <FaqSection />
      </main>
      <LandingFooter />
    </>
  );
}
