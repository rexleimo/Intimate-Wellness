"""Build an independent Blender scene from this model's exact volume boundary."""
import json
import hashlib
import sys
from pathlib import Path
import bpy
import bmesh
import numpy as np
from mathutils import Vector

folder = Path(__file__).resolve().parent / 'output'
if '--output' in sys.argv:
    folder = Path(sys.argv[sys.argv.index('--output') + 1]).resolve()
if '--coarse' in sys.argv:
    folder /= 'coarse'
model = json.loads((folder / 'model.json').read_text())
snapshot = None
loading = '--loading' in sys.argv
response = sys.argv[sys.argv.index('--response') + 1] if '--response' in sys.argv else None
if response and (Path(response).name != response or loading):
    raise ValueError('Response must be a filename stem and cannot be combined with loading')
if '--trajectory' in sys.argv or loading or response:
    run = folder / f"loading-{sys.argv[sys.argv.index('--loading') + 1]}" if loading else folder
    trajectory_path = run / ('trajectory.npz' if loading else f'{response or "free-response"}.npz')
    trajectory = np.load(trajectory_path)
    requested = sys.argv[sys.argv.index('--frame') + 1] if '--frame' in sys.argv else 'peak'
    if requested in ['rejected', 'accepted']:
        if not loading:
            raise ValueError('Accepted/rejected-state rendering requires a loading report')
        report = json.loads((run / 'report.json').read_text())
        trajectory_path = run / ('rejected-state.npz' if requested == 'rejected' else 'last-accepted-state.npz')
        retained = np.load(trajectory_path)
        recorded_time = report['failure']['attemptedTime'] if requested == 'rejected' else report['lastAcceptedState']['time']
        trajectory = {'points': retained['points'][None], 'propPoints': retained['propPoints'][None], 'time': [recorded_time]}
    if requested == 'peak':
        displacement = np.linalg.norm(trajectory['points'] - np.asarray(model['solid']['points']), axis=2)
        index = int(np.argmax(displacement.max(axis=1)))
    elif requested in ['final', 'rejected', 'accepted']:
        index = len(trajectory['time']) - 1
    else:
        index = int(requested)
    snapshot = {'frame': index, 'time': float(trajectory['time'][index]), 'source': str(trajectory_path),
                'trajectoryHash': hashlib.sha256(trajectory_path.read_bytes()).hexdigest()}
    if response:
        report = json.loads((run / f'{response}.json').read_text())
        if report['modelHash'] != hashlib.sha256((folder / 'model.json').read_bytes()).hexdigest() or report['trajectoryHash'] != snapshot['trajectoryHash']:
            raise RuntimeError('Response model or trajectory differs from its report')
        snapshot.update(responsePassed=report['passed'], fullLoadingAccepted=False)
    model['solid']['points'] = trajectory['points'][index].tolist()
    for part in model['parts']:
        part['points'] = [model['solid']['points'][node] for node in part['nodes']]
    if loading:
        report = json.loads((run / 'report.json').read_text())
        if report['identity']['model'] != hashlib.sha256((folder / 'model.json').read_bytes()).hexdigest():
            raise RuntimeError('Loading trajectory belongs to a different tissue model')
        catalog_root = folder.parent.parent if '--coarse' in sys.argv else folder.parent
        catalog = json.loads((catalog_root / 'inputs/props.json').read_text())
        profile = next(p for p in catalog['profiles'] if p['family'] == report['prop']['family'] and p['size'] == report['prop']['size'])
        model['parts'].append({'id': 'prop', 'points': trajectory['propPoints'][index].tolist(),
                               'faces': np.asarray(profile['triangles']).reshape(-1, 3).tolist()})
        snapshot.update(runStatus=report['status'],
                        record=(report['failure'].get('attemptedMeasuredState') if requested == 'rejected'
                                else report['lastAcceptedState'] if requested == 'accepted' else report['records'][index]),
                        fullLoadingAccepted=False, rejectedState=requested == 'rejected')
    folder = run / f'{"visuals" if loading else (response or "free-response") + "-visuals"}/{requested}'
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'snapshot.json').write_text(json.dumps(snapshot, indent=2))
def enum(owner, prop, value):
    return next(item.identifier for item in owner.bl_rna.properties[prop].enum_items if value in (item.identifier, item.name))
def xyz(point):
    return (point[0], -point[2], point[1])
def material(name, color):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    shader = next(node for node in result.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = 0.55
    return result
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
scene = bpy.context.scene
scene.unit_settings.system = enum(scene.unit_settings, 'system', 'METRIC')
scene.unit_settings.scale_length = 1
colors = {'vagina': (0.46, 0.17, 0.23), 'cervix': (0.72, 0.35, 0.39), 'uterus': (0.64, 0.20, 0.28), 'prop': (0.12, 0.30, 0.43)}
whole, cutaway = [bpy.data.collections.new(name) for name in ['01 Independent tissue volume', '02 Cutaway']]
for collection in [whole, cutaway]:
    scene.collection.children.link(collection)
for part in model['parts']:
    mat = material(part['id'], colors[part['id']])
    for collection in [whole, cutaway]:
        mesh = bpy.data.meshes.new(part['id'] + ' boundary')
        mesh.from_pydata([xyz(point) for point in part['points']], [], part['faces'])
        if collection == cutaway:
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
                                  dist=1e-10, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_outer=True)
            bm.to_mesh(mesh)
            bm.free()
        mesh.update()
        obj = bpy.data.objects.new(part['id'], mesh)
        collection.objects.link(obj)
        mesh.materials.append(mat)
        obj['Source'] = 'Unscaled catalogue surface carried by native rod' if part['id'] == 'prop' else 'Independent authored tetrahedral volume boundary'
        obj['Units'] = 'metres'
        obj['Dynamics status'] = 'Unaccepted loading snapshot' if loading else 'Force-and-release snapshot' if snapshot else 'Not accepted'
        for polygon in mesh.polygons:
            polygon.use_smooth = True
cutaway.hide_render = True
cutaway.hide_viewport = True
points = [Vector(xyz(point)) for point in model['solid']['points']]
if loading:
    points.extend(Vector(xyz(point)) for point in model['parts'][-1]['points'])
minimum = Vector(tuple(min(point[axis] for point in points) for axis in range(3)))
maximum = Vector(tuple(max(point[axis] for point in points) for axis in range(3)))
center = (minimum + maximum) / 2
camera_data = bpy.data.cameras.new('Model inspection')
camera_data.type = enum(camera_data, 'type', 'ORTHO')
camera_data.ortho_scale = max(maximum - minimum) * 1.3
camera_data.clip_start = 0.001
camera = bpy.data.objects.new('Model inspection', camera_data)
scene.collection.objects.link(camera)
scene.camera = camera
def view(direction):
    camera.location = center + Vector(direction).normalized() * 0.5
    camera.rotation_euler = (center - camera.location).to_track_quat('-Z', 'Y').to_euler()
for name, offset, power in [('Key', (0.1, -0.15, 0.15), 1.6), ('Fill', (-0.12, 0.04, 0.08), 0.8), ('Rim', (0.05, 0.12, 0.1), 1.2)]:
    light = bpy.data.lights.new(name, type='AREA')
    light.energy, light.size = power, 0.12
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = center + Vector(offset)
    obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()
world = bpy.data.worlds.new('Inspection background')
world.use_nodes = True
background = next(node for node in world.node_tree.nodes if node.type == 'BACKGROUND')
background.inputs['Color'].default_value = (0.025, 0.035, 0.05, 1)
background.inputs['Strength'].default_value = 0.4
scene.world = world
scene.render.resolution_x, scene.render.resolution_y = 1000, 1000
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = enum(scene.render.image_settings, 'file_format', 'PNG')
notes = bpy.data.texts.new('MODEL-README')
notes.write('Independent model built from dimensions.json. No atlas mesh or old contact solver.\n')
notes.write('Wall, vault, cervix and uterus share one conforming thick volume. Full loading is not accepted.\n')
if snapshot:
    notes.write(json.dumps(snapshot) + '\n')
view((0.7, -1, 0.1))
bpy.ops.wm.save_as_mainfile(filepath=str(folder / 'pelvic-independent.blend'))
for obj in list(bpy.context.selected_objects):
    obj.select_set(False)
for obj in whole.objects:
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(folder / 'pelvic-independent.glb'), use_selection=True)
scene.render.filepath = str(folder / 'whole.png')
bpy.ops.render.render(write_still=True)
whole.hide_render, cutaway.hide_render = True, False
view((1, -0.15, 0.02))
scene.render.filepath = str(folder / 'cutaway.png')
bpy.ops.render.render(write_still=True)
print(json.dumps({'folder': str(folder), 'engine': scene.render.engine, 'images': ['whole.png', 'cutaway.png']}))
