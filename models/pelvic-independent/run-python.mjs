import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const folder = fileURLToPath(new URL('./', import.meta.url));
const python = fileURLToPath(new URL('.venv4/Scripts/python.exe', import.meta.url));
const args = process.argv.slice(2), coarse = args.includes('--coarse');
const result = spawnSync(python, args.filter(arg => arg !== '--coarse'), { cwd: folder, stdio: 'inherit',
  env: { ...process.env, PYTHONUNBUFFERED: '1', PELVIC_MODEL_OUTPUT: fileURLToPath(new URL(coarse ? 'output/coarse/' : 'output/', import.meta.url)) } });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
