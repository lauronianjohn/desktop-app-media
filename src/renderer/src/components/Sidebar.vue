<script setup>
import { ref } from 'vue'
import logoUrl from '../assets/logo.png'
import { useRouter, useRoute } from 'vue-router'

defineProps({
  showFilter: { type: Boolean, default: false },
  filterLabel: { type: String, default: 'Filter' }
})

const emit = defineEmits(['filter'])

const router = useRouter()
const route = useRoute()
// Persist collapsed state across page navigations
const collapsed = ref(localStorage.getItem('sidebar-collapsed') !== 'false')

const toggleCollapse = () => {
  collapsed.value = !collapsed.value
  localStorage.setItem('sidebar-collapsed', collapsed.value)
}

const quitApp = () => window.api.quitApp()

const navItems = [
  { name: 'Home', icon: 'grid', route: 'Home' },
  { name: 'Media', icon: 'media', route: 'Media' },
  { name: 'Performers', icon: 'rocket', route: 'Actress' },
  { name: 'Media Identifier', icon: 'lens', route: 'MediaIdentifier' },
  { name: 'Add / Scraper', icon: 'add', route: 'Scraper' },
]
</script>

<template>
  <aside
    class="flex flex-col py-6 gap-4 bg-[#F8F9FF] border-r border-gray-200 shrink-0 transition-all duration-300 overflow-hidden"
    :class="collapsed ? 'w-16 items-center' : 'w-48 px-3'"
  >
    <!-- Logo -->
    <div class="flex items-center mb-4" :class="collapsed ? 'justify-center' : 'px-1'">
      <img :src="logoUrl" class="w-8 h-8 shrink-0 object-contain" alt="Logo" />
    </div>

    <!-- Nav Items -->
    <div v-for="item in navItems" :key="item.name" class="flex flex-col">
      <button
        class="flex items-center gap-3 rounded-lg transition whitespace-nowrap"
        :class="[
          collapsed ? 'p-2 justify-center' : 'px-3 py-2',
          route.name === item.route ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-white hover:bg-[#0B3D91]'
        ]"
        :title="collapsed ? item.name : ''"
        @click="item.route && router.push({ name: item.route })"
      >
        <!-- Grid -->
        <svg v-if="item.icon === 'grid'" class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
        <!-- Media (film clapperboard) -->
        <svg v-else-if="item.icon === 'media'" class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <rect x="2" y="2" width="20" height="20" rx="2" />
          <path d="M2 7h20M7 2v5M12 2v5M17 2v5" />
          <path d="M7 12h10M7 16h6" stroke-linecap="round" />
        </svg>
        <!-- Performers (person/user) -->
        <svg v-else-if="item.icon === 'rocket'" class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" stroke-linecap="round" />
        </svg>
        <!-- Media Identifier (image search) -->
        <svg v-else-if="item.icon === 'lens'" class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="7" />
          <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35" />
          <path stroke-linecap="round" d="M8 11h6M11 8v6" />
        </svg>
        <!-- Scraper (spider/web) -->
        <svg v-else-if="item.icon === 'scraper'" class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="3" />
          <path stroke-linecap="round" d="M12 2v4M12 18v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M2 12h4M18 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83" />
        </svg>
        <!-- Add / Scraper (plus circle) -->
        <svg v-else-if="item.icon === 'add'" class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9" />
          <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v8M8 12h8" />
        </svg>
        <!-- Label -->
        <span v-if="!collapsed" class="text-base font-medium">{{ item.name }}</span>
      </button>

      <!-- Filter sub-item (below the matching nav item) -->
      <button
        v-if="showFilter && route.name === item.route"
        class="flex items-center gap-3 rounded-lg transition text-gray-500 hover:text-white hover:bg-[#0B3D91] mt-0.5"
        :class="collapsed ? 'p-2 justify-center' : 'px-3 py-1.5 pl-5'"
        :title="filterLabel"
        @click="emit('filter')"
      >
        <svg class="w-5 h-5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />
        </svg>
        <span v-if="!collapsed" class="text-sm font-medium">{{ filterLabel }}</span>
      </button>
    </div>

    <!-- Settings -->
    <button
      class="flex items-center gap-3 rounded-lg transition"
      :class="[
        collapsed ? 'p-2 justify-center' : 'px-3 py-2',
        route.name === 'Settings' ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-white hover:bg-[#0B3D91]'
      ]"
      :title="collapsed ? 'Settings' : ''"
      @click="router.push({ name: 'Settings' })"
    >
      <svg class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
      </svg>
      <span v-if="!collapsed" class="text-base font-medium">Settings</span>
    </button>

    <!-- Bottom Actions -->
    <div class="mt-auto flex flex-col gap-4">
      <button
        class="flex items-center gap-3 rounded-lg text-gray-500 hover:text-white hover:bg-red-500 transition"
        :class="collapsed ? 'p-2 justify-center' : 'px-3 py-2'"
        title="Exit"
        @click="quitApp"
      >
        <svg class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
        </svg>
        <span v-if="!collapsed" class="text-base font-medium">Exit</span>
      </button>
    </div>
  </aside>

  <!-- Toggle button fixed on sidebar edge, vertically centered -->
  <button
    class="fixed top-1/2 -translate-y-1/2 z-50 p-1.5 rounded-r-lg bg-[#F8F9FF] border border-l-0 border-gray-200 text-gray-500 hover:text-white hover:bg-[#0B3D91] transition-all duration-300"
    :style="{ left: collapsed ? '64px' : '192px' }"
    :title="collapsed ? 'Expand menu' : 'Collapse menu'"
    @click="toggleCollapse"
  >
    <svg class="w-4 h-4 transition-transform duration-300" :class="collapsed ? '' : 'rotate-180'" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
      <path d="M9 18l6-6-6-6" />
    </svg>
  </button>
</template>
