<script setup>
import { reactive, ref, computed, watch, onMounted } from 'vue'
import { mediaOptions } from '../constants/mediaOptions'
import { useMediaPath } from '../composables/useMediaPath.js'
import MultiSelectDropdown from './MultiSelectDropdown.vue'
import VideoModal from './VideoModal.vue'
import VideoPlayerModal from './VideoPlayerModal.vue'

const { resolveImagePath } = useMediaPath()
const emit = defineEmits(['close', 'apply', 'edit'])

const osThumbnails = reactive({})
async function loadOsThumbnail(video) {
  if (!video?.local_video_path || video.video_type === 'picture') return
  if (osThumbnails[video.id] !== undefined) return
  osThumbnails[video.id] = null
  try { osThumbnails[video.id] = await window.api.getVideoThumbnail(video.local_video_path) } catch {}
}

const filters = reactive({
  mediaType: '',
  years: [],
  studios: [],
  ethnicities: [],
  topics: [],
  distributors: [],
  clothings: [],
  locations: [],
  countries: [],
  interracial: false,
  lesbian: false,
  castScenes: [],
  cumshotLocations: [],
  keywords: [],
})


function reset() {
  Object.assign(filters, {
    mediaType: '',
    years: [],
    studios: [],
    ethnicities: [],
    topics: [],
    distributors: [],
    clothings: [],
    locations: [],
    countries: [],
    interracial: false,
    lesbian: false,
    castScenes: [],
    cumshotLocations: [],
    keywords: [],
  })
}

async function apply() {
  await loadPreview()
  emit('apply', {
    mediaType: filters.mediaType,
    years: [...filters.years],
    studios: [...filters.studios],
    ethnicities: [...filters.ethnicities],
    topics: [...filters.topics],
    distributors: [...filters.distributors],
    clothings: [...filters.clothings],
    locations: [...filters.locations],
    countries: [...filters.countries],
    interracial: filters.interracial,
    lesbian: filters.lesbian,
    castScenes: [...filters.castScenes],
    cumshotLocations: [...filters.cumshotLocations],
    keywords: [...filters.keywords],
  })
}

const previewVideos = ref([])
const previewLoading = ref(false)
const viewMode = ref('grid')
const previewPage = ref(1)
const previewTotal = ref(0)
const previewPerPage = 18
const previewTotalPages = computed(() => Math.max(1, Math.ceil(previewTotal.value / previewPerPage)))

function buildPreviewFilters() {
  return {
    media_type: filters.mediaType || undefined,
    year: filters.years.length ? filters.years.join(',') : undefined,
    studio: filters.studios.length ? filters.studios.join(',') : undefined,
    ethnicity: filters.ethnicities.length ? filters.ethnicities.join(',') : undefined,
    topic: filters.topics.length ? filters.topics.join(',') : undefined,
    distributor: filters.distributors.length ? filters.distributors.join(',') : undefined,
    clothing: filters.clothings.length ? filters.clothings.join(',') : undefined,
    location: filters.locations.length ? filters.locations.join(',') : undefined,
    country_of_origin: filters.countries.length ? filters.countries.join(',') : undefined,
    interracial: filters.interracial || undefined,
    lesbian: filters.lesbian || undefined,
    cast_scene: filters.castScenes.length ? filters.castScenes.join(',') : undefined,
    cumshot_location: filters.cumshotLocations.length ? filters.cumshotLocations.join(',') : undefined,
    keywords: filters.keywords.length ? filters.keywords.join(',') : undefined,
    limit: previewPerPage,
    offset: (previewPage.value - 1) * previewPerPage
  }
}

async function loadPreview() {
  previewLoading.value = true
  try {
    const [videos, total] = await Promise.all([
      window.db.videos.getAll(buildPreviewFilters()),
      window.db.videos.count(buildPreviewFilters())
    ])
    previewVideos.value = videos
    previewTotal.value = total
  } catch {
    previewVideos.value = []
    previewTotal.value = 0
  } finally {
    previewLoading.value = false
  }
}

const studioOptions = ref([])
const locationOptions = ref([])
const distributorOptions = ref([])
const topicOptions = ref([])
const clothingOptions = ref([])
const keywordOptions = ref([])
const countryOptions = ref([])

onMounted(async () => {
  try {
    const [studios, locs, dists, topics, clothings, keywords, countries] = await Promise.all([
      window.db.studios.getAll({ limit: 99999 }),
      window.db.videos.getDistinctValues('location'),
      window.db.videos.getDistinctValues('distributor'),
      window.db.videos.getDistinctValues('topic'),
      window.db.videos.getDistinctValues('clothing'),
      window.db.videos.getDistinctKeywords(),
      window.db.videos.getDistinctValues('country_of_origin'),
    ])
    studioOptions.value = studios.map(s => s.name).filter(Boolean).sort((a, b) => a.localeCompare(b))
    locationOptions.value = locs
    distributorOptions.value = dists
    topicOptions.value = topics
    clothingOptions.value = clothings
    keywordOptions.value = keywords
    countryOptions.value = countries
  } catch {}
})

const selectedVideo = ref(null)
const playingVideoId = ref(null)
const playingVideo = ref(null)
const showVideoPlayer = ref(false)

function onPlayVideo(id, video) {
  playingVideoId.value = id
  playingVideo.value = video
  showVideoPlayer.value = true
}

function onPlayerClose() {
  showVideoPlayer.value = false
  if (playingVideo.value) {
    selectedVideo.value = playingVideo.value
  }
}

function onEditVideo(id) {
  selectedVideo.value = null
  emit('edit', id)
}

const props = defineProps({
  show: { type: Boolean, default: false },
  initialFilters: { type: Object, default: null },
  initialVideoId: { type: Number, default: null },
})

watch(() => props.initialVideoId, async (id) => {
  if (id) {
    const video = await window.db.videos.getById(id)
    if (video) selectedVideo.value = video
  }
})
watch(() => props.show, (val) => {
  if (val) {
    if (props.initialFilters) {
      Object.assign(filters, {
        mediaType: props.initialFilters.mediaType || '',
        years: [...(props.initialFilters.years || [])],
        studios: [...(props.initialFilters.studios || [])],
        ethnicities: [...(props.initialFilters.ethnicities || [])],
        topics: [...(props.initialFilters.topics || [])],
        distributors: [...(props.initialFilters.distributors || [])],
        clothings: [...(props.initialFilters.clothings || [])],
        locations: [...(props.initialFilters.locations || [])],
        countries: [...(props.initialFilters.countries || [])],
        interracial: props.initialFilters.interracial || false,
        lesbian: props.initialFilters.lesbian || false,
        castScenes: [...(props.initialFilters.castScenes || [])],
        cumshotLocations: [...(props.initialFilters.cumshotLocations || [])],
        keywords: [...(props.initialFilters.keywords || [])],
      })
    }
    loadPreview()
  }
}, { immediate: true })

watch(filters, () => { previewPage.value = 1; loadPreview() }, { deep: true })
watch(previewPage, loadPreview)
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="show" class="fixed inset-0 z-[100] flex items-center justify-center">
        <div class="absolute inset-0 bg-black/60 backdrop-blur-sm" @click="emit('close')" />

        <div class="relative w-[95vw] max-w-[1600px] h-[92vh] bg-white rounded-2xl border border-gray-200 shadow-2xl flex flex-col overflow-hidden">

          <!-- Header -->
          <div class="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
            <h2 class="text-2xl font-bold italic font-serif text-[#111111]">Filter Media</h2>
            <button class="p-2 rounded-lg text-gray-500 hover:text-[#111111] hover:bg-gray-100 transition" @click="emit('close')">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>

          <!-- Body -->
          <div class="flex flex-1 overflow-hidden p-4 gap-4">

            <!-- Left: filter fields -->
            <div class="w-[440px] bg-[#F0F4FF] rounded-2xl border border-gray-200 overflow-y-auto shrink-0 p-6 space-y-4">

              <!-- Media Type -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Media Type</label>
                <select v-model="filters.mediaType" class="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm text-[#111111] outline-none focus:border-[#0B3D91] transition">
                  <option value="">All types</option>
                  <option value="full">Full Videos</option>
                  <option value="picture">Picture Sets</option>
                  <option value="scene">Scenes</option>
                </select>
              </div>

              <!-- Year of Production -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Year of Production</label>
                <MultiSelectDropdown v-model="filters.years" :options="mediaOptions.productionYear" placeholder="Search year..." />
              </div>

              <!-- Production Studio -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Production Studio</label>
                <MultiSelectDropdown v-model="filters.studios" :options="studioOptions" placeholder="Search studio..." />
              </div>

              <!-- Location -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Location</label>
                <MultiSelectDropdown v-model="filters.locations" :options="locationOptions" :allow-custom="true" placeholder="Search location..." />
              </div>

              <!-- Ethnicity -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Ethnicity</label>
                <MultiSelectDropdown v-model="filters.ethnicities" :options="mediaOptions.ethnicity" placeholder="Search ethnicity..." />
              </div>

              <!-- Topic -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Topic</label>
                <MultiSelectDropdown v-model="filters.topics" :options="topicOptions" :allow-custom="true" placeholder="Search topic..." />
              </div>

              <!-- Clothing -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Clothing</label>
                <MultiSelectDropdown v-model="filters.clothings" :options="clothingOptions" :allow-custom="true" placeholder="Search clothing..." />
              </div>

              <!-- Country of Origin -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Country of Origin</label>
                <MultiSelectDropdown v-model="filters.countries" :options="countryOptions" :allow-custom="true" placeholder="Search country..." />
              </div>

              <!-- Distributor -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Distributor</label>
                <MultiSelectDropdown v-model="filters.distributors" :options="distributorOptions" :allow-custom="true" placeholder="Search distributor..." />
              </div>

              <!-- Cast Scene -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Cast Scene</label>
                <MultiSelectDropdown v-model="filters.castScenes" :options="mediaOptions.castScene" placeholder="Search cast..." />
              </div>

              <!-- Cumshot Location -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Cumshot Location</label>
                <MultiSelectDropdown v-model="filters.cumshotLocations" :options="mediaOptions.cumShotLocation" placeholder="Search location..." />
              </div>

              <!-- Checkboxes -->
              <div class="flex items-center gap-6">
                <label class="flex items-center gap-2 cursor-pointer select-none">
                  <input v-model="filters.interracial" type="checkbox" class="w-4 h-4 accent-[#0B3D91] rounded" />
                  <span class="text-sm text-[#111111]">Interracial</span>
                </label>
                <label class="flex items-center gap-2 cursor-pointer select-none">
                  <input v-model="filters.lesbian" type="checkbox" class="w-4 h-4 accent-[#0B3D91] rounded" />
                  <span class="text-sm text-[#111111]">Lesbian</span>
                </label>
              </div>

              <!-- Keywords -->
              <div>
                <label class="block text-sm font-medium text-[#1a3a6e] mb-1">Keywords</label>
                <MultiSelectDropdown v-model="filters.keywords" :options="keywordOptions" :allow-custom="true" placeholder="Search keyword..." />
              </div>

              <!-- Year of Production -->
              <!-- Action buttons -->
              <div class="mt-2 pt-6 border-t border-gray-200 flex items-center gap-3">
                <button class="flex-1 py-2.5 rounded-full border border-gray-300 text-gray-500 hover:bg-gray-100 hover:text-[#111111] transition text-sm font-medium" @click="reset">Clear All</button>
                <button class="flex-1 py-2.5 rounded-full bg-[#0B3D91] hover:bg-[#0a3580] text-white transition text-sm font-bold" @click="apply">Apply Filters</button>
              </div>

            </div>

            <!-- Right: live video preview -->
            <div class="flex-1 bg-[#F0F4FF] rounded-2xl border border-gray-200 overflow-hidden flex flex-col">
              <div class="flex items-center justify-between px-5 py-3 border-b border-gray-200 shrink-0">
                <div class="flex items-center gap-3">
                  <span class="text-sm font-semibold text-[#1a3a6e]">Preview</span>
                  <span class="text-xs text-gray-400">{{ previewTotal }} result{{ previewTotal !== 1 ? 's' : '' }}</span>
                </div>
                <div class="flex items-center gap-2">
                  <button
                    class="p-1.5 rounded-lg transition"
                    :class="viewMode === 'grid' ? 'bg-[#0B3D91] text-white' : 'text-gray-400 hover:text-[#111111]'"
                    title="Grid view"
                    @click="viewMode = 'grid'"
                  >
                    <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>
                    </svg>
                  </button>
                  <button
                    class="p-1.5 rounded-lg transition"
                    :class="viewMode === 'list' ? 'bg-[#0B3D91] text-white' : 'text-gray-400 hover:text-[#111111]'"
                    title="List view"
                    @click="viewMode = 'list'"
                  >
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>
                    </svg>
                  </button>
                </div>
              </div>
              <div v-if="previewLoading" class="flex-1 flex items-center justify-center">
                <svg class="w-6 h-6 animate-spin text-[#0B3D91]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8" /></svg>
              </div>
              <div v-else-if="previewVideos.length === 0" class="flex-1 flex flex-col items-center justify-center gap-2 text-gray-400">
                <svg class="w-10 h-10" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3.375 19.5h17.25m-17.25 0a1.125 1.125 0 01-1.125-1.125M3.375 19.5h1.5C5.496 19.5 6 18.996 6 18.375m-3.75.125v-6.375A3.375 3.375 0 015.625 8.625h12.75A3.375 3.375 0 0121.75 12v6.375m-18.375 0h18.375" /></svg>
                <p class="text-sm">No videos match these filters</p>
              </div>
              <!-- Grid view -->
              <div v-else-if="viewMode === 'grid'" class="flex-1 overflow-y-auto p-4">
                <div class="grid grid-cols-3 gap-3">
                  <div v-for="v in previewVideos" :key="v.id" class="bg-white rounded-xl border border-gray-200 overflow-hidden cursor-pointer hover:shadow-md transition" @click="selectedVideo = v">
                    <div class="aspect-video bg-gray-100 overflow-hidden relative" @vue:mounted="loadOsThumbnail(v)">
                      <img v-if="osThumbnails[v.id]" :src="osThumbnails[v.id]" :alt="v.title" class="w-full h-full object-cover" />
                      <img v-else-if="v.local_thumbnail_path || v.thumbnail_path" :src="resolveImagePath(v.thumbnail_path, v.local_thumbnail_path)" :alt="v.title" class="w-full h-full object-cover" />
                      <div v-else class="w-full h-full flex items-center justify-center bg-gray-200">
                        <svg class="w-8 h-8 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                      </div>
                      <span class="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase text-white" :class="v.video_type === 'scene' ? 'bg-violet-600' : v.video_type === 'picture' ? 'bg-pink-600' : 'bg-[#0B3D91]'">{{ v.video_type === 'scene' ? 'Scene' : v.video_type === 'picture' ? 'Pic' : 'Full' }}</span>
                    </div>
                    <div class="px-2 py-1.5">
                      <p class="text-xs font-semibold truncate text-[#111111]">{{ v.title }}</p>
                    </div>
                  </div>
                </div>
              </div>

              <!-- List view -->
              <div v-else class="flex-1 overflow-y-auto">
                <div
                  v-for="v in previewVideos" :key="v.id"
                  class="flex items-center gap-3 px-4 py-2.5 border-b border-gray-100 hover:bg-white/60 transition cursor-pointer"
                  @click="selectedVideo = v"
                >
                  <div class="w-16 aspect-video rounded-lg overflow-hidden bg-gray-100 shrink-0 relative" @vue:mounted="loadOsThumbnail(v)">
                    <img v-if="osThumbnails[v.id]" :src="osThumbnails[v.id]" :alt="v.title" class="w-full h-full object-cover" />
                    <img v-else-if="v.local_thumbnail_path || v.thumbnail_path" :src="resolveImagePath(v.thumbnail_path, v.local_thumbnail_path)" :alt="v.title" class="w-full h-full object-cover" />
                    <div v-else class="w-full h-full flex items-center justify-center bg-gray-200">
                      <svg class="w-5 h-5 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                    </div>
                    <span class="absolute top-0.5 left-0.5 px-1 py-0.5 rounded text-[8px] font-bold uppercase text-white" :class="v.video_type === 'scene' ? 'bg-violet-600' : v.video_type === 'picture' ? 'bg-pink-600' : 'bg-[#0B3D91]'">{{ v.video_type === 'scene' ? 'Scene' : v.video_type === 'picture' ? 'Pic' : 'Full' }}</span>
                  </div>
                  <p class="text-sm font-semibold truncate text-[#111111]">{{ v.title }}</p>
                </div>
              </div>
              <!-- Pagination -->
              <div v-if="previewTotalPages > 1" class="shrink-0 flex items-center justify-center gap-1 px-4 py-2 border-t border-gray-200 bg-white">
                <button
                  class="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:text-[#0B3D91] hover:bg-blue-50 transition disabled:opacity-30"
                  :disabled="previewPage === 1"
                  @click="previewPage--"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>
                </button>
                <template v-for="p in previewTotalPages" :key="p">
                  <button
                    v-if="p === 1 || p === previewTotalPages || Math.abs(p - previewPage) <= 1"
                    class="w-7 h-7 rounded text-xs font-semibold transition"
                    :class="p === previewPage ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-[#0B3D91] hover:bg-blue-50'"
                    @click="previewPage = p"
                  >{{ p }}</button>
                  <span v-else-if="p === 2 && previewPage > 3" class="text-gray-400 text-xs px-1">…</span>
                  <span v-else-if="p === previewTotalPages - 1 && previewPage < previewTotalPages - 2" class="text-gray-400 text-xs px-1">…</span>
                </template>
                <button
                  class="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:text-[#0B3D91] hover:bg-blue-50 transition disabled:opacity-30"
                  :disabled="previewPage === previewTotalPages"
                  @click="previewPage++"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
                </button>
              </div>
            </div>

          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <VideoModal :show="!!selectedVideo" :video="selectedVideo" @close="selectedVideo = null" @play="onPlayVideo" @edit="onEditVideo" />
  <VideoPlayerModal :videoId="playingVideoId" :show="showVideoPlayer" @close="onPlayerClose" />
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.3s ease;
}
.modal-enter-active .relative,
.modal-leave-active .relative {
  transition: transform 0.3s ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-from .relative {
  transform: scale(0.95);
}
</style>
