"""Read a fixed committed prefix for diagnostics without creating an acceptance report."""
import json
from trajectory_store import read_trajectory
from resume_state import validate_journal


def diagnostic_snapshot(folder, committed_prefix=False):
    if not committed_prefix:
        return json.loads((folder / 'report.json').read_text()), read_trajectory(folder)
    metadata = folder / 'run.json'
    if not metadata.exists():
        metadata = folder / 'report.json'
    report = json.loads(metadata.read_text())
    positions = read_trajectory(folder, committed_only=True)
    with (folder / 'frames.ndjson').open(encoding='utf-8') as journal:
        records = [json.loads(journal.readline()) for _ in range(len(positions))]
    validate_journal(records)
    report['frames'] = [record['frame'] for record in records[1:]]
    report['accepted'] = False
    report['diagnosticOnly'] = True
    report['committedFrameCount'] = len(positions)
    return report, positions
