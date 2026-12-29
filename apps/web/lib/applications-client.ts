import type { ApplicationReviewDTO, FieldMatchingSummary } from '@scholaris/types';
import {
  authenticatedFetch,
  DashboardApplicationItem,
} from '@/lib/auth-client';

export type ApplicationReviewData = ApplicationReviewDTO;

export interface SubmissionStatusData {
  status: string;
  jobStatus?: string | null;
  userApprovedAt?: string | null;
  submittedAt?: string | null;
  submissionProofUrl?: string | null;
  confirmationCode?: string | null;
}

export function listApplications() {
  return authenticatedFetch<DashboardApplicationItem[]>('/api/v1/applications');
}

export function getApplicationReview(id: string) {
  return authenticatedFetch<ApplicationReviewData>(
    `/api/v1/applications/${id}/review`
  );
}

export function retryFormCheck(sessionId: string) {
  return authenticatedFetch<{ dispatched: boolean; message: string }>(
    `/api/v1/automation/sessions/${sessionId}/resume`,
    { method: 'POST', body: JSON.stringify({ userConfirmed: true }) }
  );
}

export function declineFormRead(id: string) {
  return authenticatedFetch(`/api/v1/handoffs/${id}`, { method: 'DELETE', body: '{}' });
}

export function confirmFormRead(handoff: NonNullable<ApplicationReviewData['handoff']>) {
  return authenticatedFetch(`/api/v1/handoffs/${handoff.id}/confirm`, {
    method: 'POST', body: JSON.stringify({ version: handoff.version, consent: true }),
  });
}

export function requestFormPreview(id: string) {
  return authenticatedFetch<{ jobId: string }>(`/api/v1/applications/${id}/fill`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function matchApplicationFields(id: string) {
  return authenticatedFetch<FieldMatchingSummary>(`/api/v1/applications/${id}/match-fields`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function describeFieldMatch({ matching, missingFieldsCount }: FieldMatchingSummary) {
  // An older API may not report whether AI ran.
  if (!matching) return 'Review your saved answers and any remaining questions.';
  const { aiStatus, aiMatched, aiEligible, localMatched } = matching;
  const local = localMatched
    ? `Saved information matched ${localMatched} ${localMatched === 1 ? 'field' : 'fields'}.`
    : '';
  const outcome = aiStatus === 'UNAVAILABLE'
    ? 'AI matching was unavailable. Try again or enter answers manually.'
    : aiStatus === 'NOT_USED'
    ? 'AI was not used.'
    : aiEligible === 0
    ? 'AI made no changes to your saved answers.'
    : `AI matched ${aiMatched} of ${aiEligible} ${aiEligible === 1 ? 'field' : 'fields'}.`;
  const next = missingFieldsCount
    ? `${missingFieldsCount} required ${missingFieldsCount === 1 ? 'answer is' : 'answers are'} still needed.`
    : 'Review your answers before preparing a preview.';
  return [local, outcome, next].filter(Boolean).join(' ');
}

export function updateFieldMapping(
  id: string,
  input: { fieldId: string; mappedValue: string }
) {
  return authenticatedFetch<unknown>(
    `/api/v1/applications/${id}/field-mappings`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    }
  );
}

export function resolveMissingInfoItem(
  applicationId: string,
  infoId: string,
  userResponse: string
) {
  return authenticatedFetch<unknown>(
    `/api/v1/applications/${applicationId}/missing-info/${infoId}`,
    {
      method: 'PUT',
      body: JSON.stringify({ userResponse }),
    }
  );
}

export function draftApplicationEssay(
  id: string,
  input: {
    prompt: string;
    wordLimit?: number;
    targetTone?: 'ACADEMIC' | 'MOTIVATIONAL' | 'PROFESSIONAL' | 'PERSONAL';
  }
) {
  return authenticatedFetch<{ essayDraft: string }>(
    `/api/v1/applications/${id}/draft-essay`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    }
  );
}

export function approveApplicationSubmission(
  id: string,
  consentSignature: string,
  previewJobId: string
) {
  return authenticatedFetch<unknown>(`/api/v1/applications/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({
      consentConfirmed: true,
      consentSignature,
      previewJobId,
    }),
  });
}

export function submitApprovedApplication(id: string) {
  return authenticatedFetch<unknown>(`/api/v1/applications/${id}/submit`, {
    method: 'POST',
    body: JSON.stringify({ confirmed: true }),
  });
}

export function getApplicationSubmissionStatus(id: string) {
  return authenticatedFetch<SubmissionStatusData>(
    `/api/v1/applications/${id}/submission-status`
  );
}
