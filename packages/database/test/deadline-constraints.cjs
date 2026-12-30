// Invoked by deadline-migration.sh with its isolated generated Prisma client.
const assert = require('node:assert/strict');
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.ok(['/upgrade', '/fresh'].includes(url.pathname));
assert.ok(process.env.POSTGRES_PASSWORD && url.password === process.env.POSTGRES_PASSWORD);
const { PrismaClient } = require(process.argv[2]);
const client = new PrismaClient();

async function verify() {
  const midnight = new Date('2027-03-19T00:00:00Z');
  const timed = new Date('2027-03-19T13:00:00.123Z');
  const { id } = await client.scholarship.create({
    data: { title: 'Test award', providerName: 'Fixture', websiteUrl: 'https://example.edu' },
  });
  const update = (deadline, deadlinePrecision) =>
    client.scholarship.update({ where: { id }, data: { deadline, deadlinePrecision } });
  for (const [date, precision] of [
    [midnight, 'DATE_ONLY'], [midnight, 'EXACT'], [timed, 'EXACT'], [timed, null],
  ]) {
    await update(date, precision);
    const row = await client.scholarship.findUniqueOrThrow({ where: { id } });
    assert.deepEqual(row.deadline, date);
    assert.equal(row.deadlinePrecision, precision);
  }
  for (const [date, precision] of [[null, 'EXACT'], [null, 'DATE_ONLY'], [timed, 'DATE_ONLY']]) {
    await assert.rejects(update(date, precision), /scholarships_deadline_precision_check/);
  }
  const cleared = await update(null, null);
  assert.equal(cleared.deadline, null);
  assert.equal(cleared.deadlinePrecision, null);
}

verify().finally(() => client.$disconnect());
