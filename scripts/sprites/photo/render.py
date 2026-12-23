"""Photo style ("fotografico"): renders the meshes of export.mjs with Blender Cycles.

python3 scripts/sprites/photo/render.py MESH_DIR OUT_DIR [--only REGEX] [--samples N] [--shard I/N] [--calibrate]

Needs Blender as a Python module (pip install bpy) and Pillow. Every sprite is graded (saturation,
contrast) and saved as WebP. AgX, the film-like view transform that gives the photographic look, shifts
colours, so calibration.json holds a gain per flower and colour that brings the median petal back to the
palette. --calibrate measures small renders and rewrites it: run it after changing a mesh, a light or a
colour. Existing sprites are skipped unless --only names them, so an interrupted run can be resumed.
"""
import argparse
import json
import math
import os
import re
import tempfile

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageEnhance

HERE = os.path.dirname(os.path.abspath(__file__))
CALIBRATION = os.path.join(HERE, 'calibration.json')
FLOWERS = ('rosa', 'peonia', 'ranuncolo', 'tulipano', 'margherita', 'gerbera', 'girasole', 'lavanda')
# Grade after the render: (saturation, contrast, brightness).
GRADE = {'rosa': (1.22, 1.04, 1.02), 'peonia': (1.3, 1.04, 1.05), 'ranuncolo': (1.2, 1.05, 1.07), 'ribbon': (1.2, 1.08, .96), 'paper': (1.0, 1.08, 1.0)}
GRADE_FLOWER, GRADE_GREEN = (1.2, 1.05, 1.04), (1.12, 1.05, 1.0)
# The film-like tone curve dulls bright yellow towards olive and cream towards beige, whatever the petals' own colour.
TINT = {'sole': (1.1, 1.02, .85), 'panna': (1.06, 1.09, 1.12)}


# ---- materials -------------------------------------------------------------------------------------

class Nodes:
    """Thin helper over a material's node tree: node(), link(), and the Principled shader."""

    def __init__(self, name):
        self.material = bpy.data.materials.new(name)
        self.material.use_nodes = True
        self.tree = self.material.node_tree
        self.bsdf = next(n for n in self.tree.nodes if n.type == 'BSDF_PRINCIPLED')
        self.output = next(n for n in self.tree.nodes if n.type == 'OUTPUT_MATERIAL')

    def node(self, kind, inputs=None, **attributes):
        n = self.tree.nodes.new(kind)
        for k, v in attributes.items():
            setattr(n, k, v)
        for k, v in (inputs or {}).items():
            n.inputs[k].default_value = v
        return n

    def link(self, a, b):
        self.tree.links.new(a, b)

    def set(self, **inputs):
        for k, v in inputs.items():
            self.bsdf.inputs[k.replace('_', ' ')].default_value = v

    def translucent(self, color, amount):
        """Mixes light coming through from behind into the surface."""
        tr = self.node('ShaderNodeBsdfTranslucent')
        mix = self.node('ShaderNodeMixShader', {0: amount})
        self.link(color, tr.inputs['Color'])
        self.link(self.bsdf.outputs[0], mix.inputs[1])
        self.link(tr.outputs[0], mix.inputs[2])
        self.link(mix.outputs[0], self.output.inputs['Surface'])


def petal_material(sss=.35, trans=.3, rough=.6, veins=.25, sheen=.25, vary=.16):
    k = Nodes('petal')
    color = k.node('ShaderNodeAttribute', attribute_name='col')
    space = k.node('ShaderNodeAttribute', attribute_name='puv')
    # Veins fan out from the claw: noise stretched along the petal, in petal space.
    stretch = k.node('ShaderNodeMapping', {'Scale': (11, 1.1, 7)})
    noise = k.node('ShaderNodeTexNoise', {'Scale': 2.2, 'Detail': 5})
    tone = k.node('ShaderNodeMapRange', {'From Min': .3, 'From Max': .7, 'To Min': 1 - vary, 'To Max': 1 + vary * .5})
    shade = k.node('ShaderNodeVectorMath', operation='SCALE')
    bump = k.node('ShaderNodeBump', {'Strength': veins, 'Distance': .02})
    k.link(space.outputs['Vector'], stretch.inputs['Vector'])
    k.link(stretch.outputs['Vector'], noise.inputs['Vector'])
    k.link(noise.outputs[0], tone.inputs['Value'])
    k.link(color.outputs['Color'], shade.inputs[0])
    k.link(tone.outputs[0], shade.inputs['Scale'])
    k.link(noise.outputs[0], bump.inputs['Height'])
    k.link(shade.outputs[0], k.bsdf.inputs['Base Color'])
    k.link(bump.outputs[0], k.bsdf.inputs['Normal'])
    k.set(Roughness=rough, Specular_IOR_Level=.28, Subsurface_Weight=sss, Subsurface_Radius=(1, .55, .45), Subsurface_Scale=.06, Sheen_Weight=sheen, Sheen_Roughness=.45)
    k.translucent(shade.outputs[0], trans)
    return k.material


def paper_material(inside):
    k = Nodes('paper')
    place = k.node('ShaderNodeTexCoord')
    geometry = k.node('ShaderNodeNewGeometry')
    fibre_space = k.node('ShaderNodeMapping', {'Scale': (1, 1, .22)})
    fibres = k.node('ShaderNodeTexNoise', {'Scale': 34, 'Detail': 8, 'Roughness': .75})
    k.link(place.outputs['Object'], fibre_space.inputs['Vector'])
    k.link(fibre_space.outputs[0], fibres.inputs['Vector'])
    # Crumple: Voronoi cells give flat facets with sharp creases between them.
    wobble = k.node('ShaderNodeTexNoise', {'Scale': 2.5})
    shifted = k.node('ShaderNodeVectorMath', {1: (.35,) * 3}, operation='MULTIPLY_ADD')
    k.link(place.outputs['Object'], wobble.inputs['Vector'])
    k.link(wobble.outputs['Color'], shifted.inputs[0])
    k.link(place.outputs['Object'], shifted.inputs[2])
    large = k.node('ShaderNodeTexVoronoi', {'Scale': 4.2}, feature='F1')
    small = k.node('ShaderNodeTexVoronoi', {'Scale': 10}, feature='F1')
    creases = k.node('ShaderNodeMath', {1: .3}, operation='MULTIPLY_ADD')
    for cells in (large, small):
        k.link(shifted.outputs[0], cells.inputs['Vector'])
    k.link(small.outputs['Distance'], creases.inputs[0])
    k.link(large.outputs['Distance'], creases.inputs[2])
    crumple = k.node('ShaderNodeBump', {'Strength': .7, 'Distance': .1})
    grain = k.node('ShaderNodeBump', {'Strength': .22, 'Distance': .01})
    k.link(creases.outputs[0], crumple.inputs['Height'])
    k.link(fibres.outputs[0], grain.inputs['Height'])
    k.link(crumple.outputs[0], grain.inputs['Normal'])
    # The inside of the sheet is paler.
    color = k.node('ShaderNodeAttribute', attribute_name='col')
    half = k.node('ShaderNodeMath', {1: .55}, operation='MULTIPLY')
    sides = k.node('ShaderNodeMix', {7: inside}, data_type='RGBA')
    k.link(geometry.outputs['Backfacing'], half.inputs[0])
    k.link(half.outputs[0], sides.inputs[0])
    k.link(color.outputs['Color'], sides.inputs[6])
    tone = k.node('ShaderNodeMapRange', {'From Min': .3, 'From Max': .7, 'To Min': .8, 'To Max': 1.1})
    shade = k.node('ShaderNodeVectorMath', operation='SCALE')
    k.link(fibres.outputs[0], tone.inputs['Value'])
    k.link(sides.outputs[2], shade.inputs[0])
    k.link(tone.outputs[0], shade.inputs['Scale'])
    k.link(shade.outputs[0], k.bsdf.inputs['Base Color'])
    k.link(grain.outputs[0], k.bsdf.inputs['Normal'])
    k.set(Roughness=.82, Specular_IOR_Level=.2)
    k.translucent(shade.outputs[0], .16)
    return k.material


def satin_material():
    k = Nodes('satin')
    color = k.node('ShaderNodeAttribute', attribute_name='col')
    space = k.node('ShaderNodeAttribute', attribute_name='puv')
    threads_space = k.node('ShaderNodeMapping', {'Scale': (1, 60, 1)})
    threads = k.node('ShaderNodeTexNoise', {'Scale': 1.5})
    bump = k.node('ShaderNodeBump', {'Strength': .12, 'Distance': .01})
    k.link(color.outputs['Color'], k.bsdf.inputs['Base Color'])
    k.link(space.outputs['Vector'], threads_space.inputs['Vector'])
    k.link(threads_space.outputs[0], threads.inputs['Vector'])
    k.link(threads.outputs[0], bump.inputs['Height'])
    k.link(bump.outputs[0], k.bsdf.inputs['Normal'])
    k.set(Roughness=.38, Sheen_Weight=.3, Specular_IOR_Level=.5)
    return k.material


PETALS = {'ranuncolo': {'trans': .34, 'vary': .1, 'veins': .12}, 'rosa': {'veins': .18}, 'peonia': {'trans': .36, 'veins': .3},
          'tulipano': {'trans': .3, 'veins': .16, 'rough': .5, 'vary': .2}, 'lavanda': {'veins': .1, 'sheen': .4}}
LEAVES = {'euca': {'rough': .6}, 'ruscus': {'rough': .45}}


def material_for(kind):
    if kind == 'paper':
        return paper_material(hex_linear('#E2C196') + (1,))
    if kind == 'ribbon':
        return satin_material()
    if kind in LEAVES:
        return petal_material(sss=.1, trans=.22, veins=.15, sheen=.15, vary=.22, **LEAVES[kind])
    return petal_material(**{'trans': .3, 'veins': .2, **PETALS.get(kind, {})})


# ---- scene -----------------------------------------------------------------------------------------

def hex_linear(h):
    return tuple(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)))


def setup_scene(samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 10
    sc.cycles.diffuse_bounces = sc.cycles.transmission_bounces = 6
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.view_settings.exposure = .95
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    world = bpy.data.worlds.new('world')
    world.use_nodes = True
    sky = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    sky.inputs[0].default_value = (1, .95, .9, 1)
    sky.inputs[1].default_value = .34
    sc.world = world
    # Warm key from the upper left, soft fill, and a light from behind that glows through the petals.
    for loc, energy, size, color in (((-3.2, -3, 4.4), 330, 2, (1, .95, .87)), ((4, -3, 1), 60, 4, (1, .93, .9)), ((1.5, 3.5, 3.5), 190, 2.2, (1, .92, .85))):
        light = bpy.data.lights.new('area', 'AREA')
        light.energy, light.size, light.color = energy, size, color
        o = bpy.data.objects.new('area', light)
        o.location = loc
        o.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(o)
    camera = bpy.data.cameras.new('camera')
    camera.type = 'ORTHO'
    sc.camera = bpy.data.objects.new('camera', camera)
    sc.collection.objects.link(sc.camera)
    return sc


class Mesh:
    """A mesh of export.mjs in the scene; paint() gives its petals a palette, or tints the ribbon."""

    def __init__(self, folder, name, info, kind):
        n, t = info['verts'], info['tris']
        raw = open(f'{folder}/{name}.bin', 'rb').read()
        f = np.frombuffer(raw, '<f4', count=n * 14)
        idx = np.frombuffer(raw, '<u4', offset=n * 56).reshape(t, 3)
        pos, self.mix, self.col, puv = (a.reshape(n, -1) for a in np.split(f, [n * 3, n * 7, n * 10]))
        data = bpy.data.meshes.new(name)
        # Y up -> Z up, viewer at -Y.
        data.from_pydata(np.stack([pos[:, 0], -pos[:, 2], pos[:, 1]], 1).tolist(), [], idx.tolist(), shade_flat=False)
        self.attribute = data.color_attributes.new('col', 'FLOAT_COLOR', 'POINT')
        data.attributes.new('puv', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', puv[:, [0, 1, 3]].astype('f4').ravel())
        data.materials.append(material_for(kind))
        self.pivot = bpy.data.objects.new('pivot', None)
        self.object = bpy.data.objects.new(name, data)
        self.object.parent = self.pivot
        for o in (self.pivot, self.object):
            bpy.context.scene.collection.objects.link(o)

    def paint(self, palette=None, tint=(1, 1, 1)):
        color = self.col * tint if palette is None else self.col + self.mix @ palette
        rgba = np.hstack([np.clip(color, 0, 1), np.ones((len(color), 1))])
        bpy.data.meshes[self.object.data.name].color_attributes['col'].data.foreach_set('color', rgba.astype('f4').ravel())
        self.object.data.update()

    def remove(self):
        bpy.data.meshes.remove(self.object.data)
        bpy.data.objects.remove(self.pivot)


def aim(sc, sprite, mesh):
    cam = sc.camera
    cam.location = (0, -12, 0)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    kind = sprite['kind']
    if kind in FLOWERS:
        # The pivot sits at the origin, the axis tipped towards the viewer.
        mesh.object.location = (0, 0, -sprite['pivot'])
        mesh.pivot.rotation_euler = (math.radians(90 - sprite['tilt']), 0, 0)
        cam.data.ortho_scale = sprite['frame']
    elif kind in LEAVES:
        cam.location.z = .55
        cam.data.ortho_scale = 1.5
    elif kind == 'ribbon':
        cam.location.z = -.12
        cam.data.ortho_scale = 1.3
    else:  # the paper is seen from a little above
        target, elevation = Vector((0, 0, .45)), math.radians(14)
        cam.location = target + Vector((0, -math.cos(elevation) * 12, math.sin(elevation) * 12))
        cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.ortho_scale = 2.6


def render(sc, sprite, size):
    sc.render.resolution_x = sc.render.resolution_y = size
    with tempfile.TemporaryDirectory() as tmp:
        sc.render.filepath = f'{tmp}/sprite.png'
        bpy.ops.render.render(write_still=True)
        image = Image.open(sc.render.filepath).convert('RGBA')
        image.load()
    alpha = image.getchannel('A')
    kind = sprite['kind']
    saturation, contrast, brightness = GRADE.get(kind, GRADE_FLOWER if kind in FLOWERS else GRADE_GREEN)
    # Transparent pixels would drag the contrast's grey point: they are black, so grade over neutral grey.
    image = Image.composite(image.convert('RGB'), Image.new('RGB', image.size, (128, 128, 128)), alpha.point(lambda a: 255 if a else 0))
    image = ImageEnhance.Color(image).enhance(saturation)
    image = ImageEnhance.Contrast(image).enhance(contrast)
    image = ImageEnhance.Brightness(image).enhance(brightness)
    if sprite.get('color') in TINT:
        image = Image.merge('RGB', [c.point(lambda v, k=k: min(255, round(v * k))) for c, k in zip(image.split(), TINT[sprite['color']])])
    image.putalpha(alpha)
    return image


# ---- calibration -----------------------------------------------------------------------------------

def to_linear(c):
    c = np.asarray(c, float)
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def median_petal(image, mesh_has_eye):
    """Median colour of the petals: opaque pixels without greens, golden or dark hearts."""
    px = np.asarray(image, float).reshape(-1, 4)
    r, g, b, a = px.T
    keep = (a > 250) & ~((g > r + 8) & (g > b))
    if mesh_has_eye:
        keep &= ~((r > 150) & (g > 110) & (b < 90) & (g > b + 40)) & (r + g + b > 150)
    return np.median(px[keep][:, :3], axis=0) / 255


def calibrate(sc, folder, index, only):
    gains = json.load(open(CALIBRATION)) if os.path.exists(CALIBRATION) else {}
    jobs = [s for s in index['sprites'] if s.get('target') and (s['kind'] == 'ribbon' or s['name'].endswith('-1'))]
    for sprite in jobs:
        key = f"{sprite['kind']}-{sprite['color']}"
        if not re.search(only, key):
            continue
        # Cream cannot get any lighter: chasing it would clip the petals to flat white.
        if sprite['color'] == 'panna':
            gains[key] = [1, 1, 1]
            continue
        mesh = Mesh(folder, sprite['mesh'], index['meshes'][sprite['mesh']], sprite['kind'])
        aim(sc, sprite, mesh)
        target = np.array([int(sprite['target'][i:i + 2], 16) / 255 for i in (1, 3, 5)])
        gain = np.array(gains.get(key, [1, 1, 1]), float)
        # On a yellow flower the filter for golden hearts would throw the petals away too.
        eye = sprite['kind'] in ('margherita', 'gerbera', 'girasole') and sprite['color'] != 'sole'
        best = (9, gain)
        for _ in range(6):
            mesh.paint(**albedo(index, sprite, gain))
            got = median_petal(render(sc, sprite, 160), eye)
            error = float(np.abs(got - target).max())
            if error < best[0]:
                best = (error, gain.copy())
            if error < .012:
                break
            gain = np.clip(gain * (np.maximum(to_linear(target), .004) / np.maximum(to_linear(got), .004)) ** .8, .15, 4)
        gains[key] = [round(float(g), 3) for g in best[1]]
        print('calibrated', key, gains[key], f'error {best[0]:.3f}', flush=True)
        mesh.remove()
    with open(CALIBRATION, 'w') as f:
        f.write('{\n' + ',\n'.join(f'  "{k}": {json.dumps(v)}' for k, v in sorted(gains.items())) + '\n}\n')


def albedo(index, sprite, gain):
    """Arguments of Mesh.paint for a sprite, with its calibration gain."""
    if sprite['kind'] == 'ribbon':
        return {'tint': np.clip(hex_linear(sprite['target']) * gain, 0, .97)}
    return {'palette': np.clip(np.array(index['petals'][sprite['color']]) * gain, 0, .97)}


# ---- command line ----------------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('meshes')
    ap.add_argument('out')
    ap.add_argument('--only', default='')
    ap.add_argument('--samples', type=int, default=36)
    ap.add_argument('--shard', default='0/1')
    ap.add_argument('--calibrate', action='store_true')
    a = ap.parse_args()
    index = json.load(open(f'{a.meshes}/index.json'))
    if a.calibrate:
        return calibrate(setup_scene(24), a.meshes, index, a.only)
    gains = json.load(open(CALIBRATION))
    shard, shards = map(int, a.shard.split('/'))
    os.makedirs(a.out, exist_ok=True)
    jobs = [s for i, s in enumerate(index['sprites']) if i % shards == shard and re.search(a.only, s['name'])]
    for sprite in jobs:
        path = f"{a.out}/{sprite['name']}.webp"
        if os.path.exists(path) and not a.only:
            continue
        sc = setup_scene(a.samples)
        mesh = Mesh(a.meshes, sprite['mesh'], index['meshes'][sprite['mesh']], sprite['kind'])
        aim(sc, sprite, mesh)
        mesh.paint(**(albedo(index, sprite, np.array(gains[f"{sprite['kind']}-{sprite['color']}"])) if sprite.get('color') else {}))
        # Rendered larger and scaled down: crisper than the denoiser at the final size.
        size = sprite['size']
        render(sc, sprite, round(size * 1.25)).resize((size, size), Image.LANCZOS).save(f'{path}.part', 'WEBP', quality=82, method=6)
        os.replace(f'{path}.part', path)  # an interrupted run leaves no broken sprite behind
        print('wrote', path, flush=True)


if __name__ == '__main__':
    main()
