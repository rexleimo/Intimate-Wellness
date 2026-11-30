import { readFile, writeFile } from 'node:fs/promises';

const folder = 'C:/Users/Administrator/AppData/Local/Temp/opencode';
const reports = [];
for (const variant of ['batch', 'batch-bone', 'energy-capped', 'energy-guard']) {
  const data = JSON.parse(await readFile(`${folder}/nswt-v16-replay-${variant}.json`, 'utf8'));
  const rows = data.projections ?? [];
  const trialStarts = rows.flatMap((row, index) => row.iteration === 0 ? [index] : []);
  const ranges = trialStarts.length ? trialStarts : [0, 48, 96, 144];
  const summarize = row => row && Object.fromEntries(Object.entries(row).filter(([key]) => !['errors', 'material'].includes(key)));
  reports.push({ variant, milliseconds: data.milliseconds, requested: data.requested, advance: data.advance, limit: data.limit,
    returnedResidual: data.residual, projectionCount: rows.length,
    trials: data.trials,
    stages: data.iterations?.map(row => ({ stage: row.stage, iteration: row.iteration, residual: row.errors.residual,
      wall: row.errors.wallResidual, bone: row.errors.boneResidual, rod: row.rod, strain: row.strain })),
    ranges: ranges.filter(start => start < rows.length).map((start, index) => {
      const part = rows.slice(start, ranges[index + 1] ?? rows.length);
      return { start, count: part.length, first: summarize(part[0]), last: summarize(part.at(-1)),
        lastErrors: part.at(-1)?.errors, converged: part.filter(row => row.converged || row.linearConverged).length,
        minFraction: Math.min(...part.map(row => row.fraction ?? 1)),
        minLinearResidual: Math.min(...part.map(row => row.linearResidual ?? row.primal ?? Infinity)),
        maxMovement: Math.max(...part.map(row => row.maximum ?? 0)) };
    }) });
}
const prefix = JSON.parse(await readFile(`${folder}/nswt-energy-prefix-energy-bone-guard.json`, 'utf8'));
const trace = JSON.parse(await readFile(`${folder}/nswt-energy-prefix-energy-bone-guard-trace.json`, 'utf8'));
reports.push({ variant: prefix.variant, status: prefix.status, frames: prefix.frames, last: prefix.rows.at(-1),
  trace: trace.map(row => ({ iteration: row.iteration, movement: row.maximum, fraction: row.fraction, converged: row.linearConverged,
    primal: row.primal, dual: row.dual, residual: row.errors.residual, bone: row.errors.boneResidual, rod: row.rod, strain: row.strain })) });
await writeFile(`${folder}/nswt-projection-summary.json`, JSON.stringify(reports, null, 2));
console.log(JSON.stringify(reports.map(({ stages, trace, ...report }) => ({ ...report,
  stages: stages?.filter(row => row.stage !== 'batch'), traceStart: trace?.slice(0, 3), traceEnd: trace?.slice(-3),
  traceBoundaries: trace?.flatMap((row, index) => row.iteration === 0 ? [{ index, before: trace[index - 1], after: row }] : []) }))));
