"""
GLB -> FBX with Blender (headless). Used by the dev server (apps/web/fbx-plugin.ts) and, later, by the export worker (docs/EXPORT_WORKER.md).

  blender -b --factory-startup --python workers/blender-convert/blender_glb_to_fbx.py -- in.glb out.fbx [--lights none|keep]

Prints one line `HF_REPORT {json}` and exits 0 when the round trip (FBX re-imported) matches the GLB: same fixture count, same size of the
model (sorted dimensions, 1 % tolerance). Exit 3 = the round trip does not match, 2 = bad arguments.

--lights none (default): the FBX has meshes and empties only. Every fixture stays as an empty named fixture_<id> with its lamp body, so a Unity
                         importer can find it by name and add the light from the hfpack data. Light units do not survive FBX reliably.
--lights keep:           also writes the lights (Blender converts glTF candela to watts on import). Use it to test what Unity makes of them.
"""
import json
import sys

import bpy
from mathutils import Vector

REPORT_TOL = 0.01
SCRIPT_VERSION = 1


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    lights = 'none'
    if '--lights' in argv:
        i = argv.index('--lights')
        lights = argv[i + 1] if i + 1 < len(argv) else ''
        del argv[i:i + 2]
    if len(argv) != 2 or lights not in ('none', 'keep'):
        print('usage: blender -b --python blender_glb_to_fbx.py -- in.glb out.fbx [--lights none|keep]', file=sys.stderr)
        sys.exit(2)
    return argv[0], argv[1], lights


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    us = bpy.context.scene.unit_settings
    us.system, us.scale_length = 'METRIC', 1.0  # glTF is in metres


def scene_stats():
    objs = list(bpy.context.scene.objects)
    meshes = [o for o in objs if o.type == 'MESH']
    lo, hi = Vector((1e18,) * 3), Vector((-1e18,) * 3)
    for o in meshes:
        for c in o.bound_box:
            p = o.matrix_world @ Vector(c)
            lo = Vector(min(a, b) for a, b in zip(lo, p))
            hi = Vector(max(a, b) for a, b in zip(hi, p))
    dims = sorted((hi - lo)[:]) if meshes else [0.0, 0.0, 0.0]
    return {
        'objects': len(objs),
        'meshes': len(meshes),
        'lights': len([o for o in objs if o.type == 'LIGHT']),
        'fixtures': len([o for o in objs if o.name.startswith('fixture_')]),  # a ".001" suffix on a duplicate name still counts
        'dims_sorted_m': [round(d, 4) for d in dims],
    }


def flatten_fixture_props():
    """glTF `extras.holoforge` arrives as one nested custom property; FBX custom properties are flat, so copy the plain values as hf_<name>."""
    for o in bpy.context.scene.objects:
        hf = o.get('holoforge')
        if hf is None:
            continue
        d = hf.to_dict() if hasattr(hf, 'to_dict') else dict(hf)
        for k, v in d.items():
            if isinstance(v, (bool, int, float, str)):
                o['hf_' + k] = v


def export_fbx(out, lights):
    types = {'EMPTY', 'MESH'} | ({'LIGHT'} if lights == 'keep' else set())
    wanted = dict(
        filepath=out, use_selection=False, object_types=types,
        global_scale=1.0, apply_unit_scale=True, apply_scale_options='FBX_SCALE_ALL',  # to confirm in Unity: a 1 m cube must be 1 unit
        axis_forward='-Z', axis_up='Y', bake_space_transform=False,
        path_mode='COPY', embed_textures=True, use_custom_props=True, use_metadata=True,
    )
    known = set(bpy.ops.export_scene.fbx.get_rna_type().properties.keys())
    kwargs = {k: v for k, v in wanted.items() if k in known}
    skipped = sorted(set(wanted) - known)
    bpy.ops.export_scene.fbx(**kwargs)
    return skipped


def main():
    src, out, lights = parse_args()
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=src)
    before = scene_stats()
    flatten_fixture_props()
    skipped = export_fbx(out, lights)

    reset_scene()
    bpy.ops.import_scene.fbx(filepath=out)
    after = scene_stats()

    problems = []
    if after['fixtures'] != before['fixtures']:
        problems.append(f"fixtures {before['fixtures']} -> {after['fixtures']}")
    if after['meshes'] < before['meshes']:
        problems.append(f"meshes {before['meshes']} -> {after['meshes']}")
    if lights == 'keep' and after['lights'] != before['lights']:
        problems.append(f"lights {before['lights']} -> {after['lights']}")  # the FBX lost lights on the way
    for a, b in zip(before['dims_sorted_m'], after['dims_sorted_m']):
        if abs(a - b) > REPORT_TOL * max(abs(a), 1.0):
            problems.append(f"size {before['dims_sorted_m']} -> {after['dims_sorted_m']}")
            break
    report = {'script': SCRIPT_VERSION, 'blender': bpy.app.version_string, 'lights': lights, 'before': before, 'after': after,
              'skipped_options': skipped, 'problems': problems}
    print('HF_REPORT ' + json.dumps(report))
    sys.exit(3 if problems else 0)


main()
