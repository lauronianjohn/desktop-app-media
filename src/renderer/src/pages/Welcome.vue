<script setup>
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useSettingsStore } from '../stores/settings.js'

const router = useRouter()
const settings = useSettingsStore()

onMounted(async () => {
  await settings.load()
  window.electron.ipcRenderer.invoke('set-title', settings.appTitle || 'Media Library')
})
</script>

<template>
  <div class="h-screen w-full relative">

    <!-- Welcome text — anchored near the top so it doesn't cluster with the button -->
    <div class="absolute inset-x-0 flex justify-center px-12" style="top: 16vh;">
      <div
        class="text-center px-14 py-10 rounded-2xl"
        :class="settings.backgroundImage ? 'backdrop-blur-sm bg-white/40 border border-white/60 shadow-lg' : ''"
      >
        <p class="text-5xl italic font-serif tracking-wide text-[#111111]/70 mb-4" style="font-family: Georgia, 'Times New Roman', serif; letter-spacing: 0.04em;">
          {{ settings.appTitle || 'Media Library' }}
        </p>
        <h1 class="text-4xl font-semibold text-[#111111] mb-2">
          Welcome{{ settings.userName ? ' ' + settings.userName : '' }},
        </h1>
        <p class="text-base font-medium text-[#111111]">
          {{ settings.welcomeMessage || 'what do you want to watch today?' }}
        </p>
      </div>
    </div>

    <!-- Enter button — anchored near the bottom, well separated from the welcome text -->
    <div class="absolute inset-x-0 flex justify-center px-12" style="bottom: 12vh;">
      <div
        class="px-14 py-8 rounded-2xl"
        :class="settings.backgroundImage ? 'backdrop-blur-sm bg-white/40 border border-white/60 shadow-lg' : ''"
      >
        <button
          class="px-16 py-4 bg-[#0B3D91] hover:bg-[#0a3580] text-white font-semibold rounded-lg text-xl transition"
          @click="router.push({ name: 'Home' })"
        >
          Enter
        </button>
      </div>
    </div>

  </div>
</template>
