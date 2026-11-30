"""Upgrade the v2 product-reference scene in Blender. Does not modify its source file."""

from math import exp, hypot, pi, sin

import bmesh
import bpy
from mathutils import Quaternion, Vector


SIDES = 96
SEGMENTS = 16
OLD_STATIONS = (0.23, 0.54, 0.85)
RINGS = sorted({i / 232 for i in range(232)} | set(OLD_STATIONS) | {0.9975})
# Fractions of chart height estimated from arrow positions, not engineering measurements.
CHART = {
    220: ((0.196, 0.498, 0.860), (30, 25, 20), 1.00),
    290: ((0.199, 0.486, 0.843), (42, 35, 28), 0.97),
    360: ((0.210, 0.516, 0.843), (55, 42, 35), 0.95),
    440: ((0.227, 0.515, 0.876), (65, 52, 42), 0.93),
}


def mapped_height(t, stations):
    before = (0, 0.065, *OLD_STATIONS, 0.935, 1)
    after = (0, 0.065, *stations, 0.948, 1)
    for a, b, lo, hi in zip(before, before[1:], after, after[1:]):
        if t <= b:
            return lo + (hi - lo) * (t - a) / (b - a)
    raise ValueError(f"Ring outside product profile: {t}")


def calibrate_shell(obj):
    length_mm = int(obj["Reference total length (mm)"])
    stations, diameters_mm, foot_scale = CHART[length_mm]
    length = length_mm / 1000
    source = obj.data.shape_keys.key_blocks["Basis"]
    rest = [point.co.copy() for point in source.data]
    assert len(rest) == len(RINGS) * SIDES + 2
    obj.shape_key_clear()
    for i, t in enumerate(RINGS):
        z = mapped_height(t, stations) * length
        foot = exp(-((t - 0.008) / 0.026) ** 4)
        nose = 0.13 * exp(-((t - 0.974) / 0.014) ** 2)
        scale = 1 + foot * (foot_scale - 1) + nose
        for j in range(i * SIDES, (i + 1) * SIDES):
            x, y, _ = rest[j]
            obj.data.vertices[j].co = (x * scale, y * scale, z)
    obj.data.vertices[-2].co = (0, 0, length)
    obj.data.vertices[-1].co = (0, 0, 0)
    obj.data.update()
    obj["Gauge positions above base (mm); estimated from photo"] = [s * length_mm for s in stations]
    obj["Pose rig"] = "Rotate the connected bones in Pose Mode. The squeeze key is illustrative."
    del obj["Bend keys"]

    obj.shape_key_add(name="Basis")
    squeeze = obj.shape_key_add(name="Local flattening (pose only)")
    for point in squeeze.data:
        x, y, z = point.co
        local = 0.25 * exp(-((z / length - 0.62) / 0.105) ** 2)
        # Keep the section from collapsing sideways in the visual squeeze study.
        point.co = (x * (1 - local), y / (1 - local), z)
    return length, stations, diameters_mm, squeeze


def add_bend_rig(obj, collection, length):
    data = bpy.data.armatures.new(obj.name + " | 16 segment spine")
    rig = bpy.data.objects.new(obj.name + " | bend controls", data)
    collection.objects.link(rig)
    rig.matrix_world = obj.matrix_world.copy()
    bpy.context.view_layer.objects.active = rig
    object_modes = bpy.ops.object.mode_set.get_rna_type().properties["mode"].enum_items.keys()
    assert "EDIT" in object_modes and "OBJECT" in object_modes
    bpy.ops.object.mode_set(mode="EDIT")
    names = []
    parent = None
    try:
        for i in range(SEGMENTS):
            name = f"Bend {i + 1:02d}"
            bone = data.edit_bones.new(name)
            bone.head = (0, 0, length * i / SEGMENTS)
            bone.tail = (0, 0, length * (i + 1) / SEGMENTS)
            if parent:
                bone.parent = parent
                bone.use_connect = True
            names.append(name)
            parent = bone
    finally:
        bpy.ops.object.mode_set(mode="OBJECT")

    groups = [obj.vertex_groups.new(name=name) for name in names]
    for i in range(len(RINGS) + 2):
        if i < len(RINGS):
            indices = list(range(i * SIDES, (i + 1) * SIDES))
            z = obj.data.vertices[indices[0]].co.z
        else:
            indices = [len(RINGS) * SIDES + i - len(RINGS)]
            z = obj.data.vertices[indices[0]].co.z
        slot = min(SEGMENTS - 1, max(0, z / length * SEGMENTS - 0.5))
        first = int(slot)
        t = slot - first
        eased = t * t * (3 - 2 * t)
        groups[first].add(indices, 1 - eased, "REPLACE")
        if eased:
            groups[first + 1].add(indices, eased, "REPLACE")
    types = bpy.types.Modifier.bl_rna.properties["type"].enum_items.keys()
    assert "ARMATURE" in types
    modifier = obj.modifiers.new(name="Bend with volume preservation", type="ARMATURE")
    modifier.object = rig
    modifier.use_deform_preserve_volume = True
    rig["Control notes"] = "Bend local bone axes in Pose Mode; rotations pose the asset without asserting material stiffness."
    return rig


def animate_sample(rig, squeeze):
    weights = [sin(pi * i / (SEGMENTS - 1)) ** 1.35 for i in range(SEGMENTS)]
    total = sum(weights)
    for frame, amount, snaking, squash in ((1, 0, 0, 0), (34, -2.98, 0, 0.68), (63, 0, 0.39, 0.24), (94, 0, 0, 0)):
        for i, bone in enumerate(rig.pose.bones):
            mix = amount * weights[i] / total + snaking * sin(2 * pi * i / (SEGMENTS - 1))
            assert bone.rotation_mode == "QUATERNION"
            bone.rotation_quaternion = Quaternion((0, 0, 1), mix)
            bone.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=bone.name)
        squeeze.value = squash
        squeeze.keyframe_insert(data_path="value", frame=frame)


def signed_volume(mesh):
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        assert all(e.is_manifold and e.is_contiguous for e in bm.edges)
        return bm.calc_volume(signed=True)
    finally:
        bm.free()


def verify_rest(obj, length, stations, diameters_mm):
    mesh = obj.data
    zs = [v.co.z for v in mesh.vertices]
    assert abs((max(zs) - min(zs)) - length) < 0.000001
    for before, after, target in zip(OLD_STATIONS, stations, diameters_mm):
        index = RINGS.index(before) * SIDES
        ring = [mesh.vertices[i].co for i in range(index, index + SIDES)]
        assert abs(ring[0].z - length * after) < 0.000001
        actual = max(hypot(a.x - b.x, a.y - b.y) for i, a in enumerate(ring) for b in ring[i + 1:])
        assert abs(actual * 1000 - target) < 0.01, (actual, target)
    assert signed_volume(mesh) > 0
    mesh.calc_loop_triangles()
    print(f"{obj.name}: {length * 1000:.0f} mm, widths {diameters_mm} mm, {len(mesh.loop_triangles)} evaluated triangles (rest)")


def check_sample(scene, obj, rig, length):
    reference = signed_volume(obj.data)
    for frame in (1, 17, 34, 63, 94):
        scene.frame_set(frame)
        spine = sum((b.tail - b.head).length for b in rig.pose.bones)
        assert abs(spine - length) < 0.000001
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh = evaluated.to_mesh()
        try:
            assert 0.87 < signed_volume(mesh) / reference < 1.13, frame
            tip = mesh.vertices[-2].co
            if frame == 34:
                assert abs(tip.x) > length * 0.26 and tip.z < length * 0.56, tuple(tip)
            if frame in (1, 94):
                assert (tip - Vector((0, 0, length))).length < 0.00001
            print(f"Frame {frame}: centreline {spine * 1000:.2f} mm; tip ({tip.x:.3f}, {tip.y:.3f}, {tip.z:.3f}) m")
        finally:
            evaluated.to_mesh_clear()


def upgrade():
    assert bpy.data.filepath.replace(chr(92), "/").endswith("/flex-props-v2.blend"), bpy.data.filepath
    scene = bpy.context.scene
    base = bpy.data.collections["Assets | S M L XL"]
    preview = bpy.data.collections["Product sheet | preview only"]
    posed = bpy.data.objects["XL bend example | preview only"]
    controls = bpy.data.collections.new("Bend controls | one rig per size")
    scene.collection.children.link(controls)
    for obj in list(base.objects) + [posed]:
        length, stations, diameters, squeeze = calibrate_shell(obj)
        verify_rest(obj, length, stations, diameters)
        rig = add_bend_rig(obj, preview if obj == posed else controls, length)
        if obj == posed:
            animate_sample(rig, squeeze)
            check_sample(scene, obj, rig, length)
        rig.hide_set(True)

    scene.frame_start, scene.frame_end = 1, 94
    for name, frame in (("Straight", 1), ("U-bend", 34), ("S-bend", 63), ("Straight", 94)):
        scene.timeline_markers.new(name, frame=frame)
    bpy.data.objects["XL  /  C-bend shape key"].data.body = "XL  /  16-segment rig (scaled preview)"
    bpy.data.objects["Appearance reconstruction  |  not a material test"].data.body = "Measured labels, estimated stations  |  qualitative poses"
    posed.location = (0.31, 0, 0.352)
    posed.rotation_euler.y = pi
    posed.scale = (0.78,) * 3
    rig.location = posed.location
    rig.rotation_euler = posed.rotation_euler
    rig.scale = posed.scale
    scene.frame_set(34)
    bpy.context.view_layer.objects.active = base.objects[-1]
    scene.render.filepath = bpy.data.filepath.replace("flex-props-v2.blend", "flex-props-v3-preview.png")
    output = bpy.data.filepath.replace("flex-props-v2.blend", "flex-props-v3.blend")
    bpy.ops.wm.save_as_mainfile(filepath=output, compress=True)
    print("Saved " + output)


upgrade()
