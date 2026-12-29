import type {
  EligibilityRequirementDTO, EligibilityResultDTO, ScholarshipDTO, ScholarshipSourceDTO, VerificationStatus,
} from '@scholaris/types';
import { authenticatedFetch } from './auth-client';

export type ScholarshipItem = ScholarshipDTO & {
  sources: ScholarshipSourceDTO[];
  requirements: EligibilityRequirementDTO[];
};

export interface VerificationResult {
  scholarshipId: string;
  status: VerificationStatus;
  confidenceScore: number;
  institutionMatch: boolean;
  scamFlags: string[];
  summary: string;
  evidenceNotes: string;
}

export const pageSize = 20;

export function listScholarships(page = 1, search = '') {
  const query = new URLSearchParams({ page: String(page), limit: String(pageSize), search });
  return authenticatedFetch<ScholarshipItem[]>('/api/v1/scholarships?' + query);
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
  return authenticatedFetch<VerificationResult>(`/api/v1/scholarships/${id}/verify`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function extractRequirements(id: string) {
  return authenticatedFetch<{ requirements: EligibilityRequirementDTO[]; extractionSummary: string }>(
    `/api/v1/scholarships/${id}/requirements/extract`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export function getRequirements(id: string) {
  return authenticatedFetch<EligibilityRequirementDTO[]>(
    `/api/v1/scholarships/${id}/requirements`
  );
}

export function evaluateEligibility(id: string) {
  return authenticatedFetch<EligibilityResultDTO>(
    `/api/v1/scholarships/${id}/eligibility/check`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export function getEligibilityResult(id: string) {
  return authenticatedFetch<EligibilityResultDTO>(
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
