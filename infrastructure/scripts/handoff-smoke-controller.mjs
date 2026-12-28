// Synthetic approval only. Never use the smoke fixture to authorize a student.
import { createInterface } from 'node:readline';
import { controlHandoff } from './handoff-controller.mjs';

const [journal, project, assignment, container] = process.argv.slice(2);
if (!/^scholaris-browser-check-\d+$/.test(project)) throw new Error('Disposable project required');
const lines = createInterface({ input: process.stdin });
let connected = true;
lines.once('close', () => { connected = false; });
const handle = await controlHandoff({
  journal, project, assignment, container, expiresAt: Date.now() + 90000,
}, async id => connected && id === assignment);
try {
  console.log('READY');
  const command = await Promise.race([lines[Symbol.asyncIterator]().next(), handle.completed]);
  if (command.value === 'stop') await handle.destroy(assignment);
  else await handle.revoke();
  console.log('REMOVED ' + await handle.completed);
} finally {
  lines.close();
  process.stdin.destroy();
}
