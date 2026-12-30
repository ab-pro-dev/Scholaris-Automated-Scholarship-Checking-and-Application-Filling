import type { AIService } from '@scholaris/ai';
import type { AIAuditService } from '../modules/ai/ai-audit.service.js';
import type { S3Service } from '../modules/documents/s3.service.js';
import type { ScholarshipFetcherService } from '../modules/scholarships/scholarship-fetcher.service.js';

// Controllers use their default services when an instance has no overrides.
declare module 'fastify' {
  interface FastifyInstance {
    aiService?: AIService;
    aiAuditService?: AIAuditService;
    s3Service?: S3Service;
    scholarshipFetcherService?: ScholarshipFetcherService;
  }
}
