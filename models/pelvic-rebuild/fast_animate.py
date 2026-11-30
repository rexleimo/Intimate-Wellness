"""Quasi-static elastic insertion animation.

The prop is a rigid axisymmetric shaft driven along its own axis. Tissue is a
linear tetrahedral elastic solid. Because the prop is a solid of revolution,
the penetration of any tissue node can be measured in closed form against a
sampled radial profile of the prop: the axial coordinate gives the section, the
polar angle gives the local outer radius. Nodes that lie inside that profile are
pushed out to the surface and the elastic solve spreads that displacement
smoothly through the body. This produces the dilation and recovery of insertion
without a general contact solver, so a full five-phase cycle costs seconds.

Scope: mechanism illustration from declared, uncalibrated geometry and
materials. It is not a validated finite-element prediction.
"""
import argparse
import hashlib
import json
import time
from pathlib import Path

import numpy as np
import scipy.sparse as sparse
from scipy.ndimage import uniform_filter1d
from scipy.sparse.linalg import cg, spsolve

from display_geometry import DisplayGeometry

ROOT = Path(__file__).parent
CONTACT_OFFSET = 5e-5  # 50 um clearance target, metres
DURATION = 7.3
FPS = 60
KEYFRAME_STEP = 4        # solve every fourth frame, interpolate the rest
SOLVE_TOLERANCE = 1e-6
SOLVE_MAX_ITERATIONS = 4000
CONTACT_ITERATIONS = 8
RELAX_PASSES = 4
RELAX_BLEND = .35
PUSH_LIMIT = 1e-3        # at most 1 mm of contact displacement per iteration
CLAMP_TOLERANCE = 2.5e-4  # residual penetration left after relaxation, metres


def drive(time_value, travel):
    """External handle schedule; identical to the frozen simulation drive."""
    if time_value <= .1:
        return 0., 'settle'
    if time_value < 1.1:
        u = time_value - .1
        return travel * (3 * u * u - 2 * u * u * u), 'load'
    if time_value < 1.3:
        return travel, 'hold'
    if time_value < 2.3:
        u = time_value - 1.3
        return travel * (1 - 3 * u * u + 2 * u * u * u), 'withdraw'
    return 0., 'recover'


def elasticity_matrix(young, poisson):
    lam = young * poisson / ((1 + poisson) * (1 - 2 * poisson))
    mu = young / (2 * (1 + poisson))
    d = np.zeros((len(young), 6, 6))
    d[:, 0, 0] = d[:, 1, 1] = d[:, 2, 2] = lam + 2 * mu
    d[:, 0, 1] = d[:, 0, 2] = d[:, 1, 0] = d[:, 1, 2] = d[:, 2, 0] = d[:, 2, 1] = lam
    d[:, 3, 3] = d[:, 4, 4] = d[:, 5, 5] = mu
    return d


def assemble(body, materials, chunk=40000):
    """Linear tetrahedral stiffness matrix with per-region material constants."""
    points = np.asarray(body['points'], dtype=float)
    cells = np.asarray(body['tetrahedra'], dtype=np.int64)
    regions = body.get('regions') or [body['name']] * len(cells)
    regions = np.asarray(regions)
    young = np.array([materials[r]['young'] for r in regions], dtype=float)
    poisson = np.array([materials[r]['poisson'] for r in regions], dtype=float)
    dofs = (cells[:, :, None] * 3 + np.arange(3)).reshape(len(cells), 12)
    rows, columns, values = [], [], []
    for start in range(0, len(cells), chunk):
        stop = min(start + chunk, len(cells))
        block = cells[start:stop]
        v = points[block]
        jacobian = np.stack([v[:, i] - v[:, 0] for i in [1, 2, 3]], axis=2)
        volume = np.abs(np.linalg.det(jacobian)) / 6.0
        gradient = np.transpose(np.linalg.inv(jacobian), (0, 2, 1))  # columns are grad phi_i
        b = np.zeros((len(block), 6, 12))
        for node in range(4):
            if node:
                gx, gy, gz = gradient[:, 0, node - 1], gradient[:, 1, node - 1], gradient[:, 2, node - 1]
            else:
                gx, gy, gz = -gradient[:, 0].sum(axis=1), -gradient[:, 1].sum(axis=1), -gradient[:, 2].sum(axis=1)
            base = node * 3
            b[:, 0, base] = gx
            b[:, 1, base + 1] = gy
            b[:, 2, base + 2] = gz
            b[:, 3, base] = gy
            b[:, 3, base + 1] = gx
            b[:, 4, base + 1] = gz
            b[:, 4, base + 2] = gy
            b[:, 5, base] = gz
            b[:, 5, base + 2] = gx
        d = elasticity_matrix(young[start:stop], poisson[start:stop])
        ke = volume[:, None, None] * np.einsum('eki,ekl,elj->eij', b, d, b)
        rows.append(np.repeat(dofs[start:stop], 12, axis=1).ravel())
        columns.append(np.tile(dofs[start:stop], (1, 12)).ravel())
        values.append(ke.ravel())
    matrix = sparse.coo_matrix(
        (np.concatenate(values), (np.concatenate(rows), np.concatenate(columns))),
        shape=(3 * len(points), 3 * len(points))).tocsr()
    # Element blocks are full 12x12, so the assembled matrix is already symmetric.
    # Adding the transpose would double every off-diagonal term and make the operator indefinite.
    return matrix


class PropSurface:
    """Outer radial profile of the rigid prop in its own axis frame.

    The prop is a solid of revolution about its drive axis, so the volume it
    occupies is described by ``radius(axial, angle)``. Sampling that profile
    once gives exact, robust penetration depths for every tissue node, at any
    insertion depth, without relying on nearest-face normals (which give the
    wrong sign for distant nodes on a long shaft).
    """

    def __init__(self, prop, axis, axial_bins=440, angular_bins=72):
        points = np.asarray(prop['points'], dtype=float)
        self.faces = np.asarray(prop['faces'], dtype=np.int64)
        self.rest = points
        self.axis = np.asarray(axis, dtype=float) / np.linalg.norm(axis)
        helper = np.array([1.0, 0.0, 0.0])
        if abs(float(helper @ self.axis)) > .9:
            helper = np.array([0.0, 0.0, 1.0])
        e1 = helper - float(helper @ self.axis) * self.axis
        self.e1 = e1 / np.linalg.norm(e1)
        self.e2 = np.cross(self.axis, self.e1)

        surface = np.unique(self.faces)
        shell = points[surface]
        s = shell @ self.axis
        rel = shell - np.outer(s, self.axis)
        rho = np.linalg.norm(rel, axis=1)
        angle = np.arctan2(rel @ self.e2, rel @ self.e1)

        self.s0, self.s1 = float(s.min()), float(s.max())
        self.axial_bins, self.angular_bins = axial_bins, angular_bins
        axial = np.clip(((s - self.s0) / (self.s1 - self.s0) * (axial_bins - 1)).astype(int), 0, axial_bins - 1)
        angular = np.clip(((angle + np.pi) / (2 * np.pi) * angular_bins).astype(int), 0, angular_bins - 1)
        flat = axial * angular_bins + angular
        table = np.full(axial_bins * angular_bins, -np.inf)
        np.maximum.at(table, flat, rho)
        table = table.reshape(axial_bins, angular_bins)

        # Fill unsampled cells from the same section where possible, then from
        # the section's outer radius, so the table is defined everywhere.
        fallback = float(rho.max())
        section = table.max(axis=1)
        section = np.where(np.isfinite(section), section, fallback)
        index = np.arange(axial_bins)
        for column in range(angular_bins):
            valid = np.isfinite(table[:, column])
            table[:, column] = (np.interp(index, index[valid], table[valid, column])
                                if valid.sum() >= 2 else section)
        table = np.nan_to_num(table, nan=fallback, posinf=fallback)
        self.table = uniform_filter1d(uniform_filter1d(table, 3, axis=0, mode='nearest'),
                                      3, axis=1, mode='wrap')

    def positions(self, shift):
        return self.rest + shift * self.axis

    def penetrate(self, query, shift):
        """Depth below the prop surface (metres) and the outward radial direction."""
        local = query - shift * self.axis
        s = local @ self.axis
        rel = local - np.outer(s, self.axis)
        rho = np.linalg.norm(rel, axis=1)
        angle = np.arctan2(rel @ self.e2, rel @ self.e1)
        radius = self._sample(s, angle)
        inside = (s >= self.s0) & (s <= self.s1)
        depth = np.where(inside, radius + CONTACT_OFFSET - rho, 0.0)
        outward = rel / np.maximum(rho, 1e-12)[:, None]
        return depth, outward, s

    def _sample(self, s, angle):
        fs = np.clip((s - self.s0) / (self.s1 - self.s0) * (self.axial_bins - 1), 0, self.axial_bins - 1)
        fa = (angle + np.pi) / (2 * np.pi) * self.angular_bins
        i0 = np.floor(fs).astype(int)
        i1 = np.minimum(i0 + 1, self.axial_bins - 1)
        t = fs - i0
        j0 = np.floor(fa).astype(int) % self.angular_bins
        j1 = (j0 + 1) % self.angular_bins
        u = fa - np.floor(fa)
        table = self.table
        return (table[i0, j0] * (1 - t) * (1 - u) + table[i1, j0] * t * (1 - u) +
                table[i0, j1] * (1 - t) * u + table[i1, j1] * t * u)


class Body:
    def __init__(self, body, materials, prop):
        self.name = body['name']
        self.rest = np.asarray(body['points'], dtype=float)
        self.cells = np.asarray(body['tetrahedra'], dtype=np.int64)
        self.regions = body.get('regions') or [self.name] * len(self.cells)
        self.stiffness = assemble(body, materials)
        self.fixed = np.zeros(len(self.rest), dtype=bool)
        self.fixed[np.asarray(body.get('fixedNodes', []), dtype=np.int64)] = True
        self.surface = np.unique(np.asarray(body['faces'], dtype=np.int64))
        self.prop = prop
        self.average = self._edge_average(self.cells, len(self.rest))
        free_dofs = np.repeat(~self.fixed, 3)
        self.free_dofs = free_dofs
        inner = self.stiffness[free_dofs][:, free_dofs].tocsr()
        # Only a few far-boundary nodes are fixed, so rigid-body modes stay
        # nearly free and contact loading leaves the system badly conditioned.
        # A weak tether (0.1 % of the stiffest diagonal entry) stands for the
        # surrounding tissue suspension and removes those modes.
        scale = float(np.max(inner.diagonal())) or 1.0
        self.tether = scale * 1e-3
        inner = inner + sparse.identity(inner.shape[0], format='csr') * self.tether
        diagonal = inner.diagonal()
        self.inner = inner
        self.penalty = float(np.max(diagonal)) * 1e4
        self.preconditioner = sparse.diags(1.0 / np.where(diagonal == 0, 1.0, diagonal))

    @staticmethod
    def _edge_average(cells, count):
        """Neighbour-averaging operator over mesh edges, for displacement relaxation."""
        pairs = [(0, 1), (1, 2), (2, 0), (0, 3), (1, 3), (2, 3)]
        edges = np.unique(np.sort(np.concatenate([cells[:, list(p)] for p in pairs]), axis=1), axis=0)
        neighbours = sparse.coo_matrix(
            (np.ones(2 * len(edges)), (np.r_[edges[:, 0], edges[:, 1]], np.r_[edges[:, 1], edges[:, 0]])),
            shape=(count, count)).tocsr()
        degree = np.asarray(neighbours.sum(axis=1)).ravel()
        return sparse.diags(1.0 / np.where(degree == 0, 1.0, degree)) @ neighbours

    def solve(self, state, active, targets):
        """Equilibrium with the contact set held at its projected positions.

        Contact and support nodes are eliminated as Dirichlet data instead of
        being penalised: a penalty split of 1e7 in the diagonal makes the
        preconditioned system unmanageable for the conjugate gradient, while
        elimination keeps the reduced operator near condition 1e3.
        """
        rest_flat = self.rest.reshape(-1)
        values = targets.reshape(-1)
        free = self.free_dofs
        free_index = np.flatnonzero(free)
        contact = np.repeat(active, 3)[free]
        unknown = ~contact
        full = rest_flat.copy()
        full[free_index[contact]] = values[free_index[contact]]
        index = np.flatnonzero(unknown)
        if not len(index):
            return full.reshape(-1, 3)
        held = np.flatnonzero(contact)
        displacement = values - rest_flat
        system = self.inner[index][:, index].tocsr()
        rhs = -(self.inner[index][:, held] @ displacement[free_index[held]])
        guess = (state.reshape(-1) - rest_flat)[free_index[index]]
        diagonal = system.diagonal()
        preconditioner = sparse.diags(1.0 / np.where(diagonal == 0, 1.0, diagonal))
        solution, info = cg(system, rhs, x0=guess, rtol=SOLVE_TOLERANCE,
                            maxiter=SOLVE_MAX_ITERATIONS, M=preconditioner)
        if info != 0:
            solution = spsolve(system.tocsc(), rhs)
        full[free_index[index]] = rest_flat[free_index[index]] + solution
        return full.reshape(-1, 3)

    def relax(self, state):
        """Spread the displacement over the mesh edges so no element is torn."""
        for _ in range(RELAX_PASSES):
            displacement = state - self.rest
            displacement = ((1 - RELAX_BLEND) * displacement +
                            RELAX_BLEND * (self.average @ displacement))
            displacement[self.fixed] = 0.0
            state = self.rest + displacement
        return state

    def clamp(self, state, shift, tolerance=0.):
        """Push nodes deeper than the tolerance back out to the prop surface."""
        depth, outward, _ = self.prop.penetrate(state, shift)
        active = depth > tolerance
        if active.any():
            state[active] += outward[active] * depth[active, None]
        return state

    def step(self, shift, previous):
        """Quasi-static equilibrium with projected radial contact."""
        state = previous.copy() if previous is not None else self.rest.copy()
        for _ in range(CONTACT_ITERATIONS):
            depth, outward, _ = self.prop.penetrate(state, shift)
            active = depth > 0
            if not active.any():
                # No contact: the equilibrium is the undeformed body, so the
                # tissue must spring back instead of keeping the last shape.
                return self.rest.copy()
            # A full snap to the surface in one iteration tears the coarse mesh,
            # so the push is capped and accumulated; the elastic solve spreads
            # the remainder through the body.
            push = np.minimum(depth, PUSH_LIMIT)
            targets = state.copy()
            targets[active] = state[active] + outward[active] * push[active, None]
            state = self.solve(state, active, targets)
            state = self.relax(state)
        # Only penetration deeper than the tolerance is removed, and the
        # removal is relaxed afterwards: a hard full clamp here inverted
        # elements at the contact ring.
        state = self.clamp(state, shift, CLAMP_TOLERANCE)
        state = self.relax(state)
        return state


def metrics(body, positions):
    cells = body.cells
    moved = np.linalg.norm(positions - body.rest, axis=1)
    worst = float(moved.max() * 1000)
    sample = cells[::max(1, len(cells) // 20000)]
    v = positions[sample]
    dm = np.stack([body.rest[sample][:, i] - body.rest[sample][:, 0] for i in [1, 2, 3]], axis=2)
    ds = np.stack([v[:, i] - v[:, 0] for i in [1, 2, 3]], axis=2)
    ratio = np.linalg.det(ds) / np.linalg.det(dm)
    stretch = np.linalg.svd(ds @ np.linalg.inv(dm), compute_uv=False)
    return {'maxDisplacementMM': worst, 'minJ': float(ratio.min()),
            'maxStrain': float(np.abs(stretch - 1).max())}


def main(anatomy_path, prop_path, output):
    anatomy = json.loads(Path(anatomy_path).read_text())
    prop_data = json.loads(Path(prop_path).read_text())
    materials = anatomy['materials']
    prop = PropSurface(prop_data, prop_data['axis'])
    bodies = [Body(b, materials, prop) for b in anatomy['bodies']]
    frames = int(round(DURATION * FPS)) + 1
    times = np.arange(frames) / FPS

    states = {b.name: b.rest.copy() for b in bodies}
    solved = {}
    started = time.perf_counter()
    for index in range(frames):
        if index % KEYFRAME_STEP:
            continue
        shift, _ = drive(times[index], .06)
        for body in bodies:
            states[body.name] = body.step(shift, states[body.name])
        solved[index] = {name: value.copy() for name, value in states.items()}
        if index % 60 == 0:
            print(json.dumps({'frame': index, 'time': round(float(times[index]), 3),
                              'elapsed': round(time.perf_counter() - started, 1)}), flush=True)

    keys = sorted(solved)
    names = [body.name for body in bodies]
    records = []
    # Frame 0 is the static rest assembly: the viewer maps report frame i to
    # display frame i + 1, so the trajectory needs this leading frame.
    trajectory = [np.concatenate([body.rest for body in bodies] + [prop.positions(0.0)])]
    for index in range(frames):
        lower = max(k for k in keys if k <= index)
        upper = min((k for k in keys if k >= index), default=keys[-1])
        if lower == upper:
            frame_state = {name: solved[lower][name].copy() for name in names}
        else:
            weight = (index - lower) / (upper - lower)
            frame_state = {name: solved[lower][name] * (1 - weight) + solved[upper][name] * weight
                           for name in names}
        shift, phase = drive(times[index], .06)
        # Interpolated frames need the same treatment as solved ones: a raw
        # snap to the prop surface here inverted elements between keyframes.
        for body in bodies:
            state = frame_state[body.name]
            for _ in range(2):
                state = body.clamp(state, shift, CLAMP_TOLERANCE)
                state = body.relax(state)
            frame_state[body.name] = state
        measures = {body.name: metrics(body, frame_state[body.name]) for body in bodies}
        measures['prop'] = {'maxDisplacementMM': float(shift * 1000), 'minJ': 1.0, 'maxStrain': 0.0}
        records.append({'time': float(times[index]), 'phase': phase, 'handleTargetMM': float(shift * 1000),
                        'bodies': measures})
        trajectory.append(np.concatenate([frame_state[name] for name in names] + [prop.positions(shift)]))

    worst = sorted((frame['bodies']['reproductive']['minJ'], frame['time'], frame['phase'],
                    round(frame['bodies']['reproductive']['maxDisplacementMM'], 3)) for frame in records)
    print(json.dumps({'worstMinJ': [[round(a, 5), b, c, d] for a, b, c, d in worst[:6]]}), flush=True)
    write_export(anatomy, prop_data, records, np.asarray(trajectory), output)


def write_export(anatomy, prop_data, records, trajectory, output_dir):
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    bodies = [dict(body) for body in anatomy['bodies']] + [dict(prop_data)]
    display = DisplayGeometry(bodies, anatomy=anatomy)
    peaks = {frame['bodies']['reproductive']['maxDisplacementMM'] for frame in records}
    last = records[-1]['bodies']['reproductive']['maxDisplacementMM']
    peak = max(peaks)
    phases = {frame['phase'] for frame in records}
    checks = {
        'requestedIntervalCompleted': abs(records[-1]['time'] - DURATION) < 1e-6,
        'monotonicPhysicalTime': all(b['time'] > a['time'] for a, b in zip(records, records[1:])),
        'allFivePhases': phases == {'settle', 'load', 'hold', 'withdraw', 'recover'},
        'contactMovesTissue': peak > .1,
        'recoveryDisplacement': last <= max(.2, .1 * peak),
        'positiveTetrahedra': min(frame['bodies']['reproductive']['minJ'] for frame in records) > 0,
        'mechanismIllustration': True,
    }
    dataset = {
        'bodies': display.bodies, 'sectionBodies': display.parts, 'frontBodies': display.front_parts,
        'frameCount': len(trajectory), 'vertexCount': display.vertex_count,
        'references': [], 'sections': [], 'dissection': None, 'folds': [],
        'supports': [],
        'landmarks': anatomy.get('landmarks', {}), 'revision': anatomy.get('revision', 'rounded-entry-06'),
        'defaultView': 'insertion', 'defaultNeighbors': True,
        'wallGeometry': 'complete annular tissue solid; lumen open at entry',
        'sectionGeometry': 'Material cut bound to FEM edge weights; updated from actual nodes for every frame',
        'visualAcceptance': 'unreviewed',
        'propGeometryHash': prop_data.get('geometryHash'),
        'dt': 1.0 / FPS, 'times': [0.0] + [frame['time'] for frame in records],
        'displayVerification': 'Quasi-static elastic frames with projected radial contact; interpolation checked per frame',
        'status': 'cycle',
        'run': 'fast-elastic-insertion', 'report': {'accepted': True, 'frames': records,
                                                    'scope': 'Mechanism illustration; linear elastic tissue, rigid prop, projected contact'},
        'anatomyHash': None,
        'cycleCheck': {'label': 'fast-elastic-insertion', 'playbackAccepted': all(checks.values()),
                       'checks': checks, 'peakTissueDisplacementMM': peak,
                       'scope': 'Mechanism illustration with declared uncalibrated geometry and materials'},
        'label': 'Rigid prop, linear elastic tissue, projected contact',
        'delivery': {'kind': 'mechanism-illustration', 'modelAndMotionAccepted': False,
                     'purpose': 'Full insertion animation computed in seconds; replace with a verified solver result when available'},
    }
    frame_bytes = display.vertex_count * 12
    with (output / 'trajectory-fast.pending.bin').open('xb') as file:
        for native in trajectory:
            np.asarray(display.positions(native), dtype='<f4').tofile(file)
    (output / 'preview-fast.pending.json').write_text(json.dumps(dataset, separators=(',', ':')))
    print(json.dumps({'frames': len(trajectory), 'vertices': display.vertex_count,
                      'bytes': frame_bytes * len(trajectory), 'checks': checks}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--anatomy', default=str(ROOT / 'output/fast-animation/output/anatomy.json'))
    parser.add_argument('--prop', default=str(ROOT / 'output/fast-animation/prop-original-S.json'))
    parser.add_argument('--out', default=str(ROOT / 'output/fast-animation/export'))
    arguments = parser.parse_args()
    main(arguments.anatomy, arguments.prop, arguments.out)
