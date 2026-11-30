"""Extract a curated female HRA assembly for Blender, preserving its relative positions."""

import argparse
from bisect import bisect_left, bisect_right
import json
import struct
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2] / "public" / "models"
PARTS = {
    "HRAF0512": "Jejunum", "HRAF0513": "Ileum", "HRAF0514": "Terminal_ileum",
    "HRAF0517": "Hepatic_flexure", "HRAF0518": "Transverse_colon",
    "HRAF0519": "Ascending_colon", "HRAF0521": "Descending_colon", "HRAF0523": "Caecum",
    "HRAF0524": "Rectum", "HRAF0525": "Sigmoid_colon", "HRAF0526": "Splenic_flexure",
    "HRAF0435": "Uterus_body", "HRAF0436": "Uterus_fundus", "HRAF0441": "Cervix",
    "HRAF0609": "Bladder_dome", "HRAF0611": "Bladder_base",
    "HRAF0825": "Sacrum", "HRAF0826": "Coccyx", "HRAF0959": "Far_pubis",
}


def intervals(first, second, third):
    return ((first, second), (second, third), (third, first))


def anterior_contour(points, triangles):
    # Intersect the cross section at lateral zero, then sample only its anterior edge.
    section = []
    for triangle in triangles:
        a, b, c = (points[i] for i in triangle)
        hits = []
        for p, q in intervals(a, b, c):
            if (p[0] <= 0 < q[0]) or (q[0] <= 0 < p[0]):
                ratio = -p[0] / (q[0] - p[0])
                hits.append(tuple(p[k] + ratio * (q[k] - p[k]) for k in (1, 2)))
        if len(hits) == 2:
            section.append(hits)
    contour = []
    for i in range(61):
        height = 0.796 + i * (0.286 / 60)
        front = [z1 + (z2 - z1) * (height - y1) / (y2 - y1)
                 for (y1, z1), (y2, z2) in section if min(y1, y2) <= height < max(y1, y2)]
        assert front, f"Missing abdomen contour at {height}"
        contour.append((0.0, height, max(front)))
    return contour


def convert(points):
    return [(-z - 0.065, -x, y - 0.740) for x, y, z in points]


def abdominal_wall(skin, faces):
    """Sample the anterior skin of the atlas in lateral and vertical coordinates."""
    columns, rows = 33, 57
    heights = [0.052 + 0.296 * row / (rows - 1) for row in range(rows)]
    sections = [[] for _ in heights]
    for face in faces:
        triangle = [skin[i] for i in face]
        lo = bisect_left(heights, min(p[2] for p in triangle))
        hi = bisect_right(heights, max(p[2] for p in triangle))
        for row in range(lo, hi):
            height = heights[row]
            hits = []
            for a, b in intervals(*triangle):
                if (a[2] <= height < b[2]) or (b[2] <= height < a[2]):
                    t = (height - a[2]) / (b[2] - a[2])
                    hits.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
            if len(hits) == 2:
                sections[row].append(hits)

    points = []
    for height, segments in zip(heights, sections):
        for col in range(columns):
            lateral = 0.115 * (2 * col / (columns - 1) - 1)
            anterior = [x + (xx - x) * (lateral - y) / (yy - y)
                        for (x, y), (xx, yy) in segments
                        if min(y, yy) <= lateral < max(y, yy)]
            if not anterior:
                raise ValueError(f'Missing anterior skin at {(lateral, height)}')
            points.append(tuple(round(value, 6) for value in (min(anterior), lateral, height)))
    return {'columns': columns, 'points': points}


def pelvic_profile(points, faces, floor):
    # Intersect the skin with the sagittal plane. Keep separate segments to
    # avoid bridging disconnected skin surfaces at the perineum.
    segments = []
    for face in faces:
        hits = []
        for i,j in intervals(*face):
            a,b = points[i],points[j]
            if (a[1]<=0<b[1]) or (b[1]<=0<a[1]):
                t = a[1]/(a[1]-b[1])
                hits.append((a[0]+t*(b[0]-a[0]),0,a[2]+t*(b[2]-a[2])))
        if len(hits)==2 and all(floor-0.10<p[2]<0.35 for p in hits):
            segments.extend(hits)
    return segments


def perineal_surface(skin, faces, rectum):
    # The atlas labels the rectum and skin, but supplies no anal verge landmark.
    # Sample the midsagittal skin inferior to the distal rectum as a region estimate.
    floor = min(p[2] for p in rectum)
    distal = [p for p in rectum if p[2] <= floor + 0.003]
    center = sum(p[0] for p in distal) / len(distal)
    triangles = [[skin[i] for i in f] for f in faces if all(skin[i][2] < floor+0.07 for i in f)
                 and any(abs(skin[i][0]-center)<0.065 and abs(skin[i][1])<0.05 for i in f)]

    def sample(x, y):
        heights = []
        for a,b,c in triangles:
            bx,by = b[0]-a[0],b[1]-a[1]
            cx,cy = c[0]-a[0],c[1]-a[1]
            det = bx*cy-by*cx
            if abs(det)<1e-12:
                continue
            u = ((x-a[0])*cy-(y-a[1])*cx)/det
            v = (bx*(y-a[1])-by*(x-a[0]))/det
            z = a[2]+u*(b[2]-a[2])+v*(c[2]-a[2])
            if min(u,v,1-u-v)>=-1e-7 and floor-0.10 < z < floor:
                heights.append(z)
        if not heights:
            raise ValueError(f'Missing perineal skin sample at {(x,y)}')
        return (x,y,max(heights))

    from math import cos, sin, tau
    landmark = sample(center,0)
    points, indices = [landmark], []
    for row in range(1,7):
        for col in range(40):
            angle = tau*col/40
            points.append(sample(center+0.027*row/6*cos(angle),0.014*row/6*sin(angle)))
            i, j = 1+(row-1)*40+col, 1+(row-1)*40+(col+1)%40
            indices.extend([(0,i,j)] if row==1 else [(i-40,i,j),(i-40,j,j-40)])
    return {'landmark':landmark,'points':points,'faces':indices,'profile':pelvic_profile(skin,faces,floor)}


def export(output):
    atlas = json.loads((ROOT / "atlas-female.json").read_text(encoding="utf-8"))
    wanted = set(PARTS) | {"HRAF0003"}
    meshes = {p["id"]: p for p in atlas["parts"] if p["id"] in wanted}
    assert set(meshes) == wanted
    chunks = {}
    scene = {"outline": [], "parts": []}
    for id_, part in meshes.items():
        index = part["chunk"]
        if index not in chunks:
            chunks[index] = (ROOT / Path(atlas["chunks"][index]["url"]).name).read_bytes()
        raw = chunks[index]
        points = list(struct.iter_unpack("<fff", memoryview(raw)[part["positions"]:][:part["vertexCount"] * 12]))
        faces = list(struct.iter_unpack("<III", memoryview(raw)[part["indices"]:][:part["indexCount"] * 4]))
        if id_ == "HRAF0003":
            scene["outline"] = convert(anterior_contour(points, faces))
            skin, skin_faces = convert(points), faces
        else:
            scene["parts"].append({"id": id_, "name": PARTS[id_], "points": convert(points), "faces": faces})
    if output.suffix == ".json":
        rectum = next(p['points'] for p in scene['parts'] if p['id']=='HRAF0524')
        scene['perineum'] = perineal_surface(skin,skin_faces,rectum)
        scene['abdominalWall'] = abdominal_wall(skin,skin_faces)
        output.write_text(json.dumps(scene, separators=(",", ":")), encoding="ascii")
    else:
        with output.open("w", encoding="ascii", newline="\n") as file:
            file.write("# Female HRA v1.10 / pelvic bones include v1.5 supplement / CC BY 4.0\n")
            outline = scene["outline"]
            file.write("o HRAF0003_Abdomen_outline\n")
            for x, y, z in outline:
                file.write(f"v {x:.8f} {y:.8f} {z:.8f}\n")
            file.write("l " + " ".join(str(i) for i in range(1, len(outline) + 1)) + "\n")
            offset = 1 + len(outline)
            for part in scene["parts"]:
                file.write(f"o {part['id']}_{part['name']}\n")
                for x, y, z in part["points"]:
                    file.write(f"v {x:.8f} {y:.8f} {z:.8f}\n")
                for a, b, c in part["faces"]:
                    file.write(f"f {offset+a} {offset+b} {offset+c}\n")
                offset += len(part["points"])
    print(f"Wrote {len(meshes) - 1} reference meshes and one anterior contour: {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    export(parser.parse_args().output)
