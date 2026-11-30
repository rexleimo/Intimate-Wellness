import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';

const root = new URL('../', import.meta.url);
if (process.argv.includes('--help')) {
  console.log('Usage: precompute-pelvic-timelines.mjs [family|family-size ...] [--step-ms=300000] [--list]');
  process.exit(0);
}
for (const value of process.argv.slice(2)) if (value.startsWith('--') && value !== '--list' && !value.startsWith('--step-ms=')) {
  throw new Error(`Unknown option: ${value}`);
}
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(await readFile(new URL('public/models/pelvic-molds.glb', root))).buffer));
const requested = process.argv.slice(2).filter(value => !value.startsWith('--'));
const budget = process.argv.find(value => value.startsWith('--step-ms=')) ?? '--step-ms=300000';
const targets = Object.entries(catalog).flatMap(([family, load]) => [...load().keys()].map(size => ({ family, size, spec: `${family}-${size}` })))
  .filter(({ family, spec }) => !requested.length || requested.some(value => value === spec || value === family));
if (!targets.length) throw new Error(`No matching pelvic catalogue entries: ${requested.join(', ')}`);
if (process.argv.includes('--list')) {
  console.log(JSON.stringify({ targets, budget, installation: 'only after numerical and independent geometry acceptance' }, null, 2));
  process.exit(0);
}

/** Run the same numerical/independent-geometry gates used for manual acceptance. */
function run(script, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--experimental-transform-types', script, ...args], {
      cwd: fileURLToPath(root), stdio: ['ignore', 'pipe', 'inherit'],
    });
    let pending = '', report;
    child.stdout.on('data', chunk => {
      process.stdout.write(chunk);
      pending += chunk.toString();
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end); pending = pending.slice(end + 1);
        try { const value = JSON.parse(line); if (value.output) report = value.output; } catch { /* Human-readable diagnostics. */ }
      }
    });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(report) : reject(new Error(`${script} failed with exit code ${code}`)));
  });
}

for (const { family, size, spec } of targets) {
  const report = await run('scripts/verify-pelvic-coupled.mjs', [family, size, '300', budget]);
  if (!report) throw new Error(`${spec}: numerical verifier did not produce a report`);
  await run('scripts/verify-pelvic-candidate.mjs', [report, '--install']);
  console.log(JSON.stringify({ spec, report, numericalAndGeometryAccepted: true, visualAcceptance: 'PENDING' }));
}
