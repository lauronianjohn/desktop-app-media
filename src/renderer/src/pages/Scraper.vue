<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import TopBar from '../components/TopBar.vue'
import { useToastStore } from '../stores/toast.js'
import { isOnline, pushAfterWrite } from '../services/syncOrchestrator.js'
import { videoApi } from '../services/videoApi.js'
import { usePerformerStore } from '../stores/performer.js'
import { performerApi } from '../services/performerApi.js'

const router = useRouter()
const toast = useToastStore()
const performerStore = usePerformerStore()

// ── Top-level section ──────────────────────────────────────────────────────
const section = ref('performer') // 'performer' | 'media'

// ── PERFORMER SCRAPER ──────────────────────────────────────────────────────
const mode = ref('name') // 'name' | 'url'
const nameQuery = ref('')
const urlQuery = ref('')
const loading = ref(false)
const error = ref(null)
const result = ref(null)
const existingPerformer = ref(null) // matched performer from local DB
const savingPerformer = ref(false)

async function runSearch() {
  error.value = null
  result.value = null
  existingPerformer.value = null
  const input = mode.value === 'url' ? urlQuery.value.trim() : nameQuery.value.trim()
  if (!input) return
  loading.value = true
  try {
    const channel = mode.value === 'url' ? 'performer:scrape-url' : 'performer:search'
    const res = await window.electron.ipcRenderer.invoke(channel, input)
    if (!res.success) throw new Error(res.error)
    result.value = res.data

    // Check if performer already exists in local DB by name
    if (res.data?.name) {
      const matches = await window.db.performers.getAll({ search: res.data.name, limit: 10 })
      existingPerformer.value = (matches || []).find(
        p => p.name.toLowerCase() === res.data.name.toLowerCase()
      ) || null
    }
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}

function openUrl(url) {
  if (!url) return
  window.electron.shell.openExternal(url)
}

async function savePerformer() {
  if (!result.value) return
  savingPerformer.value = true
  const d = result.value
  const slug = d.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')

  const profileData = {
    name: d.name,
    slug,
    bio: d.bio || null,
    birthdate: d.birthdate || null,
    iafd_url: d.iafd_url || null,
    attributes: {
      breast_size: d.breast_size || null,
      hair_color: d.hair_color || null,
      hair_length: d.hair_length || null,
      eye_color: d.eye_color || null,
      ethnicity: d.ethnicity || null,
      body_type: d.body_type || null,
      height_cm: d.height_cm || null,
      tattoos: d.tattoos?.length ? d.tattoos.join(', ') : null,
      piercings: d.piercings?.length ? d.piercings.join(', ') : null,
    }
  }

  try {
    let performerId

    if (existingPerformer.value) {
      // Update existing
      performerId = existingPerformer.value.id
      await performerStore.update(performerId, profileData)
      toast.add(`Updated "${d.name}".`, 'success')
    } else {
      // Create new
      const created = await performerStore.create(profileData)
      performerId = created.id
      toast.add(`Created "${d.name}".`, 'success')
    }

    // Save awards locally + sync to backend (skip duplicates)
    if (d.awards?.length && performerId) {
      const existing = await window.db.awards.getByPerformer(performerId)
      for (const award of d.awards) {
        const isDupe = existing.some(
          e => e.title === award.title && e.year === award.year && e.organization === award.organization
        )
        if (!isDupe) {
          const awardData = {
            performer_id: performerId,
            organization: award.organization || null,
            year: award.year || null,
            result: award.result || null,
            title: award.title || null
          }
          await window.db.awards.create(awardData)
          // Sync to backend
          if (isOnline.value) {
            try { await performerApi.awards.create(performerId, awardData) } catch {}
          }
        }
      }
    }

    // Reset after save
    result.value = null
    existingPerformer.value = null
    nameQuery.value = ''
    urlQuery.value = ''
  } catch (e) {
    toast.add(e.message || 'Failed to save performer.', 'error')
  } finally {
    savingPerformer.value = false
  }
}

const displayFields = computed(() => {
  if (!result.value) return []
  const d = result.value
  return [
    { label: 'AKA',          value: d.aka },
    { label: 'Birthdate',    value: d.birthdate },
    { label: 'Birthplace',   value: d.birthplace },
    { label: 'Nationality',  value: d.nationality },
    { label: 'Ethnicity',    value: d.ethnicity },
    { label: 'Gender',       value: d.gender },
    { label: 'Year Active',  value: d.year_active },
    { label: 'Height',       value: d.height_cm ? `${d.height_cm} cm` : null },
    { label: 'Weight',       value: d.weight_kg ? `${d.weight_kg} kg` : null },
    { label: 'Measurements', value: d.breast_size },
    { label: 'Hair Color',   value: d.hair_color },
    { label: 'Hair Length',  value: d.hair_length },
    { label: 'Eye Color',    value: d.eye_color },
    { label: 'Body Type',    value: d.body_type },
    { label: 'Tattoos',      value: d.tattoos?.length ? d.tattoos.join(', ') : 'No data', alwaysShow: true },
    { label: 'Piercings',    value: d.piercings?.length ? d.piercings.join(', ') : 'No data', alwaysShow: true },
  ].filter(f => f.value || f.alwaysShow)
})

const socialLinks = computed(() => {
  if (!result.value?.socials) return []
  const s = result.value.socials
  return [
    { label: 'Twitter / X', url: s.twitter },
    { label: 'Instagram',   url: s.instagram },
    { label: 'TikTok',      url: s.tiktok },
    { label: 'Facebook',    url: s.facebook },
    { label: 'YouTube',     url: s.youtube },
  ].filter(l => l.url)
})

// ── MEDIA SCRAPER ──────────────────────────────────────────────────────────
const mediaUrl = ref('')
const mediaLoading = ref(false)
const mediaError = ref(null)
const mediaMatches = ref([])   // [{ name, performer: obj|null }]
const mediaMeta = ref(null)    // scraped metadata
const existingVideo = ref(null) // matched existing video by iafd_link
const saving = ref(false)

async function scrapeMedia() {
  mediaError.value = null
  mediaMatches.value = []
  mediaMeta.value = null
  existingVideo.value = null
  const url = mediaUrl.value.trim()
  if (!url) return
  mediaLoading.value = true
  try {
    const res = await window.electron.ipcRenderer.invoke('performer:scrape-title', url)
    if (!res.success) throw new Error(res.error)

    mediaMeta.value = res.meta || {}

    // Match performers against local DB
    const allP = await window.db.performers.getAll({ limit: 9999 })
    const lowerMap = {}
    for (const p of (allP || [])) lowerMap[p.name.toLowerCase()] = p
    mediaMatches.value = (res.names || []).map(name => ({
      name,
      performer: lowerMap[name.toLowerCase()] || null
    }))

    // Check if a video with this iafd_link already exists
    const allVids = await window.db.videos.getAll({ limit: 99999 })
    existingVideo.value = (allVids || []).find(v => v.iafd_link === url) || null
  } catch (e) {
    mediaError.value = e.message
  } finally {
    mediaLoading.value = false
  }
}

async function saveToLibrary() {
  saving.value = true
  const url = mediaUrl.value.trim()
  const meta = mediaMeta.value || {}

  try {
    // Create new performers for unmatched ones, then collect all ids
    const performerIds = []
    for (const m of mediaMatches.value) {
      if (m.performer) {
        performerIds.push(m.performer.id)
      } else {
        // Create new performer with just the name
        const slug = m.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + Date.now()
        const created = await window.db.performers.create({ name: m.name, slug })
        if (created?.id) {
          performerIds.push(created.id)
          // Sync new performer
          await window.db.syncQueue.add('performers', created.id, 'create', { id: created.id, name: m.name, slug })
        }
      }
    }
    // Update mediaMatches so UI reflects newly created ones
    const allP = await window.db.performers.getAll({ limit: 9999 })
    const lowerMap = {}
    for (const p of (allP || [])) lowerMap[p.name.toLowerCase()] = p
    mediaMatches.value = mediaMatches.value.map(m => ({ ...m, performer: lowerMap[m.name.toLowerCase()] || null }))

    // Resolve studio_id
    let studioId = null
    if (meta.studio) {
      const allStudios = await window.db.studios.getAll({ limit: 9999 })
      const found = (allStudios || []).find(s => s.name.toLowerCase() === meta.studio.toLowerCase())
      if (found) {
        studioId = found.id
      } else {
        // Create studio
        const created = await window.db.studios.create({ name: meta.studio })
        studioId = created?.id || null
        if (studioId && isOnline.value) {
          try { await window.electron.ipcRenderer.invoke('studios:create', { name: meta.studio }) } catch {}
        }
      }
    }

    let videoId = null

    if (existingVideo.value) {
      // Update existing
      videoId = existingVideo.value.id
      const updateData = {
        director: meta.director || existingVideo.value.director || null,
        distributor: meta.distributor || existingVideo.value.distributor || null,
        published_at: meta.published_at || existingVideo.value.published_at || null,
        country_of_origin: meta.country_of_origin || existingVideo.value.country_of_origin || null,
        duration: meta.duration || existingVideo.value.duration || null,
        iafd_link: url,
        ...(studioId ? { studio_id: studioId } : {}),
      }
      await window.db.videos.update(videoId, updateData)
      if (isOnline.value) {
        try { await videoApi.update(videoId, { ...updateData, performer_ids: performerIds }) }
        catch { await window.db.syncQueue.add('videos', videoId, 'update', { ...updateData, performer_ids: performerIds }) }
      } else {
        await window.db.syncQueue.add('videos', videoId, 'update', { ...updateData, performer_ids: performerIds })
      }
      toast.add(`Updated "${existingVideo.value.title}".`, 'success')
    } else {
      // Create new
      const title = meta.title || 'Untitled'
      const slug = title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + Date.now()
      const createData = {
        title,
        slug,
        video_type: 'full',
        is_published: 1,
        iafd_link: url,
        director: meta.director || null,
        distributor: meta.distributor || null,
        published_at: meta.published_at || null,
        country_of_origin: meta.country_of_origin || null,
        duration: meta.duration || null,
        studio_id: studioId,
      }
      const created = await window.db.videos.create(createData)
      videoId = created?.id
      await window.db.syncQueue.add('videos', videoId, 'create', { ...createData, id: videoId, performer_ids: performerIds })
      toast.add(`Created "${title}" in your library.`, 'success')
    }

    // Assign performers
    if (videoId && performerIds.length) {
      await window.db.performers.setVideoPerformers(videoId, performerIds)
    }

    pushAfterWrite()

    // Reset
    mediaUrl.value = ''
    mediaMatches.value = []
    mediaMeta.value = null
    existingVideo.value = null
  } catch (e) {
    toast.add(e.message || 'Failed to save.', 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar />

    <div class="flex-1 flex flex-col overflow-hidden">
      <TopBar title="Scraper" />

      <div class="flex-1 overflow-y-auto bg-[#F8F9FF] p-8">

        <!-- Section tabs -->
        <div class="flex gap-2 mb-6">
          <button
            class="px-5 py-2 text-sm font-semibold rounded-xl transition"
            :class="section === 'performer' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
            @click="section = 'performer'"
          >Performer Scraper</button>
          <button
            class="px-5 py-2 text-sm font-semibold rounded-xl transition"
            :class="section === 'media' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
            @click="section = 'media'"
          >Media Scraper</button>
        </div>

        <!-- ═══════════════ PERFORMER SCRAPER ═══════════════ -->
        <template v-if="section === 'performer'">
          <h1 class="text-2xl font-bold text-[#111111] mb-1">Performer Scraper</h1>
          <p class="text-sm text-gray-400 mb-6">Look up performer info from IAFD by name or direct link.</p>

          <!-- Mode toggle -->
          <div class="flex gap-2 mb-4">
            <button
              class="px-4 py-1.5 text-sm font-semibold rounded-lg transition"
              :class="mode === 'name' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
              @click="mode = 'name'"
            >Search by Name</button>
            <button
              class="px-4 py-1.5 text-sm font-semibold rounded-lg transition"
              :class="mode === 'url' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
              @click="mode = 'url'"
            >Paste IAFD URL</button>
          </div>

          <!-- Input -->
          <div class="bg-white rounded-2xl border border-gray-200 p-6 mb-6">
            <div v-if="mode === 'name'" class="flex gap-3">
              <input
                v-model="nameQuery"
                type="text"
                placeholder="e.g. Sara Isabelle"
                class="flex-1 px-4 py-2.5 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
                @keydown.enter="runSearch"
              />
              <button
                class="px-6 py-2.5 bg-[#0B3D91] hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center gap-2"
                :disabled="loading || !nameQuery.trim()"
                @click="runSearch"
              >
                <svg v-if="loading" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                {{ loading ? 'Searching…' : 'Search' }}
              </button>
            </div>

            <div v-else class="flex gap-3">
              <input
                v-model="urlQuery"
                type="text"
                placeholder="https://www.iafd.com/person.rme/id=..."
                class="flex-1 px-4 py-2.5 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
                @keydown.enter="runSearch"
              />
              <button
                class="px-6 py-2.5 bg-[#0B3D91] hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center gap-2"
                :disabled="loading || !urlQuery.trim()"
                @click="runSearch"
              >
                <svg v-if="loading" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                {{ loading ? 'Scraping…' : 'Scrape' }}
              </button>
            </div>

            <p v-if="loading" class="mt-3 text-xs text-gray-400">Opening a headless browser — this takes 15–30 seconds…</p>
            <p v-if="error" class="mt-3 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{{ error }}</p>
          </div>

          <!-- Result -->
          <div v-if="result" class="flex gap-6 items-start">
            <!-- Left: photo + action -->
            <div class="shrink-0 flex flex-col gap-3 w-44">
              <div class="w-44 h-56 rounded-2xl border border-gray-200 overflow-hidden bg-indigo-900 flex items-center justify-center">
                <img
                  v-if="result.photo_url"
                  :src="result.photo_url"
                  class="w-full h-full object-cover object-top"
                  @error="$event.target.style.display = 'none'"
                />
                <svg v-else class="w-16 h-16 text-indigo-400/30" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
                  <path d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0" />
                </svg>
              </div>
              <button
                v-if="result.iafd_url"
                class="text-xs text-[#0B3D91] underline underline-offset-2 text-left"
                @click="openUrl(result.iafd_url)"
              >View on IAFD ↗</button>

              <!-- Exists badge -->
              <div v-if="existingPerformer" class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 text-center">
                Already in library
              </div>
              <div v-else class="text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg px-2.5 py-1.5 text-center">
                New performer
              </div>

              <button
                class="w-full px-4 py-2.5 text-white text-sm font-semibold rounded-xl transition disabled:opacity-50 flex items-center justify-center gap-2"
                :class="existingPerformer ? 'bg-[#0B3D91] hover:bg-[#0a3580]' : 'bg-emerald-600 hover:bg-emerald-700'"
                :disabled="savingPerformer"
                @click="savePerformer"
              >
                <svg v-if="savingPerformer" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                {{ savingPerformer ? 'Saving…' : existingPerformer ? 'Update Performer' : '+ Add as Performer' }}
              </button>
            </div>

            <!-- Right: data card -->
            <div class="flex-1 bg-white rounded-2xl border border-gray-200 p-6 space-y-5">
              <div>
                <h2 class="text-xl font-bold font-serif">{{ result.name }}</h2>
                <p v-if="result.aka" class="text-xs text-gray-400 mt-0.5">AKA: {{ result.aka }}</p>
              </div>
              <div class="grid grid-cols-2 gap-x-8 gap-y-3">
                <div v-for="field in displayFields" :key="field.label" class="flex items-start gap-2">
                  <span class="text-xs text-gray-400 w-28 shrink-0 pt-px">{{ field.label }}</span>
                  <span class="text-sm text-[#111111] font-medium">{{ field.value }}</span>
                </div>
              </div>

              <!-- Socials -->
              <div v-if="socialLinks.length" class="border-t border-gray-100 pt-4">
                <p class="text-xs text-gray-400 mb-2 uppercase tracking-wide">Social Networks</p>
                <div class="flex flex-wrap gap-2">
                  <button
                    v-for="link in socialLinks"
                    :key="link.label"
                    class="px-3 py-1 text-xs font-semibold rounded-full border border-[#0B3D91]/30 text-[#0B3D91] hover:bg-[#0B3D91] hover:text-white transition"
                    @click="openUrl(link.url)"
                  >{{ link.label }} ↗</button>
                </div>
              </div>

              <!-- Awards -->
              <div v-if="result.awards?.length" class="border-t border-gray-100 pt-4">
                <p class="text-xs text-gray-400 mb-3 uppercase tracking-wide">Awards ({{ result.awards.length }})</p>
                <div class="space-y-2 max-h-64 overflow-y-auto pr-1">
                  <div
                    v-for="(award, i) in result.awards"
                    :key="i"
                    class="flex items-center gap-3 px-3 py-2 rounded-lg bg-gray-50"
                  >
                    <span class="text-xs text-gray-400 font-mono w-10 shrink-0">{{ award.year }}</span>
                    <div class="flex-1 min-w-0">
                      <p class="text-xs font-semibold text-[#111111] truncate">{{ award.title }}</p>
                      <p class="text-xs text-gray-400">{{ award.organization }}</p>
                    </div>
                    <span
                      class="text-xs font-semibold px-2 py-0.5 rounded-full shrink-0"
                      :class="award.result === 'Winner' ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-500'"
                    >{{ award.result }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Empty state -->
          <div v-else-if="!loading && !error" class="text-center py-20 text-gray-400">
            <svg class="w-12 h-12 mx-auto mb-3 opacity-30" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
              <circle cx="11" cy="11" r="7" />
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197" />
            </svg>
            <p class="text-sm">Search by name or paste an IAFD link to look up a performer</p>
          </div>
        </template>

        <!-- ═══════════════ MEDIA SCRAPER ═══════════════ -->
        <template v-if="section === 'media'">
          <h1 class="text-2xl font-bold text-[#111111] mb-1">Media Scraper</h1>
          <p class="text-sm text-gray-400 mb-6">Paste an IAFD title URL to extract media info and performers. Creates a new entry or updates an existing one.</p>

          <!-- URL input -->
          <div class="bg-white rounded-2xl border border-gray-200 p-6 mb-6">
            <div class="flex gap-3">
              <input
                v-model="mediaUrl"
                type="text"
                placeholder="https://www.iafd.com/title.rme/id=..."
                class="flex-1 px-4 py-2.5 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
                @keydown.enter="scrapeMedia"
              />
              <button
                class="px-6 py-2.5 bg-[#0B3D91] hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center gap-2"
                :disabled="mediaLoading || !mediaUrl.trim()"
                @click="scrapeMedia"
              >
                <svg v-if="mediaLoading" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                {{ mediaLoading ? 'Scraping…' : 'Scrape' }}
              </button>
            </div>
            <p v-if="mediaLoading" class="mt-3 text-xs text-gray-400">Opening a headless browser — this takes 15–30 seconds…</p>
            <p v-if="mediaError" class="mt-3 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{{ mediaError }}</p>
          </div>

          <!-- Results -->
          <div v-if="mediaMeta" class="flex gap-6 items-start">

            <!-- Left: performer matches -->
            <div class="w-72 shrink-0 bg-white rounded-2xl border border-gray-200 p-5">
              <h2 class="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
                Cast
                <span class="ml-1 text-[#0B3D91]">({{ mediaMatches.filter(m => m.performer).length }}/{{ mediaMatches.length }} in library)</span>
              </h2>
              <div class="space-y-1.5 max-h-96 overflow-y-auto">
                <div
                  v-for="m in mediaMatches"
                  :key="m.name"
                  class="flex items-center gap-2.5 px-3 py-2 rounded-lg"
                  :class="m.performer ? 'bg-green-50' : 'bg-gray-50'"
                >
                  <svg v-if="m.performer" class="w-3.5 h-3.5 text-green-600 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                  <svg v-else class="w-3.5 h-3.5 text-gray-300 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  <span class="text-sm" :class="m.performer ? 'font-semibold text-green-800' : 'text-gray-400'">{{ m.name }}</span>
                </div>
                <p v-if="!mediaMatches.length" class="text-xs text-gray-400 py-4 text-center">No cast found.</p>
              </div>
            </div>

            <!-- Right: media metadata + save -->
            <div class="flex-1 bg-white rounded-2xl border border-gray-200 p-6 flex flex-col gap-5">
              <!-- Existing match badge -->
              <div v-if="existingVideo" class="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-700">
                <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                Will <strong>update</strong> existing entry: "{{ existingVideo.title }}"
              </div>
              <div v-else class="flex items-center gap-2 px-3 py-2 bg-green-50 border border-green-200 rounded-xl text-sm text-green-700">
                <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                Will <strong>create new</strong> media entry
              </div>

              <!-- Metadata fields -->
              <div class="grid grid-cols-2 gap-x-6 gap-y-4">
                <div>
                  <p class="text-xs text-gray-400 mb-1">Title</p>
                  <p class="text-sm font-semibold text-[#111111]">{{ mediaMeta.title || '—' }}</p>
                </div>
                <div>
                  <p class="text-xs text-gray-400 mb-1">Director</p>
                  <p class="text-sm text-[#111111]">{{ mediaMeta.director || '—' }}</p>
                </div>
                <div>
                  <p class="text-xs text-gray-400 mb-1">Studio</p>
                  <p class="text-sm text-[#111111]">{{ mediaMeta.studio || '—' }}</p>
                </div>
                <div>
                  <p class="text-xs text-gray-400 mb-1">Distributor</p>
                  <p class="text-sm text-[#111111]">{{ mediaMeta.distributor || '—' }}</p>
                </div>
                <div>
                  <p class="text-xs text-gray-400 mb-1">Year</p>
                  <p class="text-sm text-[#111111]">{{ mediaMeta.published_at ? mediaMeta.published_at.slice(0,4) : '—' }}</p>
                </div>
                <div>
                  <p class="text-xs text-gray-400 mb-1">Country</p>
                  <p class="text-sm text-[#111111]">{{ mediaMeta.country_of_origin || '—' }}</p>
                </div>
                <div>
                  <p class="text-xs text-gray-400 mb-1">Duration</p>
                  <p class="text-sm text-[#111111]">{{ mediaMeta.duration ? Math.round(mediaMeta.duration / 60) + ' min' : '—' }}</p>
                </div>
              </div>

              <div class="border-t border-gray-100 pt-4">
                <button
                  class="px-6 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition disabled:opacity-50 flex items-center gap-2"
                  :disabled="saving"
                  @click="saveToLibrary"
                >
                  <svg v-if="saving" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                  {{ saving ? 'Saving…' : existingVideo ? 'Update in Library' : 'Save to Library' }}
                </button>
              </div>
            </div>
          </div>

          <!-- Empty state -->
          <div v-else-if="!mediaLoading && !mediaError" class="text-center py-20 text-gray-400">
            <svg class="w-12 h-12 mx-auto mb-3 opacity-30" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
            </svg>
            <p class="text-sm">Paste an IAFD title URL to get started</p>
          </div>
        </template>

      </div>
    </div>
  </div>
</template>
