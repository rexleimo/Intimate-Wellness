"""Render an isolated, non-penetrating surface-contact study from the original assets."""

import json
import math
import struct
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / 'public' / 'models'
FRAMES = 96


def smooth(t):
    t = min(1, max(0, t))
    return t*t*(3-2*t)


def object_in(scene, name, data):
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    return obj


def liver_reference(scene):
    atlas = json.loads((MODELS / 'atlas-female.json').read_text(encoding='utf-8'))
    part = next(p for p in atlas['parts'] if p['id'] == 'HRAF0474')
    chunk = (MODELS / Path(atlas['chunks'][part['chunk']]['url']).name).read_bytes()
    verts = list(struct.iter_unpack('<fff', memoryview(chunk)[part['positions']:][:part['vertexCount']*12]))
    faces = list(struct.iter_unpack('<III', memoryview(chunk)[part['indices']:][:part['indexCount']*4]))
    mesh = bpy.data.meshes.new('HRA female | Capsule of the liver')
    mesh.from_pydata([(x, -z-.07, y-1.14) for x,y,z in verts], [], faces)
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth = True
    mat = bpy.data.materials.new('Muted terracotta | anatomy reference')
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (0.26,0.077,0.071,1)
    bsdf.inputs['Roughness'].default_value = 0.57
    mesh.materials.append(mat)
    return object_in(scene,mesh.name,mesh)


def lamp(scene,name,position,target,power,size,tint):
    data = bpy.data.lights.new(name,type='AREA')
    data.energy, data.size, data.color = power, size, tint
    obj = object_in(scene,name,data)
    obj.location = position
    obj.rotation_euler = (Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()


def stage(scene):
    camera = object_in(scene,'Studio orthographic camera',bpy.data.cameras.new('Studio lens'))
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 0.90
    target = Vector((-0.24,0,-0.045))
    camera.location = target + Vector((0,-1.8,0.60))
    camera.rotation_euler = (target-camera.location).to_track_quat('-Z','Y').to_euler()
    scene.camera = camera
    world = bpy.data.worlds.new('Quiet blue-gray studio')
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.021,0.030,0.045,1)
    bg.inputs['Strength'].default_value = 0.50
    scene.world = world
    lamp(scene,'Soft key',(-0.34,-0.48,0.66),target,54,0.69,(1,0.83,0.78))
    lamp(scene,'Cool edge',(0.28,0.31,0.40),target,31,0.46,(0.76,0.85,1))
    lamp(scene,'Fill',(-0.28,-0.35,-0.25),target,12,0.48,(0.82,0.89,1))


def create_track(scene, liver, prop):
    rest = [(v.co.x,v.co.y,v.co.z) for v in liver.data.vertices]
    anchor = min(rest,key=lambda p:p[0])
    liver.shape_key_add(name='Rest surface')
    dent = liver.shape_key_add(name='Illustrative surface indentation')
    for (x,y,z),v in zip(rest,dent.data):
        falloff = math.exp(-(((x-anchor[0])/0.044)**2+((y-anchor[1])/0.036)**2+((z-anchor[2])/0.042)**2))
        v.co.x = x + 0.008*falloff

    basis = prop.shape_key_add(name='Original XL rest surface')
    coords = [tuple(v.co) for v in basis.data]
    assert len(coords) == 22658
    length = max(z for _,_,z in coords)
    assert abs(length-0.440) < 0.00001
    for i in range(1,FRAMES+1):
        load = smooth((i-24)/22)*(1-smooth((i-56)/22))
        gap = 0.075*(1-smooth((i-1)/23)) + 0.064*smooth((i-56)/39)
        dent.value = load
        dent.keyframe_insert(data_path='value',frame=i)
        edge = min(x+(v.co.x-x)*load for (x,_,_),v in zip(rest,dent.data))

        # Smooth arc in the isolated display, held at the exterior surface.
        half = 240
        section = [(0.0,0.0)]
        for n in range(half):
            s = (n+0.5)/half
            angle = 1.07*load*(1-s)**1.35
            a,b = section[-1]
            section.append((a+math.cos(angle)*length/half,b+math.sin(angle)*length/half))
        posed = []
        for x,y,z in coords:
            s = min(1,max(0,z/length))
            f = s*half
            lo = min(half-1,int(f))
            px = section[lo][0]+(section[lo+1][0]-section[lo][0])*(f-lo)
            pz = section[lo][1]+(section[lo+1][1]-section[lo][1])*(f-lo)
            angle = 1.07*load*(1-s)**1.35
            squash = 1-0.15*load*math.exp(-((s-0.92)/0.076)**2)
            posed.append((px-x*squash*math.sin(angle),y/squash,pz+x*squash*math.cos(angle)))
        tip = max(x for x,_,_ in posed)
        shift_x = edge-tip-gap
        shift_z = anchor[2]-section[-1][1]
        key = prop.shape_key_add(name=f'Surface pose {i:03d}')
        key.data.foreach_set('co',[v for x,y,z in posed for v in (x+shift_x,y+anchor[1],z+shift_z)])
        for frame,value in ((i-1,0),(i,1),(i+1,0)):
            key.value = value
            key.keyframe_insert(data_path='value',frame=frame)
        assert abs(edge-max(x+shift_x for x,_,_ in posed)-gap)<1e-8


def main():
    source = bpy.data.objects['Flex prop XL | 440 mm']
    already = bpy.context.scene.render.engine
    scene = bpy.data.scenes.new('Isolated liver surface contact')
    bpy.context.window.scene = scene
    scene.render.engine = already
    scene.render.resolution_x, scene.render.resolution_y = 960,600
    scene.render.resolution_percentage = 100
    scene.render.fps = 24
    scene.frame_start,scene.frame_end = 1,FRAMES
    if hasattr(scene,'eevee'):
        scene.eevee.taa_render_samples = 8
    stage(scene)
    prop = object_in(scene,'Original Blender XL | isolated test prop',source.data.copy())
    prop.shape_key_clear()
    create_track(scene,liver_reference(scene),prop)
    formats = bpy.types.ImageFormatSettings.bl_rna.properties['file_format'].enum_items.keys()
    assert {'JPEG','FFMPEG'}.issubset(formats)
    scene.render.image_settings.file_format = 'JPEG'
    scene.render.image_settings.quality = 90
    scene.frame_set(24)
    scene.render.filepath = str(MODELS / 'liver-surface-contact.jpg')
    bpy.ops.render.render(write_still=True)
    scene.render.image_settings.file_format = 'FFMPEG'
    scene.render.ffmpeg.constant_rate_factor = 'MEDIUM'
    settings = scene.render.ffmpeg
    properties = settings.bl_rna.properties
    for container, codec, extension in (('WEBM','WEBM','webm'), ('MPEG4','H264','mp4')):
        assert container in properties['format'].enum_items.keys()
        assert codec in properties['codec'].enum_items.keys()
        settings.format,settings.codec = container,codec
        scene.render.filepath = str(MODELS / 'liver-surface-contact-')
        bpy.ops.render.render(animation=True)
        result = MODELS / f'liver-surface-contact-{1:04d}-{FRAMES:04d}.{extension}'
        result.replace(MODELS / f'liver-surface-contact.{extension}')
    print('Rendered 96 frames; the prop never crosses the organ exterior plane.')


if __name__ == '__main__':
    main()
