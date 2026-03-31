<script setup>
import { ref, watch, toRaw } from 'vue'
import { useSettingsStore } from '../stores/settings.js'
import { useLensSearch } from '../composables/useLensSearch.js'
import Sidebar from '../components/Sidebar.vue'
import TopBar from '../components/TopBar.vue'

const settings = useSettingsStore()
const { results, loading, error, selectedFile, pickAndSearch, reset } = useLensSearch()

// Reactive map of proxied thumbnail data URLs keyed by original URL
const proxiedThumbs = ref({})

watch(() => results.value, async (newResults) => {
  proxiedThumbs.value = {}
  for (const r of newResults) {
    const url = toRaw(r).thumbnail
    if (!url || typeof url !== 'string') continue
    const dataUrl = await window.api.proxyImage(url)
    if (dataUrl) proxiedThumbs.value = { ...proxiedThumbs.value, [url]: dataUrl }
  }
})

function run() {
  proxiedThumbs.value = {}
  pickAndSearch(settings.serpApiKey, settings.imgbbApiKey)
}
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar />

    <div class="flex-1 flex flex-col overflow-hidden">
      <TopBar title="Media Identifier" />

      <div class="flex-1 overflow-y-auto bg-[#F8F9FF] p-8">
    <h1 class="text-2xl font-bold text-[#111111] mb-6">Media Identifier</h1>

    <!-- Upload area -->
    <div class="bg-white rounded-2xl border border-gray-200 p-6 mb-6">
      <p class="text-sm text-gray-500 mb-4">Upload a local image to reverse-search it using Google Lens via SerpAPI.</p>

      <div class="flex items-center gap-4">
        <button
          class="px-5 py-2.5 bg-[#0B3D91] hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center gap-2"
          :disabled="loading"
          @click="run"
        >
          <svg v-if="loading" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
          <svg v-else class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
          </svg>
          {{ loading ? 'Searching…' : 'Upload & Search' }}
        </button>

        <button
          v-if="results.length || error"
          class="px-4 py-2.5 text-sm text-gray-500 hover:text-red-500 transition"
          @click="reset"
        >
          Clear
        </button>
      </div>

      <!-- Selected file -->
      <p v-if="selectedFile" class="mt-3 text-xs text-gray-400 truncate">{{ selectedFile }}</p>

      <!-- No API key warning -->
      <p v-if="!settings.serpApiKey" class="mt-3 text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
        No SerpAPI key configured. Go to Settings → SerpAPI Key to add one.
      </p>
      <p v-if="!settings.imgbbApiKey" class="mt-2 text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
        No imgbb API key configured. Go to Settings → imgbb API Key to add one (free at api.imgbb.com).
      </p>

      <!-- Error -->
      <p v-if="error" class="mt-3 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{{ error }}</p>
    </div>

    <!-- Results -->
    <div v-if="results.length">
      <h2 class="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">{{ results.length }} Results Found</h2>
      <div class="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
        <a
          v-for="(r, i) in results"
          :key="i"
          :href="r.link"
          target="_blank"
          rel="noopener noreferrer"
          class="bg-white rounded-xl border border-gray-200 overflow-hidden hover:border-[#0B3D91]/50 hover:shadow-md transition group flex flex-col"
        >
          <div class="aspect-video bg-gray-100 overflow-hidden">
            <img
              v-if="proxiedThumbs[r.thumbnail]"
              :src="proxiedThumbs[r.thumbnail]"
              :alt="r.title"
              class="w-full h-full object-cover group-hover:opacity-90 transition"
            />
            <div v-else class="w-full h-full flex items-center justify-center">
              <svg class="w-8 h-8 text-gray-300" fill="currentColor" viewBox="0 0 24 24"><path d="M21 19V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2zM8.5 13.5l2.5 3 3.5-4.5 4.5 6H5l3.5-4.5z"/></svg>
            </div>
          </div>
          <div class="p-3 flex-1 flex flex-col gap-1">
            <p class="text-sm font-semibold text-[#111111] line-clamp-2 leading-snug">{{ r.title || '(No title)' }}</p>
            <p class="text-xs text-[#0B3D91] truncate mt-auto">{{ r.source || r.link }}</p>
          </div>
        </a>
      </div>
    </div>

    <!-- Empty state -->
    <div v-else-if="!loading && !error" class="text-center py-16 text-gray-400">
      <svg class="w-12 h-12 mx-auto mb-3 opacity-30" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607zM10.5 7.5v6m3-3h-6" />
      </svg>
      <p class="text-sm">Upload an image to identify it</p>
    </div>
      </div>
    </div>
  </div>
</template>
