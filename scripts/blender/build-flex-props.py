"""Build standalone product reference meshes from photographed dimensions (Blender 4.2+)."""

from dataclasses import dataclass
from math import cos, exp, floor, hypot, pi, sin, tau
from pathlib import Path

import bmesh
import bpy
from mathutils import Quaternion, Vector


@dataclass(frozen=True)
class Size:
    name: str
    length_mm: int
    diameters_mm: tuple[int, int, int]
    preview_x: float

    @property
    def length(self):
        return self.length_mm / 1000


SIZES = (
    Size("S", 220, (30, 25, 20), -0.51),
    Size("M", 290, (42, 35, 28), -0.36),
    Size("L", 360, (55, 42, 35), -0.21),
    Size("XL", 440, (65, 52, 42), -0.05),
)
GAUGES = (0.23, 0.54, 0.85)  # Approximate axial stations read from the product chart.
SIDES = 96
POSITIONS = sorted({i / 232 for i in range(232)} | set(GAUGES) | {0.9975})
OUT = Path(__file__).resolve().parents[2] / "assets" / "blender"


def smooth(t):
    return t * t * (3.0 - 2.0 * t)


def profile(size, t):
    lower, middle, upper = (d / 2000 for d in size.diameters_mm)
    # Each gauge describes the outside envelope; the foot and rounded tip are photo estimates.
    points = (
        (0, lower * 1.26), (0.013, lower * 1.42), (0.025, lower * 1.35),
        (0.055, lower * 0.77), (0.11, lower * 0.9), (0.17, lower * 1.02),
        (GAUGES[0], lower), (GAUGES[1], middle), (GAUGES[2], upper),
        (0.9, upper * 0.93), (0.95, upper * 0.69), (0.982, upper * 0.43),
        (0.993, upper * 0.23), (1, 0),
    )
    for (a, ra), (b, rb) in zip(points, points[1:]):
        if t <= b:
            u = (t - a) / (b - a)
            return ra + (rb - ra) * (smooth(u) if b <= 0.11 else u)
    raise ValueError(f"Outside reference profile: {t}")


def section_half_width(points):
    return max(
        hypot(ax - bx, ay - by) * 0.5
        for i, (ax, ay) in enumerate(points)
        for bx, by in points[i + 1:]
    )


def shell_samples(t):
    relief_zone = smooth(min(1, max(0, (t - 0.045) / 0.09)))
    relief_zone *= smooth(min(1, max(0, (0.998 - t) / 0.055)))
    tip = smooth(min(1, max(0, (t - 0.78) / 0.16)))
    samples = []
    for j in range(SIDES):
        a = tau * j / SIDES
        lane = 8 * a / tau + 0.56 * sin(16 * t + 2 * a) + 0.29 * sin(29 * t - 3 * a)
        relief = 0.0
        for k in range(floor(lane) - 1, floor(lane) + 3):
            lobe = k % 8
            phase = 0.48 * (lobe % 2) + 0.24 * sin(2.1 * lobe)
            row = 19 * t + phase
            for n in range(floor(row) - 1, floor(row) + 3):
                variation = sin(n * 10.83 + lobe * 5.77)
                offset = lane - k - 0.15 * sin(n * 3.87 + lobe * 2.18)
                along = row - n - 0.18 * variation - 0.62 * offset * (-1 if lobe % 2 else 1)
                relief += (0.31 + 0.095 * variation) * exp(-((offset / 0.38) ** 2 + (along / 0.44) ** 2))
        flowing = 0.042 * sin(5 * a - 24 * t) + 0.026 * sin(9 * a + 77 * t)
        r = 1 + relief_zone * (relief + flowing)
        marbling = 0.5 + 0.5 * sin(3 * a - 24 * t + 0.7 * sin(5 * a + 32 * t))
        charcoal = max(0, min(1, tip + relief_zone * (2.72 * relief + 0.32 * marbling - 0.19)))
        red, dark = (0.28, 0.008, 0.014), (0.012, 0.016, 0.022)
        color = tuple(c + (d - c) * charcoal for c, d in zip(red, dark)) + (1,)
        samples.append((a, r, color))
    gauge_weight = smooth(max(0, 1 - min(abs(t - station) for station in GAUGES) / 0.027))
    envelope = 1 + 0.205 * relief_zone
    if gauge_weight:
        width = section_half_width([(r * cos(a), r * sin(a)) for a, r, _ in samples])
        envelope += gauge_weight * (width - envelope)
    return [(a, r / envelope, color) for a, r, color in samples]


def product_material():
    material = bpy.data.materials.new("Oxide red / graphite elastomer (appearance only)")
    material.diffuse_color = (0.36, 0.04, 0.05, 1)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.44
    bsdf.inputs["Specular IOR Level"].default_value = 0.34
    pigment = nodes.new("ShaderNodeVertexColor")
    pigment.layer_name = "Pigment"
    links.new(pigment.outputs["Color"], bsdf.inputs["Base Color"])
    return material


def add_bend_keys(obj, length):
    obj.shape_key_add(name="Basis")
    for name, direction in (
        ("C bend (pose only)", lambda t: 2.36 * smooth(t)),
        ("S bend (pose only)", lambda t: 0.97 * sin(tau * t) * smooth(min(1, 5 * t))),
    ):
        key = obj.shape_key_add(name=name)
        x = z = last = 0.0
        # Integrate unit tangents by rest arc length, then rotate each ring onto that tangent.
        for i, t in enumerate([*POSITIONS, 1.0]):
            distance = (t - last) * length
            angle = direction((last + t) * 0.5)
            x += distance * sin(angle)
            z += distance * cos(angle)
            angle = direction(t)
            for j in range(i * SIDES, min((i + 1) * SIDES, len(key.data) - 1)):
                radial, depth, _ = obj.data.vertices[j].co
                key.data[j].co = x + radial * cos(angle), depth, z - radial * sin(angle)
            last = t


def build_prop(size, collection, material):
    vertices, colors, faces = [], [], []
    for i, t in enumerate(POSITIONS):
        for j, (a, relief, color) in enumerate(shell_samples(t)):
            r = profile(size, t) * relief
            vertices.append((r * cos(a), r * sin(a), t * size.length))
            colors.extend(color)
            if i:
                k, n = i * SIDES + j, i * SIDES + (j + 1) % SIDES
                faces.append((k - SIDES, n - SIDES, n, k))

    tip, bottom = len(vertices), len(vertices) + 1
    vertices.extend(((0, 0, size.length), (0, 0, 0)))
    colors.extend((0.012, 0.016, 0.022, 1, 0.28, 0.008, 0.014, 1))
    for j in range(SIDES):
        n = (j + 1) % SIDES
        faces.extend(((tip - SIDES + j, tip - SIDES + n, tip), (bottom, n, j)))

    mesh = bpy.data.meshes.new(f"Flex prop {size.name}")
    mesh.from_pydata(vertices, [], faces)
    assert not mesh.validate(), f"Invalid topology: {size.name}"
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    attribute = mesh.color_attributes.new(name="Pigment", type="FLOAT_COLOR", domain="POINT")
    attribute.data.foreach_set("color", colors)

    obj = bpy.data.objects.new(f"Flex prop {size.name} | {size.length_mm} mm", mesh)
    collection.objects.link(obj)
    obj.location.x = size.preview_x
    mesh.materials.append(material)
    obj["Reference total length (mm)"] = size.length_mm
    obj["Reference diameters; lower to upper (mm)"] = list(size.diameters_mm)
    obj["Source"] = "Supplied product photos, not CAD or a scan. Foot and raised detail approximate."
    obj["Bend keys"] = "Visual poses only. Photos provide no material or stiffness calibration."
    add_bend_keys(obj, size.length)
    verify_prop(obj, size)
    return obj


def verify_prop(obj, size):
    mesh = obj.data
    assert abs(max(v.co.z for v in mesh.vertices) * 1000 - size.length_mm) < 0.01
    for station, expected in zip(GAUGES, size.diameters_mm):
        start = POSITIONS.index(station) * SIDES
        ring = [mesh.vertices[i].co for i in range(start, start + SIDES)]
        assert abs(section_half_width([v.to_2d() for v in ring]) * 2000 - expected) < 0.01
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        assert all(edge.is_manifold and edge.is_contiguous for edge in bm.edges)
        assert bm.calc_volume(signed=True) > 0
    finally:
        bm.free()
    for key in list(mesh.shape_keys.key_blocks)[1:]:
        rings = len(POSITIONS)
        centers = [
            sum((key.data[i * SIDES + j].co for j in range(SIDES)), Vector()) / SIDES
            for i in range(rings)
        ] + [key.data[rings * SIDES].co]
        arc = sum((b - a).length for a, b in zip(centers, centers[1:]))
        assert abs(arc - size.length) < 0.0025, f"Bend changes length: {size.name} ({arc})"
    print(f"[flex-props] {size.name}: watertight, {size.length_mm} mm; gauges {size.diameters_mm}; 2 bend keys")


def collection_for(scene, name):
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)
    return collection


def emission_material(name, color):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    node = nodes.new("ShaderNodeEmission")
    node.inputs["Color"].default_value = (*color, 1)
    output = next(node for node in nodes if node.type == "OUTPUT_MATERIAL")
    links.new(node.outputs[0], output.inputs["Surface"])
    return material


def label(collection, text, x, z, size, material):
    curve = bpy.data.curves.new(text, type="FONT")
    curve.body, curve.size = text, size
    obj = bpy.data.objects.new(text, curve)
    collection.objects.link(obj)
    obj.location = x, -0.095, z
    obj.rotation_euler.x = pi / 2
    curve.materials.append(material)


def backdrop_rectangle(collection, x0, z0, x1, z1, material):
    mesh = bpy.data.meshes.new(material.name)
    mesh.from_pydata([(x0, 0.12, z0), (x1, 0.12, z0), (x1, 0.12, z1), (x0, 0.12, z1)], [], [(0, 1, 2, 3)])
    obj = bpy.data.objects.new(material.name, mesh)
    collection.objects.link(obj)
    mesh.materials.append(material)


def area_light(collection, name, location, target, power, size, color):
    data = bpy.data.lights.new(name, type="AREA")
    data.energy, data.size, data.color = power, size, color
    obj = bpy.data.objects.new(name, data)
    collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def build_preview(scene, props):
    studio = collection_for(scene, "Product sheet | preview only")
    posed = props[-1].copy()
    posed.data = props[-1].data.copy()
    posed.name = "XL bend example | preview only"
    studio.objects.link(posed)
    posed.location = (0.21, 0, 0.078)
    posed.data.shape_keys.key_blocks["C bend (pose only)"].value = 1.0
    assert props[-1].data.shape_keys.key_blocks["C bend (pose only)"].value == 0.0

    bg = emission_material("Slate / background", (0.023, 0.029, 0.043))
    inset = emission_material("Slate / detail field", (0.038, 0.047, 0.066))
    rule = emission_material("Slate / guides", (0.12, 0.15, 0.20))
    white = emission_material("Ivory / text", (0.86, 0.9, 1))
    dim = emission_material("Fog / text", (0.40, 0.53, 0.67))
    backdrop_rectangle(studio, -2, -2, 2, 2, bg)
    backdrop_rectangle(studio, 0.105, -0.052, 0.55, 0.45, inset)
    backdrop_rectangle(studio, -0.56, -0.006, 0.005, -0.004, rule)
    label(studio, "PHOTOGRAPHIC PRODUCT REFERENCE / 01", -0.56, 0.565, 0.013, dim)
    label(studio, "Flexible prop series", -0.56, 0.502, 0.049, white)
    for size in SIZES:
        label(studio, size.name, size.preview_x - 0.014, -0.039, 0.023, white)
        label(studio, f"{size.length_mm} mm", size.preview_x - 0.018, -0.063, 0.013, dim)
    label(studio, "05 / POSED STUDY", 0.133, 0.404, 0.016, white)
    label(studio, "XL  /  C-bend shape key", 0.133, 0.380, 0.013, dim)
    label(studio, "Appearance reconstruction  |  not a material test", -0.56, -0.098, 0.012, dim)

    cam = bpy.data.cameras.new("Product sheet lens")
    cam.type, cam.ortho_scale = "ORTHO", 1.22
    camera = bpy.data.objects.new("Product sheet camera", cam)
    studio.objects.link(camera)
    camera.location = (-0.01, -2.3, 0.244)
    camera.rotation_euler.x = pi / 2
    scene.camera = camera
    area_light(studio, "Key softbox", (-0.5, -0.44, 0.8), (0, 0, 0.24), 31, 0.67, (1, 0.83, 0.78))
    area_light(studio, "Cool fill", (0.65, -0.34, 0.34), (0, 0, 0.22), 20, 0.60, (0.74, 0.85, 1))
    area_light(studio, "Overhead rim", (0.23, 0.05, 0.66), (0, 0, 0.2), 14, 0.32, (1, 0.84, 0.8))
    scene.world.use_nodes = True
    background = next(node for node in scene.world.node_tree.nodes if node.type == "BACKGROUND")
    background.inputs["Strength"].default_value = 0.23

    # Keep presentation objects out of the modeling viewport without hiding them from render.
    for obj in studio.objects:
        obj.hide_set(True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.region_3d.view_rotation = Quaternion((1, 0, 0), pi / 2)
                space.region_3d.view_location = (-0.27, 0, 0.22)
                space.region_3d.view_distance = 0.88
                space.region_3d.view_perspective = "ORTHO"
                space.shading.color_type = "MATERIAL"


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "Flexible prop references"
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.length_unit = "MILLIMETERS"
    scene.world = bpy.data.worlds.new("Studio ambient")
    assets = collection_for(scene, "Assets | S M L XL")
    mat = product_material()
    props = [build_prop(size, assets, mat) for size in SIZES]
    build_preview(scene, props)
    scene.render.resolution_x, scene.render.resolution_y = 1500, 900
    scene.render.resolution_percentage = 100
    formats = bpy.types.ImageFormatSettings.bl_rna.properties["file_format"].enum_items.keys()
    if "PNG" not in formats:
        raise RuntimeError(f"PNG output unavailable: {formats}")
    scene.render.image_settings.file_format = "PNG"
    stem = OUT / "flex-props-v2"
    scene.render.filepath = str(stem.with_name("flex-props-preview.png"))
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(stem.with_suffix(".blend")), compress=True)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
