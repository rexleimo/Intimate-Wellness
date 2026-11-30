import { spawnSync } from 'node:child_process';

const result = spawnSync('C:/Program Files/Blender Foundation/Blender 4.2/blender.exe',
  ['--background', '--factory-startup', '--python-exit-code', '1', '--python',
    process.argv.includes('--audit') ? 'scripts/blender/audit-authored-pelvic-model.py' : 'scripts/blender/build-authored-pelvic-model.py'], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
