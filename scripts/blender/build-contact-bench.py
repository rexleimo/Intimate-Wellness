"""Bake a repeatable rod-vs-test-block sequence into a separate Blender scene."""

from math import cos, exp, hypot, pi, sin, tau

import bpy
from mathutils import Vector


def interpolate(values, index):
    lo = min(len(values) - 2, int(index))
    t = index - lo
    return values[lo] * (1 - t) + values[lo + 1] * t


def deform_sample(vertices, length, nodes, corrections):
    xs, zs = zip(*nodes)
    surface, contact = [], None
    deepest, lateral_squeeze = 0, 0
    touching = max(corrections) > 0.000005
    for x, y, z in vertices:
        index = z / length * SEGMENTS
        cx, cz = interpolate(xs, index), interpolate(zs, index)
        left, right = max(0, index - 1), min(SEGMENTS, index + 1)
        dx = interpolate(xs, right) - interpolate(xs, left)
        dz = interpolate(zs, right) - interpolate(zs, left)
        d = hypot(dx, dz)
        nx, nz = -dz / d, dx / d
        _, px, pz = pad_distance(cx, cz)
        pressure = interpolate(corrections, index)
        squash = min(0.30, pressure * 270) * abs(nx * px + nz * pz)
        lateral_squeeze = max(lateral_squeeze, squash)
        x *= 1 - squash
        y /= 1 - squash
        bx, bz = cx + nx * x, cz + nz * x
        clearance, normal_x, normal_z = pad_distance(bx, bz)
        weight = abs(clearance) + abs(y) * 0.08
        if touching and (contact is None or weight < contact[0]):
            contact = (weight, index, clearance, normal_x, normal_z, bx, bz)
        surface.append((index, bx, y, bz))
    # The rod envelope is conservative. Seat the visible shell at the witness
    # section instead of displaying a contact marker beneath an air gap.
    shift = 0
    marker = None
    if contact:
        _, anchor, gap, nx, nz, ax, az = contact
        assert gap < 0.009, f"Rod envelope leaves a gap of {gap*1000:.2f} mm"
        shift = max(0, gap)
        marker = (ax - nx * gap, az - nz * gap)
    output = []
    for index, bx, y, bz in surface:
        if shift:
            correction = shift * exp(-((index - anchor) / 2.1) ** 2)
            bx -= nx * correction
            bz -= nz * correction
        gap, normal_x, normal_z = pad_distance(bx, bz)
        if gap < 0:
            deepest = max(deepest, -gap)
            bx -= normal_x * gap
            bz -= normal_z * gap
        output.extend((bx, y, bz))
    return output, marker, deepest, lateral_squeeze


def linked(scene, name, data):
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    return obj


def shader(name, color, emission=False):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*color, 1)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    if emission:
        node = nodes.new("ShaderNodeEmission")
        node.inputs["Color"].default_value = (*color, 1)
        out = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
        links.new(node.outputs[0], out.inputs["Surface"])
    else:
        node = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
        node.inputs["Base Color"].default_value = (*color, 1)
        node.inputs["Roughness"].default_value = 0.57
    return material


def rounded_pad(scene, material):
    x, z = PAD_CENTER
    w, h = PAD_HALF
    r = PAD_RADIUS
    outline = []
    for sx, sz, angle in ((1, 1, 0), (-1, 1, pi/2), (-1, -1, pi), (1, -1, 1.5*pi)):
        for i in range(9):
            a = angle + i * pi / 16
            outline.append((x + sx*(w-r) + r*cos(a), z + sz*(h-r) + r*sin(a)))
    count = len(outline)
    points = [(a, y, b) for y in (-0.052, 0.052) for a, b in outline]
    faces = [tuple(range(count)), tuple(reversed(range(count, 2*count)))]
    for i in range(count):
        j = (i + 1) % count
        faces.append((j, i, i+count, j+count))
    mesh = bpy.data.meshes.new("Rounded pad, same side profile as solver")
    mesh.from_pydata(points, [], faces)
    mesh.update()
    obj = linked(scene, "Test fixture | no anatomy", mesh)
    mesh.materials.append(material)
    return obj


def marker_mesh(scene, material):
    mesh = bpy.data.meshes.new("Hollow contact marker")
    vertices = [(r*cos(i*tau/32), 0, r*sin(i*tau/32)) for r in (0.008, 0.012) for i in range(32)]
    faces = [(i, (i+1)%32, (i+1)%32+32, i+32) for i in range(32)]
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    mesh.materials.append(material)
    return linked(scene, "Amber ring | closest contact section", mesh)


def text(scene, caption, x, z, size, material):
    data = bpy.data.curves.new(caption, type="FONT")
    data.body, data.size = caption, size
    data.materials.append(material)
    obj = linked(scene, caption, data)
    obj.location = (x, -0.076, z)
    obj.rotation_euler.x = pi/2
    return obj


def light(scene, name, at, power, size):
    data = bpy.data.lights.new(name, type="AREA")
    data.energy, data.size = power, size
    obj = linked(scene, name, data)
    obj.location = at
    obj.rotation_euler = (Vector((0, 0, 0.30)) - obj.location).to_track_quat("-Z", "Y").to_euler()


def stage(scene, source_scene):
    scene.world = bpy.data.worlds.new("Bench | slate background")
    scene.world.use_nodes = True
    bg = next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.045, 0.063, 0.09, 1)
    bg.inputs["Strength"].default_value = 0.57
    light(scene, "Soft key", (-0.48, -0.46, 0.95), 32, 0.75)
    light(scene, "Fill", (0.53, -0.39, 0.60), 23, 0.52)
    light(scene, "Edge light", (0.43, 0.28, 0.68), 24, 0.38)
    camera = bpy.data.cameras.new("Side section view")
    camera.type, camera.ortho_scale = "ORTHO", 1.30
    scene.camera = linked(scene, camera.name, camera)
    scene.camera.location = (-0.035, -2.20, 0.347)
    scene.camera.rotation_euler.x = pi / 2
    scene.render.engine = source_scene.render.engine
    scene.render.resolution_x, scene.render.resolution_y = 1440, 900
    scene.render.resolution_percentage = 100
    scene.render.fps = 24
    scene.frame_start, scene.frame_end = 1, FRAMES
    fixture = shader("Muted teal | fixture", (0.07, 0.14, 0.15))
    ink = shader("Ivory | panel text", (0.71, 0.80, 0.89), True)
    soft = shader("Muted | panel text", (0.30, 0.45, 0.58), True)
    amber = shader("Amber | physical contact cue", (1.0, 0.38, 0.08), True)
    rounded_pad(scene, fixture)
    text(scene, "MATERIAL STUDY / 01", -0.613, 0.690, 0.017, soft)
    text(scene, "Flexible contact", -0.613, 0.628, 0.042, ink)
    text(scene, "XL   /   440 mm", -0.613, 0.590, 0.019, soft)
    text(scene, "FIXED TEST BLOCK", -0.094, 0.057, 0.015, ink)
    text(scene, "Solver-driven demo  /  not measured stiffness", -0.613, -0.017, 0.016, soft)
    dot = marker_mesh(scene, amber)
    phases = tuple(text(scene, caption, 0.257, 0.400, 0.022, ink) for caption in (
        "01  APPROACH", "02  FIRST CONTACT", "03  BEND + COMPRESS", "04  RELEASE", "05  RECOVER",
    ))
    return dot, phases


def visibility(obj, show, frame):
    obj.hide_render = obj.hide_viewport = not show
    obj.keyframe_insert(data_path="hide_render", frame=frame)
    obj.keyframe_insert(data_path="hide_viewport", frame=frame)


def bake(scene, source, dot, phases, name="XL | baked contact sample"):
    specimen = linked(scene, name, source.data.copy())
    specimen.shape_key_clear()
    basis = specimen.shape_key_add(name="Basis")
    vertices = [tuple(p.co) for p in basis.data]
    length = max(v[2] for v in vertices)
    # Sample the radial envelope of the actual reference mesh, not a fixed capsule.
    radii = [0.0015] * (SEGMENTS + 1)
    for x, y, z in vertices:
        n = min(SEGMENTS, max(0, round(z / length * SEGMENTS)))
        radii[n] = max(radii[n], hypot(x, y))
    states = simulate(length, radii)
    active = [i for i, (_, c) in enumerate(states, 1) if max(c) > 0.000005]
    assert active and active[0] > 15 and active[-1] < FRAMES - 10
    start, end = active[0], active[-1]
    _, peak = max((sum(states[i-1][1]), i) for i in active)
    # Keep every contact frame. Interpolating between distant witness sections
    # can lift the visible surface off the block while the marker is still lit.
    frames = sorted(set(range(1, FRAMES + 1, 2)) | set(range(start-1, end+2)) | {FRAMES})
    squeezes, setbacks = [], []
    for i, frame in enumerate(frames):
        nodes, corrections = states[frame - 1]
        data, contact, setback, squeeze = deform_sample(vertices, length, nodes, corrections)
        squeezes.append(squeeze)
        setbacks.append(setback)
        key = specimen.shape_key_add(name=f"Bench pose {frame:03d}")
        key.data.foreach_set("co", data)
        for at, weight in ((frames[max(0, i-1)], 0), (frame, 1), (frames[min(len(frames)-1, i+1)], 0)):
            if at != frame or weight:
                key.value = weight
                key.keyframe_insert(data_path="value", frame=at)
        visibility(dot, contact is not None, frame)
        if contact:
            dot.location = (contact[0], -0.068, contact[1])
            dot.keyframe_insert(data_path="location", frame=frame)
    action = specimen.data.shape_keys.animation_data.action
    for fcurve in action.fcurves:
        for keyframe in fcurve.keyframe_points:
            keyframe.interpolation = "LINEAR"
    for i, (frame, phase) in enumerate(zip((1, start, start+5, 68, end+1), phases)):
        visibility(phase, i == 0, 1)
        visibility(phase, True, frame)
        if i + 1 < len(phases):
            visibility(phase, False, (1, start, start+5, 68, end+1)[i+1])
        label = scene.timeline_markers.get(phase.name)
        if label:
            label.frame = frame
        else:
            scene.timeline_markers.new(phase.name, frame=frame)
    arc_lengths = [sum(hypot(a[0]-b[0], a[1]-b[1]) for a, b in zip(p, p[1:])) for p, _ in states]
    assert max(abs(arc-length) for arc in arc_lengths) < 0.015
    assert 0.03 < max(squeezes) <= 0.30, max(squeezes)
    assert max(setbacks) < 0.010, max(setbacks)
    assert len(specimen.data.vertices) == len(source.data.vertices)
    print(f"Contact frames {start}..{end}; peak {peak}; {len(frames)} poses; max local flattening {max(squeezes):.1%}; correction {max(setbacks)*1000:.2f} mm")
    return start, peak, end


def build_contact_bench():
    assert bpy.data.filepath.replace(chr(92), "/").endswith("/flex-props-v3.blend"), bpy.data.filepath
    src = bpy.context.scene
    assert bpy.data.scenes.get("Flexible contact bench") is None
    asset = bpy.data.objects["Flex prop XL | 440 mm"]
    scene = bpy.data.scenes.new("Flexible contact bench")
    scene.unit_settings.system = "METRIC"
    dot, phases = stage(scene, src)
    start, peak, end = bake(scene, asset, dot, phases)
    scene["Measured inputs"] = "XL rest mesh geometry only. No calibrated friction, material or force."
    scene["Solver"] = "Planar distance constraints and rounded-pad collision projection; baked to shape keys."
    scene["Contact frames"] = [start, peak, end]
    scene.frame_set(peak)
    if bpy.context.window:
        bpy.context.window.scene = scene
        for area in bpy.context.window.screen.areas:
            if area.type == "VIEW_3D":
                area.spaces.active.region_3d.view_perspective = "CAMERA"
    stem = bpy.data.filepath.replace("flex-props-v3.blend", "flex-props-contact-bench")
    scene.render.filepath = stem + "-preview.png"
    bpy.ops.wm.save_as_mainfile(filepath=stem + ".blend", compress=True)


build_contact_bench()
