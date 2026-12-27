import { PrismaClient } from '@scholaris/database';
import { ConflictError, ForbiddenError } from '@scholaris/shared';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { HandoffReservations } from '../src/modules/automation/handoff-reservations.js';

const viewer = 'https://viewer.example.test';

it('bounds pending viewer connections and rejects expired IDs before database access', async () => {
  const db = new PrismaClient();
  const slots = new HandoffReservations(db, new Map(), viewer);
  const transaction = vi.spyOn(db, '$transaction');
  vi.useFakeTimers({ toFake: ['performance'] });
  try {
    expect(() => slots.openConnection(viewer + '.invalid')).toThrow(ForbiddenError);
    const pending = Array.from({ length: 8 }, () => slots.openConnection(viewer));
    expect(() => slots.openConnection(viewer)).toThrow(ConflictError);
    pending[0].close();
    slots.openConnection(viewer);
    vi.advanceTimersByTime(30_000);
    const owner = { userId: randomUUID(), sessionId: randomUUID() };
    await expect(slots.issueGrant(owner, randomUUID(), 1, pending[1].connectionId)).rejects.toThrow(ForbiddenError);
    await expect(pending[2].attach(randomUUID())).rejects.toThrow(ForbiddenError);
    expect(() => slots.openConnection(viewer)).not.toThrow();
    expect(transaction).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    transaction.mockRestore();
    await db.$disconnect();
  }
});
