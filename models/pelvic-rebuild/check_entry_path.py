"""Identify the first rigid approach collision before running deformable insertion."""
import json
from pathlib import Path
import ipctk
import numpy as np
from mesh_checks import collision_mesh, CCD_TOLERANCE, MINIMUM_SEPARATION

ROOT = Path(__file__).parent


def check():
    anatomy = json.loads((ROOT / 'output/anatomy.json').read_text())
    prop = json.loads((ROOT / 'output/prop-original-S.json').read_text())
    travel = .06
    entries = []
    for body in anatomy['bodies']:
        mesh, start = collision_mesh([body, prop])
        end = start.copy()
        end[len(body['points']):] += travel*np.asarray(prop['axis'])
        fraction = float(ipctk.compute_collision_free_stepsize(
            mesh, mesh.vertices(start), mesh.vertices(end), min_distance=MINIMUM_SEPARATION,
            narrow_phase_ccd=ipctk.TightInclusionCCD(CCD_TOLERANCE, 10000000, 1.)))
        entries.append({'body': body['name'], 'firstApproachTravelMM': fraction*travel*1000,
                        'contactWithinApproach': fraction < 1})
    first = min(entries, key=lambda entry: entry['firstApproachTravelMM'])
    result = {'approachTravelMM': travel*1000, 'firstBody': first['body'],
              'passed': first['body'] == 'reproductive' and first['contactWithinApproach'],
              'pairs': entries,
              'scope': 'Rigid approach against undeformed anatomy only; does not validate loaded motion'}
    (ROOT / 'output/entry-path-check.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
    return result


if __name__ == '__main__':
    if not check()['passed']:
        raise SystemExit(1)
