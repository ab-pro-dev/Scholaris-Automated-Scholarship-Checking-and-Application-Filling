import type { PrismaClient } from '@scholaris/database';
import { FieldMatcherService } from './field-matcher.service.js';

// PostgreSQL already records both halves of this handoff. A restart can pick
// up completed extractions without sending profile data to the browser worker.
export async function matchExtractedDrafts(prisma: PrismaClient) {
  const drafts = await prisma.application.findMany({
    where: {
      status: 'DRAFT',
      fields: { some: {} },
      automationJobs: { some: { type: 'EXTRACT_FORM', status: 'COMPLETED' } },
      scholarship: { verificationStatus: { not: 'SUSPICIOUS' } },
    },
    select: { id: true, userId: true },
    orderBy: { updatedAt: 'asc' },
    take: 10,
  });
  const matcher = new FieldMatcherService(prisma);
  let failures = 0;
  for (const draft of drafts) {
    try {
      await matcher.matchApplicationFields(draft.id, draft.userId, 'automatic');
    } catch {
      // A competing API instance can finish first. Remaining drafts retry next pass.
      failures++;
    }
  }
  return failures;
}
