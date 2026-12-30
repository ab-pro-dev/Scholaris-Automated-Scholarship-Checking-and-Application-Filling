import type * as DB from '@scholaris/database';

// In-memory delegates return only the columns and relations each test requests.
export type Application = Partial<DB.Application> & {
  automationJobs?: (Partial<DB.AutomationJob> & { browserSessions?: Partial<DB.BrowserSession>[] })[];
  scholarship?: Partial<DB.Scholarship> | null;
  fields?: Partial<DB.ApplicationField>[];
  fieldMappings?: Partial<DB.FieldMapping>[];
  missingInformation?: Partial<DB.MissingInformation>[];
  applicationDocuments?: Partial<DB.ApplicationDocument>[];
  browserSessions?: Partial<DB.BrowserSession>[];
};

export type BrowserSession = Partial<DB.BrowserSession> & {
  application?: Application | null;
  automationJob?: Partial<DB.AutomationJob> | null;
};

export type LogFilter = {
  userId?: string;
  action?: { contains: string };
  entityType?: { contains: string };
};

export type Scholarship = Partial<DB.Scholarship> & {
  requirements?: Partial<DB.EligibilityRequirement>[];
  sources?: Partial<DB.ScholarshipSource>[];
};

export type ScholarshipInput = Partial<DB.Scholarship> & {
  sources?: { create: Partial<DB.ScholarshipSource> };
};

export function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Missing expected fixture data');
  return value;
}
