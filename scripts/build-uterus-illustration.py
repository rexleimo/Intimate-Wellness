"""Generate a high-resolution, HRA-registered medical-illustration pelvic model in Blender 4.2.

Outputs:
  - assets/blender/uterus-illustration.blend
  - public/models/uterus-illustration.glb
  - public/models/uterus-illustration.json  (points, faces, and parametric deformation metadata)
  - assets/pelvic-illustration/preview-{oblique,sagittal-cutaway,front}.png
"""

import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REF_PATH = os.path.join(ROOT, "assets", "pelvic-self-built", "reference.json")
OUT_BLEND = os.path.join(ROOT, "assets", "blender", "uterus-illustration.blend")
OUT_GLB = os.path.join(ROOT, "public", "models", "uterus-illustration.glb")
OUT_JSON = os.path.join(ROOT, "public", "models", "uterus-illustration.json")
PREVIEW_DIR = os.path.join(ROOT, "assets", "pelvic-illustration")
os.makedirs(PREVIEW_DIR, exist_ok=True)
os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)


def clamp(v, lo=0.0, hi=1.0):
    return max(lo, min(hi, v))


def smoothstep(edge0, edge1, x):
    t = clamp((x - edge0) / max(1e-12, edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def catmull_rom(pts, u):
    """Evaluate a uniform centripetal-like Catmull-Rom spline at u in [0, 1]."""
    n = len(pts) - 1
    s = clamp(u) * n
    i = min(n - 1, int(math.floor(s)))
    t = s - i
    p0 = pts[max(0, i - 1)]
    p1 = pts[i]
    p2 = pts[min(n, i + 1)]
    p3 = pts[min(n, i + 2)]
    t2 = t * t
    t3 = t2 * t
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    )


def sample_curve_frames(control_pts, num_samples, lateral_hint=Vector((1.0, 0.0, 0.0))):
    """Return smooth, flip-free parallel-transported frames along a spline.

    guarantees:
      - lat stays aligned with +X (lateral)
      - ant = lat.cross(t) varies smoothly without ever flipping sign
    """
    pts = [catmull_rom(control_pts, i / (num_samples - 1)) for i in range(num_samples)]
    arcs = [0.0]
    for i in range(1, num_samples):
        arcs.append(arcs[-1] + (pts[i] - pts[i - 1]).length)

    tangents = []
    for i in range(num_samples):
        a = pts[max(0, i - 1)]
        b = pts[min(num_samples - 1, i + 1)]
        t = (b - a).normalized()
        tangents.append(t)

    frames = []
    for i in range(num_samples):
        t = tangents[i]
        # Always project global +X orthogonal to tangent -> guaranteed continuous, flip-free lateral!
        lat = (lateral_hint - t * lateral_hint.dot(t)).normalized()
        # Right-handed normal in sagittal plane: for t=(0,1,0) and lat=(1,0,0), lat x t = (0,0,1) (+Z anterior!)
        # For anteverted uterus t=(0,0.52,0.85), lat x t = (0,-0.85,0.52) (anterior-inferior, continuous!)
        ant = lat.cross(t).normalized()
        frames.append((pts[i], t, lat, ant, arcs[i]))
    return frames


def build_thick_tube_mesh(
    rings_inner,
    rings_outer,
    meta_inner,
    meta_outer,
    cap_start=True,
    cap_end_mode="collar",  # "collar" (connect inner to outer) or "dome" (closed fundal dome)
    inner_dome_tip=None,
    outer_dome_tip=None,
    inner_tip_meta=None,
    outer_tip_meta=None,
):
    """Build a watertight thick-walled solid mesh with outward-facing normals.

    rings_inner / rings_outer: list of R rings, each a list of S Vector points.
    Around each ring, angle theta increases from 0 to 2*pi in (lat, ant) plane.
    """
    R = len(rings_inner)
    S = len(rings_inner[0])
    verts = []
    meta = []

    # Flatten inner rings: [0 .. R*S - 1]
    for r in range(R):
        for s in range(S):
            verts.append(rings_inner[r][s])
            meta.append(meta_inner[r][s])

    offset_out = R * S
    # Flatten outer rings: [R*S .. 2*R*S - 1]
    for r in range(R):
        for s in range(S):
            verts.append(rings_outer[r][s])
            meta.append(meta_outer[r][s])

    faces = []
    # Side walls
    for r in range(R - 1):
        for s in range(S):
            s_next = (s + 1) % S
            # Inner wall (normal points INWARD toward cavity -> reversed winding relative to outer)
            i0 = r * S + s
            i1 = r * S + s_next
            i2 = (r + 1) * S + s_next
            i3 = (r + 1) * S + s
            faces.append((i0, i3, i2))
            faces.append((i0, i2, i1))

            # Outer wall (normal points OUTWARD away from cavity)
            o0 = offset_out + r * S + s
            o1 = offset_out + r * S + s_next
            o2 = offset_out + (r + 1) * S + s_next
            o3 = offset_out + (r + 1) * S + s
            faces.append((o0, o1, o2))
            faces.append((o0, o2, o3))

    # Start rim (connect inner ring 0 to outer ring 0)
    if cap_start:
        for s in range(S):
            s_next = (s + 1) % S
            i0 = s
            i1 = s_next
            o0 = offset_out + s
            o1 = offset_out + s_next
            faces.append((i0, i1, o1))
            faces.append((i0, o1, o0))

    # End cap
    last_r = R - 1
    if cap_end_mode == "collar":
        for s in range(S):
            s_next = (s + 1) % S
            i0 = last_r * S + s
            i1 = last_r * S + s_next
            o0 = offset_out + last_r * S + s
            o1 = offset_out + last_r * S + s_next
            faces.append((i0, o0, o1))
            faces.append((i0, o1, i1))
    elif cap_end_mode == "dome":
        idx_in_tip = len(verts)
        verts.append(inner_dome_tip)
        meta.append(inner_tip_meta)
        idx_out_tip = len(verts)
        verts.append(outer_dome_tip)
        meta.append(outer_tip_meta)
        for s in range(S):
            s_next = (s + 1) % S
            i0 = last_r * S + s
            i1 = last_r * S + s_next
            faces.append((i0, idx_in_tip, i1))
            o0 = offset_out + last_r * S + s
            o1 = offset_out + last_r * S + s_next
            faces.append((o0, o1, idx_out_tip))

    return verts, faces, meta


def verify_and_fix_normals(verts, faces):
    """Use Blender bmesh to verify manifoldness and consistent outward normals."""
    bm = bmesh.new()
    bm_verts = [bm.verts.new(v) for v in verts]
    bm.verts.ensure_lookup_table()
    for f in faces:
        try:
            bm.faces.new((bm_verts[f[0]], bm_verts[f[1]], bm_verts[f[2]]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.faces.ensure_lookup_table()
    non_manifold = sum(1 for e in bm.edges if not e.is_manifold)
    out_faces = [[v.index for v in f.verts] for f in bm.faces]
    vol = bm.calc_volume(signed=True)
    bm.free()
    return out_faces, non_manifold, vol


def build_vagina(entry, external_os, internal_os, fornix):
    """High-resolution smooth vagina with subtle mucosal rugae and asymmetric anterior/posterior fornix."""
    S = 56  # circumferential smoothness

    c_axis = (internal_os - external_os).normalized()
    c_lat = (Vector((1.0, 0.0, 0.0)) - c_axis * c_axis.x).normalized()
    c_ant = c_lat.cross(c_axis).normalized()  # consistent right-handed anterior-inferior vector

    # Cervical outer surface radius at the fornix attachment level (matches build_cervix cleanly!)
    cerv_attach_u = 0.74
    cerv_start = external_os - c_axis * 0.0055
    cerv_end = internal_os + c_axis * 0.001
    cerv_join = cerv_start.lerp(cerv_end, cerv_attach_u)
    cerv_rx = 0.0130
    cerv_rz = 0.0116

    # Vaginal centerline curves gracefully from introitus posteriorly-superiorly toward ectocervix
    p0 = entry
    p1 = entry.lerp(external_os, 0.34) + Vector((0.0, 0.001, -0.002))
    p2 = entry.lerp(external_os, 0.72) + Vector((0.0, 0.002, -0.005))
    p3 = external_os - c_axis * 0.0045 + Vector((0.0, 0.001, -0.003))
    frames = sample_curve_frames([p0, p1, p2, p3], 38)

    rings_in = []
    rings_out = []
    meta_in = []
    meta_out = []

    # Canal & upper vault expansion (rings 0..37)
    for r in range(38):
        u = r / 37.0
        pt, tang, lat, ant, _arc = frames[r]

        # Graceful organic anatomical profile:
        vault_flare = smoothstep(0.50, 1.0, u)
        mid_swell = smoothstep(0.0, 0.28, u)
        rx = 0.0104 + 0.0032 * mid_swell + 0.0066 * vault_flare
        rz = 0.0078 + 0.0014 * mid_swell + 0.0086 * vault_flare
        wall_t = 0.0028 + 0.0004 * (1.0 - vault_flare)

        # Asymmetric fornix depth: deeper posterior fornix, clean shallow anterior fornix clear of ectocervix
        post_pocket = 0.0115 * smoothstep(0.58, 1.0, u)
        ant_recess = -0.0020 * smoothstep(0.58, 1.0, u)

        # Gentle transverse mucosal rugae on inner wall (strongest in lower/mid vagina, fading into vault)
        rugae_env = smoothstep(0.06, 0.20, u) * (1.0 - smoothstep(0.66, 0.86, u))
        rugae_wave = math.sin(u * 12.0 * math.pi * 2.0)

        ring_i = []
        ring_o = []
        m_i = []
        m_o = []
        for s in range(S):
            theta = (s / S) * math.pi * 2.0
            ct = math.cos(theta)
            st = math.sin(theta)  # +1 = anterior, -1 = posterior

            rugae_offset = -0.00045 * rugae_env * rugae_wave * (0.6 + 0.4 * abs(st))
            axial_shift = post_pocket * (max(0.0, -st) ** 1.25) + ant_recess * (max(0.0, st) ** 1.25)
            base_pt = pt + tang * axial_shift

            r_in_x = rx + rugae_offset
            r_in_z = rz + rugae_offset
            r_out_x = rx + wall_t
            r_out_z = rz + wall_t

            p_in = base_pt + lat * (r_in_x * ct) + ant * (r_in_z * st)
            p_out = base_pt + lat * (r_out_x * ct) + ant * (r_out_z * st)
            if r == 0:
                # Smoothly beveled vestibular introitus rim
                p_out = p_out - tang * 0.0008

            ring_i.append(p_in)
            ring_o.append(p_out)
            m_i.append([round(u * 0.84, 5), round(theta, 5), 0, 0])
            m_o.append([round(u * 0.84, 5), round(theta, 5), 1, 0])
        rings_in.append(ring_i)
        rings_out.append(ring_o)
        meta_in.append(m_i)
        meta_out.append(m_o)

    # Smooth forniceal dome curving cleanly AROUND ectocervix & landing flush on supravaginal cervix (zero clip!)
    top_in = rings_in[-1]
    top_out = rings_out[-1]
    last_tang = frames[-1][1]
    vault_steps = 10
    for k in range(1, vault_steps + 1):
        v = k / vault_steps
        blend = smoothstep(0.0, 1.0, v)
        arch = math.sin(v * math.pi)
        dome_lift = arch * 0.0052
        # Outward radial clearance bulge prevents the arch chord from clipping the ectocervix wall!
        radial_clear = arch * 0.0038

        ring_i = []
        ring_o = []
        m_i = []
        m_o = []
        for s in range(S):
            theta = (s / S) * math.pi * 2.0
            ct = math.cos(theta)
            st = math.sin(theta)

            # Posterior attaches higher on supravaginal cervix than anterior
            post_h = 0.0032 * max(0.0, -st) - 0.0006 * max(0.0, st)
            # Clear outward vector: keeps anterior vault clear in +Z/+Y rather than dipping into ectocervix
            outward = (c_lat * ct + (c_ant * 0.45 + Vector((0.0, 0.15, 0.88)) * 0.55) * st).normalized()
            c_target_in = cerv_join + c_axis * post_h + c_lat * ((cerv_rx + 0.0005) * ct) + c_ant * ((cerv_rz + 0.0005) * st)
            c_target_out = cerv_join + c_axis * (post_h + 0.0024) + c_lat * ((cerv_rx + 0.0030) * ct) + c_ant * ((cerv_rz + 0.0030) * st)

            # Smooth dome arch lifting around the ectocervical collar cleanly
            lift_dir = (last_tang * (0.60 - 0.25 * max(0.0, st)) + c_axis * (0.40 + 0.45 * max(0.0, st))).normalized()
            p_in = top_in[s].lerp(c_target_in, blend) + lift_dir * dome_lift + outward * radial_clear
            p_out = top_out[s].lerp(c_target_out, blend) + lift_dir * (dome_lift * 1.12) + outward * (radial_clear * 1.08)

            ring_i.append(p_in)
            ring_o.append(p_out)
            u_val = 0.84 + 0.16 * v
            m_i.append([round(u_val, 5), round(theta, 5), 0, 1])
            m_o.append([round(u_val, 5), round(theta, 5), 1, 1])
        rings_in.append(ring_i)
        rings_out.append(ring_o)
        meta_in.append(m_i)
        meta_out.append(m_o)

    verts, faces, meta = build_thick_tube_mesh(
        rings_in, rings_out, meta_in, meta_out, cap_start=True, cap_end_mode="collar"
    )
    faces, non_manifold, vol = verify_and_fix_normals(verts, faces)
    return verts, faces, meta, {"non_manifold": non_manifold, "volume_cm3": abs(vol) * 1e6}


def build_cervix(external_os, internal_os, fornix):
    """High-resolution realistic cervix with protruding rounded lips & spindle endocervical canal."""
    S = 56
    R = 26

    c_axis = (internal_os - external_os).normalized()
    c_lat = (Vector((1.0, 0.0, 0.0)) - c_axis * c_axis.x).normalized()
    c_ant = c_lat.cross(c_axis).normalized()

    # Ectocervix protrudes ~5.5mm into vaginal vault, transitioning smoothly into uterine isthmus at internal_os
    start = external_os - c_axis * 0.0055
    end = internal_os + c_axis * 0.001

    rings_in = []
    rings_out = []
    meta_in = []
    meta_out = []

    for r in range(R):
        u = r / (R - 1)
        pt = start.lerp(end, u)

        # Rounded ectocervical dome lip from u=0..0.32 -> smooth cylindrical body -> gentle isthmus taper
        lip_phase = min(1.0, u / 0.34)
        lip_curve = math.sin(lip_phase * math.pi * 0.5)
        isthmus = smoothstep(0.60, 1.0, u)

        # Smooth rounded tip at external os: outer meets inner smoothly around external os rim!
        outer_rx = (0.0048 + 0.0086 * lip_curve) * (1.0 - 0.06 * isthmus)
        outer_rz = (0.0042 + 0.0078 * lip_curve) * (1.0 - 0.08 * isthmus)

        # Spindle-shaped endocervical canal: 2.8mm at external os -> 3.0mm mid-canal -> 2.1mm at internal os
        inner_rx = 0.0028 - 0.0007 * u + 0.0005 * math.sin(u * math.pi)
        inner_rz = 0.0022 - 0.0004 * u + 0.0004 * math.sin(u * math.pi)

        # Smooth rounded lip setback on outer surface near u=0
        lip_setback = 0.0018 * (1.0 - lip_curve)

        ring_i = []
        ring_o = []
        m_i = []
        m_o = []
        for s in range(S):
            theta = (s / S) * math.pi * 2.0
            ct = math.cos(theta)
            st = math.sin(theta)
            p_in = pt + c_lat * (inner_rx * ct) + c_ant * (inner_rz * st)
            p_out = pt + c_axis * lip_setback + c_lat * (outer_rx * ct) + c_ant * (outer_rz * st)
            ring_i.append(p_in)
            ring_o.append(p_out)
            m_i.append([round(u, 5), round(theta, 5), 0, 0])
            m_o.append([round(u, 5), round(theta, 5), 1, 0])
        rings_in.append(ring_i)
        rings_out.append(ring_o)
        meta_in.append(m_i)
        meta_out.append(m_o)

    verts, faces, meta = build_thick_tube_mesh(
        rings_in, rings_out, meta_in, meta_out, cap_start=True, cap_end_mode="collar"
    )
    faces, non_manifold, vol = verify_and_fix_normals(verts, faces)
    return verts, faces, meta, {"non_manifold": non_manifold, "volume_cm3": abs(vol) * 1e6}


def build_uterus(internal_os, fundus, fornix):
    """High-resolution anteverted pear-shaped uterus with seamless C1 domed fundus & triangular cavity."""
    S = 56
    body_rings = 26
    dome_rings = 14
    R = body_rings + dome_rings  # 40 total rings

    c_axis = (internal_os - Vector(fornix["origin"])).normalized()
    # Slight lateral centering tweak (+1.5mm) aligns both cornua seamlessly with the HRA fallopian tubes
    chord = fundus - internal_os
    p0 = internal_os + c_axis * 0.001  # exact flush match with cervix end!
    p1 = p0 + c_axis * (chord.length * 0.33) + Vector((0.0005, 0.0025, 0.0005))
    p2 = p0 + chord * 0.68 + Vector((0.0010, 0.0035, 0.0005))
    p3 = fundus + Vector((0.0015, 0.0025, 0.001))
    # Sample body spline strictly over [0..body_rings-1], then continue tangentially into ellipsoidal dome!
    body_frames = sample_curve_frames([p0, p1, p2, p3], body_rings)

    cap_origin_out, cap_tang_out, cap_lat_out, cap_ant_out, _ = body_frames[-1]
    cap_depth_out = 0.0135  # smooth rounded fundal dome projection beyond widest cornual plane

    # Inner cavity body ends ~72% along body_frames, then closes smoothly with an ellipsoidal cavity roof
    in_end_idx = int(round(0.76 * (body_rings - 1)))
    cap_origin_in, cap_tang_in, cap_lat_in, cap_ant_in, _ = body_frames[in_end_idx]
    cap_depth_in = 0.0068

    # Flush match at u=0 with cervix top: outer=(12.6mm, 11.0mm), inner=(2.1mm, 1.8mm)
    base_out_rx, base_out_rz = 0.0126, 0.0110
    peak_out_rx, peak_out_rz = 0.0285, 0.0168
    base_in_rx, base_in_rz = 0.0021, 0.0018
    peak_in_rx, peak_in_rz = 0.0142, 0.0034

    rings_in = []
    rings_out = []
    meta_in = []
    meta_out = []

    for r in range(R):
        u = r / (R - 1)
        if r < body_rings:
            s_u = r / (body_rings - 1)  # 0..1 smoothly reaching peak width at s_u=1 (zero slope -> C1 with cos(0)!)
            pt_out, _t_out, lat_out, ant_out, _ = body_frames[r]
            # sin(s_u * pi/2) has zero derivative at s_u=1, so it joins cos(phi) at phi=0 with ZERO crease!
            swell = math.sin(s_u * math.pi * 0.5)
            outer_rx = base_out_rx + (peak_out_rx - base_out_rx) * swell
            outer_rz = base_out_rz + (peak_out_rz - base_out_rz) * swell

            # Inner cavity smoothly follows body_frames[0..in_end_idx]
            idx_f = s_u * in_end_idx
            i0 = min(in_end_idx - 1, int(math.floor(idx_f)))
            frac = idx_f - i0
            pt_in = body_frames[i0][0].lerp(body_frames[i0 + 1][0], frac)
            lat_in = body_frames[i0][2].lerp(body_frames[i0 + 1][2], frac).normalized()
            ant_in = body_frames[i0][3].lerp(body_frames[i0 + 1][3], frac).normalized()
            tri = math.sin(s_u * math.pi * 0.5)
            inner_rx = base_in_rx + (peak_in_rx - base_in_rx) * (tri ** 1.15)
            inner_rz = base_in_rz + (peak_in_rz - base_in_rz) * tri
        else:
            # Exact ellipsoidal latitude sweep: k=1..dome_rings -> phi in (0, pi/2) exclusively!
            k = r - (body_rings - 1)
            phi = (k / (dome_rings + 1)) * (math.pi * 0.5)
            pt_out = cap_origin_out + cap_tang_out * (cap_depth_out * math.sin(phi))
            lat_out = cap_lat_out
            ant_out = cap_ant_out
            outer_rx = peak_out_rx * math.cos(phi)
            outer_rz = peak_out_rz * math.cos(phi)

            pt_in = cap_origin_in + cap_tang_in * (cap_depth_in * math.sin(phi))
            lat_in = cap_lat_in
            ant_in = cap_ant_in
            inner_rx = peak_in_rx * math.cos(phi)
            inner_rz = peak_in_rz * math.cos(phi)

        ring_i = []
        ring_o = []
        m_i = []
        m_o = []
        for s in range(S):
            theta = (s / S) * math.pi * 2.0
            ct = math.cos(theta)
            st = math.sin(theta)
            p_out = pt_out + lat_out * (outer_rx * ct) + ant_out * (outer_rz * st)
            p_in = pt_in + lat_in * (inner_rx * ct) + ant_in * (inner_rz * st)
            ring_i.append(p_in)
            ring_o.append(p_out)
            m_i.append([round(u, 5), round(theta, 5), 0, 0])
            m_o.append([round(u, 5), round(theta, 5), 1, 0])
        rings_in.append(ring_i)
        rings_out.append(ring_o)
        meta_in.append(m_i)
        meta_out.append(m_o)

    outer_tip = cap_origin_out + cap_tang_out * cap_depth_out
    inner_tip = cap_origin_in + cap_tang_in * cap_depth_in

    verts, faces, meta = build_thick_tube_mesh(
        rings_in,
        rings_out,
        meta_in,
        meta_out,
        cap_start=True,
        cap_end_mode="dome",
        inner_dome_tip=inner_tip,
        outer_dome_tip=outer_tip,
        inner_tip_meta=[1.0, 0.0, 0, 1],
        outer_tip_meta=[1.0, 0.0, 1, 1],
    )
    faces, non_manifold, vol = verify_and_fix_normals(verts, faces)
    return verts, faces, meta, {"non_manifold": non_manifold, "volume_cm3": abs(vol) * 1e6}


def create_blender_object(name, verts, faces, color_rgba, roughness=0.45, alpha=1.0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.update()
    # Smooth shading
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    mat = bpy.data.materials.new(name=f"Mat_{name}")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color_rgba
    bsdf.inputs["Roughness"].default_value = roughness
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
    obj.data.materials.append(mat)
    return obj


def render_previews(main_objs, ref_parts, center):
    """Render oblique, front, and mid-sagittal cutaway previews for visual QC."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items.keys() else "CYCLES"
    scene.render.resolution_x = 960
    scene.render.resolution_y = 960
    scene.render.film_transparent = False

    # Dark medical studio background matching viewport (#12161b)
    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.035, 0.045, 0.06, 1.0)
        bg.inputs["Strength"].default_value = 1.0

    # 3-point medical studio lighting
    def add_light(name, loc, energy, color=(1, 1, 1), ltype="AREA", size=0.25):
        ld = bpy.data.lights.new(name, type=ltype)
        ld.energy = energy
        ld.color = color
        if ltype == "AREA":
            ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        direction = center - lo.location
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        bpy.context.collection.objects.link(lo)

    add_light("KeyLight", center + Vector((0.22, 0.16, 0.20)), 4.5, (1.0, 0.95, 0.92), "AREA", 0.22)
    add_light("FillLight", center + Vector((-0.24, 0.05, 0.14)), 2.2, (0.85, 0.92, 1.0), "AREA", 0.28)
    add_light("RimLight", center + Vector((0.05, 0.22, -0.25)), 3.2, (0.80, 0.90, 1.0), "AREA", 0.25)

    # Add context organs from HRA reference (semi-transparent)
    context_colors = {
        "ovaries": (0.91, 0.79, 0.59, 1.0),
        "tubes": (0.84, 0.68, 0.80, 1.0),
        "bladder": (0.55, 0.75, 0.86, 1.0),
        "rectum": (0.55, 0.78, 0.68, 1.0),
        "sacrum": (0.84, 0.80, 0.72, 1.0),
        "pubis": (0.84, 0.80, 0.72, 1.0),
    }
    ctx_objs = []
    for p in ref_parts:
        pid = p["id"]
        if pid not in context_colors:
            continue
        is_ctx = pid in ("bladder", "rectum", "sacrum", "pubis")
        obj = create_blender_object(
            f"Ref_{pid}",
            [Vector(pt) for pt in p["points"]],
            p["faces"],
            context_colors[pid],
            roughness=0.55,
            alpha=0.22 if is_ctx else 0.85,
        )
        ctx_objs.append((pid, obj))

    cam_data = bpy.data.cameras.new("Camera")
    cam_data.lens = 65
    cam = bpy.data.objects.new("Camera", cam_data)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    from mathutils import Matrix

    def look_from(offset, filename):
        cam.location = center + offset
        # Build explicit Y-up camera matrix matching Three.js (X=lateral, Y=superior/up, Z=anterior)!
        forward = (center - cam.location).normalized()
        world_up = Vector((0.0, 1.0, 0.0))
        right = forward.cross(world_up).normalized()
        up = right.cross(forward).normalized()
        rot = Matrix((
            (right.x, up.x, -forward.x, 0.0),
            (right.y, up.y, -forward.y, 0.0),
            (right.z, up.z, -forward.z, 0.0),
            (0.0, 0.0, 0.0, 1.0),
        ))
        cam.matrix_world = Matrix.Translation(cam.location) @ rot
        scene.render.filepath = os.path.join(PREVIEW_DIR, filename)
        bpy.ops.render.render(write_still=True)

    # 1. Oblique 3/4 view (full context, upright Y-up!)
    look_from(Vector((0.18, 0.04, 0.16)), "preview-oblique.png")

    # 2. Front view (hide bladder/pubis briefly so uterus/cervix/vagina/tubes are crisp)
    for pid, obj in ctx_objs:
        if pid in ("bladder", "pubis"):
            obj.hide_render = True
    look_from(Vector((0.0, 0.015, 0.25)), "preview-front.png")

    # 3. Mid-sagittal cutaway view! Slice main_objs cleanly at x = center.x
    for pid, obj in ctx_objs:
        obj.hide_render = pid in ("ovaries", "tubes", "pubis")

    cut_objs = []
    for src in main_objs:
        dup = src.copy()
        dup.data = src.data.copy()
        bpy.context.collection.objects.link(dup)
        src.hide_render = True
        bm = bmesh.new()
        bm.from_mesh(dup.data)
        bmesh.ops.bisect_plane(
            bm,
            geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
            plane_co=(center.x, center.y, center.z),
            plane_no=(1.0, 0.0, 0.0),
            clear_outer=True,
            clear_inner=False,
        )
        bm.to_mesh(dup.data)
        bm.free()
        dup.data.update()
        cut_objs.append(dup)

    look_from(Vector((0.24, 0.01, 0.01)), "preview-sagittal-cutaway.png")

    # Clean up temporary cutaway duplicates & restore visibility
    for obj in cut_objs:
        bpy.data.objects.remove(obj, do_unlink=True)
    for src in main_objs:
        src.hide_render = False
    for _pid, obj in ctx_objs:
        obj.hide_render = False


def main():
    with open(REF_PATH, "r", encoding="utf-8") as f:
        ref = json.load(f)

    markers = {m["id"]: Vector(m["point"]) for m in ref["markers"]}
    entry = markers["entry"]
    external_os = markers["external"]
    internal_os = markers["internal"]
    fundus = markers["fundus"]
    fornix = ref["fornix"]

    # Clear default scene
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Note: In Blender, Z is up, whereas HRA uses Y=superior, Z=anterior!
    # We keep raw HRA coordinates (X=lateral, Y=superior, Z=anterior) for exact 1:1 export,
    # and orient our preview camera using Y as up? Wait: to_track_quat("-Z", "Y") uses Y as camera up!
    # Let's check: in Blender's default world, camera up="Y" means +Y points UP on screen!!
    # That matches HRA's Y=superior perfectly!!

    v_verts, v_faces, v_meta, v_stats = build_vagina(entry, external_os, internal_os, fornix)
    c_verts, c_faces, c_meta, c_stats = build_cervix(external_os, internal_os, fornix)
    u_verts, u_faces, u_meta, u_stats = build_uterus(internal_os, fundus, fornix)

    print("Vagina stats:", len(v_verts), "verts,", len(v_faces), "faces,", v_stats)
    print("Cervix stats:", len(c_verts), "verts,", len(c_faces), "faces,", c_stats)
    print("Uterus stats:", len(u_verts), "verts,", len(u_faces), "faces,", u_stats)

    obj_vagina = create_blender_object("vagina", v_verts, v_faces, (0.76, 0.50, 0.64, 1.0), roughness=0.42)
    obj_cervix = create_blender_object("cervix", c_verts, c_faces, (0.92, 0.68, 0.56, 1.0), roughness=0.38)
    obj_uterus = create_blender_object("uterus", u_verts, u_faces, (0.86, 0.55, 0.60, 1.0), roughness=0.40)

    # Export clean GLB (only the 3 authored anatomical organs)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in (obj_vagina, obj_cervix, obj_uterus):
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        use_selection=True,
        export_format="GLB",
        export_yup=False,
    )

    # Save JSON with rounded float coordinates + parametric metadata for fast Three.js loading & deformation
    def pack_part(part_id, verts, faces, meta):
        return {
            "id": part_id,
            "points": [[round(v.x, 6), round(v.y, 6), round(v.z, 6)] for v in verts],
            "faces": faces,
            "meta": meta,
        }

    payload = {
        "version": "uterus-illustration-v1",
        "units": "metres",
        "axes": {"x": "lateral", "y": "superior", "z": "anterior"},
        "stats": {"vagina": v_stats, "cervix": c_stats, "uterus": u_stats},
        "parts": [
            pack_part("vagina", v_verts, v_faces, v_meta),
            pack_part("cervix", c_verts, c_faces, c_meta),
            pack_part("uterus", u_verts, u_faces, u_meta),
        ],
    }
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))

    # Render diagnostic previews
    center = (entry + fundus) * 0.5 + Vector((0.0, 0.008, -0.005))
    render_previews([obj_vagina, obj_cervix, obj_uterus], ref["parts"], center)

    # Save .blend file
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print("Saved:", OUT_BLEND, OUT_GLB, OUT_JSON)


if __name__ == "__main__":
    main()
