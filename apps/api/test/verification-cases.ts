import type { PublicVerificationVerdict } from '../src/modules/scholarships/public-scholarship-check.js';

// Synthetic pages, including those on recognized domains. No live listings or people.
// Labels describe the evidence a reviewer has, independently of the checker output.
interface VerificationCase {
  name: string;
  expected: PublicVerificationVerdict;
  text: string;
  host?: string;
  redirect?: string;
  flag?: string;
  limitation?: RegExp;
}

const award = 'Merit scholarship open to graduate students. Apply by 15 June.';

export const verificationCases: VerificationCase[] = [
  { name: 'academic eligibility', expected: 'VERIFIED', text: award },
  { name: 'government funding', expected: 'VERIFIED', host: 'awards.example.gov.et',
    text: 'The national fellowship covers full tuition.' },
  { name: 'registered sponsor', expected: 'VERIFIED', host: 'www.daad.de',
    text: 'Graduate scholarship applications close 15 May.' },
  { name: 'explicit fee waiver', expected: 'VERIFIED', text: award + ' No application fee is required.' },
  { name: 'fraud prevention notice', expected: 'VERIFIED',
    text: award + ' Never share your online banking password.' },

  { name: 'unconfirmed sponsor', expected: 'UNCERTAIN', host: 'fund.example.org', text: award },
  { name: 'offsite redirect', expected: 'UNCERTAIN', redirect: 'directory.example.org', text: award },
  { name: 'academic lookalike', expected: 'UNCERTAIN', host: 'college.edu.example.org', text: award },
  { name: 'navigation only', expected: 'UNCERTAIN', text: 'Scholarships | Eligibility | Deadlines',
    limitation: /lacks enough scholarship details/i },
  { name: 'login wall', expected: 'UNCERTAIN', text: 'Sign in to view ' + award,
    limitation: /could not read/i },
  { name: 'unrelated menu and tuition', expected: 'UNCERTAIN',
    limitation: /lacks enough scholarship details/i,
    text: 'Menu: Scholarships | Library | Parking. Fall tuition 2027 payment schedule.' },

  { name: 'upfront payment', expected: 'SUSPICIOUS', flag: 'FEE_REQUIRED',
    text: award + ' Pay a processing fee of $80 before review.' },
  { name: 'bank phishing', expected: 'SUSPICIOUS', flag: 'CREDENTIAL_OR_BANKING_REQUEST',
    text: award + ' Send your bank account PIN to claim the award.' },
  { name: 'redirect to payment', expected: 'SUSPICIOUS', redirect: 'payments.example.org',
    flag: 'FEE_REQUIRED', text: award + ' Send a gift card to reserve your place.' },
  { name: 'email phishing', expected: 'SUSPICIOUS', flag: 'CREDENTIAL_OR_BANKING_REQUEST',
    text: award + ' Send us your email password to confirm your identity.' },
  { name: 'disguised payment', expected: 'SUSPICIOUS', flag: 'FEE_REQUIRED',
    text: award + ' Transfer $100 to our agent to unlock your award.' },
];
