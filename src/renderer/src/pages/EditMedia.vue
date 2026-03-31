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
  _studio_id: null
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
    { name: 'Videos', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'm4v'] }
  ])
  if (!filePath) return
  try {
    form.local_video_path = await window.api.copyFileToDir(filePath, settings.videoDirectory + '\\Video Media')
  } catch {
    form.local_video_path = filePath
  }
  const secs = await window.api.getVideoDuration(form.local_video_path)
  if (secs) form.duration = Math.round(secs)
}

async function pickThumbnail() {
  const baseDir = settings.coverDirectory || settings.imageDirectory
  if (!baseDir) {
    toast.add('Please set a Cover or Image Directory in Settings first.', 'error')
    return
  }
  const filePath = await window.api.selectFile([
    { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }
  ])
  if (!filePath) return
  try {
    form.local_thumbnail_path = await window.api.copyFileToDir(filePath, baseDir + '\\Cover Photo')
  } catch {
    form.local_thumbnail_path = filePath
  }
}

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
    const created = await window.db.performers.create(performerData)
    addActress(created)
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

    // Load performers linked to this video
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
      video_path: form.video_path || null,
      local_video_path: isPicture
        ? (pictureFolder.value ? JSON.stringify([pictureFolder.value]) : null)
        : (form.local_video_path || null),
      duration: form.duration || null,
      thumbnail_path: form.thumbnail_path || null,
      local_thumbnail_path: form.local_thumbnail_path || null,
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

    // 3. Save performers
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
                    :class="form.video_type === 'scene'
                      ? 'bg-violet-600 border-violet-500 text-white'
                      : 'bg-transparent border-gray-200 text-gray-500 hover:border-violet-500'"
                    @click="form.video_type = 'scene'"
                  >Scene</button>
                  <button
                    class="px-5 py-1.5 rounded-full text-sm font-semibold transition border"
                    :class="form.video_type === 'picture'
                      ? 'bg-pink-600 border-pink-500 text-white'
                      : 'bg-transparent border-gray-200 text-gray-500 hover:border-pink-500'"
                    @click="form.video_type = 'picture'; form.parent_video_id = null; form.scene_number = ''; selectedParentVideo = null"
                  >Picture Set</button>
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
                <div class="flex-1"><AutocompleteInput v-model="form.year_of_production" :options="YEAR_OPTIONS" placeholder="e.g. 2024" /></div>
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
                <div class="flex-1"><AutocompleteInput v-model="form.distributor" :options="autocompleteOptions.distributor"/></div>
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

              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Local Cover Path</label>
                <div class="flex-1 flex gap-2">
                  <input :value="form.local_thumbnail_path || ''" readonly placeholder="Select local cover image..."
                    class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none truncate" />
                  <button
                    v-if="form.local_thumbnail_path"
                    class="px-3 py-2 bg-red-500 hover:bg-red-600 text-white text-sm font-semibold rounded-lg transition shrink-0"
                    title="Remove cover path"
                    @click="form.local_thumbnail_path = null"
                  >
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                  <button
                    class="px-4 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition shrink-0"
                    @click="pickThumbnail"
                  >
                    Select File...
                  </button>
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
                <div class="flex-1"><AutocompleteInput v-model="form.location" :options="autocompleteOptions.location"/></div>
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

        <!-- Right Column - Select Performers -->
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

          <!-- Selected performers -->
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

          <!-- Update Button -->
          <button
            class="w-full mt-6 py-3 bg-[#0F7B0F] hover:bg-[#0a6a0a] disabled:opacity-50 text-white font-semibold rounded-xl transition"
            :disabled="saving"
            @click="handleSave"
          >
            {{ saving ? 'Saving...' : 'Update Media' }}
          </button>
        </aside>
      </div>
    </div>
  </div>
</template>
