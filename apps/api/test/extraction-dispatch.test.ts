import { afterEach, describe, expect, it, vi } from 'vitest';
import { Prisma, type PrismaClient } from '@scholaris/database';
import { ApplicationService } from '../src/modules/applications/application.service.js';
import * as queue from '../src/modules/automation/automation.queue.js';

function setup() {
  const scholarship = {
    id: 'scholarship', verificationStatus: 'UNCERTAIN', websiteUrl: 'https://awards.example.org/',
    applicationUrl: 'https://awards.example.org/apply',
  };
  const application = {
    findFirst: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockResolvedValue({ id: 'draft', status: 'PREPARING' }),
    update: vi.fn().mockResolvedValue({ id: 'draft', status: 'PREPARING' }),
    updateMany: vi.fn(),
  };
  const automationJob = {
    create: vi.fn().mockResolvedValue({ id: 'job' }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const tx = { application, automationJob, scholarship: { findUnique: async () => scholarship } };
  const transaction = vi.fn(async (fn: (db: typeof tx) => Promise<unknown>) => fn(tx));
  const service = new ApplicationService({ $transaction: transaction } as unknown as PrismaClient);
  const dispatch = vi.spyOn(queue, 'enqueueAutomationJob').mockResolvedValue(true);
  const run = () => service.createApplication('student', { scholarshipId: scholarship.id });
  return { scholarship, application, automationJob, transaction, dispatch, run };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('Application extraction dispatch (TASK-039A)', () => {
  it('retries a serialization conflict without publishing duplicate jobs', async () => {
    const f = setup();
    f.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('conflict', {
      code: 'P2034', clientVersion: 'test',
    }));
    f.scholarship.applicationUrl = '';
    await f.run();
    expect(f.transaction).toHaveBeenCalledTimes(2);
    expect(f.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(f.dispatch).toHaveBeenCalledExactlyOnceWith({
      jobId: 'job', applicationId: 'draft', scholarshipId: 'scholarship', userId: 'student',
      type: 'EXTRACT_FORM', targetUrl: f.scholarship.websiteUrl,
    });
  });

  it.each(['file:///fixture', 'http://localhost', 'http://127.0.0.1/', 'https://user:pass@example.org/', 'http://db.example.org:5432/'])(
    'rejects unsafe stored target %s', async url => {
      const f = setup();
      f.scholarship.applicationUrl = url;
      await expect(f.run()).rejects.toMatchObject({ code: 'INVALID_APPLICATION_URL' });
      expect(f.application.create).not.toHaveBeenCalled();
      expect(f.dispatch).not.toHaveBeenCalled();
    }
  );

  it.each(['PREPARING', 'READY_FOR_REVIEW', 'SUBMITTED', 'DRAFT'])('preserves existing %s work', async status => {
    const f = setup();
    f.application.findFirst.mockResolvedValue({ id: 'saved', status, _count: { fields: status === 'DRAFT' ? 1 : 0 } });
    expect(await f.run()).toMatchObject({ id: 'saved', status });
    expect(f.automationJob.create).not.toHaveBeenCalled();
    expect(f.dispatch).not.toHaveBeenCalled();
  });

  it('reports a queue failure, restores the draft and retries without creating another application', async () => {
    const f = setup();
    f.dispatch.mockResolvedValueOnce(false);
    await expect(f.run()).rejects.toMatchObject({ statusCode: 503, code: 'EXTRACTION_QUEUE_UNAVAILABLE' });
    expect(f.automationJob.updateMany).toHaveBeenCalledWith({
      where: { id: 'job', status: 'QUEUED' }, data: { status: 'FAILED', errorLog: expect.any(String) },
    });
    expect(f.application.updateMany).toHaveBeenCalledWith({
      where: { id: 'draft', userId: 'student', status: 'PREPARING' }, data: { status: 'DRAFT' },
    });
    f.application.findFirst.mockResolvedValue({ id: 'draft', status: 'DRAFT', _count: { fields: 0 } });
    expect(await f.run()).toMatchObject({ id: 'draft', status: 'PREPARING' });
    expect(f.application.create).toHaveBeenCalledOnce();
    expect(f.application.update).toHaveBeenCalledOnce();
  });

  it('never rolls back a job already claimed when the queue acknowledgement is lost', async () => {
    const f = setup();
    f.dispatch.mockRejectedValueOnce(new Error('timeout'));
    f.automationJob.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await f.run()).toMatchObject({ id: 'draft', status: 'PREPARING' });
    expect(f.application.updateMany).not.toHaveBeenCalled();
  });
});
