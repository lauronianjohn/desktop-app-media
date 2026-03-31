<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useSettingsStore } from '../stores/settings.js'

const router = useRouter()
const auth = useAuthStore()
const settings = useSettingsStore()

const username = ref('')
const password = ref('')
const errorMsg = ref('')
const loading = ref(false)
const online = ref(navigator.onLine)
const updateOnline = () => { online.value = navigator.onLine }
onMounted(async () => {
  window.addEventListener('online', updateOnline)
  window.addEventListener('offline', updateOnline)
  await settings.load()
})
onUnmounted(() => {
  window.removeEventListener('online', updateOnline)
  window.removeEventListener('offline', updateOnline)
})

const handleLogin = async () => {
  if (!username.value.trim()) return
  errorMsg.value = ''
  loading.value = true

  try {
    if (online.value) {
      // Online: login via API, save session to SQLite
      const result = await auth.login(username.value.trim(), password.value)
      if (result.success) {
        // Always sync on online login (push pending + pull fresh data)
        router.push({ name: 'SyncScreen' })
        return
      }
      errorMsg.value = result.message
      loading.value = false
      return
    }

    // Offline: restore previous session from SQLite
    const restored = await auth.loginOffline()
    if (restored) {
      router.push({ name: 'Home' })
      return
    }

    // No saved session — must go online first
    errorMsg.value = 'You need to login online first to use offline mode.'
  } catch {
    // Network error — try restoring saved session
    const restored = await auth.loginOffline()
    if (restored) {
      router.push({ name: 'Home' })
      return
    }
    errorMsg.value = 'Connection failed. Login online at least once to enable offline mode.'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="min-h-screen w-full flex flex-col items-center justify-center">
    <!-- Header -->
    <div class="text-center mb-16">
      <h1 class="text-white text-6xl font-bold italic font-serif tracking-wide">
        Adult Entertainment Library
      </h1>
      <p v-if="settings.userName" class="text-white text-2xl font-light mt-4 tracking-wide">
        Welcome back, <span class="font-semibold text-indigo-300">{{ settings.userName }}</span>
      </p>
      <p class="text-indigo-200 text-lg mt-2 tracking-wide">
        {{ settings.welcomeMessage || 'Save and watch gently' }}
      </p>
    </div>

    <!-- Login Card -->
    <div class="w-full max-w-md px-4">
      <h2 class="text-white text-xl mb-6">Login</h2>

      <form @submit.prevent="handleLogin" class="flex flex-col gap-5">
        <input
          v-model="username"
          type="text"
          placeholder="Username or Email"
          class="w-full px-6 py-4 rounded-full bg-white text-gray-700 text-base placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500 transition"
        />
        <input
          v-model="password"
          type="password"
          placeholder="Password"
          class="w-full px-6 py-4 rounded-full bg-white text-gray-700 text-base placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500 transition"
        />

        <p v-if="errorMsg" class="text-red-400 text-sm text-center">{{ errorMsg }}</p>

        <div class="flex items-center justify-center gap-2 text-xs text-indigo-300/60">
          <span
            class="w-2 h-2 rounded-full"
            :class="online ? 'bg-green-400' : 'bg-red-400'"
          />
          {{ online ? 'Online' : 'Offline' }}
        </div>

        <button
          type="submit"
          :disabled="loading"
          class="w-48 mx-auto py-3 bg-emerald-500 hover:bg-emerald-600 text-white text-xl font-semibold rounded-full transition mt-2 disabled:opacity-50"
        >
          {{ loading ? 'Signing in...' : 'Sign In' }}
        </button>
      </form>
    </div>
  </div>
</template>
