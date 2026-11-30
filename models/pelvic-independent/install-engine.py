"""Isolate the corrected native solver from the preserved 3.9 diagnostic environment."""
import subprocess
import venv
from pathlib import Path

root = Path(__file__).resolve().parent
environment = root / '.venv4'
venv.EnvBuilder(with_pip=True).create(environment)
subprocess.run([str(environment / 'Scripts/python.exe'), '-m', 'pip', 'install',
                '-r', str(root / 'requirements.txt')], check=True)
