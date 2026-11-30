"""Fresh full-anatomy and physically cut tissue views from the current export."""
import json
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).parent
model = json.loads((ROOT / 'output/preview.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
collections = {}
for name in ['Full anatomy', 'Anterior dissection', 'Sagittal section', 'Static anatomical references', 'Partial bony landmarks', 'Insertion assembly']:
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)
    collections[name] = collection
colors = {'reproductive': (.43, .13, .18, 1), 'bladder': (.43, .34, .20, 1), 'rectum': (.26, .34, .33, 1)}
colors.update({'vagina': (.46, .20, .27, 1), 'cervix': (.40, .17, .24, 1),
               'uterus': (.43, .13, .18, 1), 'perineum': (.46, .37, .28, 1)})


def material(name, color, roughness=.52):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Subsurface Weight'].default_value = .045
    shader.inputs['Subsurface Radius'].default_value = (.001, .0005, .0003)
    noise = mat.node_tree.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 280
    noise.inputs['Detail'].default_value = 2
    bump = mat.node_tree.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = .18
    bump.inputs['Distance'].default_value = .00006
    mat.node_tree.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    mat.node_tree.links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    return mat


def mesh_object(name, points, faces, collection, mat, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    mesh.materials.append(mat)
    for face in mesh.polygons:
        face.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def apply_region_materials(obj, body):
    labels = body.get('faceRegions')
    if not labels:
        return
    obj.data.materials.clear()
    names = sorted(set(labels))
    for name in names:
        color = colors[name]
        if body.get('kind') == 'cut':
            color = tuple(min(1, c*1.3+.05) for c in color[:3])+(1,)
        obj.data.materials.append(material(body['name']+' '+name, color))
    indices = {name: index for index, name in enumerate(names)}
    for polygon, region in zip(obj.data.polygons, labels):
        polygon.material_index = indices[region]


for body in model['bodies']:
    if body['name'] == 'prop':
        continue
    p = [body['points'][i:i+3] for i in range(0, len(body['points']), 3)]
    f = [body['faces'][i:i+3] for i in range(0, len(body['faces']), 3)]
    mat = material(body['name'], colors[body['name']])
    obj = mesh_object(body['name'], p, f, collections['Full anatomy'], mat)
    apply_region_materials(obj, body)
    # The overview emphasizes reproductive anatomy. Neighbors remain available
    # as full meshes in the saved file and appear in the sagittal render.
    if body['name'] != 'reproductive':
        obj.hide_render = True
    if not model.get('sectionBodies'):
        clipped = obj.data.copy()
        bm = bmesh.new()
        bm.from_mesh(clipped)
        bmesh.ops.bisect_plane(bm, geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
                              plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_outer=True, clear_inner=False, dist=1e-8)
        bm.to_mesh(clipped)
        bm.free()
        section = bpy.data.objects.new(body['name']+' section', clipped)
        collections['Sagittal section'].objects.link(section)
    if body['name'] == 'reproductive':
        ghost = material('Complete translucent wall', colors['reproductive'])
        shader = next(n for n in ghost.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        shader.inputs['Alpha'].default_value = .32
        mesh_object('Complete annular tissue wall', p, f, collections['Insertion assembly'], ghost)
for body in model['bodies']:
    if body['name'] != 'prop':
        continue
    points = [body['points'][i:i+3] for i in range(0, len(body['points']), 3)]
    faces = [body['faces'][i:i+3] for i in range(0, len(body['faces']), 3)]
    prop = mesh_object('Original S - original scale', points, faces, collections['Insertion assembly'],
                       material('Prop silicone', (.22, .25, .30, 1), .58))
    prop['scope'] = 'Exact catalogue surface in initial exterior pose; no simulated motion in this file'
for section in model['sections']:
    color = colors[section['name']]
    cap_color = tuple(min(1, c*1.35+.06) for c in color[:3]) + (1,)
    mesh_object(section['name']+' tissue cut', section['points'], section['faces'],
                collections['Sagittal section'], material(section['name']+' cut', cap_color, .7), smooth=False)
for body in model.get('sectionBodies', [])+model.get('frontBodies', []):
    collection = collections['Anterior dissection' if body['name'].startswith('anterior') else 'Sagittal section']
    points = [body['points'][i:i+3] for i in range(0, len(body['points']), 3)]
    faces = [body['faces'][i:i+3] for i in range(0, len(body['faces']), 3)]
    obj = mesh_object(body['name'], points, faces, collection,
                      material(body['name'], colors[body['sourceBody']]), smooth=body['kind'] != 'cut')
    apply_region_materials(obj, body)
if model.get('dissection'):
    for kind, color in [('surface', colors['reproductive']), ('cap', (.65, .28, .28, 1))]:
        item = model['dissection'][kind]
        mesh_object('Anterior '+kind, item['points'], item['faces'], collections['Anterior dissection'],
                    material('Dissection '+kind, color, .62))
for item in model['folds']:
    mesh_object(item['name'], item['points'], item['faces'], collections['Anterior dissection'],
                material(item['name'], (.48, .20, .22, 1)))
for item in model['supports']:
    mesh_object(item['name'], item['points'], item['faces'], collections['Partial bony landmarks'],
                material(item['name'], (.39, .34, .26, 1), .8))
for reference in model['references']:
    h = reference['color'].lstrip('#')
    color = tuple((int(h[i:i+2], 16)/255)**2.2 for i in [0, 2, 4]) + (1,)
    mat = material(reference['name'], color)
    if reference['opacity'] < 1:
        shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        shader.inputs['Alpha'].default_value = reference['opacity']
    obj = mesh_object(reference['name'], reference['points'], reference['faces'], collections['Static anatomical references'], mat)
    obj['scope'] = reference['role']

camera_data = bpy.data.cameras.new('Camera')
camera = bpy.data.objects.new('Camera', camera_data)
scene.collection.objects.link(camera)
camera_data.type = next(i.identifier for i in camera_data.bl_rna.properties['type'].enum_items if i.identifier == 'ORTHO')
camera_data.ortho_scale = .182
camera_data.clip_start = .001
scene.camera = camera
target = Vector((0, .006, .067))
for index, (location, energy, size) in enumerate([((.10, .17, .22), 2.2, .16), ((-.13, .08, .12), 1.3, .12), ((.02, -.13, .16), 2.5, .12), ((0, .25, .07), 1.5, .18)]):
    kind = next(i.identifier for i in bpy.types.Light.bl_rna.properties['type'].enum_items if i.identifier == 'AREA')
    light = bpy.data.lights.new(f'Studio {index}', kind)
    light.energy, light.size = energy, size
    obj = bpy.data.objects.new(light.name, light)
    scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (target-obj.location).to_track_quat('-Z', 'Y').to_euler()
scene.world = bpy.data.worlds.new('Studio')
scene.world.use_nodes = True
background = next(n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND')
background.inputs['Color'].default_value = (.035, .038, .045, 1)
background.inputs['Strength'].default_value = .3
try:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
except TypeError:
    pass
scene.render.resolution_x = 1100
scene.render.resolution_y = 1100
scene.render.resolution_percentage = 100
scene.view_settings.exposure = -1.2
scene.render.image_settings.file_format = next(i.identifier for i in scene.render.image_settings.bl_rna.properties['file_format'].enum_items if i.identifier == 'PNG')
scene['scope'] = 'Static appearance revision; mechanical acceptance pending. Adnexa/ligaments are reference surfaces.'
scene['anatomy_hash'] = model['anatomyHash']


def select_view(mode, location, filename):
    visible = {'Full anatomy': mode == 'full', 'Anterior dissection': mode == 'front',
               'Sagittal section': mode == 'section', 'Static anatomical references': mode != 'section',
               'Partial bony landmarks': mode == 'section', 'Insertion assembly': mode == 'insertion'}
    visible['Static anatomical references'] = mode in ['front', 'full']
    for name, enabled in visible.items():
        collections[name].hide_render = not enabled
        collections[name].hide_viewport = not enabled
    camera.location = location
    view_target = Vector((0, -.012, .070)) if mode == 'section' else Vector((0, 0, -.047)) if mode == 'insertion' else target
    camera_data.ortho_scale = .430 if mode == 'insertion' else .220 if mode == 'section' else .182
    camera.rotation_euler = (view_target-camera.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = str(ROOT / 'output' / filename)


select_view('full', (.018, .31, .083), 'pelvic-rebuild-exterior.png')
bpy.ops.render.render(write_still=True)
select_view('section', (-.31, .006, .083), 'pelvic-rebuild-section.png')
bpy.ops.render.render(write_still=True)
select_view('front', (.008, .31, -.070), 'pelvic-rebuild.png')
bpy.ops.render.render(write_still=True)
select_view('insertion', (.16, .72, .05), 'pelvic-rebuild-insertion.png')
for workspace in bpy.data.workspaces:
    for screen in workspace.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                area.spaces.active.clip_start = .001
                area.spaces.active.region_3d.view_perspective = 'CAMERA'
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'output/pelvic-rebuild.blend'))
bpy.ops.render.render(write_still=True)
print(json.dumps({'overview': 'pelvic-rebuild.png', 'section': 'pelvic-rebuild-section.png',
                  'insertionAssembly': 'pelvic-rebuild-insertion.png', 'referenceSurfaces': len(model['references'])}))
