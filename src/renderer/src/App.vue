<script setup>
import { ref, computed, watchEffect, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from './stores/auth.js'
import { useSettingsStore } from './stores/settings.js'
import { stopSyncOrchestrator, startSyncOrchestrator } from './services/syncOrchestrator.js'
import Toast from './components/Toast.vue'

const router = useRouter()
const auth = useAuthStore()
const settings = useSettingsStore()
const appReady = ref(false)

onMounted(async () => {
  await auth.init()
  await settings.load()
  appReady.value = true

  // Start the sync orchestrator to enable background sync
  startSyncOrchestrator()

  if (auth.isAuthenticated) {
    router.replace({ name: 'SyncScreen' })
  } else {
    router.replace({ name: 'Settings' })
  }
})

onUnmounted(() => {
  stopSyncOrchestrator()
})

// Sync dark mode class on <html> immediately whenever the setting changes
watchEffect(() => {
  document.documentElement.classList.toggle('dark', settings.darkMode)
})

// Reactive background for the fixed full-screen layer behind all pages
// globalBgColor overrides everything; backgroundColor is welcome-page accent
const bgStyle = computed(() => {
  if (settings.globalBgColor) return { backgroundColor: settings.globalBgColor }
  return settings.darkMode ? { backgroundColor: '#0f0f13' } : { backgroundColor: '#FFFFFF' }
})

// Inject dynamic theme CSS — overrides exact Tailwind class names used in the app
watchEffect(() => {
  let el = document.getElementById('app-theme-override')
  if (!el) {
    el = document.createElement('style')
    el.id = 'app-theme-override'
    document.head.appendChild(el)
  }

  const primary = settings.buttonColor      // replaces #0B3D91 everywhere
  const btnText = settings.buttonTextColor  // text color on primary-colored elements
  const text    = settings.textColor        // replaces #111111 and label colors
  const bg      = settings.globalBgColor    // app background
  const sidebar = settings.sidebarColor     // replaces bg-[#F8F9FF] on sidebar/panels
  const card    = settings.cardColor        // replaces bg-white on cards/panels

  const rules = []

  if (bg) {
    rules.push(`body { background-color: ${bg} !important; }`)
  }

  if (sidebar) {
    rules.push(`.bg-\\[\\#F8F9FF\\] { background-color: ${sidebar} !important; }`)
    rules.push(`.bg-\\[\\#F0F4FF\\] { background-color: ${sidebar} !important; }`)
  }

  if (card) {
    rules.push(`.bg-white { background-color: ${card} !important; }`)
  }

  if (text) {
    rules.push(`.text-\\[\\#111111\\] { color: ${text} !important; }`)
    rules.push(`.hover\\:text-\\[\\#111111\\]:hover { color: ${text} !important; }`)
    // Also override label/heading colors
    rules.push(`.text-\\[\\#1a3a6e\\] { color: ${text} !important; }`)
    rules.push(`.text-gray-400 { color: ${text}99 !important; }`)
    rules.push(`.text-gray-500 { color: ${text}bb !important; }`)
  }

  if (primary) {
    rules.push(`.bg-\\[\\#0B3D91\\] { background-color: ${primary} !important; }`)
    rules.push(`.bg-\\[\\#0B3D91\\]\\/80 { background-color: ${primary}cc !important; }`)
    rules.push(`.text-\\[\\#0B3D91\\] { color: ${primary} !important; }`)
    rules.push(`.border-\\[\\#0B3D91\\] { border-color: ${primary} !important; }`)
    rules.push(`.hover\\:bg-\\[\\#0B3D91\\]:hover { background-color: ${primary} !important; }`)
    rules.push(`.hover\\:bg-\\[\\#0a3580\\]:hover { background-color: ${primary} !important; }`)
    rules.push(`.hover\\:text-\\[\\#0B3D91\\]:hover { color: ${primary} !important; }`)
    rules.push(`.focus\\:border-\\[\\#0B3D91\\]:focus { border-color: ${primary} !important; }`)
    rules.push(`.accent-\\[\\#0B3D91\\] { accent-color: ${primary} !important; }`)
    rules.push(`.group:hover .group-hover\\:border-\\[\\#0B3D91\\]\\/50 { border-color: ${primary} !important; }`)
    rules.push(`.group:hover .group-hover\\:text-\\[\\#0B3D91\\] { color: ${primary} !important; }`)
  }

  if (primary && btnText) {
    rules.push(`.bg-\\[\\#0B3D91\\] { color: ${btnText} !important; }`)
  }

  el.textContent = rules.join('\n')
})
</script>

<template>
  <!-- Full-screen background layer — sits behind all pages -->
  <div class="fixed inset-0 -z-10 transition-colors duration-500" :style="bgStyle" />

  <template v-if="appReady">
    <router-view />
    <Toast />
  </template>
  <div v-else class="fixed inset-0 flex items-center justify-center">
    <svg class="w-8 h-8 animate-spin text-indigo-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
      <path d="M4 12a8 8 0 018-8" />
    </svg>
  </div>
</template>
