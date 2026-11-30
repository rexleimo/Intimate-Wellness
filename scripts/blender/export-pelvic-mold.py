"""Export the rest meshes and original pigment from flex-props-v3.blend for WebGL."""

import sys
from pathlib import Path

import bpy
from mathutils import Matrix


def export(output):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in bpy.data.collections['Assets | S M L XL'].objects:
        size = obj.name.split()[2]
        obj.name = f'PelvicMold_{size}'
        obj.shape_key_clear()
        obj.animation_data_clear()
        obj.modifiers.clear()
        obj.matrix_world = Matrix.Identity(4)
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(output), export_format='GLB', use_selection=True,
        export_yup=False, export_skins=False, export_animations=False, export_extras=True,
        export_materials='EXPORT', export_normals=True,
    )


if __name__ == '__main__':
    export(Path(sys.argv[sys.argv.index('--') + 1]).resolve())
