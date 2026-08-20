<script setup>
import { ref, computed, watch, nextTick, reactive } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useMediaPath } from '../composables/useMediaPath.js'
import { isOnline, pushAfterWrite } from '../services/syncOrchestrator.js'
import { uploadLocalFile } from '../services/syncService.js'
import { useSettingsStore } from '../stores/settings.js'
import { useFavoritesStore } from '../stores/favorites.js'
import { useToastStore } from '../stores/toast.js'
import { videoApi } from '../services/videoApi.js'
import { useAuthStore } from '../stores/auth.js'
import { useMediaStore } from '../stores/media.js'
import { useSceneDetector } from '../composables/useSceneDetector.js'

const { resolveImagePath, resolveLocalVideoPath } = useMediaPath()
const settingsStore = useSettingsStore()
const favoritesStore = useFavoritesStore()
const authStore = useAuthStore()
const toast = useToastStore()
const mediaStore = useMediaStore()
const { scenes: detectedScenes, detecting, cutting, progress: cutProgress, error: sceneError, results: cutResults, detect, cut } = useSceneDetector()
const showScenePanel = ref(false)
const sceneThreshold = ref(0.6)
const sceneMinMinutes = ref(10)

// Maps scene.id → saved DB video id (populated after cutAndSave)
const savedSceneVideoIds = reactive({})

// Performer picker for a cut scene
const scenePerformerModal = ref(false)
const scenePerformerVideoId = ref(null)
const scenePerformerTitle = ref('')
const allPerformers = ref([])
const scenePerformerIds = ref([])
const performerSearch = ref('')
const savingPerformers = ref(false)

const props = defineProps({
  show: { type: Boolean, default: false },
  video: { type: Object, default: null }
})

const emit = defineEmits(['close', 'toggleFavorite', 'update', 'play', 'delete', 'edit', 'scenecutter'])

const router = useRouter()
const route = useRoute()

function goToSceneCutter() {
  emit('scenecutter', currentVideo.value.id)
  emit('close')
}

const activeTab = ref('related')
const relatedVideos = ref([])
const performers = ref([])
const perfSortBy = ref('name')
const perfSortDir = ref('asc')

function setPerfSort(key) {
  if (perfSortBy.value === key) {
    perfSortDir.value = perfSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    perfSortBy.value = key
    perfSortDir.value = key === 'created_at' ? 'desc' : 'asc'
  }
}

const sortedPerformers = computed(() => {
  const list = [...performers.value]
  const dir = perfSortDir.value === 'asc' ? 1 : -1
  return list.sort((a, b) => {
    if (perfSortBy.value === 'name') return dir * a.name.localeCompare(b.name)
    if (perfSortBy.value === 'fav') {
      const af = favoritesStore.favoritePerformers.some(f => f.id === a.id || f.performer_id === a.id) ? 1 : 0
      const bf = favoritesStore.favoritePerformers.some(f => f.id === b.id || f.performer_id === b.id) ? 1 : 0
      return dir * (bf - af)
    }
    if (perfSortBy.value === 'scenes') return dir * ((a.scenes_count || 0) - (b.scenes_count || 0))
    if (perfSortBy.value === 'movies') return dir * ((a.movies_count || 0) - (b.movies_count || 0))
    if (perfSortBy.value === 'pictures') return dir * ((a.pictures_count || 0) - (b.pictures_count || 0))
    if (perfSortBy.value === 'created_at') return dir * ((a.created_at || '').localeCompare(b.created_at || ''))
    return 0
  })
})

const currentVideo = ref(null)
const scenes = ref([])
const sceneThumbnails = reactive({})
const parentVideo = ref(null)

// null = not checked yet, true = found, false = missing
const fileStatus = ref(null)
const thumbnailError = ref(false)
const osThumbnail = ref(null)

async function loadOsThumbnail(v) {
  osThumbnail.value = null
  if (!v || v.video_type === 'picture') return
  const path = v.local_video_path
  if (!path) return
  try {
    osThumbnail.value = await window.api.getVideoThumbnail(path)
  } catch {}
}
const selectedPerformer = ref(null)
const selectedPerformerTab = ref('bio')
const selectedPerformerVideos = ref([])
const selectedPerformerMediaTab = ref('full')

const spFullCount    = computed(() => selectedPerformerVideos.value.filter(v => v.video_type === 'full').length)
const spSceneCount   = computed(() => selectedPerformerVideos.value.filter(v => v.video_type === 'scene').length)
const spPictureCount = computed(() => selectedPerformerVideos.value.filter(v => v.video_type === 'picture').length)
const spFilteredVideos = computed(() => selectedPerformerVideos.value.filter(v => v.video_type === selectedPerformerMediaTab.value))

const spSortBy = ref('title')
const spSortDir = ref('asc')

function setSpSort(col) {
  if (spSortBy.value === col) {
    spSortDir.value = spSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    spSortBy.value = col
    spSortDir.value = col === 'title' ? 'asc' : 'desc'
  }
}

watch(selectedPerformerMediaTab, () => { spSortBy.value = 'title'; spSortDir.value = 'asc' })

const spSortedVideos = computed(() => {
  const arr = [...spFilteredVideos.value]
  const dir = spSortDir.value === 'asc' ? 1 : -1
  return arr.sort((a, b) => {
    let va, vb
    if (spSortBy.value === 'title') { va = (a.title || '').toLowerCase(); vb = (b.title || '').toLowerCase() }
    else if (spSortBy.value === 'distributor') { va = (a.distributor || '').toLowerCase(); vb = (b.distributor || '').toLowerCase() }
    else if (spSortBy.value === 'scene_number') { va = a.scene_number ?? -1; vb = b.scene_number ?? -1 }
    else if (spSortBy.value === 'year') { va = a.year_of_production || (a.created_at ? new Date(a.created_at).getFullYear() : 0); vb = b.year_of_production || (b.created_at ? new Date(b.created_at).getFullYear() : 0) }
    else { va = a.created_at || ''; vb = b.created_at || '' }
    if (va < vb) return -dir
    if (va > vb) return dir
    return 0
  })
})

async function openPerformerPopup(p) {
  selectedPerformerTab.value = 'bio'
  selectedPerformerMediaTab.value = 'full'
  selectedPerformerVideos.value = []
  spSortBy.value = 'title'
  spSortDir.value = 'asc'
  try {
    const detail = await window.db.performers.getById(p.id)
    selectedPerformer.value = detail || p
  } catch {
    selectedPerformer.value = p
  }
  try {
    selectedPerformerVideos.value = await window.db.videos.getByPerformerId(p.id) || []
  } catch {}
}

const findingFile = ref(false)
const findingCover = ref(false)
const downloadingVideo = ref(false)
const downloadingCover = ref(false)
const uploadingVideo = ref(false)
const uploadingThumb = ref(false)
// videoId -> true (found) / false (missing)
const relatedFileStatus = ref({})

const isPicture = computed(() => currentVideo.value?.video_type === 'picture')

const pictureImages = ref([])
const lightboxIndex = ref(null)

async function scanDirs(dirs) {
  const imageExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'])
  const allImages = []
  // Deduplicate dirs (seeder may produce duplicate paths)
  const seen = new Set()
  for (const entry of dirs) {
    if (!entry || seen.has(entry)) continue
    seen.add(entry)
    // If entry looks like an image file, add directly
    const ext = entry.replace(/\\/g, '/').split('/').pop().toLowerCase().match(/\.[^.]+$/)
    if (ext && imageExts.has(ext[0])) {
      allImages.push(entry)
      continue
    }
    // Otherwise treat as directory and scan
    try {
      const images = await window.electron.ipcRenderer.invoke('read-image-dir', entry)
      if (Array.isArray(images)) allImages.push(...images)
    } catch {}
  }
  return allImages
}

async function loadPictureImages(v) {
  pictureImages.value = []
  lightboxIndex.value = null
  if (v?.video_type !== 'picture') return

  // 1. local_video_path — may be a JSON array of directories OR image file paths
  if (v.local_video_path) {
    try {
      const parsed = JSON.parse(v.local_video_path)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const images = await scanDirs(parsed)
        // Only use results if we actually found image files
        if (images.length > 0) {
          pictureImages.value = images
          return
        }
        // dirs scanned but no images found — stop here, don't use dir paths as src
        return
      }
    } catch {
      // Plain string — treat as a single directory
      const images = await scanDirs([v.local_video_path])
      if (images.length > 0) {
        pictureImages.value = images
        return
      }
    }
  }

  // 2. video_path — JSON array or plain string of directories
  if (v.video_path) {
    try {
      let dirs = []
      try {
        const parsed = JSON.parse(v.video_path)
        dirs = Array.isArray(parsed) ? parsed : [v.video_path]
      } catch {
        dirs = [v.video_path]
      }
      pictureImages.value = await scanDirs(dirs)
    } catch {}
  }
}

const lightboxEl = ref(null)

function openLightbox(i) {
  lightboxIndex.value = i
  nextTick(() => lightboxEl.value?.focus())
}
function closeLightbox() {
  lightboxIndex.value = null
}
function lightboxPrev() {
  if (lightboxIndex.value === null) return
  lightboxIndex.value = (lightboxIndex.value - 1 + pictureImages.value.length) % pictureImages.value.length
}
function lightboxNext() {
  if (lightboxIndex.value === null) return
  lightboxIndex.value = (lightboxIndex.value + 1) % pictureImages.value.length
}
function handleLightboxKey(e) {
  if (lightboxIndex.value === null) return
  if (e.key === 'ArrowLeft') lightboxPrev()
  else if (e.key === 'ArrowRight') lightboxNext()
  else if (e.key === 'Escape') closeLightbox()
}

function getFilename(p) {
  if (!p) return ''
  return p.replace(/\\/g, '/').split('/').filter(Boolean).pop() || ''
}

function toFileUrl(path) {
  if (!path) return ''
  if (path.startsWith('http') || path.startsWith('file://')) return path
  const normalized = path.replace(/\\/g, '/')
  const encoded = normalized.split('/').map(seg =>
    /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)
  ).join('/')
  return 'file:///' + encoded
}

function extractDuration(localPath) {
  return new Promise((resolve) => {
    const vid = document.createElement('video')
    vid.preload = 'metadata'
    vid.src = toFileUrl(localPath)
    vid.onloadedmetadata = () => {
      resolve(isFinite(vid.duration) ? Math.round(vid.duration) : null)
      vid.src = ''
    }
    vid.onerror = () => { resolve(null); vid.src = '' }
  })
}

async function checkFile(v) {
  fileStatus.value = null
  // Picture sets don't have a video file — skip entirely
  if (v?.video_type === 'picture') return

  // Use local_video_path directly if available (no S3 URL needed)
  if (v?.local_video_path) {
    try {
      fileStatus.value = await window.api.fileExists(v.local_video_path)
    } catch {
      fileStatus.value = false
    }
    if (fileStatus.value) {
      const duration = await extractDuration(v.local_video_path)
      if (duration && duration !== v.duration) {
        await window.db.videos.update(v.id, { duration })
        currentVideo.value = { ...currentVideo.value, duration }
        const idx = mediaStore.items.findIndex(m => m.id === v.id)
        if (idx !== -1) mediaStore.items[idx] = { ...mediaStore.items[idx], duration }
      }
    }
    return
  }

  if (!v?.video_path && !v?.local_video_path) { fileStatus.value = false; return }

  const localPath = resolveLocalVideoPath(v.video_path, v.local_video_path)

  // No local path derivable = http URL but no videoDirectory configured.
  // If online we can still stream; if offline we can't play.
  if (!localPath) {
    fileStatus.value = isOnline.value ? true : false
    return
  }

  try {
    fileStatus.value = await window.api.fileExists(localPath)
  } catch {
    fileStatus.value = false
  }

  // Always extract duration from file and update if it changed
  if (fileStatus.value) {
    const duration = await extractDuration(localPath)
    if (duration && duration !== v.duration) {
      await window.db.videos.update(v.id, { duration })
      currentVideo.value = { ...currentVideo.value, duration }
      const idx = mediaStore.items.findIndex(m => m.id === v.id)
      if (idx !== -1) mediaStore.items[idx] = { ...mediaStore.items[idx], duration }
    }
  }
}

async function findInLibrary() {
  findingFile.value = true
  try {
    const filename = getFilename(currentVideo.value?.local_video_path || currentVideo.value?.video_path || '')
    const dir = settingsStore.videoDirectory
    let found = null

    // 1. Auto-scan directory by filename
    if (filename && dir) {
      found = await window.api.findFileInDirectory(dir, filename)
    }

    // 2. Fall back to file picker
    if (!found) {
      found = await window.api.selectFile([
        { name: 'Videos', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'm4v'] }
      ])
    }

    if (found) {
      const updates = { local_video_path: found }
      try {
        await window.db.videos.update(currentVideo.value.id, updates)
      } catch (e) {
        console.error('Failed to save video path:', e)
        toast.add('Failed to save path to database.', 'error')
        return
      }
      currentVideo.value = { ...currentVideo.value, ...updates }
      await checkFile(currentVideo.value)
      emit('update', currentVideo.value)
      toast.add('Video path saved.', 'success')
      // Load OS thumbnail if still no cover
      if (!currentVideo.value.local_thumbnail_path && !currentVideo.value.thumbnail_path) {
        loadOsThumbnail(currentVideo.value)
      }
      // Sync to server
      if (isOnline.value) {
        try { await videoApi.update(currentVideo.value.id, updates) } catch {}
      }
    }
  } catch (e) {
    console.error('findInLibrary error:', e)
    toast.add('Error finding file.', 'error')
  } finally {
    findingFile.value = false
  }
}

async function findCoverInLibrary() {
  findingCover.value = true
  try {
    const baseName = getFilename(currentVideo.value?.local_video_path || currentVideo.value?.video_path || '').replace(/\.[^.]+$/, '')
    const searchDirs = [settingsStore.imageDirectory, settingsStore.videoDirectory].filter(Boolean)
    let found = null

    // 1. Auto-scan: look for image with same base name across image/video dirs
    if (baseName && searchDirs.length) {
      outer: for (const dir of searchDirs) {
        for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
          const result = await window.api.findFileInDirectory(dir, `${baseName}.${ext}`)
          if (result) { found = result; break outer }
        }
      }
    }

    // 2. Fall back to file picker
    if (!found) {
      found = await window.api.selectFile([
        { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }
      ])
    }

    if (found) {
      const updates = { local_thumbnail_path: found }
      try {
        await window.db.videos.update(currentVideo.value.id, updates)
      } catch (e) {
        console.error('Failed to save cover path:', e)
        toast.add('Failed to save cover path to database.', 'error')
        return
      }
      currentVideo.value = { ...currentVideo.value, ...updates }
      thumbnailError.value = false
      osThumbnail.value = null
      // Add found cover to video_images if not already tracked
      try {
        await window.db.videoImages.create({ video_id: currentVideo.value.id, path: found, is_primary: videoCovers.value.length === 0 ? 1 : 0 })
        await loadCovers(currentVideo.value.id)
      } catch {}
      emit('update', currentVideo.value)
      toast.add('Cover saved.', 'success')
      // Sync to server
      if (isOnline.value) {
        try { await videoApi.update(currentVideo.value.id, updates) } catch {}
      }
    }
  } catch (e) {
    console.error('findCoverInLibrary error:', e)
    toast.add('Error finding cover.', 'error')
  } finally {
    findingCover.value = false
  }
}

async function downloadVideoFromS3() {
  const url = currentVideo.value?.video_path
  const dir = settingsStore.videoDirectory
  if (!url || !url.startsWith('http')) return
  if (!dir) { alert('Please set a Video Directory in Settings first.'); return }
  downloadingVideo.value = true
  try {
    const localPath = await window.api.downloadUrlToDir(url, dir)
    await window.db.videos.update(currentVideo.value.id, { local_video_path: localPath })
    currentVideo.value = { ...currentVideo.value, local_video_path: localPath }
    fileStatus.value = true
  } catch (e) {
    console.error('Video download failed:', e)
  } finally {
    downloadingVideo.value = false
  }
}

async function downloadCoverFromS3() {
  const url = currentVideo.value?.thumbnail_path
  const dir = settingsStore.imageDirectory
  if (!url || !url.startsWith('http')) return
  if (!dir) { alert('Please set an Image Directory in Settings first.'); return }
  downloadingCover.value = true
  try {
    const localPath = await window.api.downloadUrlToDir(url, dir)
    await window.db.videos.update(currentVideo.value.id, { local_thumbnail_path: localPath })
    currentVideo.value = { ...currentVideo.value, local_thumbnail_path: localPath }
  } catch (e) {
    console.error('Cover download failed:', e)
  } finally {
    downloadingCover.value = false
  }
}

async function uploadVideoToS3() {
  const localPath = currentVideo.value?.local_video_path
  if (!localPath) return
  uploadingVideo.value = true
  try {
    const s3Url = await uploadLocalFile(localPath, authStore.token)
    if (s3Url) {
      const updates = { video_path: s3Url }
      await window.db.videos.update(currentVideo.value.id, updates)
      currentVideo.value = { ...currentVideo.value, ...updates }
      emit('update', currentVideo.value)
      if (isOnline.value) {
        try { await videoApi.update(currentVideo.value.id, updates) } catch {}
      }
    }
  } catch (e) {
    console.error('Video S3 upload failed:', e)
  } finally {
    uploadingVideo.value = false
  }
}

async function uploadThumbToS3() {
  const localPath = currentVideo.value?.local_thumbnail_path
  if (!localPath) return
  uploadingThumb.value = true
  try {
    const s3Url = await uploadLocalFile(localPath, authStore.token)
    if (s3Url) {
      const updates = { thumbnail_path: s3Url }
      await window.db.videos.update(currentVideo.value.id, updates)
      currentVideo.value = { ...currentVideo.value, ...updates }
      emit('update', currentVideo.value)
      if (isOnline.value) {
        try { await videoApi.update(currentVideo.value.id, updates) } catch {}
      }
    }
  } catch (e) {
    console.error('Thumbnail S3 upload failed:', e)
  } finally {
    uploadingThumb.value = false
  }
}

async function checkRelatedFiles(videos) {
  const statuses = {}
  await Promise.all(videos.map(async (v) => {
    if (!v.video_path && !v.local_video_path) { statuses[v.id] = false; return }
    const localPath = resolveLocalVideoPath(v.video_path, v.local_video_path)
    if (!localPath) { statuses[v.id] = false; return }
    statuses[v.id] = await window.api.fileExists(localPath)
  }))
  relatedFileStatus.value = statuses
}

async function loadForVideo(v) {
  relatedVideos.value = []
  performers.value = []
  relatedFileStatus.value = {}
  scenes.value = []
  Object.keys(sceneThumbnails).forEach(k => delete sceneThumbnails[k])
  parentVideo.value = null
  if (!v) return

  try {
    const all = await window.db.videos.getAll({ limit: 7 })
    relatedVideos.value = all.filter((r) => r.id !== v.id).slice(0, 6)
    checkRelatedFiles(relatedVideos.value)
  } catch {}

  try {
    performers.value = (await window.db.performers.getByVideoId(v.id))
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  } catch {}

  if (v.video_type === 'full') {
    try {
      scenes.value = await window.db.videos.getScenes(v.id)
      loadSceneThumbnails(scenes.value)
    } catch {}
  } else if (v.video_type === 'scene' && v.parent_video_id) {
    try {
      parentVideo.value = await window.db.videos.getById(v.parent_video_id)
    } catch {}
  }
}

function defaultTab(video) {
  if (!video) return 'related'
  if (video.video_type === 'full') return 'scenes'
  if (video.video_type === 'scene') return 'fullvideo'
  return 'related'
}

// Multiple cover images
const videoCovers = ref([])
const activeCoverIndex = ref(0)

const activeCoverPath = computed(() => {
  if (videoCovers.value.length) return videoCovers.value[activeCoverIndex.value]?.path || null
  return currentVideo.value?.local_thumbnail_path || currentVideo.value?.thumbnail_path || null
})

async function loadCovers(videoId) {
  if (!videoId) { videoCovers.value = []; return }
  try {
    videoCovers.value = await window.db.videoImages.getByVideoId(videoId)
  } catch {
    videoCovers.value = []
  }
  activeCoverIndex.value = 0
}

// When the prop changes (opening modal on a new video), reset to that video
watch(() => props.video, async (v) => {
  activeTab.value = defaultTab(v)
  thumbnailError.value = false
  currentVideo.value = v
  showScenePanel.value = false
  detectedScenes.value = []
  cutResults.value = []
  await Promise.all([loadForVideo(v), checkFile(v), loadPictureImages(v), loadCovers(v?.id)])
  if (!activeCoverPath.value) loadOsThumbnail(v)
}, { immediate: true })

// Clicking a related video: show its details in the modal, don't navigate
async function selectVideo(v) {
  activeTab.value = defaultTab(v)
  thumbnailError.value = false
  // Load full data for the selected video
  try {
    const full = await window.db.videos.getById(v.id)
    currentVideo.value = full || v
  } catch {
    currentVideo.value = v
  }
  await Promise.all([loadForVideo(currentVideo.value), checkFile(currentVideo.value), loadPictureImages(currentVideo.value), loadCovers(currentVideo.value?.id)])
  if (!activeCoverPath.value) loadOsThumbnail(currentVideo.value)
}

// Only the Play button opens the video player
function playVideo() {
  if (!currentVideo.value) return
  const id = currentVideo.value.id
  const video = currentVideo.value
  emit('close')
  emit('play', id, video)
}

function editMedia() {
  const id = currentVideo.value?.id
  if (!id) return
  emit('edit', id)
}

async function editSelectedPerformer() {
  const id = selectedPerformer.value?.id
  if (!id) return
  const videoId = currentVideo.value?.id
  selectedPerformer.value = null
  emit('close')
  // Stamp the open video into the current history entry so Back reopens the VideoModal
  if (videoId) {
    await router.replace({ name: 'Media', query: { ...route.query, openVideo: videoId } })
  }
  router.push({ name: 'EditActress', params: { id } })
}

const showDeleteConfirm = ref(false)
const deleting = ref(false)

const showDeletePerformerConfirm = ref(false)
const deletingPerformer = ref(false)

async function deleteSelectedPerformer() {
  const id = selectedPerformer.value?.id
  if (!id) return
  deletingPerformer.value = true
  try {
    await window.db.performers.delete(id)
    toast.add('Performer deleted.', 'success')
    showDeletePerformerConfirm.value = false
    selectedPerformer.value = null
    // Remove from performers list in current video
    performers.value = performers.value.filter(p => p.id !== id)
  } catch {
    toast.add('Failed to delete performer.', 'error')
  }
  deletingPerformer.value = false
}

async function confirmDelete() {
  const id = currentVideo.value?.id
  if (!id) return
  deleting.value = true
  try {
    await mediaStore.remove(id)
    toast.add('Media deleted.', 'success')
    showDeleteConfirm.value = false
    emit('delete', id)
    emit('close')
  } catch {
    toast.add('Failed to delete media.', 'error')
  } finally {
    deleting.value = false
  }
}

const isFavorited = computed(() =>
  favoritesStore.favoriteVideos.some((v) => v.id === currentVideo.value?.id)
)

async function toggleFavorite() {
  if (!currentVideo.value) return
  await favoritesStore.toggleVideoFavorite(currentVideo.value.id)
  emit('toggleFavorite', currentVideo.value)
}

async function loadSceneThumbnails(sceneList) {
  for (const s of sceneList) {
    if (sceneThumbnails[s.id] !== undefined) continue
    if (s.local_thumbnail_path || s.thumbnail_path) {
      sceneThumbnails[s.id] = null // use resolveImagePath in template
      continue
    }
    if (!s.local_video_path) { sceneThumbnails[s.id] = null; continue }
    try {
      const thumb = await window.api.getVideoThumbnail(s.local_video_path)
      sceneThumbnails[s.id] = thumb || null
    } catch {
      sceneThumbnails[s.id] = null
    }
  }
}

async function cutAndSave() {
  await cut(currentVideo.value.local_video_path)
  if (sceneError.value || !cutResults.value.length) return

  const parent = currentVideo.value
  let performerIds = []
  try { performerIds = await window.db.videos.getPerformerIds(parent.id) || [] } catch {}

  let saved = 0
  for (const result of cutResults.value) {
    const sceneInfo = detectedScenes.value.find(s => s.id === result.id)
    const duration = sceneInfo ? Math.round(sceneInfo.endSeconds - sceneInfo.startSeconds) : null
    const title = `${parent.title} - Scene ${result.id}`
    const slug = title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + result.id + '-' + Date.now()

    try {
      const created = await window.db.videos.create({
        title,
        slug,
        video_type: 'scene',
        parent_video_id: parent.id,
        scene_number: result.id,
        local_video_path: result.outputPath,
        duration,
        studio_id: parent.studio_id || null,
        distributor: parent.distributor || null,
        location: parent.location || null,
        topic: parent.topic || null,
        keywords: parent.keywords || null,
        ethnicity: parent.ethnicity || null,
        clothing: parent.clothing || null,
        cumshot_location: parent.cumshot_location || null,
        cast_scene: parent.cast_scene || null,
        is_interracial: parent.is_interracial || 0,
        is_lesbian: parent.is_lesbian || 0,
        country_of_origin: parent.country_of_origin || null,
        quality: parent.quality || null,
        director: parent.director || null,
        published_at: parent.published_at || null,
        is_published: 1,
      })
      if (performerIds.length) {
        await window.db.performers.setVideoPerformers(created.id, performerIds)
      }
      // Queue sync to server
      await window.db.syncQueue.add('videos', created.id, 'create', {
        id: created.id,
        title,
        slug,
        video_type: 'scene',
        parent_video_id: parent.id,
        scene_number: result.id,
        local_video_path: result.outputPath,
        duration,
        studio_id: parent.studio_id || null,
        is_published: 1,
        performer_ids: performerIds
      })
      savedSceneVideoIds[result.id] = created.id
      saved++
    } catch (e) {
      console.error('Failed to save scene to DB:', e)
    }
  }

  if (saved > 0) {
    toast.add(`${saved} scene${saved > 1 ? 's' : ''} saved to your library.`, 'success')
    pushAfterWrite()
  }
}

async function openScenePerformerModal(scene) {
  const dbVideoId = savedSceneVideoIds[scene.id]
  if (!dbVideoId) return
  scenePerformerVideoId.value = dbVideoId
  scenePerformerTitle.value = scene.title
  performerSearch.value = ''
  savingPerformers.value = false

  const [all, current] = await Promise.all([
    window.db.performers.getAll({ limit: 9999 }),
    window.db.videos.getPerformerIds(dbVideoId).catch(() => [])
  ])
  allPerformers.value = (all || []).sort((a, b) => a.name.localeCompare(b.name))
  scenePerformerIds.value = (current || []).map(Number)
  scenePerformerModal.value = true
}

function toggleScenePerformer(id) {
  const numId = Number(id)
  const idx = scenePerformerIds.value.indexOf(numId)
  if (idx === -1) scenePerformerIds.value.push(numId)
  else scenePerformerIds.value.splice(idx, 1)
}

async function saveScenePerformers() {
  if (!scenePerformerVideoId.value) return
  savingPerformers.value = true
  try {
    const videoId = scenePerformerVideoId.value
    const performerIds = [...scenePerformerIds.value]

    // 1. Update local SQLite
    await window.db.performers.setVideoPerformers(videoId, performerIds)

    // 2. Push to API or queue for sync
    const payload = { performer_ids: performerIds }
    if (isOnline.value) {
      try {
        await videoApi.update(videoId, payload)
      } catch {
        await window.db.syncQueue.add('videos', videoId, 'update', payload)
      }
    } else {
      await window.db.syncQueue.add('videos', videoId, 'update', payload)
    }

    toast.add('Performers updated.', 'success')
    scenePerformerModal.value = false
  } catch {
    toast.add('Failed to update performers.', 'error')
  } finally {
    savingPerformers.value = false
  }
}

function formatDuration(seconds) {
  if (!seconds) return '0:00'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

function formatDate(dateStr) {
  if (!dateStr) return null
  return new Date(dateStr).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

function openImageInFolder(filePath) {
  if (!filePath) return
  window.electron.ipcRenderer.invoke('shell:showItemInFolder', filePath)
}

async function openPictureSetFolder() {
  const localPath = currentVideo.value?.local_video_path
  // 1. Try the stored local_video_path folder
  if (localPath) {
    const folderPath = localPath.replace(/[/\\][^/\\]+$/, '') // strip filename if it has one
    const exists = await window.api.fileExists(folderPath)
    if (exists) { window.electron.ipcRenderer.invoke('shell:openPath', folderPath); return }
    // Maybe local_video_path IS already a directory path
    const exists2 = await window.api.fileExists(localPath)
    if (exists2) { window.electron.ipcRenderer.invoke('shell:openPath', localPath); return }
  }
  // 2. Fall back to {imageDirectory}\Picture Media
  const imageDir = settingsStore.imageDirectory
  if (imageDir) {
    const pictureMediaPath = imageDir.replace(/[/\\]+$/, '') + '\\Picture Media'
    const exists = await window.api.fileExists(pictureMediaPath)
    if (exists) { window.electron.ipcRenderer.invoke('shell:openPath', pictureMediaPath); return }
    // 3. Fall back to imageDirectory itself
    window.electron.ipcRenderer.invoke('shell:openPath', imageDir)
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show && currentVideo"
        class="fixed inset-0 z-[160] flex items-start justify-center overflow-y-auto py-10"
      >
        <!-- Backdrop -->
        <div class="fixed inset-0 bg-black/70 backdrop-blur-sm" @click="emit('close')" />

        <!-- Modal Content -->
        <div class="relative w-[90vw] max-w-[900px] bg-white rounded-2xl shadow-2xl overflow-hidden">

          <!-- Hero / Thumbnail -->
          <div class="relative aspect-video bg-gray-200 overflow-hidden">
            <img
              v-if="activeCoverPath && !thumbnailError"
              :src="toFileUrl(activeCoverPath)"
              :alt="currentVideo.title"
              class="w-full h-full object-cover"
              @error="thumbnailError = true; loadOsThumbnail(currentVideo)"
            />
            <!-- Fallback for pictures: show first image in the set if no thumbnail -->
            <img
              v-else-if="isPicture && pictureImages.length > 0"
              :src="toFileUrl(pictureImages[0])"
              :alt="currentVideo.title"
              class="w-full h-full object-cover"
            />
            <!-- OS-generated video thumbnail (Windows thumbnail cache) -->
            <img
              v-else-if="osThumbnail"
              :src="osThumbnail"
              :alt="currentVideo.title"
              class="w-full h-full object-cover"
            />
            <!-- Placeholder when no thumbnail and no images -->
            <div
              v-if="(!activeCoverPath || thumbnailError) && !(isPicture && pictureImages.length > 0) && !osThumbnail"
              class="absolute inset-0 flex flex-col items-center justify-center gap-2 opacity-50"
            >
              <svg v-if="isPicture" class="w-20 h-20 text-gray-400" fill="none" stroke="currentColor" stroke-width="1" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
              </svg>
              <svg v-else class="w-20 h-20 text-gray-400" fill="none" stroke="currentColor" stroke-width="1" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3.375 19.5h17.25m-17.25 0a1.125 1.125 0 01-1.125-1.125M3.375 19.5h1.5C5.496 19.5 6 18.996 6 18.375m-3.75.125v-6.375A3.375 3.375 0 015.625 8.625h12.75A3.375 3.375 0 0121.75 12v6.375m-18.375 0h18.375M6 18.375v-6.75a.75.75 0 01.75-.75h10.5a.75.75 0 01.75.75v6.75m-12 0h12M3.375 12H21m-9-4.5V3m0 0l-2.25 2.25M12 3l2.25 2.25" />
              </svg>
              <span class="text-gray-400 text-sm font-medium">{{ isPicture ? 'No Cover Image' : 'No Cover Image' }}</span>
            </div>

            <!-- Large play button (center) — only for video types -->
            <div v-if="!isPicture" class="absolute inset-0 flex items-center justify-center">
              <button
                class="w-20 h-20 bg-white/20 hover:bg-white/30 backdrop-blur-sm rounded-full flex items-center justify-center transition"
                @click="playVideo()"
              >
                <svg class="w-10 h-10 text-white ml-1" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </button>
            </div>

            <!-- Photo set icon overlay (center) -->
            <div v-if="isPicture" class="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div class="p-4 bg-black/25 backdrop-blur-sm rounded-full">
                <svg class="w-10 h-10 text-white" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
                </svg>
              </div>
            </div>

            <!-- Image count badge (top-left) for picture sets -->
            <div
              v-if="isPicture && pictureImages.length > 0"
              class="absolute top-3 left-3 flex items-center gap-1 px-2.5 py-1 bg-black/60 backdrop-blur-sm rounded-full text-white text-xs font-semibold"
            >
              <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5z" />
              </svg>
              {{ pictureImages.length }} images
            </div>

            <!-- File not found banner — only for video types -->
            <div
              v-if="fileStatus === false && !isPicture"
              class="absolute top-0 left-0 right-0 flex items-center gap-2 px-4 py-2 bg-red-900/80 backdrop-blur-sm"
            >
              <svg class="w-4 h-4 text-red-300 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
              <span class="text-xs text-red-200 font-medium">Local file not found — use "Find in Library" below to locate it</span>
            </div>

            <!-- Close -->
            <button
              class="absolute top-4 right-4 p-2 rounded-full bg-black/40 hover:bg-black/60 text-white transition"
              @click="emit('close')"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <!-- Multi-cover strip — shown when there are 2+ covers -->
          <div v-if="videoCovers.length > 1" class="flex gap-2 px-6 py-3 overflow-x-auto bg-gray-50 border-t border-gray-100">
            <button
              v-for="(cover, i) in videoCovers"
              :key="cover.id"
              class="shrink-0 relative rounded-lg overflow-hidden border-2 transition"
              :class="i === activeCoverIndex ? 'border-[#0B3D91]' : 'border-transparent opacity-60 hover:opacity-90'"
              @click="activeCoverIndex = i; thumbnailError = false"
            >
              <img :src="toFileUrl(cover.path)" class="w-16 h-24 object-cover" />
              <span v-if="cover.is_primary" class="absolute bottom-0 left-0 right-0 text-center text-[9px] font-bold bg-[#0B3D91]/80 text-white py-0.5">PRIMARY</span>
            </button>
          </div>

          <!-- Title + Actions -->
          <div class="px-8 pt-5 pb-3">
            <h2 class="text-2xl font-bold text-[#111111]">{{ currentVideo.title }}</h2>
            <p v-if="currentVideo.alternative_title" class="text-sm text-gray-500 mt-0.5 mb-1">{{ currentVideo.alternative_title }}</p>
            <a v-if="currentVideo.iafd_link" :href="currentVideo.iafd_link" target="_blank" rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-xs text-[#0B3D91] hover:underline mb-3">
              <svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
              </svg>
              {{ currentVideo.iafd_link }}
            </a>
            <div v-if="!currentVideo.alternative_title && !currentVideo.iafd_link" class="mb-3"></div>
            <div class="flex items-center gap-3 flex-wrap">
              <!-- Play — only for video types -->
              <button
                v-if="!isPicture"
                class="flex items-center gap-2 px-5 py-2 font-semibold rounded-lg text-sm transition"
                :class="fileStatus === false
                  ? 'bg-[#B00020] hover:bg-red-700 text-white'
                  : 'bg-[#0B3D91] hover:bg-[#0a3580] text-white'"
                @click="playVideo()"
              >
                <svg v-if="fileStatus === false" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9.303-3.376c.866 1.5-.217 3.374-1.948 3.374H4.645c-1.73 0-2.813-1.874-1.948-3.374L10.052 3.378c.866-1.5 3.032-1.5 3.898 0l5.353 9.248z" />
                </svg>
                <svg v-else class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                {{ fileStatus === false ? 'Play Anyway' : 'Play' }}
              </button>

              <!-- Edit -->
              <button
                class="px-4 py-1.5 text-sm font-semibold bg-[#0B3D91] hover:bg-[#0a3580] text-white rounded-lg transition"
                @click="editMedia()"
              >Edit</button>

              <!-- Delete -->
              <button
                class="px-4 py-1.5 text-sm font-semibold bg-red-500 hover:bg-red-600 text-white rounded-lg transition"
                @click="showDeleteConfirm = true"
              >Delete</button>

              <!-- Generate Scenes — full videos with a local file only -->
              <button
                v-if="currentVideo.video_type === 'full' && currentVideo.local_video_path && !currentVideo.local_video_path.startsWith('[')"
                class="flex items-center gap-1.5 px-3 py-1.5 bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-700 text-xs font-semibold rounded-full transition disabled:opacity-50"
                :disabled="detecting || cutting"
                @click="goToSceneCutter()"
              >
                <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
                </svg>
                Generate Scenes
              </button>

              <!-- Open Folder — picture sets only -->
              <button
                v-if="isPicture"
                class="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-700 text-xs font-semibold rounded-full transition"
                @click="openPictureSetFolder()"
              >
                <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 9.75h16.5m-16.5 4.5h16.5M3 5.25h18A.75.75 0 0121.75 6v12a.75.75 0 01-.75.75H3A.75.75 0 012.25 18V6A.75.75 0 013 5.25z" />
                  <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 6.75c0-1.036.84-1.875 1.875-1.875h3.75c.414 0 .75.336.75.75v1.5H2.25V6.75z" />
                </svg>
                Open Folder
              </button>

              <!-- Favorite -->
              <button
                class="p-2 rounded-full border-2 transition"
                :class="isFavorited ? 'border-red-500 text-red-500' : 'border-gray-300 text-gray-400 hover:border-red-400 hover:text-red-400'"
                @click="toggleFavorite()"
              >
                <svg v-if="isFavorited" class="w-5 h-5 text-red-500" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
                </svg>
                <svg v-else class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
                </svg>
              </button>

              <!-- File status pill — only for video types -->
              <div
                v-if="fileStatus !== null && !isPicture"
                class="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border"
                :class="fileStatus
                  ? 'bg-green-50 border-green-300 text-green-700'
                  : 'bg-red-50 border-red-300 text-red-700'"
              >
                <svg v-if="fileStatus" class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
                <svg v-else class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
                {{ fileStatus ? 'Available' : 'Not Found' }}
              </div>

              <!-- Checking spinner — only for video types -->
              <div v-else-if="!isPicture" class="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-gray-400 border border-gray-200">
                <svg class="w-3 h-3 animate-spin shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path d="M4 12a8 8 0 018-8" />
                </svg>
                Checking...
              </div>

              <!-- Scan Again — only for video types -->
              <button
                v-if="fileStatus !== null && !isPicture"
                class="flex items-center gap-1 px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-600 text-xs rounded-full transition"
                @click="checkFile(currentVideo)"
              >
                <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
                Scan
              </button>

              <!-- Find in Library — only for video types when missing -->
              <button
                v-if="fileStatus === false && !isPicture"
                class="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-700 text-xs font-semibold rounded-full transition disabled:opacity-50"
                :disabled="findingFile"
                @click="findInLibrary"
              >
                <svg v-if="findingFile" class="w-3 h-3 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path d="M4 12a8 8 0 018-8" />
                </svg>
                <svg v-else class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 15.803 7.5 7.5 0 0016.803 15.803z" />
                </svg>
                {{ findingFile ? 'Searching...' : 'Find in Library' }}
              </button>

              <!-- Download Video from S3 -->
              <button
                v-if="fileStatus === false && currentVideo.video_path && currentVideo.video_path.startsWith('http') && !isPicture"
                class="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-semibold rounded-full transition disabled:opacity-50"
                :disabled="downloadingVideo"
                @click="downloadVideoFromS3"
              >
                <svg v-if="downloadingVideo" class="w-3 h-3 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8" /></svg>
                <svg v-else class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>
                {{ downloadingVideo ? 'Downloading...' : 'Download Video' }}
              </button>

              <!-- Find Cover -->
              <button
                v-if="!activeCoverPath || thumbnailError"
                class="flex items-center gap-1.5 px-3 py-1.5 bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-700 text-xs font-semibold rounded-full transition disabled:opacity-50"
                :disabled="findingCover"
                @click="findCoverInLibrary"
              >
                <svg v-if="findingCover" class="w-3 h-3 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path d="M4 12a8 8 0 018-8" />
                </svg>
                <svg v-else class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
                </svg>
                {{ findingCover ? 'Searching...' : 'Find Cover' }}
              </button>

              <!-- Download Cover from S3 -->
              <button
                v-if="currentVideo.thumbnail_path && currentVideo.thumbnail_path.startsWith('http') && !currentVideo.local_thumbnail_path && videoCovers.length === 0"
                class="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-semibold rounded-full transition disabled:opacity-50"
                :disabled="downloadingCover"
                @click="downloadCoverFromS3"
              >
                <svg v-if="downloadingCover" class="w-3 h-3 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8" /></svg>
                <svg v-else class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>
                {{ downloadingCover ? 'Downloading...' : 'Download Cover' }}
              </button>

              <!-- Upload Video to S3 — shown when local file exists but not yet on S3 -->
              <button
                v-if="currentVideo.local_video_path && !currentVideo.video_path && isOnline && !isPicture"
                class="flex items-center gap-1.5 px-3 py-1.5 bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-700 text-xs font-semibold rounded-full transition disabled:opacity-50"
                :disabled="uploadingVideo"
                @click="uploadVideoToS3"
              >
                <svg v-if="uploadingVideo" class="w-3 h-3 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8" /></svg>
                <svg v-else class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" transform="rotate(180 12 12)" /></svg>
                {{ uploadingVideo ? 'Uploading...' : 'Upload to S3' }}
              </button>

              <!-- Upload Thumbnail to S3 — shown when local thumbnail exists but not yet on S3 -->
              <button
                v-if="currentVideo.local_thumbnail_path && !currentVideo.thumbnail_path && isOnline && videoCovers.length === 0"
                class="flex items-center gap-1.5 px-3 py-1.5 bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-700 text-xs font-semibold rounded-full transition disabled:opacity-50"
                :disabled="uploadingThumb"
                @click="uploadThumbToS3"
              >
                <svg v-if="uploadingThumb" class="w-3 h-3 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8" /></svg>
                <svg v-else class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" /></svg>
                {{ uploadingThumb ? 'Uploading...' : 'Upload Cover to S3' }}
              </button>
            </div>
          </div>

          <!-- Scene Detection Panel -->
          <div v-if="showScenePanel" class="mx-8 mb-4 rounded-xl border border-violet-200 bg-violet-50 overflow-hidden">
            <!-- Panel header -->
            <div class="flex items-center justify-between px-4 py-3 border-b border-violet-200">
              <div class="flex items-center gap-4">
                <span class="text-sm font-semibold text-violet-800">Scene Detection</span>
                <label class="flex items-center gap-1.5 text-xs text-violet-700">
                  Min duration (min)
                  <input v-model.number="sceneMinMinutes" type="number" min="1" max="120" step="1"
                    class="w-14 px-1.5 py-0.5 border border-violet-300 rounded text-xs text-center bg-white" />
                </label>
                <label class="flex items-center gap-1.5 text-xs text-violet-700">
                  Sensitivity
                  <input v-model.number="sceneThreshold" type="number" min="0.1" max="1" step="0.05"
                    class="w-14 px-1.5 py-0.5 border border-violet-300 rounded text-xs text-center bg-white" />
                </label>
              </div>
              <div class="flex items-center gap-2">
                <button
                  class="px-3 py-1.5 bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
                  :disabled="detecting || cutting"
                  @click="detect(currentVideo.local_video_path, sceneThreshold, sceneMinMinutes * 60)"
                >
                  <span v-if="detecting" class="flex items-center gap-1.5">
                    <svg class="w-3 h-3 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                    Detecting…
                  </span>
                  <span v-else>{{ detectedScenes.length ? 'Re-detect' : 'Detect Scenes' }}</span>
                </button>
                <button
                  v-if="detectedScenes.length"
                  class="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white text-xs font-semibold rounded-lg transition disabled:opacity-50"
                  :disabled="detecting || cutting"
                  @click="cutAndSave()"
                >
                  <span v-if="cutting" class="flex items-center gap-1.5">
                    <svg class="w-3 h-3 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                    Cutting…
                  </span>
                  <span v-else>Cut All ({{ detectedScenes.length }})</span>
                </button>
              </div>
            </div>

            <!-- Error -->
            <div v-if="sceneError" class="px-4 py-2 text-xs text-red-600 bg-red-50 border-b border-red-200">
              {{ sceneError }}
            </div>

            <!-- Empty state -->
            <div v-if="!detecting && !detectedScenes.length && !cutResults.length" class="px-4 py-4 text-xs text-violet-500 text-center">
              Click "Detect Scenes" to analyse the video with FFmpeg.
            </div>

            <!-- Detected scenes list -->
            <div v-if="detectedScenes.length" class="divide-y divide-violet-100 max-h-56 overflow-y-auto">
              <div v-for="scene in detectedScenes" :key="scene.id" class="flex items-center gap-3 px-4 py-2 text-xs">
                <span class="w-16 shrink-0 font-semibold text-violet-700">{{ scene.title }}</span>
                <span class="text-gray-500 font-mono">{{ scene.startTime }} → {{ scene.endTime }}</span>
                <!-- per-scene cut progress (only while cutting is still running) -->
                <div v-if="cutting && cutProgress[scene.id] !== undefined" class="ml-auto flex items-center gap-2 shrink-0">
                  <div class="w-24 h-1.5 bg-violet-200 rounded-full overflow-hidden">
                    <div class="h-full bg-violet-600 transition-all" :style="{ width: (cutProgress[scene.id] ?? 0) + '%' }" />
                  </div>
                  <span class="text-violet-600 w-8 text-right">{{ cutProgress[scene.id] ?? 0 }}%</span>
                </div>
                <!-- done: checkmark + performers button -->
                <template v-else-if="cutResults.find(r => r.id === scene.id)">
                  <svg class="ml-auto w-4 h-4 text-green-500 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                  <button
                    class="flex items-center gap-1 px-2 py-0.5 bg-violet-100 hover:bg-violet-200 border border-violet-300 text-violet-700 text-xs font-semibold rounded-full transition shrink-0"
                    @click.stop="openScenePerformerModal(scene)"
                  >
                    <svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                    </svg>
                    Performers
                  </button>
                </template>
              </div>
            </div>

            <!-- Cut results summary -->
            <div v-if="cutResults.length && !cutting" class="px-4 py-2 text-xs text-green-700 bg-green-50 border-t border-green-200">
              {{ cutResults.length }} scene{{ cutResults.length > 1 ? 's' : '' }} cut and saved to your library.
            </div>
          </div>

          <!-- Meta -->
          <div class="px-8 py-5">
            <div class="flex gap-8">
              <div class="flex-1 text-sm text-gray-600 space-y-2">
                <div class="flex items-center gap-3 text-sm text-gray-500">
                  <!-- Picture badge -->
                  <span
                    v-if="currentVideo.video_type === 'picture'"
                    class="flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-pink-600/80 text-white"
                  >
                    <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5z" />
                    </svg>
                    PICTURE
                  </span>
                  <!-- Video type badge -->
                  <span
                    v-else-if="currentVideo.video_type"
                    class="px-2 py-0.5 rounded text-xs font-semibold"
                    :class="currentVideo.video_type === 'scene' ? 'bg-violet-600/80 text-white' : 'bg-[#0B3D91]/80 text-white'"
                  >{{ currentVideo.video_type === 'scene' ? 'SCENE' : 'FULL' }}</span>
                  <!-- Duration — only for video types -->
                  <span v-if="!isPicture">{{ formatDuration(currentVideo.duration) }}</span>
                  <!-- Image count — for picture sets -->
                  <span v-if="isPicture && pictureImages.length > 0" class="text-gray-400">{{ pictureImages.length }} images</span>
                  <span v-if="currentVideo.published_at" class="px-1.5 py-0.5 border border-gray-300 rounded text-xs">
                    {{ new Date(currentVideo.published_at).getFullYear() }}
                  </span>
                </div>
                <!-- Left col: scene/content fields -->
                <div class="text-sm pt-1 space-y-1.5">
                  <p v-if="currentVideo.topic"><span class="text-gray-300">Topic:</span> {{ currentVideo.topic }}</p>
                  <p v-if="currentVideo.cast_scene"><span class="text-gray-300">Cast:</span> {{ currentVideo.cast_scene }}</p>
                  <p v-if="currentVideo.clothing"><span class="text-gray-300">Clothing:</span> {{ currentVideo.clothing }}</p>
                  <p v-if="currentVideo.keywords"><span class="text-gray-300">Keywords:</span> {{ currentVideo.keywords }}</p>
                </div>
              </div>
              <!-- Right col: production fields -->
              <div class="w-52 shrink-0 text-sm space-y-1.5">
                <p v-if="currentVideo.studio_name"><span class="text-gray-300">Studio:</span> {{ currentVideo.studio_name }}</p>
                <p v-if="currentVideo.video_type === 'scene' ? currentVideo.distributor : (currentVideo.location || currentVideo.distributor)">
                  <span class="text-gray-300">Distributor:</span>
                  {{ currentVideo.video_type === 'scene' ? currentVideo.distributor : (currentVideo.location || currentVideo.distributor) }}
                </p>
                <p v-if="currentVideo.cumshot_location"><span class="text-gray-300">Cumshot:</span> {{ currentVideo.cumshot_location }}</p>
                <p v-if="currentVideo.ethnicity"><span class="text-gray-300">Ethnicity:</span> {{ currentVideo.ethnicity }}</p>
              </div>
            </div>
          </div>

          <!-- Tabs -->
          <div class="px-8 border-t border-gray-200">
            <div class="flex gap-8 pt-4">
              <!-- Images tab — picture sets: FIRST -->
              <button
                v-if="isPicture"
                class="pb-3 text-sm font-semibold transition border-b-2"
                :class="activeTab === 'related' ? 'text-[#0B3D91] border-[#0B3D91]' : 'text-gray-400 border-transparent hover:text-[#111111]'"
                @click="activeTab = 'related'"
              >Images ({{ pictureImages.length }})</button>
              <!-- Scenes tab — full videos: first -->
              <button
                v-if="currentVideo.video_type === 'full'"
                class="pb-3 text-sm font-semibold transition border-b-2"
                :class="activeTab === 'scenes' ? 'text-[#0B3D91] border-[#0B3D91]' : 'text-gray-400 border-transparent hover:text-[#111111]'"
                @click="activeTab = 'scenes'"
              >Scenes ({{ scenes.length }})</button>
              <!-- Full Video tab — scenes: first -->
              <button
                v-if="currentVideo.video_type === 'scene'"
                class="pb-3 text-sm font-semibold transition border-b-2"
                :class="activeTab === 'fullvideo' ? 'text-[#0B3D91] border-[#0B3D91]' : 'text-gray-400 border-transparent hover:text-[#111111]'"
                @click="activeTab = 'fullvideo'"
              >Full Video</button>
              <button
                class="pb-3 text-sm font-semibold transition border-b-2"
                :class="activeTab === 'starring' ? 'text-[#0B3D91] border-[#0B3D91]' : 'text-gray-400 border-transparent hover:text-[#111111]'"
                @click="activeTab = 'starring'"
              >Performer</button>
              <button
                class="pb-3 text-sm font-semibold transition border-b-2"
                :class="activeTab === 'details' ? 'text-[#0B3D91] border-[#0B3D91]' : 'text-gray-400 border-transparent hover:text-[#111111]'"
                @click="activeTab = 'details'"
              >Details</button>
            </div>
          </div>

          <!-- Tab content -->
          <div class="px-8 py-6">

            <!-- Images tab (picture type) -->
            <div v-if="activeTab === 'related' && isPicture" @keydown="handleLightboxKey" tabindex="-1">
              <div v-if="pictureImages.length === 0" class="text-sm text-gray-400 py-4 text-center">No images stored for this picture set.</div>
              <div v-else class="grid grid-cols-3 gap-3">
                <div
                  v-for="(img, i) in pictureImages"
                  :key="i"
                  class="relative aspect-square rounded-xl overflow-hidden bg-gray-100 border border-gray-200 cursor-pointer group"
                  :title="img"
                  @click="openLightbox(i)"
                >
                  <img :src="toFileUrl(img)" :alt="`Image ${i + 1}`" class="w-full h-full object-cover group-hover:opacity-75 transition" />
                  <!-- Hover overlay -->
                  <div class="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition bg-black/25">
                    <div class="p-2.5 bg-black/50 backdrop-blur-sm rounded-full">
                      <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607zM10.5 7.5v6m3-3h-6" />
                      </svg>
                    </div>
                  </div>
                  <!-- Index badge -->
                  <div class="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 bg-black/50 rounded text-[10px] text-white font-semibold">{{ i + 1 }}/{{ pictureImages.length }}</div>
                </div>
              </div>
            </div>

            <!-- More Like This (video type) -->
            <div v-else-if="activeTab === 'related'">
              <div v-if="relatedVideos.length === 0" class="text-sm text-gray-400 py-4 text-center">No related videos found.</div>
              <div v-else class="grid grid-cols-3 gap-4">
                <div
                  v-for="r in relatedVideos"
                  :key="r.id"
                  class="bg-white rounded-xl border border-gray-200 overflow-hidden cursor-pointer group hover:border-[#0B3D91]/50 transition"
                  @click="selectVideo(r)"
                >
                  <div class="aspect-video bg-gray-100 overflow-hidden relative">
                    <img v-if="r.local_thumbnail_path || r.thumbnail_path" :src="resolveImagePath(r.local_thumbnail_path || r.thumbnail_path)" :alt="r.title" class="w-full h-full object-cover group-hover:opacity-80 transition" />
                    <div v-else class="w-full h-full flex items-center justify-center bg-gray-200">
                      <svg class="w-10 h-10 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                    </div>
                    <!-- Info overlay on hover -->
                    <div class="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition bg-black/30">
                      <div class="flex flex-col items-center gap-1">
                        <div class="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-full flex items-center justify-center border border-white/30">
                          <svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                            <circle cx="12" cy="12" r="10" /><path d="M12 8v4m0 4h.01" />
                          </svg>
                        </div>
                        <span class="text-white text-xs font-semibold">View Details</span>
                      </div>
                    </div>
                    <!-- Missing file badge -->
                    <div
                      v-if="relatedFileStatus[r.id] === false"
                      class="absolute top-1.5 right-1.5 flex items-center gap-1 px-1.5 py-0.5 bg-red-900/85 rounded text-[9px] text-red-300 font-semibold"
                    >
                      <svg class="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                      </svg>
                      Missing
                    </div>
                  </div>
                  <div class="p-3">
                    <p class="font-semibold text-sm truncate text-[#111111]">{{ r.title }}</p>
                    <p class="text-xs text-gray-500 mt-0.5">{{ formatDuration(r.duration) || '—' }}</p>
                  </div>
                </div>
              </div>
            </div>

            <!-- Starring -->
            <div v-if="activeTab === 'starring'">
              <div v-if="performers.length === 0" class="text-sm text-gray-400 py-4 text-center">No performers linked to this video.</div>
              <div v-else class="overflow-x-auto">
                <table class="w-full border-collapse">
                  <thead>
                    <tr class="border-b border-gray-200 select-none">
                      <th
                        v-for="col in [
                          { key: 'name', label: 'Name', cls: 'text-left pb-3 pr-4' },
                          { key: 'fav', label: 'Fav', cls: 'pb-3 pr-4 text-center' },
                          { key: 'scenes', label: 'Scenes', cls: 'pb-3 pr-4 text-center' },
                          { key: 'movies', label: 'Movies', cls: 'pb-3 pr-4 text-center' },
                          { key: 'pictures', label: 'Pictures', cls: 'pb-3 pr-4 text-center' },
                          { key: 'created_at', label: 'Date Added', cls: 'pb-3 text-left' },
                        ]"
                        :key="col.key"
                        :class="[col.cls, 'font-semibold text-xs uppercase tracking-wide cursor-pointer hover:text-[#0B3D91] transition', perfSortBy === col.key ? 'text-[#0B3D91]' : 'text-gray-400']"
                        @click="setPerfSort(col.key)"
                      >
                        <span class="inline-flex items-center gap-0.5">
                          {{ col.label }}
                          <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                            <path v-if="perfSortBy === col.key && perfSortDir === 'asc'" stroke-linecap="round" stroke-linejoin="round" d="M5 15l7-7 7 7" />
                            <path v-else-if="perfSortBy === col.key && perfSortDir === 'desc'" stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                            <path v-else stroke-linecap="round" stroke-linejoin="round" d="M8 9l4-4 4 4M8 15l4 4 4-4" class="opacity-30" />
                          </svg>
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="p in sortedPerformers"
                      :key="p.id"
                      class="border-b border-gray-100 hover:bg-[#F0F4FF] transition cursor-pointer"
                      @click="openPerformerPopup(p)"
                    >
                      <td class="py-2.5 pr-4">
                        <div class="flex items-center gap-3">
                          <div class="w-10 h-10 rounded-full bg-[#0B3D91] shrink-0 overflow-hidden flex items-center justify-center text-sm font-bold text-white">
                            <img v-if="p.profile_image_path" :src="resolveImagePath(p.profile_image_path)" :alt="p.name" class="w-full h-full object-cover" />
                            <span v-else>{{ p.name?.charAt(0).toUpperCase() }}</span>
                          </div>
                          <div class="min-w-0">
                            <p class="font-semibold text-sm truncate text-[#111111]">{{ p.name }}</p>
                            <p class="text-xs text-gray-400 truncate">{{ p.ethnicity || '' }}</p>
                          </div>
                        </div>
                      </td>
                      <td class="py-2.5 pr-4 text-center" @click.stop>
                        <button @click="favoritesStore.togglePerformerFavorite(p.id)">
                          <svg class="w-4 h-4 mx-auto" :class="favoritesStore.favoritePerformers.some(f => f.id === p.id || f.performer_id === p.id) ? 'text-amber-400 fill-amber-400' : 'text-gray-300 fill-none'" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                          </svg>
                        </button>
                      </td>
                      <td class="py-2.5 pr-4 text-center text-sm text-gray-600">{{ p.scenes_count || 0 }}</td>
                      <td class="py-2.5 pr-4 text-center text-sm text-gray-600">{{ p.movies_count || 0 }}</td>
                      <td class="py-2.5 pr-4 text-center text-sm text-gray-600">{{ p.pictures_count || 0 }}</td>
                      <td class="py-2.5 text-xs text-gray-400">{{ p.created_at ? p.created_at.slice(0, 10) : '—' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Scenes tab (full video) -->
            <div v-if="activeTab === 'scenes'">
              <div v-if="scenes.length === 0" class="text-sm text-gray-400 py-4 text-center">No scenes linked to this video.</div>
              <div v-else class="flex flex-col divide-y divide-gray-100">
                <div
                  v-for="s in scenes"
                  :key="s.id"
                  class="flex items-center gap-4 py-3 hover:bg-gray-50 rounded-lg px-2 transition group"
                >
                  <!-- Thumbnail -->
                  <div class="w-24 h-14 shrink-0 rounded-lg overflow-hidden bg-gray-100 relative">
                    <img v-if="sceneThumbnails[s.id]" :src="sceneThumbnails[s.id]" :alt="s.title" class="w-full h-full object-cover" />
                    <img v-else-if="s.local_thumbnail_path || s.thumbnail_path" :src="resolveImagePath(s.local_thumbnail_path || s.thumbnail_path)" :alt="s.title" class="w-full h-full object-cover" />
                    <div v-else class="w-full h-full flex items-center justify-center">
                      <svg class="w-6 h-6 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                    </div>
                    <!-- Scene number badge -->
                    <div class="absolute bottom-1 left-1 px-1 py-0.5 bg-black/60 rounded text-[9px] text-white font-semibold leading-none">
                      #{{ s.scene_number || '' }}
                    </div>
                  </div>

                  <!-- Title + duration -->
                  <div class="flex-1 min-w-0">
                    <p class="font-semibold text-sm truncate text-[#111111]">{{ s.title }}</p>
                    <p class="text-xs text-gray-400 mt-0.5">{{ formatDuration(s.duration) || '—' }}</p>
                  </div>

                  <!-- Action buttons -->
                  <div class="flex items-center gap-2 shrink-0">
                    <button
                      class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B3D91] text-white text-xs font-semibold hover:bg-[#0B3D91]/80 transition"
                      title="Play scene"
                      @click.stop="emit('play', s.id, s); emit('close')"
                    >
                      <svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                      Play
                    </button>
                    <button
                      class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-600 text-xs font-semibold hover:bg-gray-200 transition"
                      title="View scene details"
                      @click.stop="selectVideo(s)"
                    >
                      <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="10" /><path d="M12 8v4m0 4h.01" />
                      </svg>
                      Details
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Full Video tab (scene) -->
            <div v-if="activeTab === 'fullvideo'">
              <div v-if="!parentVideo" class="text-sm text-gray-400 py-4 text-center">Parent full video not found.</div>
              <div
                v-else
                class="bg-white rounded-xl border border-gray-200 overflow-hidden cursor-pointer group hover:border-[#0B3D91]/50 transition max-w-xs"
                @click="selectVideo(parentVideo)"
              >
                <div class="aspect-video bg-gray-100 overflow-hidden relative">
                  <img v-if="parentVideo.local_thumbnail_path || parentVideo.thumbnail_path" :src="resolveImagePath(parentVideo.local_thumbnail_path || parentVideo.thumbnail_path)" :alt="parentVideo.title" class="w-full h-full object-cover group-hover:opacity-80 transition" />
                  <div v-else class="w-full h-full flex items-center justify-center bg-gray-200">
                    <svg class="w-10 h-10 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                  </div>
                  <div class="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition bg-black/30">
                    <div class="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-full flex items-center justify-center border border-white/30">
                      <svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="10" /><path d="M12 8v4m0 4h.01" />
                      </svg>
                    </div>
                  </div>
                </div>
                <div class="p-3">
                  <p class="font-semibold text-sm truncate text-[#111111]">{{ parentVideo.title }}</p>
                  <p class="text-xs text-gray-500 mt-0.5">{{ formatDuration(parentVideo.duration) || '—' }}</p>
                </div>
              </div>
            </div>

            <!-- Details -->
            <div v-if="activeTab === 'details'" class="text-sm text-[#111111]">
              <div class="grid grid-cols-3 gap-x-6 gap-y-3">
                <!-- Col 1: Media Info -->
                <div>
                  <span class="text-gray-400">{{ isPicture ? 'Images' : 'Duration' }}: </span>
                  <span>{{ isPicture ? (pictureImages.length || 'N/A') : (formatDuration(currentVideo.duration) || 'N/A') }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Year: </span>
                  <span>{{ currentVideo.published_at ? new Date(currentVideo.published_at).getFullYear() : 'N/A' }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Date Added: </span>
                  <span>{{ currentVideo.created_at ? formatDate(currentVideo.created_at) : 'N/A' }}</span>
                </div>

                <div>
                  <span class="text-gray-400">Studio: </span>
                  <span>{{ currentVideo.studio_name || 'N/A' }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Distributor: </span>
                  <span>{{ currentVideo.video_type === 'scene' ? (currentVideo.distributor || 'N/A') : (currentVideo.location || currentVideo.distributor || 'N/A') }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Director: </span>
                  <span>{{ currentVideo.director || 'N/A' }}</span>
                </div>

                <div>
                  <span class="text-gray-400">Scene #: </span>
                  <span>{{ currentVideo.scene_number || 'N/A' }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Quality: </span>
                  <span>{{ currentVideo.quality || 'N/A' }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Country of Origin: </span>
                  <span>{{ currentVideo.country_of_origin || 'N/A' }}</span>
                </div>

                <div>
                  <span class="text-gray-400">Topic: </span>
                  <span>{{ currentVideo.topic || 'N/A' }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Cast Scene: </span>
                  <span>{{ currentVideo.cast_scene || 'N/A' }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Ethnicity: </span>
                  <span>{{ currentVideo.ethnicity || 'N/A' }}</span>
                </div>

                <div>
                  <span class="text-gray-400">Clothing: </span>
                  <span>{{ currentVideo.clothing || 'N/A' }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Cumshot Location: </span>
                  <span>{{ currentVideo.cumshot_location || 'N/A' }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Keywords: </span>
                  <span>{{ currentVideo.keywords || 'N/A' }}</span>
                </div>

                <div>
                  <span class="text-gray-400">Interracial: </span>
                  <span>{{ currentVideo.is_interracial ? 'Yes' : 'No' }}</span>
                </div>
                <div>
                  <span class="text-gray-400">Lesbian: </span>
                  <span>{{ currentVideo.is_lesbian ? 'Yes' : 'No' }}</span>
                </div>
              </div>

              <!-- Description -->
              <div class="mt-4 pt-4 border-t border-gray-100">
                <p class="text-gray-400 mb-1">Description</p>
                <p class="leading-relaxed text-gray-600">{{ currentVideo.description || 'N/A' }}</p>
              </div>
              <!-- Synopsis -->
              <div class="mt-4 pt-4 border-t border-gray-100">
                <p class="text-gray-400 mb-1">Synopsis</p>
                <p class="leading-relaxed text-gray-600">{{ currentVideo.synopsis || 'N/A' }}</p>
              </div>
              <!-- File path -->
              <div v-if="!isPicture" class="mt-4 pt-4 border-t border-gray-100">
                <span class="text-gray-400">File: </span>
                <span class="text-xs break-all text-gray-500">{{ currentVideo.video_path || 'N/A' }}</span>
              </div>
            </div>

          </div>
        </div>
      </div>
    </Transition>

    <!-- Lightbox overlay for picture set images -->
    <Transition name="lightbox">
      <div
        v-if="lightboxIndex !== null"
        class="fixed inset-0 z-[200] flex items-center justify-center bg-black/95"
        @click.self="closeLightbox"
        @keydown="handleLightboxKey"
        tabindex="0"
        ref="lightboxEl"
      >
        <!-- Close -->
        <button
          class="absolute top-4 right-4 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition z-10"
          @click="closeLightbox"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <!-- Counter -->
        <div class="absolute top-4 left-1/2 -translate-x-1/2 px-3 py-1 bg-white/10 backdrop-blur-sm rounded-full text-white text-sm font-semibold">
          {{ lightboxIndex + 1 }} / {{ pictureImages.length }}
        </div>

        <!-- Open in folder -->
        <button
          class="absolute top-4 left-4 flex items-center gap-2 px-3 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition"
          @click="openImageInFolder(pictureImages[lightboxIndex])"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 9.776c.112-.017.227-.026.344-.026h15.812c.117 0 .232.009.344.026m-16.5 0a2.25 2.25 0 00-1.883 2.542l.857 6a2.25 2.25 0 002.227 1.932H19.05a2.25 2.25 0 002.227-1.932l.857-6a2.25 2.25 0 00-1.883-2.542m-16.5 0V6A2.25 2.25 0 016 3.75h3.879a1.5 1.5 0 011.06.44l2.122 2.12a1.5 1.5 0 001.06.44H18A2.25 2.25 0 0120.25 9v.776" />
          </svg>
          Open Folder
        </button>

        <!-- Prev -->
        <button
          v-if="pictureImages.length > 1"
          class="absolute left-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
          @click="lightboxPrev"
        >
          <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
        </button>

        <!-- Image -->
        <img
          :src="toFileUrl(pictureImages[lightboxIndex])"
          :alt="`Image ${lightboxIndex + 1}`"
          class="max-h-[90vh] max-w-[90vw] object-contain rounded-lg shadow-2xl select-none"
          draggable="false"
        />

        <!-- Next -->
        <button
          v-if="pictureImages.length > 1"
          class="absolute right-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
          @click="lightboxNext"
        >
          <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
        </button>

        <!-- Thumbnail strip -->
        <div
          v-if="pictureImages.length > 1"
          class="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1.5 px-3 py-2 bg-black/50 backdrop-blur-sm rounded-xl max-w-[80vw] overflow-x-auto"
        >
          <div
            v-for="(img, i) in pictureImages"
            :key="i"
            class="w-12 h-12 shrink-0 rounded-lg overflow-hidden cursor-pointer border-2 transition"
            :class="i === lightboxIndex ? 'border-white' : 'border-transparent opacity-60 hover:opacity-100'"
            @click="lightboxIndex = i"
          >
            <img :src="toFileUrl(img)" :alt="`thumb ${i}`" class="w-full h-full object-cover" />
          </div>
        </div>
      </div>
    </Transition>

    <!-- Performer profile modal -->
    <Transition name="modal">
      <div
        v-if="selectedPerformer"
        class="fixed inset-0 z-[300] flex items-start justify-center overflow-y-auto py-10"
        @click.self.stop="selectedPerformer = null"
      >
        <div class="fixed inset-0 bg-black/70 backdrop-blur-sm" @click.stop="selectedPerformer = null" />
        <div class="relative w-[96vw] max-w-[1300px] bg-white rounded-2xl shadow-2xl overflow-hidden">

          <!-- Portrait + tab content -->
          <div class="flex">
            <!-- Portrait -->
            <div class="relative w-[200px] shrink-0 bg-gray-100 flex items-center justify-center overflow-hidden" style="min-height:220px">
              <img
                v-if="selectedPerformer.profile_image_path"
                :src="resolveImagePath(selectedPerformer.profile_image_path)"
                :alt="selectedPerformer.name"
                class="w-full h-full object-cover absolute inset-0"
              />
              <div v-else class="flex flex-col items-center justify-center gap-2 opacity-60">
                <svg class="w-28 h-28 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" /></svg>
                <span class="text-gray-400 text-xs font-medium">No Photo</span>
              </div>
            </div>

            <!-- Right panel -->
            <div class="flex-1 flex flex-col overflow-hidden">
              <!-- Tabs + close -->
              <div class="flex items-center border-b border-gray-200 px-6 shrink-0">
                <button
                  v-for="tab in [{ key: 'bio', label: 'Bio' }, { key: 'background', label: 'Background info' }, { key: 'awards', label: 'Awards' }]"
                  :key="tab.key"
                  class="px-5 py-3.5 text-sm font-semibold transition border-b-2 -mb-px"
                  :class="selectedPerformerTab === tab.key ? 'text-[#0B3D91] border-[#0B3D91]' : 'text-gray-500 border-transparent hover:text-[#111111]'"
                  @click="selectedPerformerTab = tab.key"
                >{{ tab.label }}</button>
                <div class="flex-1" />
                <!-- Delete confirm inline -->
                <template v-if="showDeletePerformerConfirm">
                  <span class="text-xs text-gray-500 mr-2">Delete performer?</span>
                  <button
                    class="px-3 py-1.5 mr-1 text-sm font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg transition"
                    :disabled="deletingPerformer"
                    @click="deleteSelectedPerformer()"
                  >{{ deletingPerformer ? '…' : 'Yes, Delete' }}</button>
                  <button
                    class="px-3 py-1.5 mr-2 text-sm font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition"
                    @click="showDeletePerformerConfirm = false"
                  >Cancel</button>
                </template>
                <template v-else>
                  <button
                    class="px-4 py-1.5 mr-2 text-sm font-semibold bg-[#0B3D91] hover:bg-[#0a3580] text-white rounded-lg transition"
                    title="Edit performer"
                    @click="editSelectedPerformer()"
                  >Edit</button>
                  <button
                    class="px-4 py-1.5 mr-2 text-sm font-semibold bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg transition"
                    title="Delete performer"
                    @click="showDeletePerformerConfirm = true"
                  >Delete</button>
                </template>
                <button class="p-2 rounded-full hover:bg-gray-100 text-gray-500 hover:text-[#111111] transition" @click="selectedPerformer = null; showDeletePerformerConfirm = false">
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>

              <div class="flex-1 overflow-y-auto">
                <!-- Bio — same layout as Actress.vue -->
                <div v-if="selectedPerformerTab === 'bio'" class="p-4 text-sm">
                  <div class="grid grid-cols-2 gap-x-8 gap-y-2">
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Name:</span><span class="text-[#111111] font-semibold">{{ selectedPerformer.name }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Status:</span><span class="text-[#111111]">{{ selectedPerformer.is_active ? 'Active' : 'Inactive' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Alias:</span><span class="text-[#111111]">{{ selectedPerformer.alias || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Years active:</span><span class="text-[#111111]">{{ (selectedPerformer.career_start || selectedPerformer.career_end) ? ((selectedPerformer.career_start || '?') + '–' + (selectedPerformer.career_end || 'present')) : 'N/A' }}</span></div>
                    <div class="flex items-center">
                      <span class="text-gray-400 w-28 shrink-0">IAFD Link:</span>
                      <a v-if="selectedPerformer.iafd_url" :href="selectedPerformer.iafd_url" target="_blank" class="inline-flex items-center gap-1 text-[#0B3D91] hover:underline">
                        <svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" /></svg>
                        View profile
                      </a>
                      <span v-else class="text-[#111111]">N/A</span>
                    </div>
                    <div />
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Real name:</span><span class="text-[#111111]">{{ selectedPerformer.real_name || 'N/A' }}</span></div>
                    <div />
                    <div class="col-span-2 border-t border-gray-100 my-1" />
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Gender:</span><span class="text-[#111111]">{{ selectedPerformer.gender || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Height:</span><span class="text-[#111111]">{{ selectedPerformer.height_cm ? selectedPerformer.height_cm + ' cm' : 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Birthday:</span><span class="text-[#111111]">{{ selectedPerformer.birthdate ? new Date(selectedPerformer.birthdate).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Tattoo:</span><span class="text-[#111111]">{{ selectedPerformer.tattoos_desc || (selectedPerformer.tattoos ? 'Yes' : 'None') }}</span></div>
                    <div class="flex col-span-2"><span class="text-gray-400 w-28 shrink-0">Ethnicity:</span><span class="text-[#111111]">{{ selectedPerformer.ethnicity || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Breast size:</span><span class="text-[#111111]">{{ selectedPerformer.breast_size || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Piercing:</span><span class="text-[#111111]">{{ selectedPerformer.piercings_desc || (selectedPerformer.piercings ? 'Yes' : 'None') }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Hair color:</span><span class="text-[#111111]">{{ selectedPerformer.hair_color || 'N/A' }}</span></div>
                    <div />
                  </div>
                  <div v-if="selectedPerformer.bio" class="mt-5 pt-4 border-t border-gray-100">
                    <h3 class="text-base font-bold mb-2">Biography</h3>
                    <p class="text-sm text-[#111111] leading-relaxed" v-html="selectedPerformer.bio.replace(/\n/g, '<br>')"></p>
                  </div>
                </div>

                <!-- Background -->
                <div v-else-if="selectedPerformerTab === 'background'" class="p-6 text-sm text-[#111111]">
                  <div v-if="selectedPerformer.bio">
                    <p class="leading-relaxed" v-html="selectedPerformer.bio.replace(/\n/g, '<br>')"></p>
                  </div>
                  <p v-else class="text-gray-400">No biography available.</p>
                </div>

                <!-- Awards -->
                <div v-else-if="selectedPerformerTab === 'awards'" class="p-6">
                  <h3 class="text-lg font-bold mb-4">Awards & Nominations</h3>
                  <div v-if="selectedPerformer.awards && selectedPerformer.awards.length" class="space-y-3">
                    <div v-for="award in [...selectedPerformer.awards].sort((a, b) => (b.year || 0) - (a.year || 0))" :key="award.id" class="flex items-center gap-4 bg-white rounded-lg border border-gray-200 p-4">
                      <span class="text-gray-500 text-sm font-mono w-12 shrink-0">{{ award.year }}</span>
                      <div class="flex-1 min-w-0">
                        <p class="text-sm text-[#111111] font-semibold">{{ award.title }}</p>
                        <p class="text-xs text-gray-500">{{ award.organization }}</p>
                      </div>
                      <span class="text-xs font-semibold px-2.5 py-1 rounded-full shrink-0" :class="award.result === 'Winner' ? 'bg-amber-500/20 text-amber-400' : 'bg-gray-100 text-gray-500'">{{ award.result }}</span>
                    </div>
                  </div>
                  <p v-else class="text-sm text-gray-500">No awards recorded.</p>
                </div>
              </div>
            </div>
          </div>

          <!-- Media tabs -->
          <div class="border-t border-gray-200 px-6 pt-4 pb-2 flex flex-col" style="max-height:480px">
            <div class="flex items-center gap-3 mb-3 shrink-0 flex-wrap">
              <h3 class="text-base font-bold">Media</h3>
              <div class="flex gap-1">
                <button
                  class="px-3 py-1 rounded-full text-xs font-semibold transition border"
                  :class="selectedPerformerMediaTab === 'full' ? 'bg-[#0B3D91] border-[#0B3D91] text-white' : 'border-gray-200 text-gray-500 hover:border-[#0B3D91] hover:text-[#0B3D91]'"
                  @click="selectedPerformerMediaTab = 'full'"
                >Full Movies <span class="opacity-70">({{ spFullCount }})</span></button>
                <button
                  class="px-3 py-1 rounded-full text-xs font-semibold transition border"
                  :class="selectedPerformerMediaTab === 'scene' ? 'bg-violet-600 border-violet-600 text-white' : 'border-gray-200 text-gray-500 hover:border-violet-500 hover:text-violet-600'"
                  @click="selectedPerformerMediaTab = 'scene'"
                >Scenes <span class="opacity-70">({{ spSceneCount }})</span></button>
                <button
                  class="px-3 py-1 rounded-full text-xs font-semibold transition border"
                  :class="selectedPerformerMediaTab === 'picture' ? 'bg-pink-600 border-pink-600 text-white' : 'border-gray-200 text-gray-500 hover:border-pink-500 hover:text-pink-600'"
                  @click="selectedPerformerMediaTab = 'picture'"
                >Photo Sets <span class="opacity-70">({{ spPictureCount }})</span></button>
              </div>
            </div>
            <div v-if="spFilteredVideos.length === 0" class="flex items-center justify-center py-6 text-gray-500 text-sm shrink-0">
              No {{ selectedPerformerMediaTab === 'full' ? 'full movies' : selectedPerformerMediaTab === 'scene' ? 'scenes' : 'photo sets' }} found.
            </div>
            <div v-else class="flex-1 overflow-y-auto min-h-0">
              <table class="w-full text-sm">
                <thead class="sticky top-0 bg-white z-10">
                  <tr class="border-b border-gray-200 text-xs uppercase tracking-wide">
                    <th v-for="col in [{ key: 'title', label: 'Title' }, { key: 'distributor', label: 'Distributor' }, ...(selectedPerformerMediaTab === 'scene' ? [{ key: 'scene_number', label: 'Scene #' }] : []), { key: 'year', label: 'Year' }, { key: 'created_at', label: 'Added' }]"
                      :key="col.key"
                      class="text-left pb-3 pr-4 font-semibold cursor-pointer select-none whitespace-nowrap transition"
                      :class="spSortBy === col.key ? 'text-[#0B3D91]' : 'text-gray-400 hover:text-gray-600'"
                      @click="setSpSort(col.key)"
                    >
                      <span class="inline-flex items-center gap-1">{{ col.label }}<span v-if="spSortBy === col.key" class="text-[10px]">{{ spSortDir === 'asc' ? '▲' : '▼' }}</span><span v-else class="text-[10px] opacity-30">▲</span></span>
                    </th>
                    <th class="pb-3 w-6 text-left text-gray-400 font-semibold text-xs uppercase tracking-wide">Fav</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
                  <tr v-for="v in spSortedVideos" :key="v.id" class="hover:bg-blue-50 transition cursor-pointer" @click="() => { selectedPerformer = null; selectVideo(v) }">
                    <td class="py-2.5 pr-4 text-[#111111] font-medium max-w-[300px] truncate">{{ v.title }}</td>
                    <td class="py-2.5 pr-4 text-gray-500">{{ v.distributor || '—' }}</td>
                    <td v-if="selectedPerformerMediaTab === 'scene'" class="py-2.5 pr-4 text-gray-500">{{ v.scene_number || '—' }}</td>
                    <td class="py-2.5 pr-4 text-gray-400 text-xs">{{ v.year_of_production || (v.created_at ? new Date(v.created_at).getFullYear() : '—') }}</td>
                    <td class="py-2.5 pr-4 text-gray-400 text-xs">{{ v.created_at ? v.created_at.slice(0, 10) : '—' }}</td>
                    <td class="py-2.5" @click.stop="favoritesStore.toggleVideoFavorite(v.id)">
                      <svg class="w-4 h-4" :class="favoritesStore.favoriteVideos.some(f => f.id === v.id) ? 'text-red-500 fill-red-500' : 'text-gray-300 fill-none'" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                      </svg>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

        </div>
      </div>
    </Transition>

    <!-- Delete Confirmation -->
    <Transition name="modal">
      <div v-if="showDeleteConfirm" class="fixed inset-0 z-[200] flex items-center justify-center">
        <div class="fixed inset-0 bg-black/60" @click="showDeleteConfirm = false" />
        <div class="relative bg-white rounded-2xl shadow-2xl p-6 w-full max-w-sm mx-4">
          <h3 class="text-lg font-bold text-[#111111] mb-2">Delete Media</h3>
          <p class="text-sm text-gray-500 mb-5">Are you sure you want to delete <span class="font-semibold text-[#111111]">{{ currentVideo?.title }}</span>? This cannot be undone.</p>
          <div class="flex gap-3 justify-end">
            <button
              class="px-4 py-2 text-sm font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition"
              @click="showDeleteConfirm = false"
            >Cancel</button>
            <button
              class="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition disabled:opacity-50"
              :disabled="deleting"
              @click="confirmDelete"
            >{{ deleting ? 'Deleting…' : 'Delete' }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- Scene Performer Picker Modal -->
    <Transition name="modal">
      <div v-if="scenePerformerModal" class="fixed inset-0 z-[200] flex items-center justify-center">
        <div class="fixed inset-0 bg-black/50" @click="scenePerformerModal = false" />
        <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 flex flex-col max-h-[80vh]">
          <!-- Header -->
          <div class="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
            <div>
              <h3 class="text-base font-bold text-[#111111]">Performers</h3>
              <p class="text-xs text-gray-400 mt-0.5">{{ scenePerformerTitle }}</p>
            </div>
            <button class="p-1.5 rounded-full hover:bg-gray-100 text-gray-400 transition" @click="scenePerformerModal = false">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>

          <!-- Search -->
          <div class="px-5 pt-3 pb-2 shrink-0">
            <input
              v-model="performerSearch"
              type="text"
              placeholder="Search performers…"
              class="w-full px-3 py-2 text-sm rounded-lg bg-gray-50 border border-gray-200 outline-none focus:border-[#0B3D91] transition"
            />
          </div>

          <!-- Selected performers (always shown at top, scrollable) -->
          <div v-if="scenePerformerIds.length" class="px-3 pb-1 shrink-0 flex flex-col min-h-0">
            <p class="px-2 pb-1 text-xs text-[#0B3D91] font-semibold shrink-0">{{ scenePerformerIds.length }} selected</p>
            <div class="overflow-y-auto max-h-48">
              <template v-for="p in allPerformers" :key="'sel-' + p.id">
                <div
                  v-if="scenePerformerIds.includes(Number(p.id))"
                  class="flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer bg-blue-50 hover:bg-blue-100 transition"
                  @click="toggleScenePerformer(p.id)"
                >
                  <div class="w-4 h-4 rounded border-2 bg-[#0B3D91] border-[#0B3D91] flex items-center justify-center shrink-0">
                    <svg class="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                  </div>
                  <span class="text-sm font-semibold text-[#0B3D91]">{{ p.name }}</span>
                </div>
              </template>
            </div>
            <div class="border-t border-gray-100 my-2 shrink-0" />
          </div>

          <!-- All performers list -->
          <div class="overflow-y-auto flex-1 px-3 pb-3">
            <template v-for="p in allPerformers" :key="p.id">
              <div
                v-if="!scenePerformerIds.includes(Number(p.id)) && (!performerSearch || p.name.toLowerCase().includes(performerSearch.toLowerCase()))"
                class="flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer hover:bg-gray-50 transition"
                @click="toggleScenePerformer(p.id)"
              >
                <div class="w-4 h-4 rounded border-2 border-gray-300 flex items-center justify-center shrink-0" />
                <span class="text-sm text-[#111111]">{{ p.name }}</span>
              </div>
            </template>
            <p v-if="!allPerformers.length" class="text-xs text-gray-400 text-center py-6">No performers found.</p>
          </div>

          <!-- Footer -->
          <div class="flex gap-3 justify-end px-5 py-4 border-t border-gray-100 shrink-0">
            <button
              class="px-4 py-2 text-sm font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition"
              @click="scenePerformerModal = false"
            >Cancel</button>
            <button
              class="px-4 py-2 text-sm font-semibold text-white bg-[#0B3D91] hover:bg-[#0a3580] rounded-lg transition disabled:opacity-50"
              :disabled="savingPerformers"
              @click="saveScenePerformers"
            >{{ savingPerformers ? 'Saving…' : 'Save' }}</button>
          </div>
        </div>
      </div>
    </Transition>

  </Teleport>
</template>

<style scoped>
.modal-enter-active, .modal-leave-active { transition: opacity 0.3s ease; }
.modal-enter-from, .modal-leave-to { opacity: 0; }
.lightbox-enter-active, .lightbox-leave-active { transition: opacity 0.2s ease; }
.lightbox-enter-from, .lightbox-leave-to { opacity: 0; }
</style>
