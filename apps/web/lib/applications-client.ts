import {
  authenticatedFetch,
  DashboardApplicationItem,
} from '@/lib/auth-client';

export interface FieldMappingItem {
  id: string;
  fieldName?: string;
  fieldLabel?: string | null;
  portalSelector?: string | null;
  fieldType?: string | null;
  mappedValue?: string | null;
  sourceType?: 'PROFILE' | 'DOCUMENT' | 'USER_INPUT' | 'AI_DRAFT' | string | null;
  confidenceScore?: number | null;
  isRequired?: boolean;
}

export interface MissingInfoItem {
  id: string;
  fieldName: string;
  questionPrompt?: string | null;
  isMandatory?: boolean;
  isResolved?: boolean;
  userResponse?: string | null;
}

export interface ApplicationReviewData {
  application: DashboardApplicationItem & {
    userApprovedAt?: string | null;
    submittedAt?: string | null;
    submissionProofUrl?: string | null;
    portalScreenshotUrl?: string | null;
    scholarship?: {
      id: string;
      title: string;
      url?: string;
      provider?: string | null;
      providerName?: string | null;
      verificationStatus?: string | null;
    };
  };
  fieldMappings: FieldMappingItem[];
  missingInformation: MissingInfoItem[];
  canAuthorizeSubmission: boolean;
  unresolvedCount: number;
  previewScreenshotUrl?: string | null;
}

export interface SubmissionStatusData {
  status: string;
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
  consentSignature: string
) {
  return authenticatedFetch<unknown>(`/api/v1/applications/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({
      consentConfirmed: true,
      consentSignature,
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
