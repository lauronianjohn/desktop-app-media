# glTF/GLB Export Checklist for Three.js

## Pre-Export (in Blender)

### Mesh
- [ ] Single mesh named `Character_Body` (or body + head joined)
- [ ] Polycount: 15k–40k triangles (check: Viewport Overlays → Statistics)
- [ ] Clean topology: no n-gons, no isolated vertices, no duplicate faces
- [ ] Smooth shading applied
- [ ] Apply all transforms: `Ctrl+A` → All Transforms

### UVs
- [ ] Non-overlapping UVs in 0–1 space
- [ ] Smart UV Project or manual unwrap
- [ ] No UV stretching on visible areas (face, torso)

### Materials (PBR only)
- [ ] `M_Body` — skin material with Principled BSDF
- [ ] `M_Eyes` — eye material
- [ ] `M_Hair` — hair material
- [ ] All textures baked to PNG:
  - `T_Body_BaseColor.png` (2048×2048)
  - `T_Body_Normal.png` (2048×2048)
  - `T_Body_Roughness.png` (1024×1024)
  - `T_Body_Metallic.png` (1024×1024)
  - `T_Body_AO.png` (1024×1024)

### Rigging
- [ ] Armature named `Armature`
- [ ] Mixamo-compatible bone names:
  - Hips, Spine, Spine1, Spine2, Neck, Head
  - LeftUpLeg, LeftLeg, LeftFoot, LeftToeBase
  - RightUpLeg, RightLeg, RightFoot, RightToeBase
  - LeftShoulder, LeftArm, LeftForeArm, LeftHand
  - RightShoulder, RightArm, RightForeArm, RightHand
- [ ] Mesh is child of Armature (Armature modifier)
- [ ] Weight painting verified — move bones, check deformation
- [ ] Rest pose: T-pose or A-pose

### Shape Keys (Morph Targets)
- [ ] `Basis` shape key exists (always first)
- [ ] Named with `MT_` prefix:
  - `MT_Waist`, `MT_Shoulders`, `MT_Weight`, `MT_Breast`
  - `MT_HipWidth`, `MT_NoseWidth`, `MT_JawWidth`, `MT_CheekFullness`
- [ ] Each shape key tested: slide 0→1 and verify deformation
- [ ] No shape key exceeds reasonable deformation range

### Scale
- [ ] Character height ≈ 1.7m in Blender
- [ ] Scene unit: Meters
- [ ] Origin at feet (0, 0, 0)

---

## Export Settings (File → Export → glTF 2.0)

```
Format:               GLB (Binary)
Include:              ☑ Selected Objects (or all)
Transform:            ☑ +Y Up
Geometry:
  ☑ Apply Modifiers
  ☑ UVs
  ☑ Normals
  ☑ Vertex Colors (if any)
  ☑ Materials → Export
  ☑ Images → Automatic (embeds in GLB)
Animation:
  ☑ Animations (if any baked)
  ☑ Shape Keys
  ☑ Skinning
Shape Keys:
  ☑ Shape Key Normals
```

---

## Post-Export Validation

### Quick Check
1. Open https://gltf-viewer.donmccurdy.com/
2. Drag & drop `character.glb`
3. Verify:
   - [ ] Model loads without errors
   - [ ] Materials display correctly
   - [ ] Skeleton visible in viewer
   - [ ] Morph targets listed & functional

### Three.js Validation Script
```javascript
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
loader.load('character.glb', (gltf) => {
  console.log('Scene:', gltf.scene);
  console.log('Animations:', gltf.animations.length);

  gltf.scene.traverse((child) => {
    if (child.isMesh) {
      console.log('Mesh:', child.name);
      console.log('  Vertices:', child.geometry.attributes.position.count);
      console.log('  Has UVs:', !!child.geometry.attributes.uv);
      console.log('  Has Normals:', !!child.geometry.attributes.normal);
      console.log('  Materials:', child.material.name);

      if (child.morphTargetDictionary) {
        console.log('  Morph Targets:', Object.keys(child.morphTargetDictionary));
      }
      if (child.skeleton) {
        console.log('  Bones:', child.skeleton.bones.length);
      }
    }
  });
});
```

### File Size Target
- [ ] GLB file size: < 5 MB (ideally 1–3 MB)
- [ ] If too large: reduce texture resolution, decimate mesh

---

## Blender → Three.js Pipeline Summary

```
1. Model in Blender (subdivide, sculpt)
2. UV Unwrap (Smart UV Project)
3. Bake textures (BaseColor, Normal, Roughness, AO)
4. Create Armature with Mixamo bone names
5. Parent mesh → Armature (Automatic Weights)
6. Add Shape Keys (MT_Waist, MT_Breast, etc.)
7. Apply all transforms (Ctrl+A)
8. Export as GLB with settings above
9. Validate in gltf-viewer
10. Place character.glb in src/renderer/src/assets/
11. Load in CharacterViewer.vue component
```

---

## Mixamo Animation Integration

To add idle/walk/run animations:
1. Export character as FBX from Blender
2. Upload to https://www.mixamo.com/
3. Apply animations (Idle, Walking, Running)
4. Download each as FBX (Without Skin)
5. Import FBX animations back into Blender
6. Bake to NLA strips
7. Re-export GLB with all animations embedded

Alternative: Load Mixamo FBX animations separately in Three.js and retarget.
