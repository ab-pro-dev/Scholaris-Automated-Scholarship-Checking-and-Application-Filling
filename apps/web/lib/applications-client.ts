import type { ApplicationReviewDTO } from '@scholaris/types';
import {
  authenticatedFetch,
  DashboardApplicationItem,
} from '@/lib/auth-client';

export interface FieldMappingItem {
  fieldId: string;
  fieldKey?: string;
  label?: string | null;
  fieldType?: string | null;
  mappedValue?: string | null;
  sourceType?: 'PROFILE' | 'DOCUMENT' | 'USER_INPUT' | 'AI_DRAFT' | string | null;
  confidence?: number | null;
  isRequired?: boolean;
  isResolved?: boolean;
}

export interface ReviewSectionItem {
  sectionName?: string;
  name?: string;
  pageNumber?: number;
  fields: FieldMappingItem[];
}

export interface MissingInfoItem {
  id: string;
  prompt?: string | null;
  category?: string | null;
  fieldId?: string | null;
  fieldLabel?: string | null;
  isResolved?: boolean;
  userResponse?: string | null;
}

export interface ApplicationReviewData {
  portalUrl?: string;
  pausedSessionId?: string;
  pilotViewer?: ApplicationReviewDTO['pilotViewer'];
  handoff?: ApplicationReviewDTO['handoff'];
  matchingPending?: boolean;
  previewJobId?: string;
  fillStatus?: 'QUEUED' | 'ACTIVE' | 'FAILED' | 'COMPLETED' | 'STALE' | null;
  applicationId: string;
  status: string;
  userApprovedAt?: string | null;
  submittedAt?: string | null;
  scholarship?: {
    id: string;
    title: string;
    providerName?: string | null;
    websiteUrl?: string | null;
    applicationUrl?: string | null;
    deadline?: string | null;
    fundingType?: string | null;
  };
  previewScreenshotUrl?: string | null;
  summary: {
    totalFieldsCount: number;
    filledFieldsCount: number;
    unresolvedCount: number;
    missingCount: number;
    canAuthorizeSubmission: boolean;
    completionPercentage: number;
  };
  sections: ReviewSectionItem[];
  attachedDocuments?: Array<{
    id?: string;
    name?: string;
    category?: string;
  }>;
  unresolvedMissingItems: MissingInfoItem[];
}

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
  return authenticatedFetch<unknown>(`/api/v1/applications/${id}/match-fields`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function updateFieldMapping(
  id: string,
  input: { fieldId: string; mappedValue: string }
) {
  return authenticatedFetch<FieldMappingItem>(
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
  return authenticatedFetch<MissingInfoItem>(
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
  return authenticatedFetch<{ draft?: string; content?: string; essay?: string }>(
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
