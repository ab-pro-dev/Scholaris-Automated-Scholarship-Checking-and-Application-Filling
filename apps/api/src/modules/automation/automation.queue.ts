import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '../../config/env.js';

export const BROWSER_AUTOMATION_QUEUE_NAME = 'scholaris-browser-automation';

export interface AutomationJobPayload {
  jobId: string;
  applicationId?: string;
  scholarshipId?: string;
  type: 'VERIFY_URL' | 'EXTRACT_FORM' | 'FILL_FORM' | 'SUBMIT_APPLICATION';
  targetUrl: string;
  userId: string;
  userApproved?: boolean;
  userApprovedAt?: string | Date | null;
  fieldValues?: Record<string, string>;
  isResumed?: boolean;
  resumedSessionId?: string;
}

let redisConnection: Redis | null = null;
let automationQueue: Queue<AutomationJobPayload> | null = null;

export function getRedisConnection(): Redis {
  if (!redisConnection) {
    redisConnection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: (times) => {
        if (times > 3) return null;
        return Math.min(times * 100, 2000);
      },
    });

    redisConnection.on('error', (err) => {
      if (env.NODE_ENV !== 'test') {
        console.warn(`Redis connection warning: ${err.message}`);
      }
    });
  }
  return redisConnection;
}

export function getAutomationQueue(): Queue<AutomationJobPayload> {
  if (!automationQueue) {
    const connection = getRedisConnection();
    automationQueue = new Queue<AutomationJobPayload>(BROWSER_AUTOMATION_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 2,
        backoff: {
          type: 'exponential',
          delay: 3000,
        },
        removeOnComplete: true,
        removeOnFail: 50,
      },
    });
  }
  return automationQueue;
}

export async function enqueueAutomationJob(
  data: AutomationJobPayload
): Promise<boolean> {
  if (env.NODE_ENV === 'test') {
    return false;
  }

  try {
    const queue = getAutomationQueue();
    const name = `automation-${data.type.toLowerCase()}`;
    if ((data.type === 'EXTRACT_FORM' || data.type === 'FILL_FORM' || data.type === 'SUBMIT_APPLICATION') && !data.isResumed) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          queue.add(name, data, { jobId: data.jobId }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Preparation dispatch timed out')), 5000);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    } else {
      await queue.add(name, data);
    }
    return true;
  } catch (err) {
    console.warn(
      `Unable to enqueue BullMQ browser automation job (Redis unavailable): ${err instanceof Error ? err.message : 'Unknown error'}`
    );
    return false;
  }
}
