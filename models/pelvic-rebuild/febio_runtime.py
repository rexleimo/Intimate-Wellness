"""Run a verified FEBio build with task-local DLLs and durable process evidence."""
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).parent/'output/febio-material-capability'
DEFAULT_REPORT = ROOT/'build-report.json'


@dataclass(frozen=True)
class FebioRuntime:
    binary: Path
    commit: str
    build_report: Path
    runtime_bin: Path | None = None

    @classmethod
    def from_report(cls, report_path=DEFAULT_REPORT):
        report_path = Path(report_path).resolve()
        report = json.loads(report_path.read_text())
        if not report['passed']:
            raise ValueError(f'Build did not pass: {report_path}')
        binary = Path(report['binary'])
        if not binary.is_file():
            raise FileNotFoundError(f'Verified native binary is missing: {binary}')
        digest = hashlib.sha256(binary.read_bytes()).hexdigest()
        if report.get('binarySHA256', digest) != digest:
            raise ValueError('Native binary differs from its build report')
        runtime_bin = Path(report['runtimeBinDirectory']) if report.get('runtimeBinDirectory') else None
        if runtime_bin is not None and not runtime_bin.is_dir():
            raise FileNotFoundError(f'Task-local native DLL directory is missing: {runtime_bin}')
        return cls(binary, report['commit'], report_path, runtime_bin)

    def run(self, folder, input_name, timeout=180, *, checkpoint=False, restart=False):
        folder = Path(folder)
        command = [str(self.binary), '-r' if restart else '-i', input_name, '-o', 'solver.log', '-p', 'state.xplt',
                   '-noconfig', '-nosplash']
        if checkpoint:
            command += ['-dump', 'state.dmp']
        environment = os.environ.copy()
        environment.setdefault('OMP_NUM_THREADS', '4')
        environment.setdefault('MKL_NUM_THREADS', '4')
        if self.runtime_bin is not None:
            environment['PATH'] = str(self.runtime_bin)+os.pathsep+environment.get('PATH', '')
        evidence = {'command': command, 'buildReport': str(self.build_report), 'upstreamCommit': self.commit,
                    'binarySHA256': hashlib.sha256(self.binary.read_bytes()).hexdigest(),
                    'inputSHA256': hashlib.sha256((folder/input_name).read_bytes()).hexdigest(),
                    'runtimeBinDirectory': str(self.runtime_bin) if self.runtime_bin else None,
                    'threads': {name: environment[name] for name in ['OMP_NUM_THREADS', 'MKL_NUM_THREADS']},
                    'startedUTC': datetime.now(timezone.utc).isoformat(), 'completed': False}
        process_path = folder/'backend-process.json'
        process_path.write_text(json.dumps(evidence, indent=2))
        try:
            with (folder/'console.log').open('wb') as log:
                result = subprocess.run(command, cwd=folder, env=environment, stdin=subprocess.DEVNULL,
                                        stdout=log, stderr=subprocess.STDOUT, timeout=timeout)
            evidence.update({'completed': True, 'exitCode': result.returncode})
            console = (folder/'console.log').read_text(errors='replace')
            match = re.search(r'Default linear solver:\s*(\S+)', console)
            evidence['linearSolverObserved'] = match[1] if match else None
            return result
        except subprocess.TimeoutExpired as error:
            evidence.update({'timedOut': True, 'timeoutSeconds': timeout})
            raise RuntimeError(f'Native process timed out; evidence retained in {folder}') from error
        finally:
            evidence['endedUTC'] = datetime.now(timezone.utc).isoformat()
            process_path.write_text(json.dumps(evidence, indent=2))
