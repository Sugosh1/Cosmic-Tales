"""Convert the user's Apollo Lunar Module .blend into a light web GLB.

    ~/bpyenv/bin/python scripts/convert_lem.py        # data-raw/lem/apollo-lm-source.blend -> /tmp/lem/lem_raw.glb
    then: npx gltf-transform optimize ... (see README)

Keeps only the render-visible lander parts (drops the hidden blueprint planes, ground plane, lights,
camera), swaps Cycles-only shader groups for simple PBR colours taken from the file's own shaders,
and thins out over-dense parts so eight landers can be on screen at once.
"""
import bpy, bmesh, mathutils, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'data-raw/lem/apollo-lm-source.blend')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/lem/lem_raw.glb'
MAX_POLYS = int(os.environ.get('LEM_MAX_POLYS', '7000'))   # per part

bpy.ops.wm.open_mainfile(filepath=SRC)
S = bpy.context.scene
for o in list(S.objects):
    if o.type != 'MESH' or o.hide_render or len(o.data.polygons) == 0:
        bpy.data.objects.remove(o, do_unlink=True)

# Colours read from each material's own Cycles nodes (diffuse/glossy/glass colours, rim tints).
PBR = {
    'Glass':        ((0.10, 0.32, 0.27), 0.2, 0.15),   # window glass (Glass BSDF colour, darkened so it reads as glass)
    'Material':     ((0.80, 0.80, 0.80), 0.0, 0.7),
    'Material.001': ((0.55, 0.55, 0.57), 0.55, 0.5),   # diffuse 0.3 + glossy 0.8 mix
    'Material.002': ((0.56, 0.63, 0.63), 0.0, 0.7),
    'Material.005': ((0.30, 0.30, 0.80), 0.0, 0.6),
    'Material.006': ((0.09, 0.10, 0.14), 0.2, 0.6),
    'Material.007': ((0.38, 0.38, 0.44), 0.7, 0.35),   # rim-shader group, blue rim
    'Material.008': ((0.58, 0.58, 0.58), 0.0, 0.7),
    'Material.010': ((0.80, 0.49, 0.05), 0.3, 0.2),
    'Material.011': ((0.70, 0.70, 0.74), 0.8, 0.45),   # glossy 0.8, rim group
    'Material.012': ((0.00, 0.80, 0.00), 0.0, 0.3),
    'Material.013': ((1.00, 0.00, 0.07), 0.0, 0.3),
    'Material.014': ((0.80, 0.80, 0.80), 1.0, 0.25),
    'Material.015': ((0.80, 0.79, 0.76), 0.1, 0.55),   # diffuse 0.8 + orange rim 0.1
}
for m in bpy.data.materials:
    col, met, rough = PBR.get(m.name, ((0.7, 0.7, 0.7), 0.0, 0.6))
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = (*col, 1); bsdf.inputs['Metallic'].default_value = met; bsdf.inputs['Roughness'].default_value = rough
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
# objects without a material get the plain metal one
default = bpy.data.materials['Material.001']
for o in S.objects:
    if not any(o.data.materials): o.data.materials.clear(); o.data.materials.append(default)

# Thin out over-dense parts (collapse decimation keeps the silhouette).
before = sum(len(o.data.polygons) for o in S.objects)
for o in S.objects:
    n = len(o.data.polygons)
    if n > MAX_POLYS:
        d = o.modifiers.new('dec', 'DECIMATE'); d.ratio = MAX_POLYS / n; d.use_collapse_triangulate = True
bpy.context.view_layer.update()
for o in S.objects:
    bpy.context.view_layer.objects.active = o
    for mod in list(o.modifiers):
        with bpy.context.temp_override(object=o): bpy.ops.object.modifier_apply(modifier=mod.name)

# Join everything into one object (one mesh, one primitive per material) and bake transforms.
bpy.ops.object.select_all(action='SELECT')
for o in S.objects: o.parent and None
bpy.context.view_layer.objects.active = S.objects[0]
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.join()
lem = bpy.context.view_layer.objects.active; lem.name = 'ApolloLM'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
after = len(lem.data.polygons)
mn = mathutils.Vector([min(v.co[i] for v in lem.data.vertices) for i in range(3)])
mx = mathutils.Vector([max(v.co[i] for v in lem.data.vertices) for i in range(3)])
print(f'polys {before} -> {after}; bounds {tuple(round(v,2) for v in mn)} .. {tuple(round(v,2) for v in mx)}')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_image_format='NONE',
                          export_yup=True, export_normals=True, export_texcoords=False, export_materials='EXPORT', export_cameras=False, export_lights=False)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
