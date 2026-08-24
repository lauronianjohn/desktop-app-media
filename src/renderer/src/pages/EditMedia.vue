<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import AutocompleteInput from '../components/AutocompleteInput.vue'
import { useAuthStore } from '../stores/auth.js'
import { useToastStore } from '../stores/toast.js'
import { useSettingsStore } from '../stores/settings.js'
import { videoApi } from '../services/videoApi.js'
import { performerApi } from '../services/performerApi.js'
import { studioApi } from '../services/studioApi.js'
import { isOnline } from '../services/syncOrchestrator.js'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const toast = useToastStore()
const settings = useSettingsStore()

const videoId = computed(() => Number(route.params.id))
const loading = ref(true)

// Video details
const form = reactive({
  title: '',
  alternative_title: '',
  iafd_link: '',
  video_type: 'full',
  parent_video_id: null,
  scene_number: '',
  year_of_production: '',
  director: '',
  country_of_origin: '',
  quality: '',
  distributor: '',
  location: '',
  topic: '',
  description: '',
  synopsis: '',
  video_path: null,
  local_video_path: null,
  duration: null,
  thumbnail_path: null,
  local_thumbnail_path: null,
  ethnicity: '',
  clothing: '',
  cumshot_location: '',
  keywords: '',
  cast_scene: '',
  is_interracial: false,
  is_lesbian: false,
  _studio_id: null,
  start_time_seconds: null,
  end_time_seconds: null
})

const CUMSHOT_OPTIONS = [
  'Face', 'Mouth', 'Breast', 'Chest', 'Belly',
  'Pussy', 'Ass/Butt', 'Back', 'Neck', 'Hand',
  'Feet', 'Body', 'Anal Creampie', 'Vaginal Creampie',
  'Glasses', 'Condom', 'None'
]


// Studio selector
const studioSearch = ref('')
const studioResults = ref([])
const selectedStudio = ref(null)  // { id, name, ... }
const addingQuickStudio = ref(false)
let studioSearchTimer = null

watch(studioSearch, (q) => {
  clearTimeout(studioSearchTimer)
  if (!q.trim()) { studioResults.value = []; return }
  studioSearchTimer = setTimeout(async () => {
    studioResults.value = await window.db.studios.getAll({ search: q.trim(), limit: 10 })
  }, 300)
})

function selectStudio(s) {
  selectedStudio.value = s
  studioSearch.value = ''
  studioResults.value = []
}

function clearStudio() {
  selectedStudio.value = null
  form._studio_id = null
}

async function createQuickStudio() {
  const name = studioSearch.value.trim()
  if (!name) return
  addingQuickStudio.value = true
  try {
    const created = await window.db.studios.create({ name })
    selectStudio(created)
    if (isOnline.value) {
      try { await studioApi.create({ id: created.id, name }) }
      catch { await window.db.syncQueue.add('studios', created.id, 'create', { name }) }
    } else {
      await window.db.syncQueue.add('studios', created.id, 'create', { name })
    }
  } catch {
    toast.add('Failed to create studio.', 'error')
  } finally {
    addingQuickStudio.value = false
  }
}

// Actresses selection
const allPerformers = ref([])
const selectedActresses = ref([])
const actressSearch = ref('')
let actressSearchTimer = null

const selectedIds = computed(() => new Set(selectedActresses.value.map(p => p.id)))

// No search → show only selected. Searching → DB results + always pin selected.
const displayedPerformers = computed(() => {
  const q = actressSearch.value.toLowerCase().trim()
  if (!q) return [...selectedActresses.value].sort((a, b) => a.name.localeCompare(b.name))
  const listIds = new Set(allPerformers.value.map(p => p.id))
  const pinned = selectedActresses.value.filter(p => !listIds.has(p.id))
  return [...pinned, ...allPerformers.value].sort((a, b) => {
    const aIn = selectedIds.value.has(a.id) ? 0 : 1
    const bIn = selectedIds.value.has(b.id) ? 0 : 1
    if (aIn !== bIn) return aIn - bIn
    return a.name.localeCompare(b.name)
  })
})

watch(actressSearch, (q) => {
  clearTimeout(actressSearchTimer)
  if (!q.trim()) { allPerformers.value = []; return }
  actressSearchTimer = setTimeout(async () => {
    allPerformers.value = await window.db.performers.getAll({ search: q.trim(), limit: 20 })
  }, 300)
})

function togglePerformer(performer) {
  if (selectedIds.value.has(performer.id)) {
    selectedActresses.value = selectedActresses.value.filter(p => p.id !== performer.id)
  } else {
    selectedActresses.value = [...selectedActresses.value, performer]
  }
}

// Parent full video picker (for scenes)
const allFullVideos = ref([])
const parentVideoSearch = ref('')
const selectedParentVideo = ref(null)
const showParentDropdown = ref(false)

const filteredFullVideos = computed(() => {
  const q = parentVideoSearch.value.toLowerCase().trim()
  if (!q) return allFullVideos.value.slice(0, 8)
  return allFullVideos.value.filter(v => v.title.toLowerCase().includes(q)).slice(0, 8)
})

function selectParentVideo(video) {
  selectedParentVideo.value = video
  form.parent_video_id = video.id
  parentVideoSearch.value = ''
  showParentDropdown.value = false
}

function hideParentDropdown() {
  setTimeout(() => { showParentDropdown.value = false }, 150)
}

function clearParentVideo() {
  selectedParentVideo.value = null
  form.parent_video_id = null
  parentVideoSearch.value = ''
}

// Picture Set folder
const pictureFolder = ref('')

async function pickPictureFolder() {
  const path = await window.api.selectDirectory()
  if (path) pictureFolder.value = path
}

async function pickVideoFile() {
  if (!settings.videoDirectory) {
    toast.add('Please set a Video Directory in Settings first.', 'error')
    return
  }
  const filePath = await window.api.selectFile([
    { name: 'Videos', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'm4v', 'flv', 'mpg', 'mpeg'] }
  ])
  if (!filePath) return
  try {
    form.local_video_path = await window.api.copyFileToDir(filePath, settings.videoDirectory + '\\Video Media')
  } catch {
    form.local_video_path = filePath
  }
  const secs = await window.api.getVideoDuration(form.local_video_path)
  if (secs) form.duration = Math.round(secs)

  // Parse "Title, Scene N.ext" pattern from filename
  const basename = (form.local_video_path || '').replace(/\\/g, '/').split('/').pop() || ''
  const nameNoExt = basename.replace(/\.[^.]+$/, '').trim()
  const parts = nameNoExt.split(',').map(p => p.trim()).filter(Boolean)
  const lastPart = parts[parts.length - 1] || ''
  const sceneNumMatch = lastPart.match(/^Scene\s+(\d+)$/i)

  if (sceneNumMatch && parts.length >= 3) {
    // "Performers, Title, Scene N.ext"
    form.title        = parts[parts.length - 2]
    form.scene_number = sceneNumMatch[1]
    form.video_type   = 'scene'
  } else if (parts.length >= 3) {
    // "Performers, Title, Studio.ext"
    form.title = parts[1]
  } else {
    // Plain filename
    form.title = nameNoExt
  }
}

const coverImages = ref([]) // [{ id?: number, localPath: string }]
const addingCovers = ref(false)

function toFileUrl(p) {
  if (!p) return ''
  if (p.startsWith('http') || p.startsWith('file://')) return p
  const normalized = p.replace(/\\/g, '/')
  const encoded = normalized.split('/').map(seg =>
    /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)
  ).join('/')
  return 'file:///' + encoded
}

async function addCovers() {
  const baseDir = settings.coverDirectory || settings.imageDirectory
  if (!baseDir) {
    toast.add('Please set a Cover or Image Directory in Settings first.', 'error')
    return
  }
  const destDir = baseDir + '\\Cover Photo'
  addingCovers.value = true
  try {
    const filePaths = await window.api.selectFiles([
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }
    ])
    if (!filePaths?.length) return
    for (const filePath of filePaths) {
      try {
        const copied = await window.api.copyFileToDir(filePath, destDir)
        coverImages.value.push({ localPath: copied })
      } catch {
        coverImages.value.push({ localPath: filePath })
      }
    }
  } finally {
    addingCovers.value = false
  }
}

function removeCover(index) {
  coverImages.value.splice(index, 1)
}

const addingQuickActress = ref(false)

async function addQuickActress() {
  const name = actressSearch.value.trim()
  if (!name) return
  addingQuickActress.value = true
  try {
    const performerData = {
      name,
      slug: name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
      is_active: 1
    }
    const created = await window.db.performers.create(performerData)
    allPerformers.value = [...allPerformers.value, created]
    togglePerformer(created)
    actressSearch.value = ''
    if (isOnline.value) {
      try { await performerApi.create(performerData) }
      catch { await window.db.syncQueue.add('performers', created.id, 'create', performerData) }
    } else {
      await window.db.syncQueue.add('performers', created.id, 'create', performerData)
    }
  } catch {
    toast.add('Failed to create performer.', 'error')
  } finally {
    addingQuickActress.value = false
  }
}

// ── IAFD auto-fill ────────────────────────────────────────────────────────────
const scrapeMode = ref('url')
const scrapeUrl = ref('')
const scraping = ref(false)
const scrapeError = ref(null)
const scrapedSourceUrl = ref('')
const scrapeTitleQuery = ref('')
const scrapeTitleResults = ref([])
const scrapeTitleLoading = ref(false)

async function fillFromUrl(url) {
  scraping.value = true
  scrapeError.value = null
  try {
    const res = await window.electron.ipcRenderer.invoke('performer:scrape-title', url)
    if (!res.success) throw new Error(res.error || 'Scrape failed')
    const meta = res.meta || {}
    const names = res.names || []

    if (meta.title)             form.alternative_title = meta.title
    if (meta.alternative_title) form.alternative_title = meta.alternative_title
    if (meta.director)          form.director          = meta.director
    if (meta.country_of_origin) form.country_of_origin = meta.country_of_origin
    if (meta.distributor)       form.distributor       = meta.distributor
    if (meta.synopsis)          form.synopsis          = meta.synopsis
    if (meta.duration)          form.duration          = meta.duration
    if (meta.topic)             form.topic             = meta.topic
    if (meta.release_year)      form.year_of_production = String(meta.release_year)
    else if (meta.published_at) form.year_of_production = meta.published_at.slice(0, 4)
    form.iafd_link = url

    // Set studio — find existing or skip
    if (meta.studio) {
      const studios = await window.db.studios.getAll({ search: meta.studio, limit: 5 })
      const match = studios.find(s => s.name.toLowerCase() === meta.studio.toLowerCase())
      if (match) selectStudio(match)
      else studioSearch.value = meta.studio
    }

    // Add performers — find existing or create minimal record
    for (const name of names) {
      if (selectedActresses.value.find(p => p.name.toLowerCase() === name.toLowerCase())) continue
      const results = await window.db.performers.getAll({ search: name, limit: 10 })
      const match = results.find(p => p.name.toLowerCase() === name.toLowerCase())
      if (match) {
        togglePerformer(match)
      } else {
        const slug = name.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
        const created = await window.db.performers.create({ name: name.trim(), slug, is_active: true })
        if (created) {
          allPerformers.value = [...allPerformers.value, created]
          togglePerformer(created)
          toast.add(`Created new performer: ${name}`, 'info')
        }
      }
    }

    toast.add('Form filled from IAFD!', 'success')
    scrapedSourceUrl.value = url
    scrapeTitleResults.value = []
    scrapeTitleQuery.value = ''
  } catch (e) {
    scrapeError.value = e.message
  } finally {
    scraping.value = false
  }
}

async function scrapeAndFill() {
  const url = scrapeUrl.value.trim()
  if (url) await fillFromUrl(url)
}

async function searchTitleAndFill() {
  const q = scrapeTitleQuery.value.trim()
  if (!q) return
  scrapeTitleLoading.value = true
  scrapeError.value = null
  try {
    const res = await window.electron.ipcRenderer.invoke('media:search-titles', q)
    if (!res.success) throw new Error(res.error)
    scrapeTitleResults.value = res.results || []
    if (!scrapeTitleResults.value.length) scrapeError.value = `No results found for "${q}"`
  } catch (e) {
    scrapeError.value = e.message
  } finally {
    scrapeTitleLoading.value = false
  }
}

// Auto-search as you type, like the performer/actress search — debounced since
// this hits IAFD over the network rather than the local DB.
let titleSearchTimer = null
watch(scrapeTitleQuery, (q) => {
  clearTimeout(titleSearchTimer)
  if (scrapeMode.value !== 'title') return
  if (q.trim().length < 3) {
    scrapeTitleResults.value = []
    return
  }
  titleSearchTimer = setTimeout(searchTitleAndFill, 500)
})

async function pickTitleResult(item) {
  scrapeUrl.value = item.url
  scrapeMode.value = 'url'
  scrapeTitleResults.value = []
  scrapeTitleQuery.value = ''
  await fillFromUrl(item.url)
}

const currentYear = new Date().getFullYear()
const YEAR_OPTIONS = Array.from({ length: currentYear - 1979 }, (_, i) => String(currentYear - i))

const autocompleteOptions = reactive({
  location: [], distributor: [], topic: [], clothing: [], keywords: [], ethnicity: []
})

// Load existing video and pre-fill
onMounted(async () => {
  await settings.load()
  allFullVideos.value = await window.db.videos.getAll({ video_type: 'full', limit: 500 })
  try {
    const [locs, dists, topics, clothings, keywords, ethnicities] = await Promise.all([
      window.db.videos.getDistinctValues('distributor'),
      window.db.videos.getDistinctValues('location'),
      window.db.videos.getDistinctValues('topic'),
      window.db.videos.getDistinctValues('clothing'),
      window.db.videos.getDistinctKeywords(),
      window.db.videos.getDistinctValues('ethnicity'),
    ])
    autocompleteOptions.location = locs
    autocompleteOptions.distributor = dists
    autocompleteOptions.topic = topics
    autocompleteOptions.clothing = clothings
    autocompleteOptions.keywords = keywords
    autocompleteOptions.ethnicity = ethnicities
  } catch {}

  try {
    const video = await window.db.videos.getById(videoId.value)
    console.log('[EditMedia] video from SQLite:', { id: video?.id, title: video?.title, ethnicity: video?.ethnicity })
    if (!video) {
      toast.add('Video not found.', 'error')
      router.back()
      return
    }

    // Pre-fill form fields
    form.title = video.title || ''
    form.alternative_title = video.alternative_title || ''
    form.iafd_link = video.iafd_link || ''
    form.video_type = video.video_type || 'full'
    form.parent_video_id = video.parent_video_id || null
    form.scene_number = video.scene_number || ''
    form.year_of_production = video.published_at ? new Date(video.published_at).getFullYear() : ''
    form.director = video.director || ''
    form.country_of_origin = video.country_of_origin || ''
    form.quality = video.quality || ''
    form.distributor = video.distributor || ''
    form.location = video.location || ''
    form.topic = video.topic || ''
    form.description = video.description || ''
    form.synopsis = video.synopsis || ''
    form.video_path = video.video_path || null
    form.local_video_path = video.local_video_path || null
    form.duration = video.duration || null
    form.thumbnail_path = video.thumbnail_path || null
    form.local_thumbnail_path = video.local_thumbnail_path || null
    form.ethnicity = video.ethnicity || ''
    form.clothing = video.clothing || ''
    form.cumshot_location = video.cumshot_location || ''
    form.keywords = video.keywords || ''
    form.cast_scene = video.cast_scene || ''
    form.is_interracial = !!video.is_interracial
    form.is_lesbian = !!video.is_lesbian
    form.start_time_seconds = video.start_time_seconds ?? null
    form.end_time_seconds = video.end_time_seconds ?? null

    // Pre-fill picture folder
    if (video.video_type === 'picture' && video.local_video_path) {
      try {
        const parsed = JSON.parse(video.local_video_path)
        if (Array.isArray(parsed) && parsed[0]) pictureFolder.value = parsed[0]
      } catch {
        pictureFolder.value = video.local_video_path
      }
    }

    // Pre-fill parent video for scenes
    if (video.video_type === 'scene' && video.parent_video_id) {
      const parent = allFullVideos.value.find(v => v.id === video.parent_video_id)
      if (parent) selectedParentVideo.value = parent
    }

    // Load cover images from video_images table
    try {
      const imgs = await window.db.videoImages.getByVideoId(videoId.value)
      if (imgs?.length) {
        coverImages.value = imgs.map(img => ({ id: img.id, localPath: img.path }))
      } else if (form.local_thumbnail_path) {
        // Migrate existing single cover into the array
        coverImages.value = [{ localPath: form.local_thumbnail_path }]
      }
    } catch {}

    // Load all performers for checklist, then mark which are linked to this video
    try {
      selectedActresses.value = await window.db.performers.getByVideoId(videoId.value)
    } catch {}

    // Load studio details
    if (video.studio_id) {
      try {
        const studioData = await window.db.studios.getById(video.studio_id)
        if (studioData) {
          selectedStudio.value = studioData
          form._studio_id = studioData.id
        }
      } catch {}
    }
  } catch {
    toast.add('Failed to load video.', 'error')
    router.back()
  } finally {
    loading.value = false
  }
})

const saving = ref(false)
const showVideoPanel = ref(true)
const miniPlayerCodecError = ref(false)
const miniPlayerEl = ref(null)

watch(() => form.local_video_path, () => { miniPlayerCodecError.value = false })

const UNSUPPORTED_EXTS = new Set(['.wmv', '.mpg', '.mpeg', '.flv', '.avi', '.asf'])
const miniPlayerMaybeUnsupported = computed(() => {
  if (!form.local_video_path) return false
  const ext = '.' + form.local_video_path.split('.').pop().toLowerCase()
  return UNSUPPORTED_EXTS.has(ext)
})

function handleMiniPlayerError(e) {
  const code = e.target?.error?.code
  if (code === 3 || code === 4) {
    miniPlayerCodecError.value = true
  }
}

function openMiniPlayerExternal() {
  if (form.local_video_path) window.api.openPath(form.local_video_path)
}

function handleMiniPlayerLoaded() {
  if (form.start_time_seconds != null && miniPlayerEl.value) {
    miniPlayerEl.value.currentTime = form.start_time_seconds
  }
}

function handleMiniPlayerTimeUpdate() {
  if (!miniPlayerEl.value) return
  if (form.end_time_seconds != null && miniPlayerEl.value.currentTime >= form.end_time_seconds) {
    miniPlayerEl.value.pause()
    miniPlayerEl.value.currentTime = form.start_time_seconds ?? 0
  }
}

async function handleSave() {
  const isPicture = form.video_type === 'picture'
  if (!form.title.trim()) {
    toast.add('Title is required.', 'error')
    return
  }
  saving.value = true
  try {
    const videoData = {
      title: form.title.trim(),
      alternative_title: form.alternative_title || null,
      iafd_link: form.iafd_link || null,
      // Note: slug is intentionally excluded from updates to avoid "slug already in use" errors
      // Slugs should only be set during initial video creation
      description: form.description || null,
      synopsis: form.synopsis || null,
      video_path: form.video_path || null,
      local_video_path: isPicture
        ? (pictureFolder.value ? JSON.stringify([pictureFolder.value]) : null)
        : (form.local_video_path || null),
      duration: (form.video_type === 'scene' && form.start_time_seconds != null && form.end_time_seconds != null)
        ? Math.round(form.end_time_seconds - form.start_time_seconds)
        : (form.duration || null),
      start_time_seconds: form.start_time_seconds ?? null,
      end_time_seconds: form.end_time_seconds ?? null,
      thumbnail_path: form.thumbnail_path || null,
      local_thumbnail_path: coverImages.value[0]?.localPath || form.local_thumbnail_path || null,
      published_at: form.year_of_production ? `${form.year_of_production}-01-01` : null,
      is_published: 1,
      video_type: form.video_type,
      parent_video_id: form.video_type === 'scene' ? (form.parent_video_id || null) : null,
      scene_number: form.video_type === 'scene' && form.scene_number ? Number(form.scene_number) : null,
      topic: form.topic || null,
      director: form.director || null,
      country_of_origin: form.country_of_origin || null,
      quality: form.quality || null,
      distributor: form.distributor || null,
      location: form.location || null,
      cast_scene: form.cast_scene || null,
      ethnicity: form.ethnicity || null,
      clothing: form.clothing || null,
      cumshot_location: form.cumshot_location || null,
      keywords: form.keywords || null,
      is_interracial: form.is_interracial ? 1 : 0,
      is_lesbian: form.is_lesbian ? 1 : 0,
    }

    // 1. Attach studio_id if a studio is selected
    if (selectedStudio.value) {
      videoData.studio_id = selectedStudio.value.id
    }

    // 2. SQLite update
    await window.db.videos.update(videoId.value, videoData)

    // 3. Save cover images
    try {
      await window.db.videoImages.setByVideoId(
        videoId.value,
        coverImages.value.map((img, i) => ({ path: img.localPath, is_primary: i === 0 ? 1 : 0 }))
      )
    } catch (e) {
      console.warn('Failed to save cover images:', e)
    }

    // 4. Save performers
    try {
      await window.db.performers.setVideoPerformers(videoId.value, selectedActresses.value.map(p => p.id))
    } catch (e) {
      console.error('setVideoPerformers error:', e)
    }

    // 4. API if online
    const performerIds = selectedActresses.value.map(p => p.id)
    const apiVideoData = { ...videoData, performer_ids: performerIds }
    if (isOnline.value) {
      try {
        await videoApi.update(videoId.value, apiVideoData)
      } catch (err) {
        // Check for slug conflict error - queue for later sync instead
        const errorData = err?.response?.data
        if (errorData?.errors?.slug) {
          console.warn('Slug conflict detected, queuing for sync:', errorData.errors.slug)
          await window.db.syncQueue.add('videos', videoId.value, 'update', apiVideoData)
        } else {
          // For other errors, still queue but log warning
          console.warn('Video API update failed:', err?.message)
          await window.db.syncQueue.add('videos', videoId.value, 'update', apiVideoData)
        }
      }
      // Sync each performer to API (in case newly created ones aren't on server yet)
      for (const p of selectedActresses.value) {
        if (!p.slug) continue // skip if no server identifier
        try { await performerApi.update(p.id, { name: p.name }) } catch {}
      }
    } else {
      await window.db.syncQueue.add('videos', videoId.value, 'update', apiVideoData)
    }

    toast.add('Media updated successfully!', 'success')
    router.back()
  } catch (e) {
    console.error('EditMedia save error:', e)
    toast.add(`Failed to update: ${e?.message || e}`, 'error')
  } finally {
    saving.value = false
  }
}

function handleCancel() {
  router.back()
}
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar />

    <div class="flex-1 flex flex-col overflow-hidden">
      <!-- Header -->
      <header class="flex items-center justify-between px-8 py-5 shrink-0 border-b border-gray-200">
        <div class="flex items-center gap-4">
          <button class="flex items-center gap-1 text-gray-500 hover:text-[#0B3D91] transition text-sm font-medium" @click="router.back()">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
              <path d="M15 18l-6-6 6-6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            Back
          </button>
          <h1 class="text-3xl font-bold italic font-serif">Edit Media</h1>
          <button
            class="text-gray-500 hover:text-emerald-400 transition disabled:opacity-40"
            title="Save"
            :disabled="saving"
            @click="handleSave"
          >
            <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z" />
              <polyline points="17,21 17,13 7,13 7,21" />
              <polyline points="7,3 7,8 15,8" />
            </svg>
          </button>
          <button class="text-gray-500 hover:text-red-400 transition" title="Cancel" @click="handleCancel">
            <svg class="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2" />
              <path d="M15 9l-6 6M9 9l6 6" stroke="currentColor" stroke-width="2" fill="none" />
            </svg>
          </button>

          <!-- Watch video toggle — only for non-picture types with a local file -->
          <button
            v-if="!loading && form.local_video_path && form.video_type !== 'picture'"
            class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition"
            :class="showVideoPanel ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-[#0B3D91] hover:bg-[#0B3D91]/8'"
            :title="showVideoPanel ? 'Hide player' : 'Watch while editing'"
            @click="showVideoPanel = !showVideoPanel"
          >
            <svg class="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 000-1.69L9.54 5.98A1 1 0 008 6.82z"/>
            </svg>
            {{ showVideoPanel ? 'Hide Player' : 'Watch' }}
          </button>
        </div>
        <div class="flex items-center gap-3">
          <div class="text-right">
            <p class="text-sm font-medium text-[#111111]">{{ auth.user?.firstname || auth.user?.name || 'User' }}</p>
            <p class="text-xs text-gray-500">{{ auth.user?.email || '' }}</p>
          </div>
          <div class="w-10 h-10 rounded-full bg-[#0B3D91] flex items-center justify-center text-sm font-bold text-white">
            {{ (auth.user?.firstname || auth.user?.name || 'U').charAt(0).toUpperCase() }}
          </div>
        </div>
      </header>

      <!-- Loading -->
      <div v-if="loading" class="flex-1 flex items-center justify-center">
        <svg class="w-8 h-8 animate-spin text-[#0B3D91]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path d="M4 12a8 8 0 018-8" />
        </svg>
      </div>

      <!-- Content -->
      <div v-else class="flex flex-1 overflow-hidden px-4 pb-4 pt-4 gap-4">
        <!-- Left Column -->
        <div class="flex-1 flex flex-col gap-4 overflow-y-auto pr-2">

          <!-- IAFD Auto-fill -->
          <section class="bg-[#EEF2FF] rounded-2xl p-5 border border-[#C7D2FE]">
            <div class="flex items-center gap-2 mb-3">
              <svg class="w-4 h-4 text-[#0B3D91]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              <span class="text-sm font-bold text-[#0B3D91]">Auto-fill from IAFD</span>
              <div class="flex gap-1 ml-auto">
                <button
                  class="px-3 py-1 text-xs font-semibold rounded-lg transition"
                  :class="scrapeMode === 'title' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
                  @click="scrapeMode = 'title'; scrapeError = null; scrapeTitleResults = []"
                >Search by Title</button>
                <button
                  class="px-3 py-1 text-xs font-semibold rounded-lg transition"
                  :class="scrapeMode === 'url' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
                  @click="scrapeMode = 'url'; scrapeError = null; scrapeTitleResults = []"
                >Paste URL</button>
              </div>
            </div>

            <!-- Title search mode -->
            <div v-if="scrapeMode === 'title'">
              <div class="flex gap-2">
                <input
                  v-model="scrapeTitleQuery"
                  type="text"
                  placeholder="e.g. Reign of Tera 3"
                  class="flex-1 px-4 py-2 rounded-lg bg-white border border-[#C7D2FE] text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
                  @keydown.enter="searchTitleAndFill"
                />
                <button
                  class="px-5 py-2 bg-[#0B3D91] hover:bg-[#0a3580] text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center gap-2 shrink-0"
                  :disabled="scrapeTitleLoading || scraping || !scrapeTitleQuery.trim()"
                  @click="searchTitleAndFill"
                >
                  <svg v-if="scrapeTitleLoading" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                  {{ scrapeTitleLoading ? 'Searching…' : 'Search' }}
                </button>
              </div>
              <div v-if="scrapeTitleResults.length" class="mt-2 bg-white border border-gray-200 rounded-xl overflow-hidden">
                <div class="divide-y divide-gray-100 max-h-56 overflow-y-auto">
                  <button
                    v-for="item in scrapeTitleResults"
                    :key="item.url"
                    class="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-[#F0F4FF] transition text-left"
                    :disabled="scraping"
                    @click="pickTitleResult(item)"
                  >
                    <div class="flex-1 min-w-0">
                      <p class="text-sm font-semibold text-[#111111] truncate">{{ item.title }}</p>
                      <p class="text-xs text-gray-400 truncate">
                        <span v-if="item.year">{{ item.year }}</span>
                        <span v-if="item.year && item.studio"> · </span>
                        <span v-if="item.studio">{{ item.studio }}</span>
                        <span v-if="item.aka" class="italic ml-1">· {{ item.aka }}</span>
                      </p>
                    </div>
                    <svg v-if="scraping" class="w-3.5 h-3.5 text-gray-400 animate-spin shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                    <svg v-else class="w-3.5 h-3.5 text-gray-300 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3"/></svg>
                  </button>
                </div>
              </div>
            </div>

            <!-- URL mode -->
            <div v-else class="flex gap-2">
              <input
                v-model="scrapeUrl"
                type="text"
                placeholder="https://www.iafd.com/title.rme/id=..."
                class="flex-1 px-4 py-2 rounded-lg bg-white border border-[#C7D2FE] text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
                @keydown.enter="scrapeAndFill"
              />
              <button
                class="px-5 py-2 bg-[#0B3D91] hover:bg-[#0a3580] text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center gap-2 shrink-0"
                :disabled="scraping || !scrapeUrl.trim()"
                @click="scrapeAndFill"
              >
                <svg v-if="scraping" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                {{ scraping ? 'Filling…' : 'Scrape & Fill' }}
              </button>
            </div>

            <p v-if="scrapeError" class="mt-2 text-xs text-red-500">{{ scrapeError }}</p>
          </section>

          <!-- Scraped Source Link -->
          <section v-if="scrapedSourceUrl" class="bg-white rounded-2xl px-6 py-4 border border-gray-200 flex items-center gap-3">
            <svg class="w-4 h-4 text-gray-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
            <span class="text-sm text-gray-500 font-medium">IAFD Source:</span>
            <a
              :href="scrapedSourceUrl"
              target="_blank"
              class="text-sm text-[#0B3D91] hover:underline truncate flex-1"
              :title="scrapedSourceUrl"
            >{{ scrapedSourceUrl }}</a>
          </section>

          <!-- Video Details -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Video Details</h2>
            <div class="space-y-4">
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Title <span class="text-red-400">*</span></label>
                <input v-model="form.title" type="text" placeholder="Video title"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
              </div>
              <!-- Media Type toggle -->
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Media Type</label>
                <div class="flex gap-2">
                  <button
                    class="px-5 py-1.5 rounded-full text-sm font-semibold transition border"
                    :class="form.video_type === 'full'
                      ? 'bg-[#0B3D91] border-[#0B3D91] text-white'
                      : 'bg-transparent border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
                    @click="form.video_type = 'full'; form.parent_video_id = null; form.scene_number = ''; selectedParentVideo = null"
                  >Full Video</button>
                  <button
                    class="px-5 py-1.5 rounded-full text-sm font-semibold transition border"
                    :class="form.video_type === 'picture'
                      ? 'bg-pink-600 border-pink-500 text-white'
                      : 'bg-transparent border-gray-200 text-gray-500 hover:border-pink-500'"
                    @click="form.video_type = 'picture'; form.parent_video_id = null; form.scene_number = ''; selectedParentVideo = null"
                  >Picture Set</button>
                  <button
                    class="px-5 py-1.5 rounded-full text-sm font-semibold transition border"
                    :class="form.video_type === 'scene'
                      ? 'bg-violet-600 border-violet-500 text-white'
                      : 'bg-transparent border-gray-200 text-gray-500 hover:border-violet-500'"
                    @click="form.video_type = 'scene'"
                  >Scene</button>
                </div>
              </div>

              <!-- Scene-only fields: parent video + scene number -->
              <template v-if="form.video_type === 'scene'">
                <div class="flex items-start gap-4">
                  <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Parent Full Video</label>
                  <div class="flex-1 relative">
                    <div v-if="selectedParentVideo" class="flex items-center gap-2 px-4 py-2 bg-[#F0F4FF] rounded-lg border border-gray-200">
                      <span class="flex-1 text-sm text-[#111111] truncate">{{ selectedParentVideo.title }}</span>
                      <button class="text-gray-400 hover:text-red-400 transition shrink-0" @click="clearParentVideo">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"/></svg>
                      </button>
                    </div>
                    <div v-else>
                      <input
                        v-model="parentVideoSearch"
                        type="text"
                        placeholder="Search full videos..."
                        class="w-full px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
                        @focus="showParentDropdown = true"
                        @blur="hideParentDropdown"
                      />
                      <div v-if="showParentDropdown && filteredFullVideos.length > 0" class="absolute z-10 w-full mt-1 bg-[#F0F4FF] border border-gray-200 rounded-lg max-h-44 overflow-y-auto shadow-xl">
                        <button
                          v-for="video in filteredFullVideos"
                          :key="video.id"
                          class="w-full flex items-center gap-3 px-3 py-2 hover:bg-blue-50 transition text-left"
                          @click="selectParentVideo(video)"
                        >
                          <div class="w-8 h-8 rounded bg-indigo-900 shrink-0 overflow-hidden flex items-center justify-center">
                            <img v-if="video.thumbnail_path" :src="video.thumbnail_path" class="w-full h-full object-cover" />
                            <svg v-else class="w-4 h-4 text-indigo-400/40" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><path d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9A2.25 2.25 0 0013.5 5.25h-9A2.25 2.25 0 002.25 7.5v9A2.25 2.25 0 004.5 18.75z"/></svg>
                          </div>
                          <span class="text-sm text-[#111111] truncate">{{ video.title }}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="flex items-center gap-4">
                  <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Scene Number</label>
                  <input v-model="form.scene_number" type="number" min="1" placeholder="e.g. 1"
                    class="w-28 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
                </div>
              </template>

              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Alternative Title</label>
                <input v-model="form.alternative_title" type="text" placeholder="Alternative or original title"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">IAFD Link</label>
                <input v-model="form.iafd_link" type="url" placeholder="https://www.iafd.com/title.rme/..."
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Year of Production</label>
                <input v-model="form.year_of_production" type="number" min="1900" max="2099" placeholder="e.g. 2024"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Director</label>
                <input v-model="form.director" type="text" placeholder="Director name"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Country of Origin</label>
                <input v-model="form.country_of_origin" type="text" placeholder="e.g. USA, France"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Quality</label>
                <input v-model="form.quality" type="text" placeholder="e.g. 1080p, 4K, 720p"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Distributor</label>
                <div class="flex-1"><AutocompleteInput v-model="form.distributor" :options="autocompleteOptions.distributor" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Topic</label>
                <div class="flex-1"><AutocompleteInput v-model="form.topic" :options="autocompleteOptions.topic" placeholder="Main topic or genre" /></div>
              </div>
              <div class="flex items-start gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Description</label>
                <textarea v-model="form.description" rows="3" placeholder="Video description"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition resize-none" />
              </div>
              <div class="flex items-start gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Synopsis</label>
                <textarea v-model="form.synopsis" rows="4" placeholder="Plot synopsis or scene summary"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition resize-none" />
              </div>
            </div>
          </section>
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Studio Information</h2>
            <div class="space-y-4">
              <div class="flex items-start gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Production Studio</label>
                <div class="flex-1 relative">
                  <!-- Selected studio -->
                  <div v-if="selectedStudio" class="flex items-center gap-2 px-3 py-2 bg-[#F0F4FF] border border-gray-200 rounded-lg">
                    <span class="flex-1 text-sm text-[#111111] truncate">{{ selectedStudio.name }}</span>
                    <button type="button" class="text-gray-400 hover:text-red-400 transition shrink-0" @click="clearStudio">
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <path d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                  <!-- Search input -->
                  <input v-else v-model="studioSearch" type="text" placeholder="Search or create studio..."
                    class="w-full px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
                  <!-- Dropdown -->
                  <div v-if="studioSearch && !selectedStudio" class="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden">
                    <div class="max-h-40 overflow-y-auto">
                      <button
                        v-for="s in studioResults"
                        :key="s.id"
                        type="button"
                        class="w-full flex items-center gap-2 px-3 py-2 hover:bg-blue-50 transition text-left"
                        @click="selectStudio(s)"
                      >
                        <span class="text-sm text-[#111111] truncate">{{ s.name }}</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      class="w-full flex items-center gap-2 px-3 py-2 border-t border-gray-100 hover:bg-emerald-50 transition text-left disabled:opacity-50"
                      :disabled="addingQuickStudio"
                      @click="createQuickStudio"
                    >
                      <div class="w-5 h-5 rounded-full bg-emerald-100 border border-emerald-400 flex items-center justify-center shrink-0">
                        <svg class="w-3 h-3 text-emerald-600" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4" />
                        </svg>
                      </div>
                      <span class="text-sm text-emerald-700 font-medium">
                        {{ addingQuickStudio ? 'Creating...' : `Create "${studioSearch}"` }}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
          <!-- File Source -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">File Source</h2>
            <div class="space-y-4">

              <!-- Video file — hidden for Picture Sets -->
              <div v-if="form.video_type !== 'picture'" class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Local Video Path</label>
                <div class="flex-1 flex gap-2">
                  <input :value="form.local_video_path || ''" readonly placeholder="Select local video file..."
                    class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none truncate" />
                  <button
                    class="px-4 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition shrink-0"
                    @click="pickVideoFile"
                  >
                    Select File...
                  </button>
                </div>
              </div>

              <!-- Picture Set folder picker -->
              <div v-if="form.video_type === 'picture'" class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Pictures Folder</label>
                <div class="flex-1 flex gap-2">
                  <input
                    :value="pictureFolder"
                    readonly
                    placeholder="Select folder containing images..."
                    class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none truncate"
                  />
                  <button
                    v-if="pictureFolder"
                    type="button"
                    class="px-4 py-2 bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-700 text-sm font-semibold rounded-lg transition shrink-0 flex items-center gap-1.5"
                    @click="window.electron.ipcRenderer.invoke('shell:openPath', pictureFolder)"
                  >
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" /></svg>
                    Open
                  </button>
                  <button
                    type="button"
                    class="px-4 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition shrink-0"
                    @click="pickPictureFolder"
                  >Browse...</button>
                </div>
              </div>

              <div class="flex items-start gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Cover Images</label>
                <div class="flex-1">
                  <div v-if="coverImages.length" class="flex flex-wrap gap-2 mb-3">
                    <div v-for="(img, i) in coverImages" :key="i" class="relative group shrink-0">
                      <div
                        class="w-20 h-28 rounded-lg overflow-hidden bg-gray-100 border-2 transition"
                        :class="i === 0 ? 'border-[#0B3D91]' : 'border-gray-200'"
                      >
                        <img :src="toFileUrl(img.localPath)" class="w-full h-full object-cover" />
                      </div>
                      <span v-if="i === 0" class="absolute top-1 left-1 text-[9px] font-bold bg-[#0B3D91] text-white px-1 py-0.5 rounded leading-none">PRIMARY</span>
                      <button
                        class="absolute top-1 right-1 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
                        @click="removeCover(i)"
                      >
                        <svg class="w-3 h-3 text-white" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"/></svg>
                      </button>
                    </div>
                  </div>
                  <button
                    class="px-4 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition flex items-center gap-2 disabled:opacity-60"
                    :disabled="addingCovers"
                    @click="addCovers"
                  >
                    <svg v-if="addingCovers" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                    {{ addingCovers ? 'Copying...' : coverImages.length ? '+ Add More Covers' : 'Select Cover Images...' }}
                  </button>
                  <p v-if="coverImages.length > 1" class="text-xs text-gray-400 mt-1.5">First image is the primary cover shown in the library.</p>
                </div>
              </div>
            </div>
          </section>

          <!-- Scene Details -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Scene Details</h2>
            <div class="space-y-4">
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Location</label>
                <input v-model="form.location" type="text" placeholder="Enter location..." class="flex-1 px-3 py-2 rounded-lg border border-gray-300 text-sm text-[#111111] focus:outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Ethnicity</label>
                <div class="flex-1"><AutocompleteInput v-model="form.ethnicity" :options="autocompleteOptions.ethnicity" placeholder="e.g. Caucasian, Asian" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Clothing</label>
                <div class="flex-1"><AutocompleteInput v-model="form.clothing" :options="autocompleteOptions.clothing" placeholder="e.g. Lingerie, Uniform" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Cumshot Location</label>
                <div class="flex-1"><AutocompleteInput v-model="form.cumshot_location" :options="CUMSHOT_OPTIONS" placeholder="Select cumshot location" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Keywords</label>
                <div class="flex-1"><AutocompleteInput v-model="form.keywords" :options="autocompleteOptions.keywords" placeholder="Comma-separated keywords" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Cast Scene</label>
                <input v-model="form.cast_scene" type="text" placeholder="Scene cast description"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
              </div>
              <!-- Feature toggles -->
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Features</label>
                <div class="flex items-center gap-6">
                  <label class="flex items-center gap-2 cursor-pointer">
                    <div class="w-10 h-5 rounded-full transition relative"
                      :class="form.is_interracial ? 'bg-emerald-500' : 'bg-gray-300'"
                      @click="form.is_interracial = !form.is_interracial">
                      <div class="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all"
                        :class="form.is_interracial ? 'left-5' : 'left-0.5'" />
                    </div>
                    <span class="text-sm text-[#111111]">Interracial</span>
                  </label>
                  <label class="flex items-center gap-2 cursor-pointer">
                    <div class="w-10 h-5 rounded-full transition relative"
                      :class="form.is_lesbian ? 'bg-emerald-500' : 'bg-gray-300'"
                      @click="form.is_lesbian = !form.is_lesbian">
                      <div class="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all"
                        :class="form.is_lesbian ? 'left-5' : 'left-0.5'" />
                    </div>
                    <span class="text-sm text-[#111111]">Lesbian</span>
                  </label>
                </div>
              </div>
            </div>
          </section>

          <!-- Studio Information -->
          
        </div>

        <!-- Right Column - Player + Select Performers -->
        <aside class="w-96 bg-white rounded-2xl border border-gray-200 shrink-0 flex flex-col overflow-hidden">

          <!-- Inline Video Player -->
          <div v-if="showVideoPanel && form.local_video_path && form.video_type !== 'picture'"
            class="shrink-0 bg-black border-b border-gray-800 relative"
          >
            <!-- Unsupported format warning (before error) -->
            <div v-if="miniPlayerMaybeUnsupported && !miniPlayerCodecError"
              class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-amber-950/80 z-10 p-3 text-center"
              style="aspect-ratio: 16/9; max-height: 216px"
            >
              <span class="text-amber-300 text-xs font-medium">This format may not play in the built-in player.</span>
              <button
                @click="openMiniPlayerExternal"
                class="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-white text-xs font-semibold transition"
              >Open in External Player</button>
            </div>
            <!-- Codec error overlay -->
            <div v-if="miniPlayerCodecError"
              class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-amber-950/90 z-10 p-3 text-center"
              style="aspect-ratio: 16/9; max-height: 216px"
            >
              <span class="text-amber-300 text-xs font-medium">Format not supported by the built-in player.</span>
              <button
                @click="openMiniPlayerExternal"
                class="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-white text-xs font-semibold transition"
              >Open in External Player</button>
            </div>
            <video
              ref="miniPlayerEl"
              :key="form.local_video_path"
              :src="toFileUrl(form.local_video_path)"
              controls
              class="w-full outline-none"
              style="aspect-ratio: 16/9; max-height: 216px"
              @error="handleMiniPlayerError"
              @loadedmetadata="handleMiniPlayerLoaded"
              @timeupdate="handleMiniPlayerTimeUpdate"
            />
          </div>

          <div class="p-6 flex flex-col flex-1 overflow-hidden min-h-0">
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-xl font-bold font-serif">Select Performers</h2>
            <span class="text-xs text-gray-400">{{ selectedActresses.length }} selected</span>
          </div>

          <!-- Search -->
          <input
            v-model="actressSearch"
            type="text"
            placeholder="Search performers..."
            class="w-full px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition mb-3 shrink-0"
          />

          <!-- Unified checklist -->
          <div class="flex-1 overflow-y-auto flex flex-col gap-1.5 min-h-0">
            <p v-if="displayedPerformers.length === 0 && !actressSearch" class="text-sm text-gray-400 text-center py-6">
              No performers selected. Search to add.
            </p>
            <p v-else-if="displayedPerformers.length === 0 && actressSearch" class="text-sm text-gray-400 text-center py-4">
              No results for "{{ actressSearch }}"
            </p>

            <label
              v-for="performer in displayedPerformers"
              :key="performer.id"
              :class="[
                'flex items-center gap-3 px-3 py-2 rounded-lg border cursor-pointer transition select-none',
                selectedIds.has(performer.id)
                  ? 'bg-blue-50 border-[#0B3D91]/30 hover:bg-blue-100'
                  : 'bg-[#F0F4FF] border-gray-100 hover:bg-blue-50'
              ]"
            >
              <input
                type="checkbox"
                :checked="selectedIds.has(performer.id)"
                @change="togglePerformer(performer)"
                class="w-4 h-4 accent-[#0B3D91] shrink-0"
              />
              <div class="w-8 h-8 rounded-full bg-[#0B3D91] flex items-center justify-center text-xs font-bold shrink-0 overflow-hidden">
                <img v-if="performer.profile_image_path" :src="performer.profile_image_path" class="w-full h-full object-cover" />
                <span v-else class="text-white">{{ performer.name?.charAt(0).toUpperCase() }}</span>
              </div>
              <span class="flex-1 text-sm text-[#111111] truncate">{{ performer.name }}</span>
            </label>

            <!-- Quick-add new performer when name not found -->
            <button
              v-if="actressSearch && !allPerformers.some(p => p.name.toLowerCase() === actressSearch.toLowerCase())"
              class="flex items-center gap-3 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 transition text-left disabled:opacity-50 shrink-0"
              :disabled="addingQuickActress"
              @click="addQuickActress"
            >
              <div class="w-8 h-8 rounded-full bg-emerald-100 border border-emerald-400 flex items-center justify-center shrink-0">
                <svg class="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              </div>
              <span class="text-sm text-emerald-700 font-medium">
                {{ addingQuickActress ? 'Adding...' : `Add "${actressSearch}" as new performer` }}
              </span>
            </button>
          </div>

          <!-- Update Button -->
          <button
            class="w-full mt-4 py-3 bg-[#0F7B0F] hover:bg-[#0a6a0a] disabled:opacity-50 text-white font-semibold rounded-xl transition shrink-0"
            :disabled="saving"
            @click="handleSave"
          >
            {{ saving ? 'Saving...' : 'Update Media' }}
          </button>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>
