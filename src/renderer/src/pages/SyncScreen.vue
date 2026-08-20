<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { syncProgress, fullSync } from '../services/syncService.js'
import { startSyncOrchestrator } from '../services/syncOrchestrator.js'

const router = useRouter()
const showOfflineButton = ref(false)
const manualOffline = ref(false)
let offlineTimer = null

const stepLabels = {
  categories: 'Installing categories...',
  studios:    'Installing studios...',
  performers: 'Installing performers...',
  videos:     'Installing video library...',
  favorites:  'Syncing favorites...'
}

const stepIcons = {
  categories: '🗂',
  studios:    '🏢',
  performers: '⭐',
  videos:     '🎬',
  favorites:  '❤️'
}

onMounted(async () => {
  offlineTimer = setTimeout(() => {
    // Only show the offline button if no progress has been made — if percent > 0 the server is reachable
    if (syncProgress.percent === 0) showOfflineButton.value = true
  }, 5000)
  await fullSync()
  clearTimeout(offlineTimer)
  if (!manualOffline.value) {
    startSyncOrchestrator()
    router.replace({ name: 'Welcome' })
  }
})

onUnmounted(() => {
  clearTimeout(offlineTimer)
})

const goOffline = () => {
  manualOffline.value = true
  startSyncOrchestrator()
  router.replace({ name: 'Welcome' })
}

const retry = async () => {
  showOfflineButton.value = false
  manualOffline.value = false
  offlineTimer = setTimeout(() => { showOfflineButton.value = true }, 5000)
  await fullSync()
  clearTimeout(offlineTimer)
  if (!manualOffline.value) {
    startSyncOrchestrator()
    router.replace({ name: 'Welcome' })
  }
}
</script>

<template>
  <div class="min-h-screen w-full flex flex-col items-center justify-center relative overflow-hidden select-none">

    <div class="relative z-10 w-full max-w-xl px-8 flex flex-col items-center gap-10">

      <!-- Title -->
      <div class="text-center">
        <h1 class="text-[#111111] text-4xl font-bold italic font-serif tracking-widest mb-2">
          Media Library
        </h1>
        <p class="text-gray-400 text-sm tracking-widest uppercase">
          {{ syncProgress.error ? 'Installation Failed' : (syncProgress.percent === 100 ? 'Ready' : 'Installing Content') }}
        </p>
      </div>

      <!-- Progress block -->
      <div class="w-full space-y-5">

        <!-- Current step label -->
        <div class="flex items-center justify-between text-sm">
          <span class="text-[#111111] font-medium">
            <template v-if="syncProgress.percent === 100">
              Installation complete
            </template>
            <template v-else-if="syncProgress.error">
              Error — see details below
            </template>
            <template v-else-if="syncProgress.step">
              {{ stepIcons[syncProgress.step] || '📦' }}
              {{ stepLabels[syncProgress.step] || syncProgress.step }}
              <span v-if="syncProgress.totalItems > 0" class="text-gray-400 ml-2">
                {{ syncProgress.itemsSynced }} / {{ syncProgress.totalItems }}
              </span>
            </template>
            <template v-else>
              Connecting to server...
            </template>
          </span>
          <span class="text-[#0B3D91] font-mono font-bold">{{ syncProgress.percent }}%</span>
        </div>

        <!-- Progress bar -->
        <div class="w-full h-3 bg-gray-200 rounded-full overflow-hidden border border-gray-200">
          <div
            class="h-full rounded-full transition-all duration-500 ease-out relative overflow-hidden"
            :class="syncProgress.error ? 'bg-red-500' : 'bg-[#0B3D91]'"
            :style="{ width: syncProgress.percent + '%' }"
          >
            <!-- Shimmer effect -->
            <div v-if="!syncProgress.error && syncProgress.percent < 100"
              class="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer" />
          </div>
        </div>

        <!-- Step dots -->
        <div class="flex items-center justify-between px-1">
          <div
            v-for="(_, key, idx) in stepLabels"
            :key="key"
            class="flex flex-col items-center gap-1.5"
          >
            <div
              class="w-2.5 h-2.5 rounded-full transition-all duration-300"
              :class="{
                'bg-[#0B3D91] ring-2 ring-[#0B3D91]/40 scale-125': syncProgress.step === key && syncProgress.percent < 100,
                'bg-[#0F7B0F]': syncProgress.stepIndex > idx + 1 || syncProgress.percent === 100,
                'bg-gray-200 border border-gray-300': syncProgress.stepIndex <= idx && syncProgress.percent < 100 && syncProgress.step !== key
              }"
            />
            <span class="text-[10px] text-gray-400">{{ key }}</span>
          </div>
        </div>
      </div>


<!-- Error state -->
      <div v-if="syncProgress.error" class="w-full space-y-4">
        <div class="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-[#B00020]">
          {{ syncProgress.error }}
        </div>
        <button
          class="w-full py-3 bg-[#0B3D91] hover:bg-[#0a3580] text-white font-semibold rounded-lg transition"
          @click="retry"
        >
          Retry Installation
        </button>
      </div>

      <!-- Offline escape hatch — shown after 5 s if sync hasn't finished -->
      <div v-if="showOfflineButton && syncProgress.percent < 100" class="w-full flex flex-col items-center gap-2">
        <p class="text-xs text-gray-400">Server is not responding. You can continue offline.</p>
        <button
          class="w-full py-3 border border-gray-300 hover:border-gray-400 text-gray-600 hover:text-gray-800 font-semibold rounded-lg transition"
          @click="goOffline"
        >
          Continue in Offline Mode
        </button>
      </div>


    </div>
  </div>
</template>

<style scoped>
@keyframes shimmer {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(300%); }
}
.animate-shimmer {
  animation: shimmer 1.5s infinite;
}
</style>
