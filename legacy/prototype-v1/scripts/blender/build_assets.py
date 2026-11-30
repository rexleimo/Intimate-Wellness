import bpy
import math
import os

ROOT = r"E:\coding\nswt\assets\blender"
os.makedirs(ROOT, exist_ok=True)


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.materials):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)


def make_material(name, color, alpha=0.28, roughness=0.62):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*color, alpha)
    nodes = mat.node_tree.nodes
    bsdf = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, alpha)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    mat.blend_method = "BLEND"
    mat.show_transparent_back = True
    return mat


def mesh_from_rings(name, centerline, radius, segments=48, sides=24):
    vertices = []
    faces = []
    for i in range(segments + 1):
        t = i / segments
        cx, cy, cz = centerline(t)
        r = radius(t)
        for j in range(sides):
            angle = 2 * math.pi * j / sides
            vertices.append((cx + r * math.cos(angle), cy + r * math.sin(angle), cz))
    for i in range(segments):
        for j in range(sides):
            a = i * sides + j
            b = i * sides + ((j + 1) % sides)
            c = (i + 1) * sides + ((j + 1) % sides)
            d = (i + 1) * sides + j
            faces.append((a, b, c, d))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return obj


def add_shape_key(obj, name, transform):
    basis = obj.shape_key_add(name="Basis", from_mix=False)
    target = obj.shape_key_add(name=name, from_mix=False)
    for index, vertex in enumerate(obj.data.vertices):
        target.data[index].co = transform(vertex.co.copy(), index)


def make_proxy(name, material):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.09, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (0.85, 0.85, 1.45)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(material)
    obj.display_type = "SOLID"
    return obj


def export_scene(name):
    blend_path = os.path.join(ROOT, name + "-source.blend")
    glb_path = os.path.join(ROOT, name + ".glb")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_morph=True,
        export_apply=False,
        use_selection=False,
    )
    print("EXPORTED", glb_path)


def build_anal():
    clear_scene()
    tissue = make_material("AnalTissue", (0.36, 0.40, 0.82), 0.24)
    highlight = make_material("AnalSphincter", (0.58, 0.62, 0.95), 0.42)
    proxy_material = make_material("ObjectProxy", (0.88, 0.90, 0.97), 0.85, 0.4)

    def centerline(t):
        return (0.10 * math.sin(t * math.pi * 0.75), 0.03 * math.sin(t * math.pi * 1.4), t * 1.8)

    def radius(t):
        return 0.10 + 0.045 * t + 0.02 * math.sin(t * math.pi)

    wall = mesh_from_rings("AnalWall", centerline, radius)
    wall.data.materials.append(tissue)

    def dilate(co, _index):
        t = min(1.0, max(0.0, co.z / 1.8))
        center_x = 0.10 * math.sin(t * math.pi * 0.75)
        center_y = 0.03 * math.sin(t * math.pi * 1.4)
        dx, dy = co.x - center_x, co.y - center_y
        scale = 1.0 + 0.55 * (0.45 + t * 0.55)
        co.x = center_x + dx * scale
        co.y = center_y + dy * scale
        return co

    add_shape_key(wall, "Dilation", dilate)

    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.13,
        minor_radius=0.035,
        location=(0.0, 0.0, 0.18),
        rotation=(math.pi / 2, 0, 0),
    )
    sphincter = bpy.context.active_object
    sphincter.name = "SphincterRing"
    sphincter.data.materials.append(highlight)

    def sphincter_dilate(co, _index):
        scale = 1.45
        co.x *= scale
        co.y *= scale
        return co

    add_shape_key(sphincter, "SphincterDilation", sphincter_dilate)

    make_proxy("ObjectProxy", proxy_material)
    export_scene("anal")


def build_uterine():
    clear_scene()
    tissue = make_material("UterineTissue", (0.40, 0.43, 0.84), 0.26)
    cervix_material = make_material("CervixTissue", (0.60, 0.63, 0.96), 0.40)
    proxy_material = make_material("ObjectProxy", (0.88, 0.90, 0.97), 0.85, 0.4)

    def vagina_center(t):
        return (0, 0, -0.9 + t * 0.8)

    def vagina_radius(t):
        return 0.11 + 0.015 * math.sin(t * math.pi)

    vagina = mesh_from_rings("VaginalCanal", vagina_center, vagina_radius, segments=32, sides=20)
    vagina.data.materials.append(tissue)

    def cervix_center(t):
        return (0, 0, -0.1 + t * 0.38)

    def cervix_radius(t):
        return 0.055 + 0.012 * math.sin(t * math.pi)

    cervix = mesh_from_rings("CervicalCanal", cervix_center, cervix_radius, segments=24, sides=18)
    cervix.data.materials.append(cervix_material)

    def cervix_dilate(co, _index):
        co.x *= 1.9
        co.y *= 1.9
        return co

    add_shape_key(cervix, "CervicalDilation", cervix_dilate)

    def uterus_center(t):
        return (0, 0, 0.28 + t * 0.95)

    def uterus_radius(t):
        return 0.10 + 0.24 * math.sin(t * math.pi * 0.92) - 0.03 * t

    uterus = mesh_from_rings("UterineWall", uterus_center, uterus_radius, segments=48, sides=28)
    uterus.data.materials.append(tissue)

    def expand_wall(co, _index):
        t = min(1.0, max(0.0, (co.z - 0.28) / 0.95))
        scale = 1.0 + 0.26 * math.sin(t * math.pi)
        co.x *= scale
        co.y *= scale
        return co

    add_shape_key(uterus, "CavityExpansion", expand_wall)

    def wall_shift(co, _index):
        t = min(1.0, max(0.0, (co.z - 0.28) / 0.95))
        co.x += 0.08 * t
        return co

    add_shape_key(uterus, "WallShift", wall_shift)

    make_proxy("ObjectProxy", proxy_material)
    export_scene("uterus")


build_anal()
build_uterine()
print("BUILD COMPLETE")
