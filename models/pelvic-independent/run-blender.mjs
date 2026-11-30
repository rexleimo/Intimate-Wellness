import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const script = process.argv.includes('--loading-failure') ? 'inspect-sofa-loading-failure.py'
  : process.argv.includes('--audit') ? 'audit.py' : 'render.py';
const file = fileURLToPath(new URL(script, import.meta.url));
const result = spawnSync('C:/Program Files/Blender Foundation/Blender 4.2/blender.exe',
  ['--background', '--factory-startup', '--python-exit-code', '1', '--python', file, '--', ...process.argv.slice(2)], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
