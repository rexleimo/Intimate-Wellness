"""Authored adnexa and broad-ligament surfaces for static anatomical orientation.

These structures are explicit reference geometry, not uncomputed FEM bodies.
They are omitted from motion exports until their mechanical coupling is modeled.
"""
import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator


def sweep(name, knots, radii, color, samples=72, sides=14):
    knots = np.array(knots, dtype=float)
    parameter = np.r_[0, np.cumsum(np.linalg.norm(np.diff(knots, axis=0), axis=1))]
    spline = CubicSpline(parameter, knots, axis=0)
    times = np.linspace(0, parameter[-1], samples)
    centers = spline(times)
    tangents = spline(times, 1)
    tangents /= np.linalg.norm(tangents, axis=1)[:, None]
    radius = np.interp(times, parameter, radii)
    vertices = []
    normal = np.array([0., 1., 0.])
    for center, tangent, r in zip(centers, tangents, radius):
        normal -= tangent * np.dot(normal, tangent)
        normal /= np.linalg.norm(normal)
        binormal = np.cross(tangent, normal)
        for angle in np.linspace(0, 2*np.pi, sides, endpoint=False):
            vertices.append(center + r * (np.cos(angle)*normal + np.sin(angle)*binormal))
    faces = []
    for row in range(samples - 1):
        for column in range(sides):
            a, b = row*sides + column, row*sides + (column + 1) % sides
            faces.extend([[a, b, b+sides], [a, b+sides, a+sides]])
    vertices.extend([centers[0], centers[-1]])
    for column in range(sides):
        faces.extend([[len(vertices)-2, (column+1) % sides, column],
                      [len(vertices)-1, (samples-1)*sides+column, (samples-1)*sides+(column+1) % sides]])
    return surface(name, vertices, faces, color)


def surface(name, points, faces, color, opacity=1):
    return {'name': name, 'points': (np.asarray(points)*.001).tolist(), 'faces': faces,
            'color': color, 'opacity': opacity, 'role': 'static anatomical reference'}


def ovary(sign):
    center = np.array([sign*45, 10, 103])
    longitude, latitude = 48, 28
    vertices = [[0., 0., 14.], [0., 0., -14.]]
    for row in range(1, latitude):
        phi = np.pi * row / latitude
        for column in range(longitude):
            theta = column * 2*np.pi / longitude
            subtle = 1 + .025*np.sin(5*theta + 3*phi)*np.sin(phi)**2
            vertices.append([9*np.sin(phi)*np.cos(theta)*subtle, 5.5*np.sin(phi)*np.sin(theta)*subtle, 14*np.cos(phi)])
    vertices = np.array(vertices)
    angle = sign*.48
    rotation = np.array([[np.cos(angle), 0, np.sin(angle)], [0, 1, 0], [-np.sin(angle), 0, np.cos(angle)]])
    vertices = vertices @ rotation.T + center
    faces = []
    for col in range(longitude):
        nxt = (col+1) % longitude
        faces.extend([[0, 2+col, 2+nxt], [1, 2+(latitude-2)*longitude+nxt, 2+(latitude-2)*longitude+col]])
        for row in range(latitude-2):
            a, b = 2+row*longitude+col, 2+row*longitude+nxt
            faces.extend([[a, a+longitude, b+longitude], [a, b+longitude, b]])
    return surface(f'ovary-{sign}', vertices, faces, '#d7aaa0')


def broad_ligament(sign):
    points, faces = [], []
    count = 32
    for row in range(count):
        v = row / (count-1)
        inner = np.array([sign*(12 + 12*v), -3 + 36*v, 81 + 28*v])
        outer = np.array([sign*(42 + 12*v), -2 + 22*v, 80 + 34*v])
        for column in range(count):
            u = column / (count-1)
            p = inner*(1-u) + outer*u
            p[1] -= 4*np.sin(np.pi*u)*np.sin(np.pi*v)
            p[2] -= 7*np.sin(np.pi*u)*(1-v)
            points.append(p)
            if row and column:
                a = row*count+column
                faces.extend([[a, a-1, a-count-1], [a, a-count-1, a-count]])
    return surface(f'broad-ligament-{sign}', points, faces, '#c39496', .24)


def create_references():
    surfaces = []
    for side in [-1, 1]:
        surfaces.extend([ovary(side), broad_ligament(side)])
        path = [[side*25, 35, 111], [side*33, 37, 117], [side*46, 32, 119],
                [side*56, 22, 115], [side*58, 16, 110], [side*54, 16, 105]]
        surfaces.append(sweep(f'uterine-tube-{side}', path, [1.8, 2, 2.2, 2.6, 3, 3.7], '#b46b75'))
        for index in range(9):
            angle = 2*np.pi*index/9
            end = [side*(48 + 5*np.cos(angle)), 15+6*np.sin(angle), 106+5*np.cos(angle)]
            finger = [[side*54, 16, 105], [side*(52+3*np.cos(angle)), 17+4*np.sin(angle), 106], end]
            surfaces.append(sweep(f'fimbria-{side}-{index}', finger, [.9, 1.05, .18], '#c88c90', samples=24, sides=10))
        surfaces.append(sweep(f'ovarian-ligament-{side}', [[side*16, 6, 98], [side*26, 7, 96], [side*37, 9, 99]],
                              [1.6, 1.2, 1.5], '#ae7780', samples=32, sides=10))
    return surfaces


def mucosal_folds(lumen):
    """Shallow illustrative rugae attached to the posterior vaginal mucosa."""
    table = np.asarray(lumen)
    profile = PchipInterpolator(table[:, 0], table[:, 1:], axis=0)
    folds = []
    for index, height in enumerate([5, 8.5, 12.4, 16, 20.3, 24, 27.6, 31.8, 36, 39.5, 43.7, 47.8, 52, 56.2, 60]):
        knots = []
        for u in np.linspace(-.92, .92, 13):
            z = height+.65*np.cos(u*np.pi)+.28*np.sin(u*7+index)
            y, rx, ry = profile(z)
            knots.append([rx*u, y-ry*np.sqrt(1-u*u)+.30, z])
        fold = sweep(f'vaginal-ruga-{index}', knots, [.10, .30, .42, .5, .55, .6, .6, .6, .55, .5, .42, .30, .10], '#b8767c', samples=56, sides=12)
        fold['role'] = 'static mucosal fold illustration; not part of collision mesh'
        folds.append(fold)
    column = []
    for z in np.linspace(3, 62, 18):
        y, _, ry = profile(z)
        column.append([.2*np.sin(z*.17), y-ry+.24, z])
    folds.append(sweep('posterior-rugal-column', column, [.2]+[.64]*16+[.2], '#b8767c', samples=90, sides=12))
    return folds


def sagittal_supports():
    """Partial sacral and symphyseal landmarks, explicitly not a complete pelvis."""
    sacrum = sweep('sacrum-reference', [[0, -64, 153], [0, -78, 132], [0, -82, 110],
                                       [0, -77, 88], [0, -66, 67]],
                   [9, 9.5, 8, 6, 3.5], '#bdb19e', samples=80, sides=20)
    sacrum['points'] = (np.asarray(sacrum['points'])*[2.7, 1, 1]).tolist()
    coccyx = sweep('coccyx-reference', [[0, -66, 68], [0, -58, 54], [0, -50, 44], [0, -44, 41]],
                    [3.6, 3.2, 2.3, .8], '#bdb19e', samples=40, sides=14)
    pubis = sweep('pubic-symphysis-reference', [[0, 54, 64], [0, 56, 53], [0, 51, 36], [0, 40, 25]],
                  [5, 7, 6, 3.5], '#bdb19e', samples=48, sides=20)
    result = [sacrum, coccyx, pubis]
    for item in result:
        item['role'] = 'partial static bony orientation landmark; no mechanical support'
    return result
