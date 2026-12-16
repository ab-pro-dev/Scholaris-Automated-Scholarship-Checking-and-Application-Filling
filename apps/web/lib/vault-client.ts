import { authenticatedFetch } from '@/lib/auth-client';

export type GenderOption = 'MALE' | 'FEMALE' | 'OTHER' | 'PREFER_NOT_TO_SAY';
export type EducationLevel =
  | 'HIGH_SCHOOL'
  | 'UNDERGRADUATE'
  | 'POSTGRADUATE'
  | 'DOCTORAL';
export type LanguageTestType = 'IELTS' | 'TOEFL' | 'DUOLINGO' | 'NONE' | 'OTHER';
export type ExperienceType = 'WORK' | 'VOLUNTEER' | 'RESEARCH' | 'LEADERSHIP';
export type DocumentCategory =
  | 'TRANSCRIPT'
  | 'CV'
  | 'PASSPORT'
  | 'RECOMMENDATION'
  | 'MOTIVATION_LETTER'
  | 'CERTIFICATE'
  | 'OTHER';
export type OCRStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface EducationRecordItem {
  id: string;
  level: EducationLevel;
  institution: string;
  faculty?: string | null;
  degree?: string | null;
  fieldOfStudy: string;
  startDate: string;
  endDate?: string | null;
  isCurrent: boolean;
  gpa?: number | null;
  maxGpa?: number | null;
  honors?: string | null;
}

export interface LanguageSkillItem {
  id: string;
  language: string;
  isNative: boolean;
  proficiencyLevel?: string | null;
  testType?: LanguageTestType | null;
  testScore?: string | null;
  testDate?: string | null;
}

export interface AchievementItem {
  id: string;
  title: string;
  issuer?: string | null;
  dateReceived?: string | null;
  description?: string | null;
}

export interface ExperienceItem {
  id: string;
  type: ExperienceType;
  organization: string;
  roleTitle: string;
  startDate: string;
  endDate?: string | null;
  isCurrent: boolean;
  description?: string | null;
}

export interface FullApplicantProfile {
  id: string;
  userId: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  fullName: string;
  dateOfBirth?: string | null;
  gender?: GenderOption | null;
  nationality: string;
  residenceCountry: string;
  city: string;
  address?: string | null;
  phone?: string | null;
  altEmail?: string | null;
  familyIncomeTier?: string | null;
  financialStatement?: string | null;
  educationRecords?: EducationRecordItem[];
  languageSkills?: LanguageSkillItem[];
  achievements?: AchievementItem[];
  experiences?: ExperienceItem[];
}

export interface DocumentItem {
  id: string;
  name: string;
  category: DocumentCategory;
  mimeType: string;
  sizeBytes: number;
  ocrStatus: OCRStatus;
  extractedText?: string | null;
  createdAt: string;
}

export function getFullProfile() {
  return authenticatedFetch<FullApplicantProfile>('/api/v1/profile');
}

export function updateProfile(data: {
  firstName?: string;
  middleName?: string | null;
  lastName?: string;
  dateOfBirth?: string | null;
  gender?: GenderOption | null;
  nationality?: string;
  residenceCountry?: string;
  city?: string;
  address?: string | null;
  phone?: string | null;
  altEmail?: string | null;
  familyIncomeTier?: string | null;
  financialStatement?: string | null;
}) {
  return authenticatedFetch<FullApplicantProfile>('/api/v1/profile', {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export function createEducation(data: {
  level: EducationLevel;
  institution: string;
  degree?: string | null;
  fieldOfStudy: string;
  startDate: string;
  endDate?: string | null;
  isCurrent: boolean;
  gpa?: number | null;
  maxGpa?: number | null;
  honors?: string | null;
}) {
  return authenticatedFetch<EducationRecordItem>('/api/v1/profile/education', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function deleteEducation(id: string) {
  return authenticatedFetch<{ deleted: boolean }>(`/api/v1/profile/education/${id}`, {
    method: 'DELETE',
  });
}

export function createLanguage(data: {
  language: string;
  isNative: boolean;
  proficiencyLevel?: string | null;
  testType?: LanguageTestType | null;
  testScore?: string | null;
  testDate?: string | null;
}) {
  return authenticatedFetch<LanguageSkillItem>('/api/v1/profile/languages', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function deleteLanguage(id: string) {
  return authenticatedFetch<{ deleted: boolean }>(`/api/v1/profile/languages/${id}`, {
    method: 'DELETE',
  });
}

export function createAchievement(data: {
  title: string;
  issuer?: string | null;
  dateReceived?: string | null;
  description?: string | null;
}) {
  return authenticatedFetch<AchievementItem>('/api/v1/profile/achievements', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function deleteAchievement(id: string) {
  return authenticatedFetch<{ deleted: boolean }>(
    `/api/v1/profile/achievements/${id}`,
    { method: 'DELETE' }
  );
}

export function createExperience(data: {
  type: ExperienceType;
  organization: string;
  roleTitle: string;
  startDate: string;
  endDate?: string | null;
  isCurrent: boolean;
  description?: string | null;
}) {
  return authenticatedFetch<ExperienceItem>('/api/v1/profile/experiences', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function deleteExperience(id: string) {
  return authenticatedFetch<{ deleted: boolean }>(
    `/api/v1/profile/experiences/${id}`,
    { method: 'DELETE' }
  );
}

export function listDocuments(category?: DocumentCategory) {
  const query = category ? `?category=${encodeURIComponent(category)}` : '';
  return authenticatedFetch<DocumentItem[]>(`/api/v1/documents${query}`);
}

export function requestPresignedUpload(data: {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  category: DocumentCategory;
}) {
  return authenticatedFetch<{ uploadUrl: string; fileKey: string }>(
    '/api/v1/documents/presigned-upload',
    {
      method: 'POST',
      body: JSON.stringify(data),
    }
  );
}

export function confirmDocumentUpload(data: {
  fileKey: string;
  name: string;
  category: DocumentCategory;
  mimeType: string;
  sizeBytes: number;
  checksum?: string;
}) {
  return authenticatedFetch<DocumentItem>('/api/v1/documents/confirm-upload', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function getDocumentDownloadUrl(id: string) {
  return authenticatedFetch<{ downloadUrl: string }>(
    `/api/v1/documents/${id}/download`
  );
}

export function reprocessDocument(id: string) {
  return authenticatedFetch<DocumentItem>(`/api/v1/documents/${id}/reprocess`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function deleteDocument(id: string) {
  return authenticatedFetch<{ deleted: boolean }>(`/api/v1/documents/${id}`, {
    method: 'DELETE',
  });
}
