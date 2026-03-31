<script setup>
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import { usePerformerStore } from '../stores/performer.js'
import { performerApi } from '../services/performerApi.js'
import { isOnline } from '../services/syncOrchestrator.js'
import { useAuthStore } from '../stores/auth.js'
import { useToastStore } from '../stores/toast.js'
import { useSettingsStore } from '../stores/settings.js'
import { actressOptions } from '../constants/actressOptions'
import MultiSelectDropdown from '../components/MultiSelectDropdown.vue'
import AutocompleteInput from '../components/AutocompleteInput.vue'
import { useMediaPath } from '../composables/useMediaPath.js'

const { resolveImagePath } = useMediaPath()

const router = useRouter()
const performerStore = usePerformerStore()
const auth = useAuthStore()
const toast = useToastStore()
const settings = useSettingsStore()

const saving = ref(false)
const profileImagePreview = ref(null)
const copiedProfileImage = ref(null)

const form = reactive({
  name: '',
  birthdate: '',
  bio: '',
  is_active: true,
  profile_image_path: null,
  iafd_url: ''
})

const attributes = reactive({
  breast_size: '',
  hair_color: '',
  hair_length: '',
  eye_color: '',
  ethnicity: '',
  body_type: '',
  height_cm: '',
  tattoos: [],
  piercings: []
})

// Pre-fill from Scraper page if data was passed via sessionStorage
const scraperAwards = ref([])

onMounted(() => {
  const raw = sessionStorage.getItem('scraper-prefill')
  if (!raw) return
  sessionStorage.removeItem('scraper-prefill')
  try {
    const d = JSON.parse(raw)
    if (d.name) form.name = d.name
    if (d.birthdate) form.birthdate = d.birthdate
    if (d.bio) form.bio = d.bio
    if (d.height_cm) attributes.height_cm = String(d.height_cm)
    if (d.breast_size) attributes.breast_size = d.breast_size
    if (d.hair_color) attributes.hair_color = d.hair_color
    if (d.hair_length) attributes.hair_length = d.hair_length
    if (d.eye_color) attributes.eye_color = d.eye_color
    if (d.ethnicity) attributes.ethnicity = d.ethnicity
    if (d.body_type) attributes.body_type = d.body_type
    if (Array.isArray(d.tattoos) && d.tattoos.length) attributes.tattoos = d.tattoos
    if (Array.isArray(d.piercings) && d.piercings.length) attributes.piercings = d.piercings
    if (d.iafd_url) form.iafd_url = d.iafd_url
    if (Array.isArray(d.awards) && d.awards.length) scraperAwards.value = d.awards
  } catch {}
})

function slugify(text) {
  return text.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
}

async function pickProfileImage() {
  const baseDir = settings.coverDirectory || settings.imageDirectory
  if (!baseDir) {
    toast.add('Please set a Cover or Image Directory in Settings first.', 'error')
    return
  }
  const filePath = await window.api.selectFile([
    { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }
  ])
  if (!filePath) return
  try {
    const copied = await window.api.copyFileToDir(filePath, baseDir + '\\Cover Photo')
    if (copiedProfileImage.value) await window.api.deleteFile(copiedProfileImage.value)
    form.profile_image_path = copied
    profileImagePreview.value = copied
    copiedProfileImage.value = copied
  } catch {
    form.profile_image_path = filePath
    profileImagePreview.value = filePath
  }
}

onBeforeUnmount(async () => {
  if (copiedProfileImage.value) await window.api.deleteFile(copiedProfileImage.value)
})

async function handleSave() {
  if (!form.name.trim()) {
    toast.add('Name is required.', 'error')
    return
  }
  if (form.birthdate) {
    const bd = new Date(form.birthdate)
    const today = new Date(); today.setHours(0, 0, 0, 0)
    if (isNaN(bd.getTime())) {
      toast.add('Birthdate is not a valid date.', 'error')
      return
    }
    if (bd >= today) {
      toast.add('Birthdate must be in the past.', 'error')
      return
    }
  }
  if (attributes.height_cm && (Number(attributes.height_cm) < 100 || Number(attributes.height_cm) > 250)) {
    toast.add('Height must be between 100 and 250 cm.', 'error')
    return
  }
  saving.value = true
  try {
    const data = {
      name: form.name.trim(),
      slug: slugify(form.name),
      bio: form.bio || null,
      birthdate: form.birthdate || null,
      profile_image_path: form.profile_image_path || null,
      is_active: form.is_active,
      iafd_url: form.iafd_url.trim() || null,
      attributes: {
        breast_size: attributes.breast_size || null,
        hair_color: attributes.hair_color || null,
        hair_length: attributes.hair_length || null,
        eye_color: attributes.eye_color || null,
        ethnicity: attributes.ethnicity || null,
        body_type: attributes.body_type || null,
        height_cm: attributes.height_cm ? Number(attributes.height_cm) : null,
        tattoos: attributes.tattoos.length ? attributes.tattoos.join(', ') : null,
        piercings: attributes.piercings.length ? attributes.piercings.join(', ') : null
      }
    }
    const created = await performerStore.create(data)
    copiedProfileImage.value = null // saved — keep the file

    // Save scraped awards locally + sync to backend
    if (scraperAwards.value.length && created?.id) {
      for (const award of scraperAwards.value) {
        const awardData = {
          performer_id: created.id,
          organization: award.organization || null,
          year: award.year || null,
          result: award.result || null,
          title: award.title || null
        }
        await window.db.awards.create(awardData)
        if (isOnline.value) {
          try { await performerApi.awards.create(created.id, awardData) } catch {}
        }
      }
    }

    toast.add('Performer saved successfully!', 'success')
    router.push({ name: 'Actress' })
  } catch (e) {
    toast.add('Failed to save. Please try again.', 'error')
  } finally {
    saving.value = false
  }
}

function handleCancel() {
  router.back()
}
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar />

    <div class="flex-1 flex flex-col overflow-hidden">
      <!-- Header -->
      <header class="flex items-center justify-between px-8 py-5 shrink-0 border-b border-gray-200">
        <div class="flex items-center gap-4">
          <button class="flex items-center gap-1 text-gray-500 hover:text-[#0B3D91] transition text-sm font-medium" @click="router.back()">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
              <path d="M15 18l-6-6 6-6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            Back
          </button>
          <h1 class="text-3xl font-bold italic font-serif">Add Performer</h1>

          <!-- Save -->
          <button
            class="text-gray-500 hover:text-emerald-400 transition disabled:opacity-40"
            title="Save"
            :disabled="saving"
            @click="handleSave"
          >
            <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z" />
              <polyline points="17,21 17,13 7,13 7,21" />
              <polyline points="7,3 7,8 15,8" />
            </svg>
          </button>

          <!-- Cancel -->
          <button
            class="text-gray-500 hover:text-red-400 transition"
            title="Cancel"
            @click="handleCancel"
          >
            <svg class="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2" />
              <path d="M15 9l-6 6M9 9l6 6" stroke="currentColor" stroke-width="2" fill="none" />
            </svg>
          </button>
        </div>

        <!-- User -->
        <div class="flex items-center gap-3">
          <div class="text-right">
            <p class="text-sm font-medium text-[#111111]">{{ auth.user?.firstname || auth.user?.name || 'User' }}</p>
            <p class="text-xs text-gray-500">{{ auth.user?.email || '' }}</p>
          </div>
          <div class="w-10 h-10 rounded-full bg-[#0B3D91] flex items-center justify-center text-sm font-bold text-white">
            {{ (auth.user?.firstname || auth.user?.name || 'U').charAt(0).toUpperCase() }}
          </div>
        </div>
      </header>

      <!-- Content -->
      <div class="flex flex-1 overflow-hidden px-4 pb-4 pt-4 gap-4">

        <!-- Left Column - Basic Info -->
        <div class="flex-1 flex flex-col gap-4 overflow-y-auto pr-2">

          <!-- Profile Image -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Profile Image</h2>
            <div class="flex items-center gap-5">
              <!-- Preview -->
              <div class="w-24 h-24 rounded-full overflow-hidden border-2 border-gray-200 shrink-0 bg-indigo-900 flex items-center justify-center">
                <img
                  v-if="profileImagePreview"
                  :src="resolveImagePath(profileImagePreview)"
                  class="w-full h-full object-cover"
                />
                <svg v-else class="w-10 h-10 text-indigo-400/40" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
                  <path d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                </svg>
              </div>
              <div class="flex-1 min-w-0">
                <button
                  class="px-5 py-2 bg-[#0B3D91] hover:bg-[#0a3580] text-white text-sm font-semibold rounded-full transition"
                  @click="pickProfileImage"
                >
                  Choose Image
                </button>
                <p v-if="form.profile_image_path" class="text-xs text-gray-500 mt-2 truncate" :title="form.profile_image_path">{{ form.profile_image_path }}</p>
                <p v-else class="text-xs text-gray-400 mt-2">JPG, PNG, WebP supported</p>
              </div>
            </div>
          </section>

          <!-- Basic Information -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Basic Information</h2>

            <div class="space-y-4">
              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Name <span class="text-red-400">*</span></label>
                <input
                  v-model="form.name"
                  type="text"
                  placeholder="Performer name"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
                />
              </div>

              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Birthdate</label>
                <input
                  v-model="form.birthdate"
                  type="date"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] outline-none focus:border-[#0B3D91] transition"
                />
              </div>

              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Status</label>
                <label class="flex items-center gap-2 cursor-pointer">
                  <div
                    class="w-10 h-5 rounded-full transition relative"
                    :class="form.is_active ? 'bg-emerald-500' : 'bg-gray-300'"
                    @click="form.is_active = !form.is_active"
                  >
                    <div
                      class="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all"
                      :class="form.is_active ? 'left-5' : 'left-0.5'"
                    />
                  </div>
                  <span class="text-sm" :class="form.is_active ? 'text-emerald-400' : 'text-gray-500'">
                    {{ form.is_active ? 'Active' : 'Inactive' }}
                  </span>
                </label>
              </div>

              <div class="flex items-start gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0 pt-2">Bio</label>
                <textarea
                  v-model="form.bio"
                  rows="4"
                  placeholder="Short biography..."
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition resize-none"
                />
              </div>

              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">IAFD Link</label>
                <input
                  v-model="form.iafd_url"
                  type="url"
                  placeholder="https://www.iafd.com/person.rme/id=..."
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
                />
              </div>
            </div>
          </section>
        </div>

        <!-- Right Column - Physical Attributes -->
        <aside class="w-96 bg-white rounded-2xl p-6 border border-gray-200 overflow-y-auto shrink-0">
          <h2 class="text-xl font-bold font-serif mb-5">Physical Attributes</h2>

          <div class="space-y-4">
            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Height (cm)</label>
              <input
                v-model="attributes.height_cm"
                type="number"
                placeholder="e.g. 165"
                class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
              />
            </div>

            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Ethnicity</label>
              <select
                v-model="attributes.ethnicity"
                class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] outline-none focus:border-[#0B3D91] transition"
              >
                <option value="">Select ethnicity</option>
                <option v-for="option in actressOptions.ethnicity" :key="option" :value="option">
                  {{ option }}
                </option>
              </select>
            </div>

            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Body Type</label>
              <input
                v-model="attributes.body_type"
                type="text"
                placeholder="e.g. Slim, Athletic"
                class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
              />
            </div>

            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Hair Color</label>
              <div class="flex-1">
                <AutocompleteInput v-model="attributes.hair_color" :options="actressOptions.hairColor" placeholder="Search hair color..." />
              </div>
            </div>

            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Hair Length</label>
              <input
                v-model="attributes.hair_length"
                type="text"
                placeholder="e.g. Long, Short"
                class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
              />
            </div>

            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Eye Color</label>
              <input
                v-model="attributes.eye_color"
                type="text"
                placeholder="e.g. Blue"
                class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
              />
            </div>

            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Breast Size</label>
              <input
                v-model="attributes.breast_size"
                type="text"
                placeholder="e.g. 34B"
                class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
              />
            </div>

            <div class="flex items-start gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0 pt-2">Tattoos</label>
              <div class="flex-1">
                <MultiSelectDropdown v-model="attributes.tattoos" :options="actressOptions.tattoos" :allowCustom="true" placeholder="Select or type tattoo..." />
              </div>
            </div>

            <div class="flex items-start gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0 pt-2">Piercings</label>
              <div class="flex-1">
                <MultiSelectDropdown v-model="attributes.piercings" :options="actressOptions.piercings" :allowCustom="true" placeholder="Select or type piercing..." />
              </div>
            </div>
          </div>

          <!-- Save Button -->
          <button
            class="w-full mt-8 py-3 bg-[#0F7B0F] hover:bg-[#0a6a0a] disabled:opacity-50 text-white font-semibold rounded-xl transition"
            :disabled="saving"
            @click="handleSave"
          >
            {{ saving ? 'Saving...' : 'Save Performer' }}
          </button>
        </aside>
      </div>
    </div>
  </div>
</template>
