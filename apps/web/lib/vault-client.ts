import type {
  AchievementInput, EducationRecordInput, ExperienceInput, LanguageSkillInput, UpdateProfileInput,
} from '@scholaris/validation';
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

export interface PersonalProfile {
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
}

export interface FullApplicantProfile {
  profile: PersonalProfile | null;
  education: EducationRecordItem[];
  languages: LanguageSkillItem[];
  achievements: AchievementItem[];
  experiences: ExperienceItem[];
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

export function updateProfile(data: UpdateProfileInput) {
  return authenticatedFetch<PersonalProfile>('/api/v1/profile', {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

function records<Input, Item>(path: string) {
  const endpoint = '/api/v1/profile/' + path;
  return {
    save(data: Input, id?: string) {
      return authenticatedFetch<Item>(id ? endpoint + '/' + encodeURIComponent(id) : endpoint, {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify(data),
      });
    },
    remove(id: string) {
      return authenticatedFetch<{ message: string }>(endpoint + '/' + encodeURIComponent(id), { method: 'DELETE' });
    },
  };
}

export const education = records<EducationRecordInput, EducationRecordItem>('education');
export const languages = records<LanguageSkillInput, LanguageSkillItem>('languages');
export const achievements = records<AchievementInput, AchievementItem>('achievements');
export const experiences = records<ExperienceInput, ExperienceItem>('experiences');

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
  return authenticatedFetch<{ message: string }>(`/api/v1/documents/${id}`, {
    method: 'DELETE',
  });
}

// Signed storage URLs must never receive the application's bearer token.
export function storageUrl(value: string) {
  const url = new URL(value);
  if (url.username || url.password || !(url.protocol === 'https:' ||
      (url.protocol === 'http:' && location.protocol === 'http:'))) {
    throw new Error('Invalid storage link');
  }
  return url.href;
}

export async function downloadDocument(file: Pick<DocumentItem, 'id' | 'name'>) {
  const { downloadUrl } = await getDocumentDownloadUrl(file.id);
  const link = document.createElement('a');
  link.href = storageUrl(downloadUrl);
  link.download = file.name;
  link.rel = 'noreferrer noopener';
  link.click();
}
