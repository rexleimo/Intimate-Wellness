"""Stage the curated female atlas and a separate, qualitative contact detail."""

from math import cos, exp, pi, sin, tau

import bpy
from mathutils import Vector


def link(scene, name, data):
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    return obj


def material(label, tint, flat=False):
    mat = bpy.data.materials.new(label)
    mat.use_nodes = True
    mat.diffuse_color = (*tint, 1)
    nodes = mat.node_tree.nodes
    if flat:
        em = nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (*tint, 1)
        out = next(node for node in nodes if node.type == "OUTPUT_MATERIAL")
        mat.node_tree.links.new(em.outputs[0], out.inputs["Surface"])
    else:
        surf = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
        surf.inputs["Base Color"].default_value = (*tint, 1)
        surf.inputs["Roughness"].default_value = 0.66
    return mat


def plate(scene, label, bounds, depth, mat):
    x0, z0, x1, z1 = bounds
    mesh = bpy.data.meshes.new(label)
    mesh.from_pydata([(x0, depth, z0), (x1, depth, z0),
                      (x1, depth, z1), (x0, depth, z1)], [], [(0, 1, 2, 3)])
    mesh.materials.append(mat)
    return link(scene, label, mesh)


def stroke(scene, label, points, radius, mat, loop=False):
    data = bpy.data.curves.new(label, type="CURVE")
    data.dimensions = "3D"
    data.bevel_depth = radius
    data.bevel_resolution = 2
    data.use_fill_caps = True
    s = data.splines.new("POLY")
    s.points.add(len(points)-1)
    for p, co in zip(s.points, points):
        p.co = (*co, 1)
    s.use_cyclic_u = loop
    data.materials.append(mat)
    return link(scene, label, data)


def caption(scene, value, x, z, size, mat):
    data = bpy.data.curves.new(value, type="FONT")
    data.body, data.size = value, size
    data.materials.append(mat)
    obj = link(scene, value, data)
    obj.location = (x, -0.34, z)
    obj.rotation_euler.x = pi/2
    return obj


def ring(scene, label, x, z, rad, mat):
    coords = [(x + rad*cos(i*tau/40), -0.26, z + rad*sin(i*tau/40)) for i in range(40)]
    return stroke(scene, label, coords, 0.0013, mat, loop=True)


def lamp(scene, label, coords, energy, size):
    light = bpy.data.lights.new(label, type="AREA")
    light.energy, light.size = energy, size
    obj = link(scene, label, light)
    obj.location = coords
    obj.rotation_euler = (Vector((-0.04, 0, 0.19)) - obj.location).to_track_quat("-Z", "Y").to_euler()


def style_scene(scene, engine):
    scene.render.engine = engine
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1000
    scene.render.resolution_percentage = 100
    scene.render.fps = 24
    scene.frame_start, scene.frame_end = 1, 100
    scene.unit_settings.system = "METRIC"
    world = bpy.data.worlds.new("Atlas ambient")
    world.use_nodes = True
    node = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    node.inputs["Strength"].default_value = 0.45
    scene.world = world
    lens = bpy.data.cameras.new("Sagittal reference view")
    lens.type, lens.ortho_scale = "ORTHO", 0.80
    scene.camera = link(scene, lens.name, lens)
    scene.camera.location = (0.086, -1.8, 0.189)
    scene.camera.rotation_euler.x = pi/2
    lamp(scene, "Key", (-0.27, -0.39, 0.71), 18, 0.52)
    lamp(scene, "Fill", (0.44, -0.24, 0.39), 11, 0.44)
    lamp(scene, "Edge", (0.06, 0.28, 0.44), 10, 0.36)


def read_reference(scene, path):
    props = bpy.ops.wm.obj_import.get_rna_type().properties
    assert "Y" in props["forward_axis"].enum_items.keys()
    assert "Z" in props["up_axis"].enum_items.keys()
    result = bpy.ops.wm.obj_import(filepath=path, forward_axis="Y", up_axis="Z")
    assert "FINISHED" in result
    assets = {o.name.split("_")[0]: o for o in scene.objects if o.name.startswith("HRAF")}
    assert len(assets) == 20
    for obj in assets.values():
        assert abs(obj.matrix_world[0][0] - 1) < 0.00001, "OBJ import mirrored the sagittal presentation"
        obj["Source"] = "Browne & Schlehlein / HuBMAP HRA female v1.10 & pelvic supplement / CC BY 4.0"
        obj["Adaptation"] = "Curated atlas mesh; rigid Z-up conversion, no anatomical scaling"
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
    return assets


def organize(scene, assets, colors):
    groups = {
        "Small bowel | reference": ("small", "0512 0513 0514"),
        "Large bowel | reference": ("colon", "0517 0518 0519 0521 0523 0526"),
        "Rectum and sigmoid | focus": ("focus", "0524 0525"),
        "Uterus and cervix | context": ("uterus", "0435 0436 0441"),
        "Bladder | context": ("bladder", "0609 0611"),
        "Bone landmarks | context": ("bone", "0825 0826"),
        "Pubic bone | optional, hidden for clarity": ("bone", "0959"),
    }
    for label, (color, ids) in groups.items():
        group = bpy.data.collections.new(label)
        scene.collection.children.link(group)
        for short in ids.split():
            obj = assets["HRAF"+short]
            owners = list(obj.users_collection)
            group.objects.link(obj)
            for owner in owners:
                owner.objects.unlink(obj)
            obj.data.materials.clear()
            obj.data.materials.append(colors[color])
        if label.startswith("Pubic bone"):
            group.hide_viewport = group.hide_render = True


def abdomen_overlay(scene, raw, mat):
    points = sorted((v.co.x, -0.18, v.co.z) for v in raw.data.vertices)
    points.sort(key=height_order)
    assert len(points) == 61 and points[-1][2] - points[0][2] > 0.28
    overlay = bpy.data.collections.new("Abdominal outline | optional, static")
    scene.collection.children.link(overlay)
    line = stroke(scene, "Anterior abdominal outline | HRA skin", points, 0.0010, mat)
    overlay.objects.link(line)
    scene.collection.objects.unlink(line)
    bpy.data.objects.remove(raw, do_unlink=True)


def height_order(p):
    return p[2]


def pelvis_layout(scene, colors):
    plate(scene, "Paper field", (-1, -1, 1, 1), 0.40, colors["paper"])
    plate(scene, "Wall detail field", (0.168, 0.007, 0.461, 0.340), 0.23, colors["card"])
    plate(scene, "Title rule", (-0.283, 0.354, 0.460, 0.3556), 0.22, colors["rule"])
    caption(scene, "ANATOMICAL STUDY / 01", -0.282, 0.405, 0.011, colors["muted"])
    caption(scene, "Female lower abdomen & pelvis", -0.283, 0.367, 0.033, colors["text"])
    caption(scene, "ANTERIOR", -0.269, 0.324, 0.011, colors["muted"])
    caption(scene, "POSTERIOR", 0.069, 0.324, 0.011, colors["muted"])
    caption(scene, "Reference organs / lateral cutaway", -0.271, 0.013, 0.012, colors["muted"])
    caption(scene, "02 / CONTACT DETAIL", 0.189, 0.310, 0.012, colors["muted"])
    caption(scene, "Local wall response", 0.189, 0.275, 0.024, colors["text"])
    caption(scene, "Schematic, enlarged / not to scale", 0.189, 0.251, 0.0105, colors["muted"])
    caption(scene, "HRA female / CC BY 4.0 / not clinically reviewed", -0.281, -0.044, 0.011, colors["muted"])
    caption(scene, "Teaching illustration. No force or depth prediction.", 0.151, -0.044, 0.011, colors["muted"])


def guide(scene, color, label, x, z, target):
    text = caption(scene, label, x, z, 0.012, color)
    bpy.context.view_layer.update()
    end_x, end_z = target
    origin = x + text.dimensions.x + 0.006 if x < end_x else x - 0.006
    origin_z = z + 0.003
    stroke(scene, label + " guide", [(origin, -0.23, origin_z),
           ((origin + end_x) / 2, -0.23, origin_z), (end_x, -0.23, end_z)], 0.00047, color)


def rectal_patch(scene, organ, colors):
    hit, anchor, _, _ = organ.ray_cast(Vector((0.058, -0.6, 0.092)), Vector((0, 1, 0)))
    assert hit, "Contact reference must be on the rectal mesh"
    organ["Teaching overlay"] = "Localized deformation only; not a native lumen model or measured tissue response."
    basis = organ.shape_key_add(name="Referenced resting geometry")
    key = organ.shape_key_add(name="Local contact illustration")
    for initial, displaced in zip(basis.data, key.data):
        d = initial.co - anchor
        weight = exp(-((d.x/0.017)**2 + (d.y/0.009)**2 + (d.z/0.022)**2))
        displaced.co.y += 0.0042 * weight
    marker = ring(scene, "Rectal wall region", anchor.x, anchor.z, 0.0080, colors["amber"])
    stroke(scene, "Inset link", [(anchor.x + 0.009, -0.22, anchor.z),
           (0.142, -0.22, anchor.z), (0.170, -0.22, 0.116)], 0.00072, colors["amber"])
    return key, marker


def wall_detail(scene, colors):
    cols = 73
    base_z = 0.160
    points = []
    # Three coherent wall layers share the same local indentation function.
    for z in (base_z - 0.013, base_z, base_z + 0.012):
        points.extend((0.193 + 0.242*i/(cols-1), -0.20, z) for i in range(cols))
    quads = [(i, i+1, i+1+cols, i+cols) for i in range(2*cols-1) if (i+1)%cols]
    mesh = bpy.data.meshes.new("Illustrative wall, not atlas tissue")
    mesh.from_pydata(points, [], quads)
    for color in ("wall_light", "wall_dark"):
        mesh.materials.append(colors[color])
    for i, face in enumerate(mesh.polygons):
        face.material_index = int(i < cols-1)
    wall = link(scene, mesh.name, mesh)
    basis = wall.shape_key_add(name="Rest wall")
    pressed = wall.shape_key_add(name="Local wall displacement")
    for before, after in zip(basis.data, pressed.data):
        after.co.z = before.co.z + 0.024 * exp(-((before.co.x-0.318)/0.035)**2)
    arc = [(0.318 + 0.020*cos(i*tau/64), -0.208, 0.022*sin(i*tau/64)) for i in range(64)]
    disc = bpy.data.meshes.new("Neutral contact probe section")
    disc.from_pydata(arc, [], [tuple(range(64))])
    disc.materials.append(colors["probe"])
    obj = link(scene, disc.name, disc)
    witness = ring(scene, "Inset contact point", 0.318, 0, 0.0045, colors["amber"])
    return pressed, obj, witness, base_z - 0.013


def visible_at(obj, state, frame):
    obj.hide_render = obj.hide_viewport = not state
    obj.keyframe_insert(data_path="hide_render", frame=frame)
    obj.keyframe_insert(data_path="hide_viewport", frame=frame)


def eased(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


def key_contact_motion(scene, anatomy_key, detail):
    wall_key, probe, witness, underside = detail
    for frame in range(scene.frame_start, scene.frame_end + 1):
        displacement = eased((frame - 22)/28) * (1 - eased((frame - 62)/35))
        gap = 0.05 * (1 - eased((frame - 1)/21)) + 0.05 * eased((frame - 62)/38)
        wall_key.value = anatomy_key.value = displacement
        for key in (wall_key, anatomy_key):
            key.keyframe_insert(data_path="value", frame=frame)
        # Sample both tracks from the same surface, so interpolation cannot put the probe through it.
        witness.location.z = underside + 0.024*displacement
        probe.location.z = witness.location.z - gap - 0.022
        probe.keyframe_insert(data_path="location", frame=frame)
        witness.keyframe_insert(data_path="location", frame=frame)


def sequence(scene, anatomy_key, marker, detail, colors):
    key_contact_motion(scene, anatomy_key, detail)
    for obj in (detail[2], marker):
        for frame, show in ((1, False), (22, True), (63, False)):
            visible_at(obj, show, frame)
    phases = ((1, "01  APPROACH"), (22, "02  CONTACT"), (34, "03  WALL DISPLACEMENT"),
              (63, "04  RELEASE"), (86, "05  RECOVERY"))
    for i, (frame, title) in enumerate(phases):
        label = caption(scene, title, 0.189, 0.052, 0.013, colors["text"])
        visible_at(label, i == 0, 1)
        visible_at(label, True, frame)
        if i+1 < len(phases):
            visible_at(label, False, phases[i+1][0])
        scene.timeline_markers.new(title, frame=frame)
    caption(scene, "Amber ring = contact", 0.189, 0.029, 0.0105, colors["muted"])


def build_pelvic_study(reference_path, output):
    assert bpy.context.scene.name == "Flexible contact bench"
    engine = bpy.context.scene.render.engine
    scene = bpy.data.scenes.new("Female lower abdomen | teaching cutaway")
    bpy.context.window.scene = scene
    style_scene(scene, engine)
    colors = {
        name: material(name, tint, True) for name, tint in {
            "paper": (0.88, 0.90, 0.88), "card": (0.73, 0.80, 0.78),
            "rule": (0.52, 0.64, 0.63), "text": (0.018, 0.045, 0.055),
            "muted": (0.045, 0.119, 0.132), "amber": (0.87, 0.33, 0.032),
            "wall_light": (0.43, 0.21, 0.22), "wall_dark": (0.65, 0.31, 0.30),
            "probe": (0.12, 0.29, 0.32),
        }.items()
    }
    colors.update({name: material(name, tint) for name, tint in {
        "small": (0.51, 0.26, 0.19), "colon": (0.36, 0.15, 0.13),
        "focus": (0.57, 0.058, 0.052), "uterus": (0.36, 0.14, 0.22),
        "bladder": (0.11, 0.35, 0.43), "bone": (0.70, 0.63, 0.50),
    }.items()})
    assets = read_reference(scene, reference_path)
    organize(scene, assets, colors)
    abdomen_overlay(scene, assets["HRAF0003"], colors["rule"])
    pelvis_layout(scene, colors)
    guide(scene, colors["muted"], "Large bowel", -0.270, 0.278, (0.010, 0.259))
    guide(scene, colors["muted"], "Small bowel", -0.270, 0.223, (-0.034, 0.230))
    guide(scene, colors["muted"], "Bladder", -0.270, 0.066, (-0.035, 0.063))
    guide(scene, colors["muted"], "Uterus", -0.270, 0.115, (-0.015, 0.091))
    guide(scene, colors["muted"], "Sigmoid", 0.088, 0.166, (0.008, 0.124))
    guide(scene, colors["muted"], "Sacrum", 0.091, 0.213, (0.066, 0.169))
    guide(scene, colors["muted"], "Rectum", 0.088, 0.072, (0.058, 0.081))
    anatomy_key, marker = rectal_patch(scene, assets["HRAF0524"], colors)
    sequence(scene, anatomy_key, marker, wall_detail(scene, colors), colors)
    scene["Scope"] = "Female reference only, no patient-specific anatomy. Qualitative local contact, not an insertion route."
    scene["Asset attribution"] = "Browne and Schlehlein / HuBMAP HRA female v1.10, selected v1.5 pelvic bones / CC BY 4.0 / humanatlas.io/3d-reference-library"
    scene["Limits"] = "Atlas exterior surfaces, not modeled lumens. Abdominal contour static. No fluid, whole-organ motion, force or material calibration."
    scene.frame_set(50)
    for area in bpy.context.window.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
    scene.render.filepath = output + "-preview.png"
    bpy.ops.wm.save_as_mainfile(filepath=output + ".blend", compress=True)
    print("Saved atlas reference and staged contact-detail study.")
