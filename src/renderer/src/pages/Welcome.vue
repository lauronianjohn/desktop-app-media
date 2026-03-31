<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useSettingsStore } from '../stores/settings.js'

const router = useRouter()
const settings = useSettingsStore()
const bgDataUrl = ref('')

async function loadBg(path) {
  if (path) {
    bgDataUrl.value = await window.api.readFileAsDataUrl(path) || ''
  } else {
    bgDataUrl.value = ''
  }
}

onMounted(async () => {
  await settings.load()
  await loadBg(settings.backgroundImage)
  window.electron.ipcRenderer.invoke('set-title', settings.appTitle || 'Adult Entertainment Library')
})

watch(() => settings.backgroundImage, loadBg)

const bgStyle = computed(() => {
  if (bgDataUrl.value) {
    return {
      backgroundImage: `url('${bgDataUrl.value}')`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat'
    }
  }
  return {}
})
</script>

<template>
  <div class="min-h-screen w-full flex flex-col items-center justify-center" :style="bgStyle">
    <div
      class="text-center px-12 py-10 rounded-2xl"
      :class="bgDataUrl ? 'backdrop-blur-sm bg-white/40 border border-white/60 shadow-lg' : ''"
    >
      <p class="text-5xl italic font-serif tracking-wide text-[#111111]/70 mb-3" style="font-family: Georgia, 'Times New Roman', serif; letter-spacing: 0.04em;">
        {{ settings.appTitle || 'Adult Entertainment Library' }}
      </p>
      <h1 class="text-4xl font-semibold text-[#111111] mb-1">
        Welcome {{ settings.userName ? ' ' + settings.userName : '' }},
      </h1>
      <p class="text-base font-medium text-[#111111] mb-10">
        {{ settings.welcomeMessage || 'what do you want to watch today?' }}
      </p>
      <button
        class="px-12 py-3 bg-[#0B3D91] hover:bg-[#0a3580] text-white font-semibold rounded-lg text-lg transition"
        @click="router.push({ name: 'Home' })"
      >
        Enter
      </button>
    </div>
  </div>
</template>
