<script setup>
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import { usePerformerStore } from '../stores/performer.js'
import { useAuthStore } from '../stores/auth.js'
import { useToastStore } from '../stores/toast.js'
import { useSettingsStore } from '../stores/settings.js'
import { actressOptions } from '../constants/actressOptions'
import MultiSelectDropdown from '../components/MultiSelectDropdown.vue'
import AutocompleteInput from '../components/AutocompleteInput.vue'
import { isOnline } from '../services/syncOrchestrator.js'
import { useMediaPath } from '../composables/useMediaPath.js'

const { resolveImagePath } = useMediaPath()

const router = useRouter()
const route = useRoute()
const performerStore = usePerformerStore()
const auth = useAuthStore()
const toast = useToastStore()
const settings = useSettingsStore()

const performerId = Number(route.params.id)
const saving = ref(false)
const loading = ref(true)
const profileImagePreview = ref(null)
const copiedProfileImage = ref(null)

// Awards
const awards = ref([])
const newAward = reactive({ organization: '', year: '', result: '', title: '' })
const addingAward = ref(false)

async function loadAwards() {
  try {
    awards.value = await window.db.awards.getByPerformer(performerId)
  } catch {}
}

async function saveNewAward() {
  if (!newAward.title.trim()) return
  addingAward.value = true
  try {
    const created = await window.db.awards.create({
      performer_id: performerId,
      organization: newAward.organization.trim() || null,
      year: newAward.year ? Number(newAward.year) : null,
      result: newAward.result.trim() || null,
      title: newAward.title.trim()
    })
    awards.value.unshift(created)
    newAward.organization = ''
    newAward.year = ''
    newAward.result = ''
    newAward.title = ''
  } finally {
    addingAward.value = false
  }
}

async function deleteAward(id) {
  await window.db.awards.delete(id)
  awards.value = awards.value.filter(a => a.id !== id)
}

const form = reactive({
  name: '',
  birthdate: '',
  gender: '',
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

onMounted(async () => {
  await settings.load()
  try {
    const performer = await performerStore.getById(performerId)
    if (!performer) {
      toast.add('Performer not found.', 'error')
      router.back()
      return
    }

    form.name = performer.name || ''
    form.bio = performer.bio || ''
    form.is_active = !!performer.is_active
    form.gender = performer.gender || ''
    form.profile_image_path = performer.profile_image_path || null
    profileImagePreview.value = performer.profile_image_path || null

    // Birthdate: strip time portion if present
    if (performer.birthdate) {
      form.birthdate = performer.birthdate.slice(0, 10)
    }

    // Physical attributes — stored flat on the performer record
    attributes.breast_size = performer.breast_size || ''
    attributes.hair_color = performer.hair_color || ''
    attributes.hair_length = performer.hair_length || ''
    attributes.eye_color = performer.eye_color || ''
    attributes.ethnicity = performer.ethnicity || ''
    attributes.body_type = performer.body_type || ''
    attributes.height_cm = performer.height_cm || ''
    attributes.tattoos = performer.tattoos_desc ? performer.tattoos_desc.split(', ').filter(Boolean) : []
    attributes.piercings = performer.piercings_desc ? performer.piercings_desc.split(', ').filter(Boolean) : []
    form.iafd_url = performer.iafd_url || ''
    await loadAwards()
  } catch {
    toast.add('Failed to load performer.', 'error')
    router.back()
  } finally {
    loading.value = false
  }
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
      gender: form.gender || null,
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

    // Save to SQLite — sync service handles API push (with 404→create fallback)
    await performerStore.update(performerId, data)

    copiedProfileImage.value = null // saved — keep the file
    toast.add('Performer updated successfully!', 'success')
    router.push({ name: 'Actress' })
  } catch (err) {
    toast.add('Failed to update. Please try again.', 'error')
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
          <h1 class="text-3xl font-bold italic font-serif">Edit Performer</h1>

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

      <!-- Loading -->
      <div v-if="loading" class="flex-1 flex items-center justify-center">
        <svg class="w-8 h-8 animate-spin text-[#0B3D91]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path d="M4 12a8 8 0 018-8" />
        </svg>
      </div>

      <!-- Content -->
      <div v-else class="flex flex-1 overflow-hidden px-4 pb-4 pt-4 gap-4">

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
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Gender</label>
                <select
                  v-model="form.gender"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] outline-none focus:border-[#0B3D91] transition"
                >
                  <option value="">— Select —</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Non-binary">Non-binary</option>
                  <option value="Transgender">Transgender</option>
                </select>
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

          <!-- Awards Section -->
          <div class="mt-8">
            <h3 class="text-base font-bold text-[#111111] mb-3">Awards</h3>

            <!-- Existing awards -->
            <div v-if="awards.length" class="flex flex-col gap-2 mb-4">
              <div
                v-for="award in awards"
                :key="award.id"
                class="flex items-center gap-3 bg-[#F0F4FF] rounded-lg px-3 py-2 text-sm"
              >
                <span class="w-12 shrink-0 text-gray-400 font-mono text-xs">{{ award.year || '—' }}</span>
                <span class="w-20 shrink-0 text-xs text-gray-500 truncate">{{ award.organization || '—' }}</span>
                <span
                  class="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded uppercase"
                  :class="award.result === 'Winner' ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-500'"
                >{{ award.result || '—' }}</span>
                <span class="flex-1 text-[#111111] truncate">{{ award.title }}</span>
                <button class="shrink-0 text-red-400 hover:text-red-600 transition" @click="deleteAward(award.id)">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
            <p v-else class="text-sm text-gray-400 mb-4">No awards yet.</p>

            <!-- Add new award -->
            <div class="flex flex-col gap-2 bg-[#F0F4FF] rounded-xl p-3">
              <p class="text-xs font-semibold text-gray-500 uppercase tracking-wide">Add Award</p>
              <div class="grid grid-cols-2 gap-2">
                <input v-model="newAward.organization" placeholder="Organization (e.g. AVN)" class="px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm focus:outline-none focus:border-[#0B3D91]" />
                <input v-model="newAward.year" placeholder="Year" type="number" class="px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm focus:outline-none focus:border-[#0B3D91]" />
              </div>
              <div class="grid grid-cols-2 gap-2">
                <select v-model="newAward.result" class="px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm focus:outline-none focus:border-[#0B3D91]">
                  <option value="">Result</option>
                  <option value="Winner">Winner</option>
                  <option value="Nominee">Nominee</option>
                </select>
                <input v-model="newAward.title" placeholder="Award title (required)" class="px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm focus:outline-none focus:border-[#0B3D91]" />
              </div>
              <button
                class="self-end px-4 py-1.5 bg-[#0B3D91] hover:bg-[#0a3580] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition"
                :disabled="addingAward || !newAward.title.trim()"
                @click="saveNewAward"
              >{{ addingAward ? 'Adding...' : '+ Add' }}</button>
            </div>
          </div>

          <!-- Update Button -->
          <button
            class="w-full mt-8 py-3 bg-[#0F7B0F] hover:bg-[#0a6a0a] disabled:opacity-50 text-white font-semibold rounded-xl transition"
            :disabled="saving"
            @click="handleSave"
          >
            {{ saving ? 'Saving...' : 'Update Performer' }}
          </button>
        </aside>
      </div>
    </div>
  </div>
</template>
