"""Qualitative 2D flexible-rod test bench. Coordinates are meters; no force calibration."""

from math import hypot, sin, sqrt


FRAMES = 112
SEGMENTS = 40
SUBSTEPS = 5
PAD_CENTER = (0.022, 0.066)
PAD_HALF = (0.225, 0.047)
PAD_RADIUS = 0.026
AXIS = (0.24, -sqrt(1 - 0.24 ** 2))
BASE = (-0.168, 0.643)


def pad_distance(x, z):
    """Signed distance and outward normal of the rounded test block in its side view."""
    dx, dz = x - PAD_CENTER[0], z - PAD_CENTER[1]
    sx, sz = (-1 if dx < 0 else 1), (-1 if dz < 0 else 1)
    qx = abs(dx) - (PAD_HALF[0] - PAD_RADIUS)
    qz = abs(dz) - (PAD_HALF[1] - PAD_RADIUS)
    px, pz = max(qx, 0), max(qz, 0)
    outside = hypot(px, pz)
    distance = outside + min(max(qx, qz), 0) - PAD_RADIUS
    if outside:
        return distance, sx * px / outside, sz * pz / outside
    return (distance, sx, 0) if qx > qz else (distance, 0, sz)


def eased(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


def travel(frame):
    return 0.242 * eased((frame - 9) / 43) * (1 - eased((frame - 67) / 32))


def constrain(a, b, target, wa, wb, strength):
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = hypot(dx, dz)
    if not length or wa + wb == 0:
        return
    scale = strength * (length - target) / (length * (wa + wb))
    a[0] += dx * scale * wa
    a[1] += dz * scale * wa
    b[0] -= dx * scale * wb
    b[1] -= dz * scale * wb


def simulate(length, radii):
    assert len(radii) == SEGMENTS + 1
    spacing = length / SEGMENTS
    positions = [[BASE[a] + AXIS[a] * n * spacing for a in (0, 1)] for n in range(SEGMENTS + 1)]
    previous = [p[:] for p in positions]
    free = [0, 0] + [1] * (SEGMENTS - 1)
    frames = []
    for frame in range(1, FRAMES + 1):
        for tick in range(SUBSTEPS):
            advance = travel(frame - 1 + (tick + 1) / SUBSTEPS)
            for n, (p, before) in enumerate(zip(positions, previous)):
                if n < 2:
                    p[:] = [BASE[a] + AXIS[a] * (advance + n * spacing) for a in (0, 1)]
                    continue
                old_x, old_z = p
                p[0] += 0.73 * (old_x - before[0])
                p[1] += 0.73 * (old_z - before[1])
                # An unloaded sample gently recovers its rest axis rather than drifting.
                goal = advance + n * spacing
                p[0] += 0.0025 * (BASE[0] + AXIS[0] * goal - old_x)
                p[1] += 0.0025 * (BASE[1] + AXIS[1] * goal - old_z)
                before[:] = (old_x, old_z)
            corrections = [0.0] * (SEGMENTS + 1)
            for iteration in range(54):
                for stride, stiffness in ((2, 0.83), (4, 0.40), (8, 0.16), (1, 1.0)):
                    nodes = range(SEGMENTS + 1 - stride)
                    if iteration % 2:
                        nodes = reversed(nodes)
                    for n in nodes:
                        m = n + stride
                        constrain(positions[n], positions[m], spacing * stride, free[n], free[m], stiffness)
                for n in range(2, SEGMENTS + 1):
                    p = positions[n]
                    distance, nx, nz = pad_distance(*p)
                    support = radii[n]
                    if distance < support:
                        shift = support - distance
                        corrections[n] = max(corrections[n], shift)
                        p[0] += nx * shift
                        p[1] += nz * shift
            for n in range(2, SEGMENTS + 1):
                if corrections[n] > 0:
                    previous[n][0] += (positions[n][0] - previous[n][0]) * 0.17
        frames.append((tuple(tuple(p) for p in positions), tuple(corrections)))
    return frames
