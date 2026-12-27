import { PilotSupervisor } from '../src/browser/supervised-browser.js';

const [root, assignment] = process.argv.slice(2);
const watch = await new PilotSupervisor(root).start(assignment, new Date(Date.now() + 90_000));
const browser = await watch.pool.getBrowser();
const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
await page.setContent('<input type="password">');
process.once('disconnect', () => process.exit(1));
process.send!('ready');
