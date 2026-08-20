<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useFavoritesStore } from '../stores/favorites.js'
import { useWatchHistoryStore } from '../stores/watchHistory.js'
import { useMediaPath } from '../composables/useMediaPath.js'

const emit = defineEmits(['openVideo', 'seeAllFavorites', 'seeAllLastWatched'])
const router = useRouter()
const favoritesStore = useFavoritesStore()
const watchHistoryStore = useWatchHistoryStore()
const { resolveImagePath } = useMediaPath()

const collapsed = ref(false)
const osThumbnails = reactive({})
const brokenCovers = reactive(new Set())

async function loadOsThumbnail(video) {
  const key = video.id ?? video.video_id
  if (osThumbnails[key] !== undefined) return
  if (!video.local_video_path || video.video_type === 'picture') return
  osThumbnails[key] = null
  try { osThumbnails[key] = await window.api.getVideoThumbnail(video.local_video_path) } catch {}
}

onMounted(async () => {
  await Promise.all([
    favoritesStore.loadFavoriteVideos(),
    watchHistoryStore.loadAll('all')
  ])
})

function formatRating(val) {
  return Math.round(val || 0)
}

const lastWatched = computed(() =>
  (watchHistoryStore.items || [])
    .filter((h) => h.watch_time_seconds > 0)
    .slice(0, 5)
)
</script>

<template>
  <div class="relative flex shrink-0 transition-all duration-300 h-full" :class="collapsed ? 'w-8' : 'w-80'">

    <!-- Toggle button on the left edge -->
    <button
      class="absolute -left-3 top-1/2 -translate-y-1/2 z-10 w-6 h-10 bg-white border border-gray-200 rounded-full flex items-center justify-center shadow-sm hover:bg-gray-50 transition"
      @click="collapsed = !collapsed"
      :title="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
    >
      <svg class="w-3 h-3 text-gray-500 transition-transform duration-300" :class="collapsed ? 'rotate-180' : ''" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
        <path d="M9 18l6-6-6-6" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    <!-- Collapsed: show rotated labels -->
    <div v-if="collapsed" class="w-8 h-full bg-white rounded-2xl border border-gray-200 flex flex-col items-center justify-center gap-6 py-6 overflow-hidden">
      <span class="text-xs font-semibold text-gray-400 tracking-widest" style="writing-mode: vertical-rl; transform: rotate(180deg)">Favorites</span>
      <div class="w-4 border-t border-gray-200" />
      <span class="text-xs font-semibold text-gray-400 tracking-widest" style="writing-mode: vertical-rl; transform: rotate(180deg)">Last Watched</span>
    </div>

    <!-- Expanded: full sidebar -->
    <aside v-else class="w-80 h-full bg-white rounded-2xl border border-gray-200 flex flex-col text-[#111111] overflow-hidden">

      <!-- ── Favorites ── -->
      <div class="flex-1 flex flex-col min-h-0 px-6 pt-6 pb-3">
        <!-- Header (sticky) -->
        <div class="flex items-center justify-between mb-5 shrink-0">
          <h2 class="text-2xl font-bold font-serif">Favorites</h2>
          <button class="text-sm text-gray-400 hover:text-[#0B3D91] transition" @click="emit('seeAllFavorites')">See All</button>
        </div>

        <!-- Empty state -->
        <div v-if="favoritesStore.favoriteVideos.length === 0" class="flex items-center justify-center py-6">
          <p class="text-sm text-gray-400 text-center">No favorites yet.<br/>Heart a video to save it here.</p>
        </div>

        <!-- Scrollable list -->
        <div v-else class="flex-1 overflow-y-auto min-h-0 flex flex-col gap-5 pr-1">
          <div
            v-for="video in favoritesStore.favoriteVideos"
            :key="video.id"
            class="cursor-pointer group shrink-0"
            @click="emit('openVideo', video)"
          >
            <div class="aspect-video bg-gray-100 rounded-xl overflow-hidden mb-2 group-hover:opacity-80 transition" @vue:mounted="loadOsThumbnail(video)">
              <img v-if="osThumbnails[video.id]" :src="osThumbnails[video.id]" :alt="video.title" class="w-full h-full object-cover" />
              <img v-else-if="(video.local_thumbnail_path || video.thumbnail_path) && !brokenCovers.has(video.id)" :src="resolveImagePath(video.thumbnail_path, video.local_thumbnail_path)" :alt="video.title" class="w-full h-full object-cover" @error="brokenCovers.add(video.id)" />
              <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center">
                <svg class="w-8 h-8 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
              </div>
            </div>
            <p class="font-semibold text-sm truncate">{{ video.title }}</p>
            <div class="flex items-center justify-between mt-0.5">
              <p class="text-xs text-gray-500 truncate">{{ video.studio_name || '—' }}</p>
              <div class="flex gap-0.5 shrink-0 ml-2">
                <svg v-for="star in 5" :key="star" class="w-3 h-3" :class="star <= formatRating(video.average_rating) ? 'text-amber-400' : 'text-gray-300'" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                </svg>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Divider -->
      <div class="border-t border-gray-200 mx-4 shrink-0" />

      <!-- ── Last Watched ── -->
      <div class="flex-1 flex flex-col min-h-0 px-6 pt-5 pb-6">
        <!-- Header (sticky) -->
        <div class="flex items-center justify-between mb-4 shrink-0">
          <h2 class="text-xl font-bold font-serif">Last Watched</h2>
          <button class="text-sm text-gray-400 hover:text-[#0B3D91] transition" @click="emit('seeAllLastWatched')">See All</button>
        </div>

        <!-- Empty state -->
        <div v-if="lastWatched.length === 0" class="flex items-center justify-center py-6">
          <p class="text-sm text-gray-400 text-center">Nothing watched yet.</p>
        </div>

        <!-- Scrollable list -->
        <div v-else class="flex-1 overflow-y-auto min-h-0 flex flex-col gap-3 pr-1">
          <div
            v-for="entry in lastWatched"
            :key="entry.video_id"
            class="flex items-center gap-3 cursor-pointer group shrink-0"
            @click="emit('openVideo', { ...entry, id: entry.video_id })"
          >
            <div class="w-16 h-10 rounded-lg overflow-hidden bg-gray-100 shrink-0 relative" @vue:mounted="loadOsThumbnail(entry)">
              <img v-if="osThumbnails[entry.video_id]" :src="osThumbnails[entry.video_id]" class="w-full h-full object-cover group-hover:opacity-80 transition" />
              <img v-else-if="(entry.local_thumbnail_path || entry.thumbnail_path) && !brokenCovers.has(entry.video_id)" :src="resolveImagePath(entry.thumbnail_path, entry.local_thumbnail_path)" class="w-full h-full object-cover group-hover:opacity-80 transition" @error="brokenCovers.add(entry.video_id)" />
              <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center">
                <svg class="w-4 h-4 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
              </div>
              <div class="absolute bottom-0 left-0 right-0 h-0.5 bg-black/20">
                <div class="h-full bg-[#0B3D91] transition-all" :style="{ width: (entry.progress || 0) + '%' }" />
              </div>
            </div>
            <div class="flex-1 min-w-0">
              <p class="text-sm font-medium truncate group-hover:text-[#0B3D91] transition">{{ entry.title || 'Video #' + entry.video_id }}</p>
              <p class="text-xs text-gray-500 mt-0.5">{{ entry.completed ? 'Completed' : (entry.progress || 0) + '% watched' }}</p>
            </div>
          </div>
        </div>
      </div>

    </aside>
  </div>
</template>
