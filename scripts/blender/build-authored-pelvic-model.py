"""Build an isolated Blender model from the authored mechanical boundary mesh."""
import json
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
FOLDER = ROOT / 'assets' / 'pelvic-self-built'
model = json.loads((FOLDER / 'model.json').read_text(encoding='utf-8'))
reference = json.loads((FOLDER / 'reference.json').read_text(encoding='utf-8'))


def enum_value(owner, prop, requested):
    items = owner.bl_rna.properties[prop].enum_items
    return next(item.identifier for item in items if item.identifier == requested or item.name == requested)


def position(point):
    return (point[0], -point[2], point[1])


def material(name, rgb):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    node = next(node for node in result.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    node.inputs['Base Color'].default_value = (*rgb, 1)
    node.inputs['Roughness'].default_value = 0.62
    return result


def create_mesh(part, collection, cut=False):
    points = [position(point) for point in part['points']]
    faces = part['faces']
    mesh = bpy.data.meshes.new(part['id'] + (' section mesh' if cut else ' mechanical boundary'))
    mesh.from_pydata(points, [], faces)
    if cut:
        editable = bmesh.new()
        editable.from_mesh(mesh)
        plane = model['markers'][0]['point'][0]
        bmesh.ops.bisect_plane(editable, geom=list(editable.verts) + list(editable.edges) + list(editable.faces),
                              dist=1e-9, plane_co=(plane, 0, 0), plane_no=(1, 0, 0), clear_outer=True)
        editable.to_mesh(mesh)
        editable.free()
    mesh.update()
    obj = bpy.data.objects.new(part['id'] + (' cutaway' if cut else ''), mesh)
    collection.objects.link(obj)
    obj['Geometry'] = 'Authored tissue / exact exported mechanical boundary'
    obj['Units'] = 'metres'
    obj['Validation'] = 'Rest geometry only; loaded dynamics not yet accepted'
    mesh.materials.append(colors[part['id']])
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return obj


# This script is run with --factory-startup in a separate background Blender process.
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
scene = bpy.context.scene
scene.unit_settings.system = enum_value(scene.unit_settings, 'system', 'METRIC')
scene.unit_settings.scale_length = 1.0
colors = {
    'vagina': material('Vaginal wall', (0.43, 0.16, 0.23)),
    'cervix': material('Cervical tissue', (0.66, 0.34, 0.37)),
    'uterus': material('Uterine tissue', (0.70, 0.24, 0.29)),
    'pubis': material('Reference bone', (0.53, 0.53, 0.47)),
    'sacrum': material('Reference bone posterior', (0.53, 0.53, 0.47)),
}
whole = bpy.data.collections.new('01 Authored physical tissue')
section = bpy.data.collections.new('02 Cutaway inspection')
context = bpy.data.collections.new('03 Atlas bone registration')
for collection in (whole, section, context):
    scene.collection.children.link(collection)
for part in model['parts']:
    create_mesh(part, whole)
    create_mesh(part, section, True)
for part in reference['parts']:
    if part['id'] in ('pubis', 'sacrum'):
        obj = create_mesh(part, context)
        obj['Geometry'] = 'Unscaled atlas registration reference; not authored tissue'
context.hide_render = True
context.hide_viewport = True
section.hide_render = True
section.hide_viewport = True

camera_data = bpy.data.cameras.new('Inspection camera')
camera_data.type = enum_value(camera_data, 'type', 'ORTHO')
camera_data.ortho_scale = 0.145
camera_data.clip_start = 0.001
camera = bpy.data.objects.new('Inspection camera', camera_data)
scene.collection.objects.link(camera)
scene.camera = camera
points = [Vector(position(point)) for part in model['parts'] for point in part['points']]
minimum = Vector(tuple(min(point[axis] for point in points) for axis in range(3)))
maximum = Vector(tuple(max(point[axis] for point in points) for axis in range(3)))
center = (minimum + maximum) / 2


def view(direction):
    camera.location = center + Vector(direction).normalized() * 0.4
    camera.rotation_euler = (center - camera.location).to_track_quat('-Z', 'Y').to_euler()


for name, offset, power, size in [
    ('Key', (0.08, -0.15, 0.14), 1.2, 0.12),
    ('Fill', (-0.12, -0.02, 0.05), 0.6, 0.1),
    ('Rim', (0.03, 0.12, 0.08), 0.9, 0.1),
]:
    light = bpy.data.lights.new(name, type='AREA')
    light.energy, light.size = power, size
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = center + Vector(offset)
    obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()
world = bpy.data.worlds.new('Inspection background')
world.use_nodes = True
background = next(node for node in world.node_tree.nodes if node.type == 'BACKGROUND')
background.inputs['Color'].default_value = (0.035, 0.048, 0.065, 1)
background.inputs['Strength'].default_value = 0.35
scene.world = world
scene.render.resolution_x, scene.render.resolution_y = 1000, 1000
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = enum_value(scene.render.image_settings, 'file_format', 'PNG')
view((0.65, -1, 0.15))

notes = bpy.data.texts.new('MODEL-NOTES.txt')
notes.write('Authored thick-wall pelvic prototype. Units: metres.\n')
notes.write(f"Cervical/uterine boundary comes directly from {len(model['solid']['elements'])} positive-volume tetrahedra.\n")
notes.write('Vaginal entrance and cervical collar are open; cervical tissue provides its own canal and fundal closure.\n')
notes.write('Atlas bone/landmark placement retained for registration. No full-depth or clinical validation claimed.\n')
bpy.ops.wm.save_as_mainfile(filepath=str(FOLDER / 'pelvic-self-built-v1.blend'))
for obj in bpy.context.selected_objects:
    obj.select_set(False)
for obj in whole.objects:
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(FOLDER / 'pelvic-self-built-v1.glb'), use_selection=True)
assert (FOLDER / 'pelvic-self-built-v1.glb').read_bytes()[:4] == b'glTF', 'Exporter default must produce binary glTF'
scene.render.filepath = str(FOLDER / 'whole.png')
bpy.ops.render.render(write_still=True)
whole.hide_render = True
section.hide_render = False
view((1, -0.10, 0.04))
scene.render.filepath = str(FOLDER / 'cutaway.png')
bpy.ops.render.render(write_still=True)
print(json.dumps({'blend': str(FOLDER / 'pelvic-self-built-v1.blend'), 'glb': str(FOLDER / 'pelvic-self-built-v1.glb'),
                  'images': ['whole.png', 'cutaway.png'], 'bounds_metres': [list(minimum), list(maximum)],
                  'engine': scene.render.engine}))
