# Blender 5.x headless script: builds the Gennode "live network" globe and exports GLB.
# Usage: blender -b --factory-startup --python network_globe.py -- <out.glb> [preview.png]
import bpy, bmesh, math, sys, random
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "network.glb"
PREVIEW = argv[1] if len(argv) > 1 else None

N_ANCHORS = 192
R = 1.0
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection


def mat(name, rgb, strength, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Emission Color"].default_value = (*rgb, 1)
    p.inputs["Emission Strength"].default_value = strength
    p.inputs["Roughness"].default_value = 0.35
    if alpha < 1:
        p.inputs["Alpha"].default_value = alpha
    return m


CYAN = (0.133, 0.827, 0.933)
INDIGO = (0.506, 0.549, 0.973)
M_LINK = mat("link", CYAN, 1.5, 0.5)
M_RING = mat("ring", INDIGO, 1.2, 0.6)
M_CORE = mat("core", CYAN, 4.0)
M_WIRE = mat("core_wire", INDIGO, 2.5)
M_SHELL = mat("shell", INDIGO, 0.6, 0.25)


def link_obj(name, data):
    o = bpy.data.objects.new(name, data)
    col.objects.link(o)
    return o


# ---- anchors: Fibonacci sphere ------------------------------------------------
golden = math.pi * (3 - math.sqrt(5))
pts = []
for i in range(N_ANCHORS):
    y = 1 - (i / (N_ANCHORS - 1)) * 2
    r = math.sqrt(max(0.0, 1 - y * y))
    th = golden * i
    pts.append(Vector((math.cos(th) * r, y, math.sin(th) * r)) * R)

# shuffle index order so "first N" (registered) and "first K" (online) are spread over the globe
order = list(range(N_ANCHORS))
random.shuffle(order)
for idx, pi in enumerate(order):
    e = bpy.data.objects.new(f"anchor_{idx:03d}", None)
    e.empty_display_size = 0.02
    e.location = pts[pi]
    col.objects.link(e)

# ---- links: each point to its 3 nearest neighbours, drawn as great-circle arcs ---
edges = set()
for i, p in enumerate(pts):
    near = sorted(range(N_ANCHORS), key=lambda j: (pts[j] - p).length if j != i else 9e9)[:3]
    for j in near:
        edges.add((min(i, j), max(i, j)))

curve = bpy.data.curves.new("links", "CURVE")
curve.dimensions = "3D"
curve.bevel_depth = 0.0035
curve.bevel_resolution = 0
curve.resolution_u = 1
SEG = 4
for i, j in edges:
    a, b = pts[i], pts[j]
    sp = curve.splines.new("POLY")
    sp.points.add(SEG)
    for k in range(SEG + 1):
        t = k / SEG
        v = a.lerp(b, t).normalized() * R
        sp.points[k].co = (*v, 1)
links = link_obj("links", curve)
links.data.materials.append(M_LINK)

# ---- orbit rings ---------------------------------------------------------------
def ring(name, radius, minor, rot):
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=minor,
                                     major_segments=128, minor_segments=6, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(M_RING)
    return o

ring("ring_a", 1.32, 0.004, (math.radians(72), 0, math.radians(18)))
ring("ring_b", 1.46, 0.003, (math.radians(-58), math.radians(24), 0))
ring("ring_c", 1.18, 0.0025, (math.radians(12), math.radians(-40), 0))

# ---- core: coordinator -----------------------------------------------------------
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=0.16)
core = bpy.context.active_object
core.name = "core"
bpy.ops.object.shade_smooth()
core.data.materials.append(M_CORE)

bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.3)
cw = bpy.context.active_object
cw.name = "core_wire"
wm = cw.modifiers.new("wire", "WIREFRAME")
wm.thickness = 0.012
wm.use_replace = True
cw.data.materials.append(M_WIRE)

# faint geodesic shell slightly outside the anchors
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.06)
sh = bpy.context.active_object
sh.name = "shell"
sm = sh.modifiers.new("wire", "WIREFRAME")
sm.thickness = 0.0025
sm.use_replace = True
sh.data.materials.append(M_SHELL)

# convert curve to mesh so glTF gets real geometry
bpy.ops.object.select_all(action="DESELECT")
links.select_set(True)
bpy.context.view_layer.objects.active = links
bpy.ops.object.convert(target="MESH")

# ---- optional preview render ---------------------------------------------------
if PREVIEW:
    cam_data = bpy.data.cameras.new("cam")
    cam = link_obj("cam", cam_data)
    cam.location = (0, -4.2, 0.6)
    cam.rotation_euler = (math.radians(82), 0, 0)
    scene.camera = cam
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.027, 0.05, 1)
    scene.world = world
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    scene.render.filepath = PREVIEW
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as ex:  # preview is best-effort
        print("preview failed:", ex)
    bpy.data.objects.remove(cam)

bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_apply=True,
    export_cameras=False,
    export_lights=False,
    export_animations=False,
    export_materials="EXPORT",
    export_texcoords=False,
)
print("EXPORTED", OUT, "anchors", N_ANCHORS, "links", len(edges))
