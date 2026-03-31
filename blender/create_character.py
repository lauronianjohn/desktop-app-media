"""
Blender Python Script — Stylized Humanoid Base Character
=========================================================
Run inside Blender (Scripting tab → Open → Run Script)
or via CLI:  blender --background --python create_character.py

This script:
1. Creates a base humanoid mesh from a subdivided cube (body)
2. Applies mirror modifier for symmetry
3. Sets up PBR materials (M_Body, M_Eyes, M_Hair)
4. Creates a Mixamo-compatible humanoid armature
5. Adds shape keys (morph targets) for face & body customization
6. Exports .glb ready for Three.js

Polycount target: ~20k tris after subdivision
"""

import bpy
import bmesh
import math
from mathutils import Vector

# ─── CLEANUP ────────────────────────────────────────────────
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for col in bpy.data.collections:
    bpy.data.collections.remove(col)

# ─── CONFIGURATION ──────────────────────────────────────────
CHARACTER_HEIGHT = 1.7  # meters
HEAD_RATIO = 0.13       # head is ~13% of total height
TORSO_RATIO = 0.35
LEG_RATIO = 0.47
ARM_LENGTH = 0.65

# ─── HELPER: Create PBR Material ────────────────────────────
def create_pbr_material(name, base_color=(0.7, 0.55, 0.45, 1.0), roughness=0.6, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = base_color
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat

# ─── MATERIALS ──────────────────────────────────────────────
mat_body = create_pbr_material("M_Body", (0.76, 0.57, 0.45, 1.0), 0.65, 0.0)
mat_eyes = create_pbr_material("M_Eyes", (0.95, 0.95, 0.98, 1.0), 0.1, 0.0)
mat_hair = create_pbr_material("M_Hair", (0.15, 0.10, 0.07, 1.0), 0.75, 0.0)

# ─── CREATE BASE BODY MESH ─────────────────────────────────
# We start with a UV Sphere and sculpt proportions via vertex manipulation
bpy.ops.mesh.primitive_uv_sphere_add(
    segments=32, ring_count=24,
    radius=0.15,
    location=(0, 0, CHARACTER_HEIGHT * 0.55)
)
body = bpy.context.active_object
body.name = "Character_Body"
body.data.name = "Character_Body"

# Assign body material
body.data.materials.append(mat_body)

# Enter edit mode and shape the body
bpy.ops.object.mode_set(mode='EDIT')
bm = bmesh.from_edit_mesh(body.data)

# Scale into humanoid proportions (elongate into torso shape)
for v in bm.verts:
    # Stretch vertically
    v.co.z *= 3.2
    # Narrow at waist
    waist_factor = 1.0 - 0.3 * math.exp(-((v.co.z - 0.0) ** 2) / 0.02)
    v.co.x *= waist_factor
    v.co.y *= waist_factor * 0.8

bmesh.update_edit_mesh(body.data)
bpy.ops.object.mode_set(mode='OBJECT')

# Smooth shading
bpy.ops.object.shade_smooth()

# Add subdivision surface for smoother mesh
subsurf = body.modifiers.new(name="Subdivision", type='SUBSURF')
subsurf.levels = 1
subsurf.render_levels = 2

# ─── CREATE HEAD ────────────────────────────────────────────
head_z = CHARACTER_HEIGHT * 0.88
bpy.ops.mesh.primitive_uv_sphere_add(
    segments=24, ring_count=16,
    radius=0.095,
    location=(0, 0, head_z)
)
head = bpy.context.active_object
head.name = "Character_Head"
head.data.materials.append(mat_body)

# Slightly elongate head
bpy.ops.object.mode_set(mode='EDIT')
bm_head = bmesh.from_edit_mesh(head.data)
for v in bm_head.verts:
    v.co.z *= 1.15  # taller head
    v.co.y *= 0.95   # slightly flatter front-back
bmesh.update_edit_mesh(head.data)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()

# ─── CREATE EYES ────────────────────────────────────────────
for side in [-1, 1]:
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=16, ring_count=12,
        radius=0.012,
        location=(side * 0.032, -0.08, head_z + 0.015)
    )
    eye = bpy.context.active_object
    eye.name = f"Character_Eye_{'L' if side == -1 else 'R'}"
    eye.data.materials.append(mat_eyes)
    bpy.ops.object.shade_smooth()

# ─── CREATE LIMBS (simple cylinders) ───────────────────────
def create_limb(name, start, end, radius=0.04):
    mid = [(s + e) / 2 for s, e in zip(start, end)]
    length = math.sqrt(sum((e - s) ** 2 for s, e in zip(start, end)))

    bpy.ops.mesh.primitive_cylinder_add(
        radius=radius, depth=length,
        location=mid
    )
    limb = bpy.context.active_object
    limb.name = name
    limb.data.materials.append(mat_body)

    # Rotate to align with start→end direction
    direction = Vector([e - s for s, e in zip(start, end)])
    limb.rotation_euler = direction.to_track_quat('Z', 'Y').to_euler()

    bpy.ops.object.shade_smooth()
    return limb

# Upper arms
hip_y = CHARACTER_HEIGHT * 0.55
shoulder_z = CHARACTER_HEIGHT * 0.78
shoulder_x = 0.18

create_limb("Character_UpperArm_L", (-shoulder_x, 0, shoulder_z), (-shoulder_x - 0.25, 0, shoulder_z - 0.05), 0.035)
create_limb("Character_UpperArm_R", (shoulder_x, 0, shoulder_z), (shoulder_x + 0.25, 0, shoulder_z - 0.05), 0.035)

# Lower arms
create_limb("Character_LowerArm_L", (-shoulder_x - 0.25, 0, shoulder_z - 0.05), (-shoulder_x - 0.48, 0, shoulder_z - 0.15), 0.028)
create_limb("Character_LowerArm_R", (shoulder_x + 0.25, 0, shoulder_z - 0.05), (shoulder_x + 0.48, 0, shoulder_z - 0.15), 0.028)

# Upper legs
hip_z = CHARACTER_HEIGHT * 0.45
create_limb("Character_UpperLeg_L", (-0.08, 0, hip_z), (-0.08, 0, hip_z - 0.38), 0.055)
create_limb("Character_UpperLeg_R", (0.08, 0, hip_z), (0.08, 0, hip_z - 0.38), 0.055)

# Lower legs
knee_z = hip_z - 0.38
create_limb("Character_LowerLeg_L", (-0.08, 0, knee_z), (-0.08, 0, knee_z - 0.38), 0.04)
create_limb("Character_LowerLeg_R", (0.08, 0, knee_z), (0.08, 0, knee_z - 0.38), 0.04)

# ─── JOIN ALL MESHES ────────────────────────────────────────
bpy.ops.object.select_all(action='SELECT')
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()

# Rename joined mesh
body = bpy.context.active_object
body.name = "Character_Body"
body.data.name = "Character_Body"

# ─── UV UNWRAP ──────────────────────────────────────────────
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=66, island_margin=0.02)
bpy.ops.object.mode_set(mode='OBJECT')

# ─── SHAPE KEYS (Morph Targets) ────────────────────────────
# Basis
body.shape_key_add(name="Basis", from_mix=False)

# MT_Waist — narrows/widens waist
sk_waist = body.shape_key_add(name="MT_Waist", from_mix=False)
for i, v in enumerate(body.data.vertices):
    waist_zone = math.exp(-((v.co.z - CHARACTER_HEIGHT * 0.42) ** 2) / 0.01)
    sk_waist.data[i].co.x = v.co.x * (1.0 + 0.25 * waist_zone)
    sk_waist.data[i].co.y = v.co.y * (1.0 + 0.15 * waist_zone)

# MT_Shoulders — widens/narrows shoulders
sk_shoulders = body.shape_key_add(name="MT_Shoulders", from_mix=False)
for i, v in enumerate(body.data.vertices):
    shoulder_zone = math.exp(-((v.co.z - CHARACTER_HEIGHT * 0.78) ** 2) / 0.005)
    sk_shoulders.data[i].co.x = v.co.x * (1.0 + 0.3 * shoulder_zone)

# MT_Weight — overall body thickness
sk_weight = body.shape_key_add(name="MT_Weight", from_mix=False)
for i, v in enumerate(body.data.vertices):
    sk_weight.data[i].co.x = v.co.x * 1.2
    sk_weight.data[i].co.y = v.co.y * 1.15

# MT_Breast — chest area volume
sk_breast = body.shape_key_add(name="MT_Breast", from_mix=False)
for i, v in enumerate(body.data.vertices):
    breast_zone = math.exp(-((v.co.z - CHARACTER_HEIGHT * 0.7) ** 2) / 0.003)
    front_bias = max(0, -v.co.y) / 0.15  # only affect front
    sk_breast.data[i].co.y = v.co.y - 0.04 * breast_zone * front_bias
    sk_breast.data[i].co.x = v.co.x * (1.0 + 0.1 * breast_zone * front_bias)

# MT_NoseWidth — nose area (affects head vertices near nose position)
sk_nose = body.shape_key_add(name="MT_NoseWidth", from_mix=False)
nose_pos = Vector((0, -0.085, CHARACTER_HEIGHT * 0.88 - 0.01))
for i, v in enumerate(body.data.vertices):
    dist = (Vector(v.co) - nose_pos).length
    if dist < 0.04:
        factor = 1.0 - (dist / 0.04)
        sk_nose.data[i].co.x = v.co.x * (1.0 + 0.3 * factor)

# MT_JawWidth
sk_jaw = body.shape_key_add(name="MT_JawWidth", from_mix=False)
jaw_pos = Vector((0, -0.06, CHARACTER_HEIGHT * 0.85))
for i, v in enumerate(body.data.vertices):
    dist = (Vector(v.co) - jaw_pos).length
    if dist < 0.05:
        factor = 1.0 - (dist / 0.05)
        sk_jaw.data[i].co.x = v.co.x * (1.0 + 0.25 * factor)

# MT_CheekFullness
sk_cheek = body.shape_key_add(name="MT_CheekFullness", from_mix=False)
for side in [-1, 1]:
    cheek_pos = Vector((side * 0.05, -0.07, CHARACTER_HEIGHT * 0.87))
    for i, v in enumerate(body.data.vertices):
        dist = (Vector(v.co) - cheek_pos).length
        if dist < 0.04:
            factor = 1.0 - (dist / 0.04)
            sk_cheek.data[i].co.x = v.co.x + side * 0.015 * factor
            sk_cheek.data[i].co.y = v.co.y - 0.01 * factor

# MT_HipWidth
sk_hip = body.shape_key_add(name="MT_HipWidth", from_mix=False)
for i, v in enumerate(body.data.vertices):
    hip_zone = math.exp(-((v.co.z - CHARACTER_HEIGHT * 0.45) ** 2) / 0.008)
    sk_hip.data[i].co.x = v.co.x * (1.0 + 0.25 * hip_zone)

# ─── ARMATURE (Mixamo-compatible Humanoid Rig) ─────────────
bpy.ops.object.armature_add(location=(0, 0, 0))
armature_obj = bpy.context.active_object
armature_obj.name = "Armature"
armature = armature_obj.data
armature.name = "Armature"

bpy.ops.object.mode_set(mode='EDIT')

# Remove default bone
armature.edit_bones.remove(armature.edit_bones[0])

def add_bone(name, head, tail, parent_name=None, connect=False):
    bone = armature.edit_bones.new(name)
    bone.head = Vector(head)
    bone.tail = Vector(tail)
    if parent_name and parent_name in armature.edit_bones:
        bone.parent = armature.edit_bones[parent_name]
        bone.use_connect = connect
    return bone

# Spine chain
add_bone("Hips",           (0, 0, 0.85),  (0, 0, 0.95))
add_bone("Spine",          (0, 0, 0.95),  (0, 0, 1.10), "Hips", True)
add_bone("Spine1",         (0, 0, 1.10),  (0, 0, 1.20), "Spine", True)
add_bone("Spine2",         (0, 0, 1.20),  (0, 0, 1.32), "Spine1", True)
add_bone("Neck",           (0, 0, 1.32),  (0, 0, 1.42), "Spine2", True)
add_bone("Head",           (0, 0, 1.42),  (0, 0, 1.58), "Neck", True)

# Left leg
add_bone("LeftUpLeg",      (-0.08, 0, 0.85), (-0.08, 0, 0.48), "Hips")
add_bone("LeftLeg",        (-0.08, 0, 0.48), (-0.08, 0, 0.08), "LeftUpLeg", True)
add_bone("LeftFoot",       (-0.08, 0, 0.08), (-0.08, -0.1, 0.0), "LeftLeg", True)
add_bone("LeftToeBase",    (-0.08, -0.1, 0.0), (-0.08, -0.16, 0.0), "LeftFoot", True)

# Right leg
add_bone("RightUpLeg",     (0.08, 0, 0.85), (0.08, 0, 0.48), "Hips")
add_bone("RightLeg",       (0.08, 0, 0.48), (0.08, 0, 0.08), "RightUpLeg", True)
add_bone("RightFoot",      (0.08, 0, 0.08), (0.08, -0.1, 0.0), "RightLeg", True)
add_bone("RightToeBase",   (0.08, -0.1, 0.0), (0.08, -0.16, 0.0), "RightFoot", True)

# Left arm
sx = -0.18
add_bone("LeftShoulder",   (0, 0, 1.30),     (sx, 0, 1.30), "Spine2")
add_bone("LeftArm",        (sx, 0, 1.30),     (sx - 0.25, 0, 1.28), "LeftShoulder", True)
add_bone("LeftForeArm",    (sx - 0.25, 0, 1.28), (sx - 0.48, 0, 1.20), "LeftArm", True)
add_bone("LeftHand",       (sx - 0.48, 0, 1.20), (sx - 0.56, 0, 1.18), "LeftForeArm", True)

# Right arm
sx = 0.18
add_bone("RightShoulder",  (0, 0, 1.30),     (sx, 0, 1.30), "Spine2")
add_bone("RightArm",       (sx, 0, 1.30),     (sx + 0.25, 0, 1.28), "RightShoulder", True)
add_bone("RightForeArm",   (sx + 0.25, 0, 1.28), (sx + 0.48, 0, 1.20), "RightArm", True)
add_bone("RightHand",      (sx + 0.48, 0, 1.20), (sx + 0.56, 0, 1.18), "RightForeArm", True)

bpy.ops.object.mode_set(mode='OBJECT')

# ─── PARENT MESH TO ARMATURE ───────────────────────────────
body.select_set(True)
armature_obj.select_set(True)
bpy.context.view_layer.objects.active = armature_obj
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

# ─── EXPORT GLB ────────────────────────────────────────────
import os
export_path = os.path.join(os.path.dirname(bpy.data.filepath) or "/tmp", "character.glb")

# Also export to the Electron app's public assets
app_export_path = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "..", "src", "renderer", "src", "assets", "character.glb"
)

for path in [export_path, app_export_path]:
    try:
        bpy.ops.export_scene.gltf(
            filepath=path,
            export_format='GLB',
            use_selection=False,
            export_apply=True,
            export_animations=True,
            export_morph=True,
            export_morph_normal=True,
            export_skins=True,
            export_yup=True,
        )
        print(f"Exported to: {path}")
    except Exception as e:
        print(f"Could not export to {path}: {e}")

# Save .blend file
blend_path = os.path.join(os.path.dirname(bpy.data.filepath) or "/tmp", "character.blend")
try:
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"Saved .blend to: {blend_path}")
except:
    pass

print("="*50)
print("CHARACTER CREATION COMPLETE")
print(f"Vertices: {len(body.data.vertices)}")
print(f"Polygons: {len(body.data.polygons)}")
print(f"Shape Keys: {len(body.data.shape_keys.key_blocks) if body.data.shape_keys else 0}")
print(f"Bones: {len(armature.bones)}")
print("="*50)
