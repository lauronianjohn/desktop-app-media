<script setup>
import { ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { usePerformerStore } from '../stores/performer.js'
import { useFavoritesStore } from '../stores/favorites.js'
import { useToastStore } from '../stores/toast.js'
import { useMediaPath } from '../composables/useMediaPath.js'
import VideoModal from './VideoModal.vue'
import VideoPlayerModal from './VideoPlayerModal.vue'

const props = defineProps({
  show: { type: Boolean, default: false },
  performerId: { type: Number, default: null }
})

const emit = defineEmits(['close', 'deleted'])

const router = useRouter()
const performerStore = usePerformerStore()
const favoritesStore = useFavoritesStore()
const toast = useToastStore()
const { resolveImagePath } = useMediaPath()

const performer = ref(null)
const loading = ref(false)
const profileImageError = ref(false)
const activeTab = ref('bio')
const mediaTab = ref('full')
const videos = ref([])
const videosLoading = ref(false)
const videosVisible = ref(20)
const videosSortBy = ref('title')
const videosSortDir = ref('asc')
const showDeleteConfirm = ref(false)
const deleting = ref(false)
const selectedVideo = ref(null)
const showVideoPlayer = ref(false)
const playingVideoId = ref(null)
const playingVideo = ref(null)

function setVideoSort(col) {
  if (videosSortBy.value === col) {
    videosSortDir.value = videosSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    videosSortBy.value = col
    videosSortDir.value = col === 'title' ? 'asc' : 'desc'
  }
  videosVisible.value = 20
}

const sortedVideos = computed(() => {
  const arr = [...videos.value].filter(v => v.video_type === mediaTab.value)
  const dir = videosSortDir.value === 'asc' ? 1 : -1
  return arr.sort((a, b) => {
    let va, vb
    if (videosSortBy.value === 'title') { va = (a.title || '').toLowerCase(); vb = (b.title || '').toLowerCase() }
    else if (videosSortBy.value === 'distributor') { va = (a.distributor || '').toLowerCase(); vb = (b.distributor || '').toLowerCase() }
    else if (videosSortBy.value === 'scene_number') { va = a.scene_number ?? -1; vb = b.scene_number ?? -1 }
    else if (videosSortBy.value === 'year') { va = a.year_of_production || (a.created_at ? new Date(a.created_at).getFullYear() : 0); vb = b.year_of_production || (b.created_at ? new Date(b.created_at).getFullYear() : 0) }
    else { va = a.created_at || ''; vb = b.created_at || '' }
    if (va < vb) return -dir
    if (va > vb) return dir
    return 0
  })
})

const visibleVideos = computed(() => sortedVideos.value.slice(0, videosVisible.value))
const hasMoreVideos = computed(() => videosVisible.value < sortedVideos.value.length)
const fullMoviesCount = computed(() => videos.value.filter(v => v.video_type === 'full').length)
const scenesCount = computed(() => videos.value.filter(v => v.video_type === 'scene').length)
const pictureSetsCount = computed(() => videos.value.filter(v => v.video_type === 'picture').length)

watch(mediaTab, () => { videosVisible.value = 20 })

watch(() => [props.show, props.performerId], async ([show, id]) => {
  if (!show || !id) return
  profileImageError.value = false
  activeTab.value = 'bio'
  mediaTab.value = 'full'
  videos.value = []
  videosVisible.value = 20
  loading.value = true
  performer.value = null
  try {
    performer.value = await performerStore.getById(id)
  } finally {
    loading.value = false
  }
  videosLoading.value = true
  try {
    videos.value = await window.db.videos.getByPerformerId(id)
  } finally {
    videosLoading.value = false
  }
}, { immediate: true })

function close() {
  showDeleteConfirm.value = false
  selectedVideo.value = null
  emit('close')
}

function editPerformer() {
  close()
  router.push({ name: 'EditActress', params: { id: props.performerId } })
}

async function doDelete() {
  const id = props.performerId
  if (!id) return
  deleting.value = true
  try {
    await performerStore.remove(id)
    toast.add('Performer deleted.', 'success')
    showDeleteConfirm.value = false
    emit('deleted', id)
    close()
  } catch {
    toast.add('Delete failed.', 'error')
  } finally {
    deleting.value = false
  }
}

function openVideo(video) { selectedVideo.value = video }

function onPlayVideo(id, video) {
  playingVideoId.value = id
  playingVideo.value = video
  showVideoPlayer.value = true
}

function onPlayerClose() {
  showVideoPlayer.value = false
  if (playingVideo.value) selectedVideo.value = playingVideo.value
}

function isFavorited(videoId) {
  return favoritesStore.favoriteVideos.some(v => v.video_id === videoId || v.id === videoId)
}

async function toggleFavoriteVideo(video) {
  await favoritesStore.toggleVideoFavorite(video.id || video.video_id)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show && (performer || loading)"
        class="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto py-10"
      >
        <div class="fixed inset-0 bg-black/70 backdrop-blur-sm" @click="close" />

        <!-- Loading -->
        <div v-if="loading" class="relative flex items-center justify-center w-full h-40">
          <svg class="w-8 h-8 animate-spin text-white" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8" /></svg>
        </div>

        <div v-else-if="performer" class="relative w-[96vw] max-w-[1400px] bg-white rounded-2xl shadow-2xl overflow-hidden">

          <!-- Portrait + Tab Content -->
          <div class="flex">
            <!-- Portrait -->
            <div class="relative w-[200px] shrink-0 bg-gray-100 flex items-center justify-center overflow-hidden" style="min-height:220px">
              <img
                v-if="performer.profile_image_path && !profileImageError"
                :src="resolveImagePath(performer.profile_image_path)"
                :alt="performer.name"
                class="w-full h-full object-cover absolute inset-0"
                @error="profileImageError = true"
              />
              <div v-if="!performer.profile_image_path || profileImageError" class="flex flex-col items-center justify-center gap-2 opacity-60">
                <svg class="w-28 h-28 text-gray-400" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                </svg>
                <span class="text-gray-400 text-xs font-medium">No Photo</span>
              </div>
            </div>

            <!-- Tab content panel -->
            <div class="flex-1 flex flex-col overflow-hidden">
              <!-- Tab nav + actions -->
              <div class="flex items-center border-b border-gray-200 px-6 shrink-0">
                <button
                  v-for="tab in [{ key: 'bio', label: 'Bio' }, { key: 'background', label: 'Background info' }, { key: 'awards', label: 'Awards' }]"
                  :key="tab.key"
                  class="px-5 py-3.5 text-sm font-semibold transition border-b-2 -mb-px"
                  :class="activeTab === tab.key ? 'text-[#0B3D91] border-[#0B3D91]' : 'text-gray-500 border-transparent hover:text-[#111111]'"
                  @click="activeTab = tab.key"
                >{{ tab.label }}</button>
                <div class="flex-1" />
                <button class="px-4 py-1.5 text-sm font-semibold bg-[#0B3D91]/80 hover:bg-[#0B3D91]/90 text-white rounded-lg transition mr-2" @click="editPerformer">Edit</button>
                <button class="px-4 py-1.5 text-sm font-semibold bg-red-500 hover:bg-red-600 text-white rounded-lg transition" @click="showDeleteConfirm = true">Delete</button>
                <button class="ml-3 p-2 rounded-full hover:bg-gray-100 text-gray-500 hover:text-[#111111] transition" @click="close">
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>

              <div class="flex-1 overflow-y-auto">
                <!-- Bio Tab -->
                <div v-if="activeTab === 'bio'" class="p-4 text-sm">
                  <div class="grid grid-cols-2 gap-x-8 gap-y-2">
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Name:</span><span class="text-[#111111] font-semibold">{{ performer.name }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Status:</span><span class="text-[#111111]">{{ performer.is_active ? 'Active' : 'Inactive' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Alias:</span><span class="text-[#111111]">{{ performer.alias || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Years active:</span><span class="text-[#111111]">{{ (performer.career_start || performer.career_end) ? ((performer.career_start || '?') + '–' + (performer.career_end || 'present')) : 'N/A' }}</span></div>
                    <div class="flex items-center">
                      <span class="text-gray-400 w-28 shrink-0">IAFD Link:</span>
                      <a v-if="performer.iafd_url" :href="performer.iafd_url" target="_blank" class="inline-flex items-center gap-1 text-[#0B3D91] hover:underline">
                        <svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" /></svg>
                        View profile
                      </a>
                      <span v-else class="text-[#111111]">N/A</span>
                    </div>
                    <div />
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Real name:</span><span class="text-[#111111]">{{ performer.real_name || 'N/A' }}</span></div>
                    <div />
                    <div class="col-span-2 border-t border-gray-100 my-1" />
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Gender:</span><span class="text-[#111111]">{{ performer.gender || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Height:</span><span class="text-[#111111]">{{ performer.height_cm ? performer.height_cm + ' cm' : 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Birthday:</span><span class="text-[#111111]">{{ performer.birthdate ? new Date(performer.birthdate).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Tattoo:</span><span class="text-[#111111]">{{ performer.tattoos_desc || (performer.tattoos ? 'Yes' : 'None') }}</span></div>
                    <div class="flex col-span-2"><span class="text-gray-400 w-28 shrink-0">Ethnicity:</span><span class="text-[#111111]">{{ performer.ethnicity || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Breast size:</span><span class="text-[#111111]">{{ performer.breast_size || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Piercing:</span><span class="text-[#111111]">{{ performer.piercings_desc || (performer.piercings ? 'Yes' : 'None') }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Hair color:</span><span class="text-[#111111]">{{ performer.hair_color || 'N/A' }}</span></div>
                    <div />
                  </div>
                </div>

                <!-- Background Info Tab -->
                <div v-else-if="activeTab === 'background'" class="p-6 text-sm text-[#111111]">
                  <div v-if="performer.bio">
                    <p class="leading-relaxed" v-html="performer.bio.replace(/\n/g, '<br>')"></p>
                  </div>
                  <p v-else class="text-gray-400">No biography available.</p>
                </div>

                <!-- Awards Tab -->
                <div v-else-if="activeTab === 'awards'" class="flex flex-col p-6 overflow-hidden" style="max-height: 340px;">
                  <h3 class="text-lg font-bold mb-4 shrink-0">Awards & Nominations</h3>
                  <div v-if="performer.awards && performer.awards.length" class="overflow-y-auto space-y-3 pr-1">
                    <div
                      v-for="award in [...performer.awards].sort((a, b) => (b.year || 0) - (a.year || 0))"
                      :key="award.id"
                      class="flex items-center gap-4 bg-white rounded-lg border border-gray-200 p-4"
                    >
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

          <!-- Videos -->
          <div class="border-t border-gray-200 px-6 pt-4 pb-2 flex flex-col" style="max-height:520px">
            <div class="flex items-center gap-3 mb-3 shrink-0 flex-wrap">
              <h3 class="text-base font-bold">Media</h3>
              <div class="flex gap-1">
                <button class="px-3 py-1 rounded-full text-xs font-semibold transition border" :class="mediaTab === 'full' ? 'bg-[#0B3D91] border-[#0B3D91] text-white' : 'border-gray-200 text-gray-500 hover:border-[#0B3D91] hover:text-[#0B3D91]'" @click="mediaTab = 'full'">Full Movies <span class="opacity-70">({{ fullMoviesCount }})</span></button>
                <button class="px-3 py-1 rounded-full text-xs font-semibold transition border" :class="mediaTab === 'scene' ? 'bg-violet-600 border-violet-600 text-white' : 'border-gray-200 text-gray-500 hover:border-violet-500 hover:text-violet-600'" @click="mediaTab = 'scene'">Scenes <span class="opacity-70">({{ scenesCount }})</span></button>
                <button class="px-3 py-1 rounded-full text-xs font-semibold transition border" :class="mediaTab === 'picture' ? 'bg-pink-600 border-pink-600 text-white' : 'border-gray-200 text-gray-500 hover:border-pink-500 hover:text-pink-600'" @click="mediaTab = 'picture'">Photo Sets <span class="opacity-70">({{ pictureSetsCount }})</span></button>
              </div>
            </div>
            <div v-if="videosLoading" class="flex items-center justify-center py-6 text-gray-500 text-sm shrink-0">Loading media...</div>
            <div v-else-if="sortedVideos.length === 0" class="flex items-center justify-center py-6 text-gray-500 text-sm shrink-0">No {{ mediaTab === 'full' ? 'full movies' : mediaTab === 'scene' ? 'scenes' : 'photo sets' }} found.</div>
            <div v-else class="flex-1 overflow-y-auto min-h-0">
              <table class="w-full text-sm">
                <thead class="sticky top-0 bg-white z-10">
                  <tr class="border-b border-gray-200 text-xs uppercase tracking-wide">
                    <th v-for="col in [{ key: 'title', label: 'Title' }, { key: 'distributor', label: 'Distributor' }, ...(mediaTab === 'scene' ? [{ key: 'scene_number', label: 'Scene #' }] : []), { key: 'year', label: 'Year' }, { key: 'created_at', label: 'Added' }]" :key="col.key"
                      class="text-left pb-3 pr-4 last:pr-0 font-semibold cursor-pointer select-none whitespace-nowrap transition"
                      :class="videosSortBy === col.key ? 'text-[#0B3D91]' : 'text-gray-400 hover:text-gray-600'"
                      @click="setVideoSort(col.key)"
                    >
                      <span class="inline-flex items-center gap-1">{{ col.label }}<span v-if="videosSortBy === col.key" class="text-[10px]">{{ videosSortDir === 'asc' ? '▲' : '▼' }}</span><span v-else class="text-[10px] opacity-30">▲</span></span>
                    </th>
                    <th class="pb-3 w-6"></th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
                  <tr v-for="video in visibleVideos" :key="video.id" class="hover:bg-blue-50 transition cursor-pointer" @click="openVideo(video)">
                    <td class="py-2 pr-4 text-[#111111] font-medium max-w-[260px] truncate">{{ video.title }}</td>
                    <td class="py-2 pr-4 text-gray-500">{{ video.distributor || '—' }}</td>
                    <td v-if="mediaTab === 'scene'" class="py-2 pr-4 text-gray-500">{{ video.scene_number || '—' }}</td>
                    <td class="py-2 pr-4 text-gray-400 text-xs">{{ video.year_of_production || (video.created_at ? new Date(video.created_at).getFullYear() : '—') }}</td>
                    <td class="py-2 pr-4 text-gray-400 text-xs">{{ video.created_at ? video.created_at.slice(0, 10) : '—' }}</td>
                    <td class="py-2 w-6" @click.stop>
                      <button @click="toggleFavoriteVideo(video)" class="transition">
                        <svg class="w-4 h-4" :class="isFavorited(video.id) ? 'text-red-500 fill-red-500' : 'text-gray-300 fill-none'" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-if="hasMoreVideos" class="py-3 flex items-center justify-center border-t border-gray-100 mt-1">
                <button class="px-5 py-1.5 text-xs font-semibold text-[#0B3D91] border border-[#0B3D91]/30 rounded-full hover:bg-[#0B3D91]/5 transition" @click="videosVisible += 20">
                  Load more ({{ sortedVideos.length - videosVisible }} remaining)
                </button>
              </div>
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
          <h3 class="text-lg font-bold text-[#111111] mb-2">Delete Performer</h3>
          <p class="text-sm text-gray-500 mb-5">Are you sure you want to delete <span class="font-semibold text-[#111111]">{{ performer?.name }}</span>? This cannot be undone.</p>
          <div class="flex gap-3 justify-end">
            <button class="px-4 py-2 text-sm font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition" @click="showDeleteConfirm = false">Cancel</button>
            <button class="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition disabled:opacity-50" :disabled="deleting" @click="doDelete">{{ deleting ? 'Deleting…' : 'Delete' }}</button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <VideoModal :show="!!selectedVideo" :video="selectedVideo" @close="selectedVideo = null" @play="onPlayVideo" />
  <VideoPlayerModal :videoId="playingVideoId" :show="showVideoPlayer" @close="onPlayerClose" />
</template>

<style scoped>
.modal-enter-active, .modal-leave-active { transition: opacity 0.3s ease; }
.modal-enter-from, .modal-leave-to { opacity: 0; }
</style>
