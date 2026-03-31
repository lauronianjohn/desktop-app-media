<script setup>
import { ref, reactive, onMounted, onBeforeUnmount, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
import { useCharacterStore } from '../stores/character'

const canvasContainer = ref(null)
const characterStore = useCharacterStore()
const isLoading = ref(true)
const loadError = ref(null)

const BREAST_MODEL_URLS = {
  xsmall: new URL('../assets/models/female_character_xsmall.glb', import.meta.url).href,
  small: new URL('../assets/models/female_character_small.glb', import.meta.url).href,
  medium: new URL('../assets/models/female_character_medium.glb', import.meta.url).href,
  large: new URL('../assets/models/female_character_large.glb', import.meta.url).href,
  xlarge: new URL('../assets/models/female_character_xlarge.glb', import.meta.url).href
}
const BREAST_MODEL_KEYS = Object.keys(BREAST_MODEL_URLS)
const FORCED_SKIN_COLOR = 0xf2c6a2

let renderer
let scene
let camera
let controls
let mixer
let clock
let animationId = null

let currentModelGroup = null
let currentModelRoot = null
let morphMeshes = []
let hairMaterials = []
let activeBreastTier = null
let preloadPromise = null
let queuedSwap = Promise.resolve()
let pendingBreastSize = 0.5

const cachedModels = new Map()
const currentHairColor = new THREE.Color(0x2a1a0a)
const tempPosition = new THREE.Vector3()
const tempQuaternion = new THREE.Quaternion()
const tempScale = new THREE.Vector3(1, 1, 1)
const DEFAULT_HAIR_HEX = 0x2a1a0a
const HAIR_COLOR_HEX_MAP = {
  black: 0x1a1a1a,
  brown: 0x3b2518,
  blonde: 0xd9bf77,
  'dark blonde': 0xb08a4a,
  'dirty blonde': 0xa8874f,
  'honey blonde': 0xc58e4a,
  'strawberry blonde': 0xc77c5f,
  auburn: 0x6d2f1d,
  red: 0x8a2f1b,
  'red brown': 0x5a2f21,
  blue: 0x2b4f9e,
  pink: 0xb44e8f,
  purple: 0x5c3b9e,
  magenta: 0x9d2b6b,
  gray: 0x7a7a7a,
  white: 0xdedede,
  bleached: 0xf0dba0,
  dyed: 0x5a396e,
  'brown wig': 0x4a2f22,
  shaved: 0x2b2b2b,
  bald: 0x2b2b2b,
  various: DEFAULT_HAIR_HEX,
  'various wigs': DEFAULT_HAIR_HEX,
  unknown: DEFAULT_HAIR_HEX
}

// ─── DEBUG MODE ───────────────────────────────────────────────────────────────
// Set to true to show floating spheres instead of decals so you can tune positions.
//   RED   sphere = your TATTOO_POSITIONS / PIERCING_POSITIONS coordinate
//   GREEN sphere = where the ray actually hit the skin
// Both coordinates are logged to the console so you can copy them.
// Set back to false when positions look correct.
const DEBUG_MARKERS = false;
const debugMarkerMeshes = []

function clearDebugMarkers() {
  while (debugMarkerMeshes.length) {
    const m = debugMarkerMeshes.pop()
    scene?.remove(m)
    m.geometry?.dispose()
    m.material?.dispose()
  }
}

function addDebugSphere(pos, color, label) {
  const geo = new THREE.SphereGeometry(0.018, 8, 8)
  const mat = new THREE.MeshBasicMaterial({ color, depthTest: false })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.copy(pos)
  mesh.renderOrder = 999
  scene.add(mesh)
  debugMarkerMeshes.push(mesh)
  console.log(`[DEBUG] ${label}: new THREE.Vector3(${pos.x.toFixed(3)}, ${pos.y.toFixed(3)}, ${pos.z.toFixed(3)})`)
}
// ──────────────────────────────────────────────────────────────────────────────

// Live debug position — driven by the slider panel when DEBUG_MARKERS = true
const debugPos = reactive({ x: 0, y: 0.85, z: 0.1 })
const debugLabel = ref('')

function updateDebugSpheres() {
  clearDebugMarkers()
  if (!scene || !debugLabel.value) return

  const pos = new THREE.Vector3(debugPos.x, debugPos.y, debugPos.z)
  addDebugSphere(pos, 0xff2222, `target "${debugLabel.value}"`)

  const skinMesh = findSkinMesh()
  if (!skinMesh) return
  skinMesh.updateWorldMatrix(true, false)

  const bodyCenter = new THREE.Vector3(0, pos.y, 0)
  const outDir = pos.clone().sub(bodyCenter)
  if (outDir.lengthSq() < 0.0001) outDir.set(0, 0, 1)
  outDir.normalize()

  const rayOrigin = pos.clone().add(outDir.clone().multiplyScalar(0.4))
  _rayDir.copy(outDir).negate()
  _raycaster.set(rayOrigin, _rayDir)
  _raycaster.near = 0.01
  _raycaster.far = 0.8

  const hits = _raycaster.intersectObject(skinMesh, false)
  if (hits.length) {
    addDebugSphere(hits[0].point, 0x22ff44, `hit "${debugLabel.value}"`)
  }
}

function copyDebugVector() {
  const text = `new THREE.Vector3(${debugPos.x.toFixed(3)}, ${debugPos.y.toFixed(3)}, ${debugPos.z.toFixed(3)})`
  navigator.clipboard?.writeText(text).catch(() => {})
  console.log('[DEBUG] Copied:', text)
}

const tattooDecalMeshes = []
const piercingDecalMeshes = []

const _raycaster = new THREE.Raycaster()
const _rayDir = new THREE.Vector3()
const _right = new THREE.Vector3()
const _realUp = new THREE.Vector3()

function makeTattooTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, 256, 256)
  ctx.save()
  ctx.translate(128, 128)
  ctx.strokeStyle = 'rgba(12, 4, 0, 0.92)'
  ctx.lineWidth = 18
  ctx.lineCap = 'round'
  const r = 80
  ctx.beginPath(); ctx.moveTo(-r, -r); ctx.lineTo(r, r); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(r, -r); ctx.lineTo(-r, r); ctx.stroke()
  ctx.restore()
  return new THREE.CanvasTexture(c)
}

function makeCircleTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')
  ctx.beginPath(); ctx.arc(32, 32, 14, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(15,15,15,0.92)'
  ctx.fill()
  ctx.strokeStyle = '#2a2a2a'
  ctx.lineWidth = 3
  ctx.stroke()
  return new THREE.CanvasTexture(c)
}

const TATTOO_TEXTURE = makeTattooTexture()
const CIRCLE_TEXTURE = makeCircleTexture()

function findSkinMesh() {
  if (!currentModelRoot) return null
  let best = null
  currentModelRoot.traverse((child) => {
    if (!child.isMesh || isHairMesh(child)) return
    if (!best || child.geometry.attributes.position.count > best.geometry.attributes.position.count) {
      best = child
    }
  })
  return best
}

// Approximate world positions for tattoo locations (character ~1.7 units tall, feet at y=0)
// NOTE: character faces +Z (toward viewer), so anatomical LEFT = +X (viewer's right),
//       anatomical RIGHT = -X (viewer's left)
const TATTOO_POSITIONS = {
  'Abdomen':              new THREE.Vector3(0,     1.02,  0.10),
  'Behind Left Ear':      new THREE.Vector3( 0.08,  1.52, -0.05),
  'Behind Right Ear':     new THREE.Vector3(-0.08,  1.62, -0.04),
  'Bikini Line':          new THREE.Vector3( 0,     0.88,  0.08),
  'Chest':                new THREE.Vector3( 0,     1.22,  0.12),
  'Face':                 new THREE.Vector3( 0,     1.48,  0.12),
  'Left Ankle':           new THREE.Vector3( 0.09,  0.07,  0.02),
  'Left Arm':             new THREE.Vector3( 0.33,  1.22,  0.02),
  'Left Breast':          new THREE.Vector3( 0.10,  1.18,  0.14),
  'Left Calf':            new THREE.Vector3( 0.16,  0.28,  -0.06),
  'Left Elbow':           new THREE.Vector3( 0.34,  1.12,  0.01),
  'Left Foot':            new THREE.Vector3( 0.10,  0.02,  0.05),
  'Left Forearm':         new THREE.Vector3(0.42, 1.08, 0.03),
  'Left Hand':            new THREE.Vector3(0.477, 0.950, 0.248),
  'Left Hip':             new THREE.Vector3( 0.20,  0.92,  0.05),
  'Left Knee':            new THREE.Vector3( 0.11,  0.48,  0.07),
  'Left Ring Finger':     new THREE.Vector3( 0.477, 0.950, 0.248),
  'Left Shoulder':        new THREE.Vector3(0.299, 1.359, 0.020),
  'Left Shoulder Blade':  new THREE.Vector3( 0.20,  1.33, -0.12),
  'Left Thigh':           new THREE.Vector3( 0.14,  0.68,  0.05),
  'Left Wrist':           new THREE.Vector3(0.700, 0.994, 0.287),
  'Lower Back':           new THREE.Vector3( 0,     1.02, -0.12),
  'Navel':                new THREE.Vector3( 0,     1.10,  0.10),
  'Neck':                 new THREE.Vector3( 0,     1.52,  0.06),
  'Right Ankle':          new THREE.Vector3(-0.09,  0.07,  0.02),
  'Right Arm':            new THREE.Vector3(-0.33,  1.22,  0.02),
  'Right Breast':         new THREE.Vector3(-0.14,  1.18,  0.14),
  'Right Calf':           new THREE.Vector3(-0.10,  0.28,  -0.06),
  'Right Elbow':          new THREE.Vector3(-0.34,  1.12,  0.01),
  'Right Foot':           new THREE.Vector3(-0.10,  0.02,  0.05),
  'Right Forearm':        new THREE.Vector3(-0.34,  1.08, 0.03),
  'Right Hand':           new THREE.Vector3(-0.477,  0.950,  0.248),
  'Right Hip':            new THREE.Vector3(-0.20,  0.92,  0.05),
  'Right Knee':           new THREE.Vector3(-0.11,  0.48,  0.07),
  'Right Ring Finger':    new THREE.Vector3(-0.477,  0.950,  0.248),
  'Right Shoulder':       new THREE.Vector3(-0.299,  1.359,  0.020),
  'Right Shoulder Blade': new THREE.Vector3(-0.20,  1.33, -0.12),
  'Right Thigh':          new THREE.Vector3(-0.14,  0.68,  0.05),
  'Right Wrist':          new THREE.Vector3(-0.700,  0.994,  0.287),
  'Spine':                new THREE.Vector3( 0,     1.22, -0.12),
  'Upper Back':           new THREE.Vector3( 0,     1.35, -0.12),
  'Has Tattoos':          new THREE.Vector3( 0,     1.10,  0.10),
}

// Piercings — bilateral ones (Ears, Nipples) get two markers
const PIERCING_POSITIONS = {
  'Cheek':   [new THREE.Vector3(-0.12,  1.47,  0.30)],
  'Ears':    [new THREE.Vector3(-0.168, 1.472, 0.119), new THREE.Vector3( 0.168,  1.472,  0.119)],
  'Eyebrow': [new THREE.Vector3(-0.080, 1.537, 0.400)],
  'Genital': [new THREE.Vector3(0.000, 0.797, 0.068)],
  'Lip':     [new THREE.Vector3(0.000, 1.444, 0.367)],
  'Navel':   [new THREE.Vector3(0.000, 0.966, 0.100)],
  'Nipples': [new THREE.Vector3(-0.146, 1.144, 0.221), new THREE.Vector3(0.146, 1.144, 0.221)],
  'Nose':    [new THREE.Vector3(-0.007, 1.481, 0.400)],
  'Tongue':  [new THREE.Vector3(0.000, 1.444, 0.400)],
}

function renderAllTattoos(values) {
  while (tattooDecalMeshes.length) {
    const m = tattooDecalMeshes.pop()
    scene?.remove(m)
    m.geometry?.dispose()
  }
  clearDebugMarkers()

  if (!values?.length || !scene) return

  const skinMesh = findSkinMesh()
  if (!skinMesh) return
  skinMesh.updateWorldMatrix(true, false)

  for (const value of values) {
    const pos = TATTOO_POSITIONS[value]
    if (!pos) continue

    const bodyCenter = new THREE.Vector3(0, pos.y, 0)
    const outDir = pos.clone().sub(bodyCenter)
    if (outDir.lengthSq() < 0.0001) outDir.set(0, 0, pos.z >= 0 ? 1 : -1)
    outDir.normalize()

    const rayOrigin = pos.clone().add(outDir.clone().multiplyScalar(0.4))
    _rayDir.copy(outDir).negate()
    _raycaster.set(rayOrigin, _rayDir)
    _raycaster.near = 0.01
    _raycaster.far = 0.8

    const hits = _raycaster.intersectObject(skinMesh, false)

    let hitPoint, hitNormal
    if (hits.length) {
      hitPoint = hits[0].point
      hitNormal = hits[0].face.normal.clone().transformDirection(skinMesh.matrixWorld)
    } else {
      hitPoint = pos.clone()
      hitNormal = outDir.clone()
    }

    if (DEBUG_MARKERS) continue

    const up = new THREE.Vector3(0, 1, 0)
    _right.crossVectors(up, hitNormal).normalize()
    if (_right.lengthSq() < 0.001) _right.set(1, 0, 0)
    _realUp.crossVectors(hitNormal, _right).normalize()
    const rotMat = new THREE.Matrix4().makeBasis(_right, _realUp, hitNormal)
    const orientation = new THREE.Euler().setFromRotationMatrix(rotMat)

    try {
      const geo = new DecalGeometry(skinMesh, hitPoint, orientation, new THREE.Vector3(0.07, 0.07, 0.07))
      const mat = new THREE.MeshStandardMaterial({
        map: TATTOO_TEXTURE,
        transparent: true,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        depthWrite: false,
      })
      const mesh = new THREE.Mesh(geo, mat)
      scene.add(mesh)
      tattooDecalMeshes.push(mesh)
    } catch (err) {
      console.warn('[CharacterViewer] DecalGeometry failed for tattoo:', value, err)
    }
  }
}

function renderAllPiercings(values) {
  while (piercingDecalMeshes.length) {
    const m = piercingDecalMeshes.pop()
    scene?.remove(m)
    m.geometry?.dispose()
  }

  if (!values?.length || !scene) return

  const skinMesh = findSkinMesh()
  if (!skinMesh) return
  skinMesh.updateWorldMatrix(true, false)

  for (const value of values) {
    const positions = PIERCING_POSITIONS[value]
    if (!positions) continue

    for (const pos of positions) {
      const bodyCenter = new THREE.Vector3(0, pos.y, 0)
      const outDir = pos.clone().sub(bodyCenter)
      if (outDir.lengthSq() < 0.0001) outDir.set(0, 0, pos.z >= 0 ? 1 : -1)
      outDir.normalize()

      const rayOrigin = pos.clone().add(outDir.clone().multiplyScalar(0.4))
      _rayDir.copy(outDir).negate()
      _raycaster.set(rayOrigin, _rayDir)
      _raycaster.near = 0.01
      _raycaster.far = 0.8

      const hits = _raycaster.intersectObject(skinMesh, false)

      let hitPoint, hitNormal
      if (hits.length) {
        hitPoint = hits[0].point
        hitNormal = hits[0].face.normal.clone().transformDirection(skinMesh.matrixWorld)
      } else {
        hitPoint = pos.clone()
        hitNormal = outDir.clone()
      }

      if (DEBUG_MARKERS) continue

      const up = new THREE.Vector3(0, 1, 0)
      _right.crossVectors(up, hitNormal).normalize()
      if (_right.lengthSq() < 0.001) _right.set(1, 0, 0)
      _realUp.crossVectors(hitNormal, _right).normalize()
      const rotMat = new THREE.Matrix4().makeBasis(_right, _realUp, hitNormal)
      const orientation = new THREE.Euler().setFromRotationMatrix(rotMat)

      try {
        const geo = new DecalGeometry(skinMesh, hitPoint, orientation, new THREE.Vector3(0.022, 0.022, 0.022))
        const mat = new THREE.MeshStandardMaterial({
          map: CIRCLE_TEXTURE,
          transparent: true,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
          depthWrite: false,
        })
        const mesh = new THREE.Mesh(geo, mat)
        scene.add(mesh)
        piercingDecalMeshes.push(mesh)
      } catch (err) {
        console.warn('[CharacterViewer] Piercing decal failed:', value, err)
      }
    }
  }
}

function normalizeHairLabel(value) {
  if (!value) return ''
  return String(value).trim().toLowerCase()
}

function resolveHairHex(value) {
  const normalized = normalizeHairLabel(value)
  if (normalized in HAIR_COLOR_HEX_MAP) return HAIR_COLOR_HEX_MAP[normalized]

  const firstToken = normalized.split('/')[0]?.trim()
  if (firstToken && firstToken in HAIR_COLOR_HEX_MAP) return HAIR_COLOR_HEX_MAP[firstToken]

  return DEFAULT_HAIR_HEX
}

function applyHairSelection(value) {
  const hex = resolveHairHex(value)
  currentHairColor.setHex(hex)
  applyHairColor(currentModelRoot, currentHairColor)
}

function init() {
  if (!canvasContainer.value) return

  const width = canvasContainer.value.clientWidth
  const height = canvasContainer.value.clientHeight

  scene = new THREE.Scene()
  scene.background = new THREE.Color(0xffffff)

  camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100)
  camera.position.set(1.5, 1.2, 2.5)
  camera.lookAt(0, 0.85, 0)

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
  renderer.setSize(width, height)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  canvasContainer.value.appendChild(renderer.domElement)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 0.85, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.05
  controls.minDistance = 1.0
  controls.maxDistance = 5.0
  controls.maxPolarAngle = Math.PI * 0.85

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.4)
  scene.add(ambientLight)

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.2)
  keyLight.position.set(2, 3, 2)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.bias = -0.0002
  keyLight.shadow.normalBias = 0.03
  scene.add(keyLight)

  const fillLight = new THREE.DirectionalLight(0x8888ff, 0.4)
  fillLight.position.set(-2, 1, -1)
  scene.add(fillLight)

  const rimLight = new THREE.DirectionalLight(0xffffff, 0.6)
  rimLight.position.set(0, 2, -3)
  scene.add(rimLight)

  const groundGeo = new THREE.PlaneGeometry(10, 10)
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0xf0f0f0,
    roughness: 0.8
  })
  const ground = new THREE.Mesh(groundGeo, groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  clock = new THREE.Clock()
  animate()
  window.addEventListener('resize', onResize)
}

function loadGLTF(loader, url) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject)
  })
}

async function preloadBreastModels() {
  if (preloadPromise) return preloadPromise

  const loader = new GLTFLoader()
  preloadPromise = Promise.all(
    BREAST_MODEL_KEYS.map(async (key) => {
      const gltf = await loadGLTF(loader, BREAST_MODEL_URLS[key])
      cachedModels.set(key, gltf)
    })
  )

  try {
    await preloadPromise
    loadError.value = null
  } catch (error) {
    preloadPromise = null
    throw error
  }
}

function normalizeBreastSize(value) {
  if (!Number.isFinite(Number(value))) return 0.5
  const numeric = Number(value)
  const normalized = numeric > 1 ? numeric / 100 : numeric
  return THREE.MathUtils.clamp(normalized, 0, 1)
}

function getBreastTier(value) {
  const normalized = normalizeBreastSize(value)
  if (normalized <= 0.2) return 'xsmall'
  if (normalized <= 0.4) return 'small'
  if (normalized <= 0.6) return 'medium'
  if (normalized <= 0.8) return 'large'
  return 'xlarge'
}

function cloneMaterialWithTextures(material) {
  const cloned = material.clone()
  for (const key of Object.keys(cloned)) {
    const value = cloned[key]
    if (value && value.isTexture) {
      cloned[key] = value.clone()
    }
  }
  return cloned
}

function createForcedSkinMaterial(mesh) {
  const material = new THREE.MeshStandardMaterial({
    color: FORCED_SKIN_COLOR,
    roughness: 0.72,
    metalness: 0.03
  })
  material.name = 'forced_skin_material'
  if (mesh.isSkinnedMesh) material.skinning = true
  return material
}

function isHairMesh(mesh) {
  const name = (mesh.name || '').toLowerCase()
  return (
    name.includes('hair') ||
    name.includes('pony') ||
    name.includes('long') ||
    name.includes('short') ||
    name.includes('curly') ||
    name.includes('wavy') ||
    name.includes('braid') ||
    name.includes('bun') ||
    name.includes('bob') ||
    name.includes('strand') ||
    name.includes('fringe') ||
    name.includes('bang')
  )
}

function smoothGeometryNormals(geometry) {
  let working = geometry.clone()
  working.deleteAttribute('normal')
  working = mergeVertices(working, 1e-4)
  working.computeVertexNormals()
  working.normalizeNormals()
  return working
}

function disposeMaterial(material) {
  for (const value of Object.values(material)) {
    if (value && value.isTexture) {
      value.dispose()
    }
  }
  material.dispose()
}

function disposeObject3D(root) {
  root.traverse((child) => {
    if (!child.isMesh) return
    if (child.geometry) child.geometry.dispose()

    if (Array.isArray(child.material)) {
      child.material.forEach((material) => {
        if (material) disposeMaterial(material)
      })
    } else if (child.material) {
      disposeMaterial(child.material)
    }
  })
}

function getHairColor(root) {
  if (!root) return null
  const mat = hairMaterials[0]
  if (mat && mat.color) return mat.color.clone()
  return null
}

function applyHairColor(_root, color) {
  if (!color) return
  console.log(`[CharacterViewer] applyHairColor: ${hairMaterials.length} materials, hex=#${color.getHexString()}`)
  for (const material of hairMaterials) {
    if (!material || !material.color) continue
    material.color.copy(color)
    material.map = null
    material.needsUpdate = true
  }
}

function detachCurrentModel() {
  if (currentModelRoot) {
    const hairColor = getHairColor(currentModelRoot)
    if (hairColor) currentHairColor.copy(hairColor)
  }

  if (mixer) {
    mixer.stopAllAction()
    if (currentModelRoot) mixer.uncacheRoot(currentModelRoot)
    mixer = null
  }

  if (!currentModelGroup) return
  scene.remove(currentModelGroup)
  disposeObject3D(currentModelGroup)

  currentModelGroup = null
  currentModelRoot = null
  morphMeshes = []
  hairMaterials = []
}

function buildModelInstance(sizeKey) {
  const cached = cachedModels.get(sizeKey)
  if (!cached) throw new Error(`Model not preloaded for size: ${sizeKey}`)

  const modelRoot = cloneSkeleton(cached.scene)
  const instanceMorphMeshes = []

  const instanceHairMaterials = []

  modelRoot.traverse((child) => {
    if (!child.isMesh) return

    const isHair = isHairMesh(child)
    console.log(`[CharacterViewer] mesh: "${child.name}" → ${isHair ? 'HAIR' : 'skin'}`)

    child.castShadow = true
    child.receiveShadow = false
    child.geometry = smoothGeometryNormals(child.geometry)

    if (isHair) {
      if (Array.isArray(child.material)) {
        child.material = child.material.map((material) => cloneMaterialWithTextures(material))
        instanceHairMaterials.push(...child.material)
      } else if (child.material) {
        child.material = cloneMaterialWithTextures(child.material)
        instanceHairMaterials.push(child.material)
      }
    } else {
      child.material = createForcedSkinMaterial(child)
    }

    if (child.morphTargetInfluences && child.morphTargetDictionary) {
      instanceMorphMeshes.push(child)
    }
  })

  console.log(`[CharacterViewer] hair materials found: ${instanceHairMaterials.length}`)

  const modelGroup = new THREE.Group()
  modelGroup.add(modelRoot)

  return {
    group: modelGroup,
    root: modelRoot,
    animations: cached.animations || [],
    morphTargets: instanceMorphMeshes,
    hairMats: instanceHairMaterials
  }
}

async function setBreastSize(value) {
  pendingBreastSize = normalizeBreastSize(value)
  if (!scene) return

  queuedSwap = queuedSwap.then(async () => {
    const nextSizeKey = getBreastTier(pendingBreastSize)
    if (nextSizeKey === activeBreastTier && currentModelGroup) return

    isLoading.value = true

    try {
      await preloadBreastModels()

      if (currentModelGroup) {
        tempPosition.copy(currentModelGroup.position)
        tempQuaternion.copy(currentModelGroup.quaternion)
        tempScale.copy(currentModelGroup.scale)
      } else {
        tempPosition.set(0, 0, 0)
        tempQuaternion.identity()
        tempScale.set(1, 1, 1)
      }

      detachCurrentModel()

      const { group, root, animations, morphTargets, hairMats } = buildModelInstance(nextSizeKey)
      group.position.copy(tempPosition)
      group.quaternion.copy(tempQuaternion)
      group.scale.copy(tempScale)

      currentModelGroup = group
      currentModelRoot = root
      morphMeshes = morphTargets
      hairMaterials = hairMats

      applyHairColor(root, currentHairColor)
      scene.add(group)
      activeBreastTier = nextSizeKey

      if (animations.length > 0) {
        mixer = new THREE.AnimationMixer(root)
        const idle = mixer.clipAction(animations[0])
        idle.play()
      }

      loadError.value = null
    } catch (error) {
      loadError.value = 'Failed to load character model.'
      console.error(error)
    } finally {
      isLoading.value = false
    }
  })

  return queuedSwap
}

function animate() {
  animationId = requestAnimationFrame(animate)

  const delta = clock.getDelta()
  if (mixer) mixer.update(delta)
  if (controls) controls.update()

  if (morphMeshes.length > 0) {
    for (const mesh of morphMeshes) {
      const dict = mesh.morphTargetDictionary
      if (!dict) continue

      for (const [key, value] of Object.entries(characterStore.morphTargets)) {
        if (key in dict) {
          mesh.morphTargetInfluences[dict[key]] = value
        }
      }
    }
  }

  renderer.render(scene, camera)
}

function onResize() {
  if (!canvasContainer.value) return
  const width = canvasContainer.value.clientWidth
  const height = canvasContainer.value.clientHeight
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  renderer.setSize(width, height)
}

onMounted(async () => {
  init()
  await setBreastSize(pendingBreastSize)
  applyHairSelection(characterStore.details.hairColor)
})

onBeforeUnmount(() => {
  if (animationId) cancelAnimationFrame(animationId)
  window.removeEventListener('resize', onResize)
  while (tattooDecalMeshes.length) { const m = tattooDecalMeshes.pop(); scene?.remove(m); m.geometry?.dispose() }
  while (piercingDecalMeshes.length) { const m = piercingDecalMeshes.pop(); scene?.remove(m); m.geometry?.dispose() }
  clearDebugMarkers()
  detachCurrentModel()

  if (renderer) {
    renderer.dispose()
    renderer.domElement.remove()
  }
  if (controls) controls.dispose()
})

watch(
  () => characterStore.breastSize,
  (value) => {
    setBreastSize(value ?? 0.5)
  },
  { immediate: true }
)

watch(
  () => characterStore.details.hairColor,
  (value) => {
    applyHairSelection(value)
  },
  { immediate: true }
)

watch(() => characterStore.details.tattoos, (values) => { renderAllTattoos(values) }, { deep: true })
watch(() => characterStore.details.piercings, (values) => { renderAllPiercings(values) }, { deep: true })
watch(debugPos, updateDebugSpheres, { deep: true })
</script>

<template>
  <div ref="canvasContainer" class="w-full h-full relative rounded-xl overflow-hidden">
    <!-- Loading overlay -->
    <div
      v-if="isLoading"
      class="absolute inset-0 flex items-center justify-center bg-white/80"
    >
      <div class="text-center">
        <div class="w-8 h-8 border-3 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
        <p class="text-sm text-gray-500">Loading character...</p>
      </div>
    </div>

    <!-- Debug slider panel (visible only when DEBUG_MARKERS = true) -->
    <div
      v-if="DEBUG_MARKERS && debugLabel"
      class="absolute bottom-4 left-4 z-50 w-60 rounded-xl bg-black/85 p-4 font-mono text-xs text-white select-none"
    >
      <div class="mb-3 font-bold text-yellow-300">Debug: {{ debugLabel }}</div>
      <div class="space-y-3">
        <div v-for="axis in ['x', 'y', 'z']" :key="axis">
          <div class="mb-1 flex justify-between">
            <span
              class="font-bold uppercase"
              :class="axis === 'x' ? 'text-red-400' : axis === 'y' ? 'text-green-400' : 'text-blue-400'"
            >{{ axis }}</span>
            <span>{{ debugPos[axis].toFixed(3) }}</span>
          </div>
          <input
            type="range"
            :min="axis === 'y' ? 0 : axis === 'z' ? -0.3 : -0.7"
            :max="axis === 'y' ? 1.8 : axis === 'z' ? 0.4 : 0.7"
            step="0.001"
            :value="debugPos[axis]"
            class="w-full accent-yellow-400"
            @input="debugPos[axis] = parseFloat($event.target.value)"
          />
        </div>
      </div>
      <div class="mt-3 rounded bg-black/50 px-2 py-1 text-[10px] text-gray-300 break-all">
        Vector3({{ debugPos.x.toFixed(3) }}, {{ debugPos.y.toFixed(3) }}, {{ debugPos.z.toFixed(3) }})
      </div>
      <button
        class="mt-2 w-full rounded border border-yellow-500/40 bg-yellow-500/20 py-1.5 text-yellow-300 transition hover:bg-yellow-500/40"
        @click="copyDebugVector"
      >
        Copy Vector3
      </button>
    </div>

    <!-- Error overlay -->
    <div
      v-if="loadError"
      class="absolute bottom-4 left-4 right-4 bg-red-500/90 text-white text-sm px-4 py-2 rounded-lg"
    >
      {{ loadError }}
    </div>
  </div>
</template>
