<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import AutocompleteInput from '../components/AutocompleteInput.vue'
import { useAuthStore } from '../stores/auth.js'
import { useToastStore } from '../stores/toast.js'
import { useSettingsStore } from '../stores/settings.js'
import { videoApi } from '../services/videoApi.js'
import { performerApi } from '../services/performerApi.js'
import { studioApi } from '../services/studioApi.js'
import { isOnline } from '../services/syncOrchestrator.js'
import { uploadLocalFile } from '../services/syncService.js'

const router = useRouter()
const auth = useAuthStore()
const toast = useToastStore()
const settings = useSettingsStore()

// Video details
const form = reactive({
  title: '',
  alternative_title: '',
  iafd_link: '',
  video_type: 'full',         // 'full' or 'scene'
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
  video_path: null,           // S3 URL — set after sync
  local_video_path: null,     // local file copy — set immediately when picked
  duration: null,
  thumbnail_path: null,       // S3 URL — set after sync
  local_thumbnail_path: null, // local file copy — set immediately when picked
  // Scene details
  ethnicity: '',
  clothing: '',
  cumshot_location: '',
  keywords: '',
  cast_scene: '',
  is_interracial: false,
  is_lesbian: false,
})

const CUMSHOT_OPTIONS = [
  'Face', 'Mouth', 'Breast', 'Chest', 'Belly',
  'Pussy', 'Ass/Butt', 'Back', 'Neck', 'Hand',
  'Feet', 'Body', 'Anal Creampie', 'Vaginal Creampie',
  'Glasses', 'Condom', 'None'
]


// Studio selector
const allStudios = ref([])
const selectedStudio = ref(null)
const studioNameModel = ref('')

const studioOptions = computed(() => allStudios.value.map(s => s.name))

watch(studioNameModel, (name) => {
  selectedStudio.value = allStudios.value.find(s => s.name === name) || null
})

// Actresses selection
const allPerformers = ref([])
const selectedActresses = ref([])
const actressSearch = ref('')

const filteredPerformers = computed(() =>
  allPerformers.value.filter((p) => !selectedActresses.value.find((s) => s.id === p.id))
)

let actressSearchTimer = null
watch(actressSearch, (q) => {
  clearTimeout(actressSearchTimer)
  if (!q.trim()) {
    allPerformers.value = []
    return
  }
  actressSearchTimer = setTimeout(async () => {
    allPerformers.value = await window.db.performers.getAll({ search: q.trim(), limit: 20 })
  }, 300)
})

// Parent full video picker (for scenes) — search on demand, no upfront bulk load
const parentVideoSearch = ref('')
const selectedParentVideo = ref(null)
const showParentDropdown = ref(false)
const filteredFullVideos = ref([])

let parentSearchTimer = null
watch(parentVideoSearch, (q) => {
  clearTimeout(parentSearchTimer)
  parentSearchTimer = setTimeout(async () => {
    const trimmed = q.trim()
    filteredFullVideos.value = await window.db.videos.getAll({
      video_type: 'full',
      search: trimmed || undefined,
      limit: 8
    })
  }, 200)
}, { immediate: true })

const autoLinked = ref(false)

const titleSuggestedVideos = ref([])

watch(titleSuggestedVideos, (matches) => {
  if (matches.length === 1 && !selectedParentVideo.value) {
    selectParentVideo(matches[0])
    autoLinked.value = true
  } else if (matches.length !== 1) {
    autoLinked.value = false
  }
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
  autoLinked.value = false
}

// Scene linking for full movies
const sceneSuggestions = ref([])
const linkedScenes = ref([])

let sceneSuggestTimer = null
let titleSuggestTimer = null
watch(() => [form.title, form.video_type], ([title, type]) => {
  // Scene suggestions (for full videos)
  clearTimeout(sceneSuggestTimer)
  sceneSuggestions.value = []
  if (type === 'full') {
    const q = title.trim()
    if (q.length >= 3) {
      sceneSuggestTimer = setTimeout(async () => {
        const results = await window.db.videos.getAll({ video_type: 'scene', search: q, limit: 20 })
        sceneSuggestions.value = results.filter(s => !linkedScenes.value.find(l => l.id === s.id))
      }, 300)
    }
  }
  // Parent video suggestions (for scenes)
  clearTimeout(titleSuggestTimer)
  titleSuggestedVideos.value = []
  if (type === 'scene') {
    const q = title.trim()
    if (q.length >= 3) {
      titleSuggestTimer = setTimeout(async () => {
        titleSuggestedVideos.value = await window.db.videos.getAll({
          video_type: 'full', search: q, limit: 5
        })
      }, 300)
    }
  }
})

function addLinkedScene(scene) {
  if (!linkedScenes.value.find(l => l.id === scene.id)) {
    linkedScenes.value.push(scene)
    // Remove from suggestions immediately
    sceneSuggestions.value = sceneSuggestions.value.filter(s => s.id !== scene.id)
  }
}

function removeLinkedScene(sceneId) {
  linkedScenes.value = linkedScenes.value.filter(s => s.id !== sceneId)
}

const currentYear = new Date().getFullYear()
const YEAR_OPTIONS = Array.from({ length: currentYear - 1979 }, (_, i) => String(currentYear - i))

const autocompleteOptions = reactive({
  location: [], distributor: [], topic: [], clothing: [], keywords: [], ethnicity: []
})

onMounted(async () => {
  try {
    const [locs, dists, topics, clothings, keywords, ethnicities, studios] = await Promise.all([
      window.db.videos.getDistinctValues('distributor'),
      window.db.videos.getDistinctValues('location'),
      window.db.videos.getDistinctValues('topic'),
      window.db.videos.getDistinctValues('clothing'),
      window.db.videos.getDistinctKeywords(),
      window.db.videos.getDistinctValues('ethnicity'),
      window.db.studios.getAll({ limit: 300 }),
    ])
    autocompleteOptions.location = locs
    autocompleteOptions.distributor = dists
    autocompleteOptions.topic = topics
    autocompleteOptions.clothing = clothings
    autocompleteOptions.keywords = keywords
    autocompleteOptions.ethnicity = ethnicities
    allStudios.value = studios
  } catch {}
})

onBeforeUnmount(async () => {
  for (const filePath of copiedFiles.value) {
    await window.api.deleteFile(filePath)
  }
})

function addActress(performer) {
  selectedActresses.value.push(performer)
  actressSearch.value = ''
  allPerformers.value = []
}

function removeActress(id) {
  selectedActresses.value = selectedActresses.value.filter((p) => p.id !== id)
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
    // 1. SQLite first
    const created = await window.db.performers.create(performerData)
    addActress(created)
    // 2. Sync to server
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

// Track files that were copied during this session so we can delete them on cancel
const copiedFiles = ref([])

// Picture Set folder path
const pictureFolder = ref('')

async function pickPictureFolder() {
  const path = await window.api.selectDirectory()
  if (path) pictureFolder.value = path
}

const loadingVideo = ref(false)
const addingCovers = ref(false)
const coverImages = ref([]) // [{ localPath: string }]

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
        copiedFiles.value.push(copied)
      } catch {
        coverImages.value.push({ localPath: filePath })
      }
    }
  } finally {
    addingCovers.value = false
  }
}

function removeCover(index) {
  const img = coverImages.value[index]
  if (img && copiedFiles.value.includes(img.localPath)) {
    copiedFiles.value = copiedFiles.value.filter(f => f !== img.localPath)
    window.api.deleteFile(img.localPath)
  }
  coverImages.value.splice(index, 1)
}

/**
 * Parse a video filename to extract metadata.
 * Expected pattern (any subset):
 *   "Performer1 & Performer2, Series Title #N, Scene X.ext"
 * Returns: { title, scene_number, performerNames }
 */

// File pickers — copy to configured directory (auto-created if needed).
async function pickVideoFile() {
  if (!settings.videoDirectory) {
    toast.add('Please set a Video Directory in Settings first.', 'error')
    return
  }
  const destDir = settings.videoDirectory + '\\Video Media'
  const filePath = await window.api.selectFile([
    { name: 'Videos', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'm4v', 'flv', 'mpg', 'mpeg'] }
  ])
  if (!filePath) return
  loadingVideo.value = true
  try {
    const copied = await window.api.copyFileToDir(filePath, destDir)
    // If user picked a different video, remove the old copied one from tracking
    if (form.local_video_path && copiedFiles.value.includes(form.local_video_path)) {
      copiedFiles.value = copiedFiles.value.filter(f => f !== form.local_video_path)
      await window.api.deleteFile(form.local_video_path)
    }
    form.local_video_path = copied
    copiedFiles.value.push(copied)
  } catch {
    form.local_video_path = filePath
  } finally {
    loadingVideo.value = false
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


const saving = ref(false)

// ── IAFD auto-fill ────────────────────────────────────────────────────────────
const scrapeMode = ref('url')          // 'url' | 'title'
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

    if (meta.studio) studioNameModel.value = meta.studio

    for (const name of names) {
      const results = await window.db.performers.getAll({ search: name, limit: 10 })
      const match = results.find(p => p.name.toLowerCase() === name.toLowerCase())
      if (match) {
        if (!selectedActresses.value.find(s => s.id === match.id)) {
          selectedActresses.value.push(match)
        }
      } else {
        const slug = name.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
        const created = await window.db.performers.create({ name: name.trim(), slug, is_active: true })
        if (created) {
          selectedActresses.value.push(created)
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

async function handleSaveAndGenerateScene() {
  await handleSave({ goToSceneCutter: true })
}

async function handleSave({ goToSceneCutter = false } = {}) {
  if (!form.title.trim()) {
    toast.add('Title is required.', 'error')
    return
  }
  if (form.title.trim().length > 255) {
    toast.add('Title must be 255 characters or less.', 'error')
    return
  }
  if (!['full', 'scene', 'picture'].includes(form.video_type)) {
    toast.add('Invalid video type.', 'error')
    return
  }
  if (form.year_of_production) {
    const y = parseInt(form.year_of_production)
    if (isNaN(y) || y < 1900 || y > 2099) {
      toast.add('Year must be between 1900 and 2099.', 'error')
      return
    }
  }
  saving.value = true
  try {
    const videoData = {
      title: form.title.trim(),
      alternative_title: form.alternative_title || null,
      iafd_link: form.iafd_link || null,
      slug: form.title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
      description: form.description || null,
      synopsis: form.synopsis || null,
      video_path: form.video_path || null,           // S3 URL (null until synced)
      local_video_path: form.video_type === 'picture'
        ? (pictureFolder.value ? JSON.stringify([pictureFolder.value]) : null)
        : (form.local_video_path || null),
      duration: form.duration || null,
      thumbnail_path: null,
      local_thumbnail_path: coverImages.value[0]?.localPath || null,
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
      studio_id: selectedStudio.value?.id || null,
      performer_ids: selectedActresses.value.map(p => p.id)
    }

    // 1. SQLite first
    const created = await window.db.videos.create(videoData)

    // 2. Save all cover images to video_images table
    if (created.id && coverImages.value.length) {
      try {
        await window.db.videoImages.setByVideoId(
          created.id,
          coverImages.value.map((img, i) => ({ path: img.localPath, is_primary: i === 0 ? 1 : 0 }))
        )
      } catch (e) {
        console.warn('Failed to save cover images:', e)
      }
    }

    // 3. Link selected scenes to this full video
    if (form.video_type === 'full' && linkedScenes.value.length && created.id) {
      for (const scene of linkedScenes.value) {
        await window.db.videos.update(scene.id, { parent_video_id: created.id })
      }
    }

    // 3. API if online — upload local files to S3 first, then send metadata
    if (isOnline.value) {
      try {
        // Ensure studio exists on server before submitting video
        if (videoData.studio_id) {
          try {
            await studioApi.getById(videoData.studio_id)
          } catch (e) {
            if (e?.response?.status === 404) {
              // Studio not on server yet — create it now
              const studioName = selectedStudio.value?.name
              if (studioName) {
                const res = await studioApi.create({ name: studioName })
                const serverId = res.data?.data?.id || res.data?.id
                if (serverId) {
                  if (serverId !== videoData.studio_id) {
                    await window.db.studios.update(videoData.studio_id, { id: serverId })
                    selectedStudio.value = { ...selectedStudio.value, id: serverId }
                  }
                  videoData.studio_id = serverId
                  await window.db.videos.update(created.id, { studio_id: serverId })
                }
              } else {
                videoData.studio_id = null
              }
            }
          }
        }

        // Upload local video file → S3
        if (videoData.local_video_path && !videoData.video_path) {
          try {
            const s3Url = await uploadLocalFile(videoData.local_video_path, auth.token)
            if (s3Url) {
              videoData.video_path = s3Url
              await window.db.videos.update(created.id, { video_path: s3Url })
            }
          } catch (e) {
            console.warn('Video upload failed:', e.message)
          }
        }
        // Upload local thumbnail → S3
        if (videoData.local_thumbnail_path && !videoData.thumbnail_path) {
          try {
            const s3Url = await uploadLocalFile(videoData.local_thumbnail_path, auth.token)
            if (s3Url) {
              videoData.thumbnail_path = s3Url
              await window.db.videos.update(created.id, { thumbnail_path: s3Url })
            }
          } catch (e) {
            console.warn('Thumbnail upload failed:', e.message)
          }
        }
        await videoApi.create(videoData)
      } catch {
        // API failed — queue for later sync
        await window.db.syncQueue.add('videos', null, 'create', videoData)
      }
    } else {
      // 4. Offline — queue for later sync
      await window.db.syncQueue.add('videos', null, 'create', videoData)
    }

    copiedFiles.value = [] // saved — don't delete on unmount
    toast.add('Media saved successfully!', 'success')
    if (goToSceneCutter && created?.id) {
      router.push({ name: 'SceneCutter', params: { id: created.id } })
    } else {
      router.push({ name: 'Media' })
    }
  } catch (e) {
    toast.add('Failed to save. Please try again.', 'error')
  } finally {
    saving.value = false
  }
}

async function handleCancel() {
  for (const filePath of copiedFiles.value) {
    await window.api.deleteFile(filePath)
  }
  copiedFiles.value = []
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
          <h1 class="text-3xl font-bold italic font-serif">Add Media</h1>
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

      <!-- Content -->
      <div class="flex flex-1 overflow-hidden px-4 pb-4 pt-4 gap-4">
        <!-- Left Column -->
        <div class="flex-1 flex flex-col gap-4 overflow-y-auto pr-2">

          <!-- IAFD Auto-fill -->
          <section class="bg-[#EEF2FF] rounded-2xl p-5 border border-[#C7D2FE]">
            <div class="flex items-center gap-2 mb-3">
              <svg class="w-4 h-4 text-[#0B3D91]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              <span class="text-sm font-bold text-[#0B3D91]">Auto-fill from IAFD</span>
              <!-- Mode toggle -->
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
              <!-- Results -->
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
                <div class="flex-1 flex flex-col gap-1">
                  <input v-model="form.title" type="text" placeholder="Video title"
                    class="w-full px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
                  <!-- Auto-linked banner -->
                  <div v-if="autoLinked && selectedParentVideo"
                    class="flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                    <svg class="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                      <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
                    </svg>
                    <span>Auto-linked to: <strong>{{ selectedParentVideo.title }}</strong></span>
                    <button @click="clearParentVideo()" class="ml-auto text-xs text-gray-400 hover:text-red-500 transition">Remove</button>
                  </div>
                  <!-- Suggestion list (multiple matches) -->
                  <div v-else-if="titleSuggestedVideos.length > 0 && !selectedParentVideo"
                    class="border border-gray-200 rounded-lg bg-white shadow-sm overflow-hidden">
                    <p class="px-3 pt-2 pb-1 text-xs text-gray-500">Matching full videos — click to link as parent:</p>
                    <button v-for="v in titleSuggestedVideos" :key="v.id"
                      class="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 border-t border-gray-100 transition"
                      @click="selectParentVideo(v); autoLinked = true">
                      {{ v.title }}
                    </button>
                  </div>
                </div>
              </div>

              <!-- Scene Linking — only for Full Video type -->
              <div v-if="form.video_type === 'full' && (linkedScenes.length > 0 || sceneSuggestions.length > 0)" class="flex gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-1">Link Scenes</label>
                <div class="flex-1 space-y-2">
                  <!-- Already linked scenes -->
                  <div v-if="linkedScenes.length > 0" class="border border-[#0B3D91]/20 rounded-lg overflow-hidden">
                    <p class="px-3 py-2 text-xs font-semibold text-[#0B3D91] bg-[#0B3D91]/5 border-b border-[#0B3D91]/10">
                      Linked Scenes ({{ linkedScenes.length }})
                    </p>
                    <div v-for="scene in linkedScenes" :key="scene.id"
                      class="flex items-center gap-3 px-3 py-2 border-b border-gray-100 last:border-0 bg-white">
                      <svg class="w-3.5 h-3.5 text-[#0B3D91] shrink-0" fill="currentColor" viewBox="0 0 20 20">
                        <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
                      </svg>
                      <span class="flex-1 text-sm text-[#111111] truncate">{{ scene.title }}</span>
                      <button class="text-xs text-red-400 hover:text-red-600 transition shrink-0"
                        @click="removeLinkedScene(scene.id)">Remove</button>
                    </div>
                  </div>
                  <!-- Suggested scenes to add -->
                  <div v-if="sceneSuggestions.length > 0" class="border border-gray-200 rounded-lg overflow-hidden">
                    <p class="px-3 py-2 text-xs text-gray-500 bg-gray-50 border-b border-gray-100">
                      Matching scenes found — click to link:
                    </p>
                    <div v-for="scene in sceneSuggestions" :key="scene.id"
                      class="flex items-center gap-3 px-3 py-2 border-b border-gray-100 last:border-0 hover:bg-gray-50 transition cursor-pointer"
                      @click="addLinkedScene(scene)">
                      <span class="flex-1 text-sm text-[#111111] truncate">{{ scene.title }}</span>
                      <span class="text-xs text-[#0B3D91] font-semibold shrink-0">+ Link</span>
                    </div>
                  </div>
                </div>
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
                    class="px-4 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition shrink-0 flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                    :disabled="loadingVideo"
                    @click="pickVideoFile"
                  >
                    <svg v-if="loadingVideo" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                    {{ loadingVideo ? 'Copying...' : 'Select File...' }}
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
                    class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none"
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
                    class="px-4 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                    :disabled="addingCovers"
                    @click="addCovers"
                  >
                    <svg v-if="addingCovers" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                    {{ addingCovers ? 'Copying...' : coverImages.length ? '+ Add More Covers' : 'Select Cover Images...' }}
                  </button>
                  <p v-if="coverImages.length > 1" class="text-xs text-gray-400 mt-1.5">First image is the primary cover shown in the library. Drag to reorder (coming soon).</p>
                </div>
              </div>
            </div>
          </section>
          <!-- Studio Information -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Studio Information</h2>
            <div class="space-y-4">
              <div class="flex items-start gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Production Studio</label>
                <div class="flex-1">
                  <AutocompleteInput v-model="studioNameModel" :options="studioOptions" placeholder="Search studio..." />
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

          
        </div>

        <!-- Right Column - Select Actresses -->
        <aside class="w-96 bg-white rounded-2xl p-6 border border-gray-200 overflow-y-auto shrink-0 flex flex-col">
          <h2 class="text-xl font-bold font-serif mb-4">Select Performers</h2>

          <!-- Search -->
          <input
            v-model="actressSearch"
            type="text"
            placeholder="Search performers..."
            class="w-full px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition mb-3"
          />

          <!-- Dropdown results -->
          <div v-if="actressSearch" class="bg-[#F0F4FF] border border-gray-200 rounded-lg mb-3 overflow-hidden">
            <!-- Matches -->
            <div class="max-h-40 overflow-y-auto">
              <button
                v-for="performer in filteredPerformers"
                :key="performer.id"
                class="w-full flex items-center gap-3 px-3 py-2 hover:bg-blue-50 transition text-left"
                @click="addActress(performer)"
              >
                <div class="w-8 h-8 rounded-full bg-[#0B3D91] flex items-center justify-center text-xs font-bold shrink-0 overflow-hidden">
                  <img v-if="performer.profile_image_path" :src="performer.profile_image_path" class="w-full h-full object-cover" />
                  <span v-else class="text-white">{{ performer.name?.charAt(0).toUpperCase() }}</span>
                </div>
                <span class="text-sm text-[#111111] truncate">{{ performer.name }}</span>
              </button>
            </div>
            <!-- Add new actress row — always shown while typing -->
            <button
              class="w-full flex items-center gap-3 px-3 py-2 border-t border-gray-100 hover:bg-emerald-900/30 transition text-left disabled:opacity-50"
              :disabled="addingQuickActress"
              @click="addQuickActress"
            >
              <div class="w-8 h-8 rounded-full bg-emerald-700/40 border border-emerald-500/40 flex items-center justify-center shrink-0">
                <svg class="w-4 h-4 text-emerald-400" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              </div>
              <span class="text-sm text-emerald-300 font-medium">
                {{ addingQuickActress ? 'Adding...' : `Add "${actressSearch}" as new performer` }}
              </span>
            </button>
          </div>

          <!-- Selected actresses -->
          <div class="flex-1">
            <p v-if="selectedActresses.length === 0" class="text-sm text-gray-400 text-center py-6">
              No performers selected.<br/>Search above to add.
            </p>
            <div class="flex flex-col gap-2">
              <div
                v-for="actress in selectedActresses"
                :key="actress.id"
                class="flex items-center gap-3 px-3 py-2 bg-[#F0F4FF] rounded-lg border border-gray-100"
              >
                <div class="w-8 h-8 rounded-full bg-[#0B3D91] flex items-center justify-center text-xs font-bold shrink-0 overflow-hidden">
                  <img v-if="actress.profile_image_path" :src="actress.profile_image_path" class="w-full h-full object-cover" />
                  <span v-else class="text-white">{{ actress.name?.charAt(0).toUpperCase() }}</span>
                </div>
                <span class="flex-1 text-sm text-[#111111] truncate">{{ actress.name }}</span>
                <button class="text-gray-400 hover:text-red-400 transition" @click="removeActress(actress.id)">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          <!-- Save Button -->
          <button
            class="w-full mt-6 py-3 bg-[#0F7B0F] hover:bg-[#0a6a0a] disabled:opacity-50 text-white font-semibold rounded-xl transition"
            :disabled="saving"
            @click="handleSave"
          >
            {{ saving ? 'Saving...' : 'Save Media' }}
          </button>
          <button
            v-if="form.video_type === 'full'"
            class="w-full mt-3 py-3 bg-violet-700 hover:bg-violet-600 disabled:opacity-50 text-white font-semibold rounded-xl transition flex items-center justify-center gap-2"
            :disabled="saving"
            @click="handleSaveAndGenerateScene"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 6l4.5 4.5M6 18l4.5-4.5m3-3l4.5-4.5M13.5 13.5L18 18" />
              <circle cx="5.5" cy="18.5" r="2" /><circle cx="18.5" cy="5.5" r="2" />
            </svg>
            {{ saving ? 'Saving...' : 'Save & Generate Scene' }}
          </button>
        </aside>
      </div>
    </div>
  </div>
</template>
