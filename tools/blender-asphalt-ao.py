"""ROUND 89 Blender bake: AO crevice shading for the asphalt texture.

Run headless (CPU only, small):
  blender -b --python tools/blender-asphalt-ao.py -- <height.png> <out.png>
Height PNG is the alpha channel of public/textures/asphalt.webp exported
to PNG. A subdivided plane is displaced by it (seamless texture, so the
displacement is periodic) and Cycles bakes ambient occlusion
selected-to-active onto a flat target plane. The AO is then blended into
the asphalt albedo/height by tools/make-textures.py --asphalt-ao.
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
height_path, out_path = argv[0], argv[1]

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()

# Displaced source plane (2x2 m, 160x160 verts).
bpy.ops.mesh.primitive_grid_add(x_subdivisions=160, y_subdivisions=160, size=2)
src = bpy.context.active_object
src.name = 'asphalt-displaced'
tex = bpy.data.textures.new('asphalt-height', type='IMAGE')
tex.image = bpy.data.images.load(height_path)
tex.extension = 'REPEAT'
mod = src.modifiers.new('displace', 'DISPLACE')
mod.texture = tex
mod.texture_coords = 'UV'
mod.strength = 0.06
mod.mid_level = 0.5
bpy.ops.object.modifier_apply(modifier=mod.name)

# Flat bake target with a full-frame UV and an image node to bake into.
bpy.ops.mesh.primitive_plane_add(size=2)
tgt = bpy.context.active_object
tgt.name = 'ao-target'
img = bpy.data.images.new('asphalt-ao', 512, 512, alpha=False)
mat = bpy.data.materials.new('ao-mat')
mat.use_nodes = True
node = mat.node_tree.nodes.new('ShaderNodeTexImage')
node.image = img
mat.node_tree.nodes.active = node
tgt.data.materials.append(mat)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 8
scene.cycles.device = 'CPU'
scene.cycles.use_denoising = False
scene.render.bake.use_selected_to_active = True
scene.render.bake.cage_extrusion = 0.25
scene.render.bake.margin = 8

bpy.ops.object.select_all(action='DESELECT')
src.select_set(True)
tgt.select_set(True)
bpy.context.view_layer.objects.active = tgt
bpy.ops.object.bake(type='AO')
img.filepath_raw = out_path
img.file_format = 'PNG'
img.save()
print('R89-BLENDER-AO-OK', out_path)
