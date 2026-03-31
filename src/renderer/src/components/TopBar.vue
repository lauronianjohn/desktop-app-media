<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'

const props = defineProps({
  title: { type: String, default: 'Home' },
  showAdd: { type: Boolean, default: false },
  addLabel: { type: String, default: 'Add Media' },
  searchRedirect: { type: Boolean, default: false },
  showBack: { type: Boolean, default: false }
})

const emit = defineEmits(['add', 'search'])

const router = useRouter()
const auth = useAuthStore()
const searchQuery = ref('')

function onSearchKeydown(e) {
  if (e.key === 'Enter' && searchQuery.value.trim()) {
    if (props.searchRedirect) {
      router.push({ name: 'Media', query: { q: searchQuery.value.trim() } })
    } else {
      emit('search', searchQuery.value.trim())
    }
  }
}

function onSearchInput() {
  if (!props.searchRedirect) {
    emit('search', searchQuery.value)
  }
}
</script>

<template>
  <header class="flex items-center justify-between px-8 py-5 shrink-0 border-b border-gray-200">
    <div class="flex items-center gap-3">
      <button
        v-if="showBack"
        class="flex items-center gap-1 text-gray-500 hover:text-[#0B3D91] transition text-sm font-medium"
        @click="router.back()"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
          <path d="M15 18l-6-6 6-6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        Back
      </button>
      <h1 class="text-3xl font-bold italic font-serif text-[#111111]">{{ title }}</h1>
      <button
        v-if="showAdd"
        class="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0B3D91] hover:bg-[#0a3580] text-white text-sm font-semibold transition"
        @click="$emit('add')"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
          <path d="M12 5v14M5 12h14" />
        </svg>
        {{ addLabel }}
      </button>
    </div>

    <div class="flex items-center gap-4">
      <!-- Search Bar -->
      <!-- <div class="relative">
        <svg class="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="8" />
          <path d="M21 21l-4.35-4.35" />
        </svg>
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Search Here"
          class="pl-10 pr-6 py-2.5 rounded-full bg-[#F0F4FF] border border-gray-200 text-base text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] w-64 transition"
          @keydown="onSearchKeydown"
          @input="onSearchInput"
        />
      </div> -->

    </div>

    <!-- User Profile -->
    <div class="flex items-center gap-3">
      <div class="text-right">
        <p class="text-base font-medium text-[#111111]">{{ auth.user?.firstname || auth.user?.name || 'User' }}</p>
        <p class="text-sm text-gray-500">{{ auth.user?.email || '' }}</p>
      </div>
      <div class="w-11 h-11 rounded-full bg-[#0B3D91] flex items-center justify-center text-base font-bold text-white">
        {{ (auth.user?.firstname || auth.user?.name || 'U').charAt(0).toUpperCase() }}
      </div>
    </div>
  </header>

</template>
