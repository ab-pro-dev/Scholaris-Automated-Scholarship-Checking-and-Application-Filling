import { authenticatedFetch } from '@/lib/auth-client';

export type VerificationStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'SUSPICIOUS'
  | 'UNVERIFIED';

export interface ScholarshipItem {
  id: string;
  title: string;
  url: string;
  providerName?: string | null;
  country?: string | null;
  fundingType?: string | null;
  deadline?: string | null;
  verificationStatus: VerificationStatus;
  authenticityScore?: number | null;
  description?: string | null;
  scamFlags?: string[] | null;
  createdAt?: string;
}

export interface ScholarshipRequirementItem {
  id: string;
  type: string;
  title: string;
  description?: string | null;
  isMandatory: boolean;
}

export interface EligibilityResultItem {
  id?: string;
  overallScore?: number | null;
  status?: string | null;
  summary?: string | null;
  matchedCriteria?: unknown[];
  unmetCriteria?: unknown[];
  missingCriteria?: unknown[];
}

export function listScholarships() {
  return authenticatedFetch<ScholarshipItem[]>('/api/v1/scholarships');
}

export interface AnalyzeScholarshipResponse {
  scholarship: ScholarshipItem;
  isExisting: boolean;
}

export function analyzeScholarship(input: {
  url: string;
  title?: string;
  providerName?: string;
}) {
  return authenticatedFetch<AnalyzeScholarshipResponse>(
    '/api/v1/scholarships/analyze',
    {
      method: 'POST',
      body: JSON.stringify(input),
    }
  );
}

export function verifyScholarship(id: string) {
  return authenticatedFetch<ScholarshipItem>(`/api/v1/scholarships/${id}/verify`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function extractRequirements(id: string) {
  return authenticatedFetch<ScholarshipRequirementItem[]>(
    `/api/v1/scholarships/${id}/requirements/extract`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export function getRequirements(id: string) {
  return authenticatedFetch<ScholarshipRequirementItem[]>(
    `/api/v1/scholarships/${id}/requirements`
  );
}

export function evaluateEligibility(id: string) {
  return authenticatedFetch<EligibilityResultItem>(
    `/api/v1/scholarships/${id}/eligibility/check`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export function getEligibilityResult(id: string) {
  return authenticatedFetch<EligibilityResultItem>(
    `/api/v1/scholarships/${id}/eligibility`
  );
}

export function createApplication(scholarshipId: string) {
  return authenticatedFetch<{ id: string; status: string }>(
    '/api/v1/applications',
    {
      method: 'POST',
      body: JSON.stringify({ scholarshipId }),
    }
  );
}
