<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import EditMediaModal from '../components/EditMediaModal.vue'
import { useAuthStore } from '../stores/auth.js'
import { useToastStore } from '../stores/toast.js'

const router = useRouter()
const auth = useAuthStore()
const toast = useToastStore()

// ── folder name parsing ────────────────────────────────────────
// Format: "Performer A & Performer B, Title, Studio"
function parseFolderName(folderPath) {
  const name = folderPath.replace(/\\/g, '/').split('/').pop() || ''
  const parts = name.split(',').map(p => p.trim()).filter(Boolean)

  if (parts.length >= 2) {
    const performerNames = parts[0].split('&').map(p => p.trim()).filter(Boolean)
    const title = parts.slice(1, parts.length > 2 ? -1 : undefined).join(', ').trim()
    const studio = parts.length >= 3 ? parts[parts.length - 1].trim() : ''
    return { title, performerNames, studio }
  }

  return { title: name, performerNames: [], studio: '' }
}

// ── performer DB lookup ────────────────────────────────────────
async function resolvePerformers(names) {
  const resolved = []
  for (const name of names) {
    if (!name) continue
    const matches = await window.db.performers.getAll({ search: name, limit: 5 })
    const exact = matches.find(p => p.name.toLowerCase() === name.toLowerCase())
    resolved.push({ name, performer: exact || null })
  }
  return resolved
}

// ── studio DB lookup ───────────────────────────────────────────
async function findOrCreateStudio(studioName) {
  if (!studioName) return null
  const all = await window.db.studios.getAll({ limit: 9999 })
  const found = all.find(s => s.name.toLowerCase() === studioName.toLowerCase())
  if (found) return found.id
  const slug = studioName.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-.]/g, '')
  const created = await window.db.studios.create({ name: studioName, slug })
  return created?.id || null
}

// ── folder list ────────────────────────────────────────────────
let nextId = 0
const folders = ref([])

async function selectFolders() {
  const paths = await window.electron.ipcRenderer.invoke('select-directories')
  if (!paths?.length) return

  const existing = new Set(folders.value.map(f => f.folderPath))
  for (const p of paths) {
    if (existing.has(p)) continue
    const parsed = parseFolderName(p)
    const folderName = p.replace(/\\/g, '/').split('/').pop() || p
    const performers = await resolvePerformers(parsed.performerNames)
    folders.value.push({
      id: ++nextId,
      folderPath: p,
      folderName,
      title: parsed.title,
      studio: parsed.studio,
      performers,            // [{ name, performer: { id, name } | null }]
      selected: true,
      status: 'pending',     // pending | saving | done | error
      errorMsg: ''
    })
  }
}

function removeFolder(id) {
  folders.value = folders.value.filter(f => f.id !== id)
}

function toggleAll(val) {
  folders.value.forEach(f => { if (f.status === 'pending') f.selected = val })
}

// ── computed helpers ───────────────────────────────────────────
const pendingFolders = computed(() => folders.value.filter(f => f.status === 'pending'))
const selectedCount = computed(() => pendingFolders.value.filter(f => f.selected).length)
const doneCount = computed(() => folders.value.filter(f => f.status === 'done').length)
const errorCount = computed(() => folders.value.filter(f => f.status === 'error').length)
const allSelected = computed(() =>
  pendingFolders.value.length > 0 && pendingFolders.value.every(f => f.selected)
)

// ── save ───────────────────────────────────────────────────────
const saving = ref(false)
const editingId = ref(null)
const showEditModal = ref(false)

function openEdit(folder) {
  editingId.value = folder.savedId
  showEditModal.value = true
}

async function addSelected() {
  const toAdd = folders.value.filter(f => f.selected && f.status === 'pending')
  if (!toAdd.length) return
  saving.value = true

  for (const folder of toAdd) {
    if (!folder.title.trim()) {
      folder.status = 'error'
      folder.errorMsg = 'Title is required'
      continue
    }
    folder.status = 'saving'
    try {
      const studioId = folder.studio ? await findOrCreateStudio(folder.studio) : null
      const slug = folder.title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + Date.now()

      const created = await window.db.videos.create({
        title: folder.title.trim(),
        slug,
        video_type: 'picture',
        local_video_path: JSON.stringify([folder.folderPath]),
        studio_id: studioId,
        is_published: 1,
      })
      folder.savedId = created?.id || null

      // Link matched performers
      const performerIds = folder.performers
        .filter(p => p.performer)
        .map(p => p.performer.id)
      if (performerIds.length && created?.id) {
        await window.db.performers.setVideoPerformers(created.id, performerIds)
      }

      folder.status = 'done'
    } catch (e) {
      folder.status = 'error'
      folder.errorMsg = e?.message || 'Save failed'
    }
  }

  saving.value = false
  const done = folders.value.filter(f => f.status === 'done').length
  toast.add(`Added ${done} picture set${done !== 1 ? 's' : ''} to library.`, 'success')
}
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar />

    <div class="flex-1 flex flex-col overflow-hidden">
      <!-- Header -->
      <header class="flex items-center justify-between px-8 py-5 shrink-0 border-b border-gray-200">
        <div class="flex items-center gap-4">
          <button
            class="flex items-center gap-1 text-gray-500 hover:text-[#0B3D91] transition text-sm font-medium"
            @click="router.push({ name: 'Scraper' })"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
              <path d="M15 18l-6-6 6-6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            Back
          </button>
          <h1 class="text-3xl font-bold italic font-serif">Bulk Add Picture Sets</h1>
        </div>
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

      <!-- Body -->
      <div class="flex-1 overflow-y-auto px-8 py-6">

        <!-- Toolbar -->
        <div class="flex items-center gap-4 mb-6">
          <button
            class="flex items-center gap-2 px-5 py-2.5 bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold rounded-lg transition"
            @click="selectFolders"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Select Folders
          </button>

          <template v-if="folders.length">
            <button
              class="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition"
              :disabled="saving || selectedCount === 0"
              @click="addSelected"
            >
              <svg v-if="saving" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path d="M4 12a8 8 0 018-8" />
              </svg>
              <svg v-else class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z" />
              </svg>
              Add Selected ({{ selectedCount }})
            </button>

            <div class="flex items-center gap-3 text-sm text-gray-500">
              <span>{{ folders.length }} folder{{ folders.length !== 1 ? 's' : '' }} loaded</span>
              <span v-if="doneCount" class="text-emerald-600 font-medium">{{ doneCount }} added</span>
              <span v-if="errorCount" class="text-red-500 font-medium">{{ errorCount }} failed</span>
            </div>
          </template>
        </div>

        <!-- Naming hint -->
        <p class="mb-4 text-xs text-gray-400">
          Folder names are parsed automatically:
          <span class="font-mono text-gray-500">Performer A &amp; Performer B, Title, Studio</span>
        </p>

        <!-- Empty state -->
        <div v-if="!folders.length" class="flex flex-col items-center justify-center py-24 text-gray-400">
          <svg class="w-16 h-16 mb-4 opacity-30" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
          </svg>
          <p class="text-lg font-medium">No folders selected</p>
          <p class="text-sm mt-1">Click "Select Folders" to pick multiple picture set folders at once</p>
        </div>

        <!-- Folder table -->
        <div v-else class="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <!-- Table header -->
          <div class="grid grid-cols-[auto_1fr_200px_160px_72px] gap-4 items-center px-4 py-3 bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase tracking-wide">
            <input
              type="checkbox"
              :checked="allSelected"
              class="w-4 h-4 rounded accent-pink-600 cursor-pointer"
              @change="toggleAll($event.target.checked)"
            />
            <span>Title</span>
            <span>Performers</span>
            <span>Studio / Folder</span>
            <span></span>
          </div>

          <!-- Rows -->
          <div
            v-for="folder in folders"
            :key="folder.id"
            class="grid grid-cols-[auto_1fr_200px_160px_72px] gap-4 items-center px-4 py-3 border-b border-gray-100 last:border-0 hover:bg-gray-50 transition"
            :class="{
              'bg-emerald-50 hover:bg-emerald-50': folder.status === 'done',
              'bg-red-50 hover:bg-red-50': folder.status === 'error',
              'opacity-60': folder.status === 'saving',
            }"
          >
            <!-- Checkbox / status icon -->
            <div class="flex items-center justify-center w-5">
              <svg v-if="folder.status === 'done'" class="w-5 h-5 text-emerald-500" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
              <svg v-else-if="folder.status === 'error'" class="w-5 h-5 text-red-500" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
              <svg v-else-if="folder.status === 'saving'" class="w-5 h-5 text-pink-600 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path d="M4 12a8 8 0 018-8" />
              </svg>
              <input
                v-else
                type="checkbox"
                v-model="folder.selected"
                class="w-4 h-4 rounded accent-pink-600 cursor-pointer"
              />
            </div>

            <!-- Title + folder name -->
            <div class="min-w-0">
              <input
                v-if="folder.status === 'pending'"
                v-model="folder.title"
                type="text"
                class="w-full px-3 py-1.5 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] outline-none focus:border-pink-500 transition"
                placeholder="Title"
              />
              <p v-else class="text-sm font-medium truncate">{{ folder.title }}</p>
              <p class="text-xs text-gray-400 truncate mt-0.5" :title="folder.folderName">{{ folder.folderName }}</p>
              <p v-if="folder.status === 'error'" class="text-xs text-red-500 mt-0.5">{{ folder.errorMsg }}</p>
            </div>

            <!-- Performers -->
            <div class="flex flex-wrap gap-1 min-w-0">
              <template v-if="folder.performers.length">
                <span
                  v-for="p in folder.performers"
                  :key="p.name"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
                  :class="p.performer ? 'bg-pink-100 text-pink-700' : 'bg-gray-100 text-gray-400'"
                  :title="p.performer ? 'Matched in library' : 'Not found in library — will be skipped'"
                >
                  <span v-if="p.performer" class="w-1.5 h-1.5 rounded-full bg-pink-500 shrink-0" />
                  <span v-else class="w-1.5 h-1.5 rounded-full bg-gray-300 shrink-0" />
                  {{ p.name }}
                </span>
              </template>
              <span v-else class="text-xs text-gray-300 italic">No performers</span>
            </div>

            <!-- Studio + folder parent -->
            <div class="min-w-0">
              <p v-if="folder.studio" class="text-xs font-medium text-gray-600 truncate">{{ folder.studio }}</p>
              <p v-else class="text-xs text-gray-300 italic">No studio</p>
              <p class="text-xs text-gray-400 truncate mt-0.5" :title="folder.folderPath">
                {{ folder.folderPath.replace(/\\/g, '/').split('/').slice(-2, -1)[0] || '' }}
              </p>
            </div>

            <!-- Edit + Remove -->
            <div v-if="folder.status !== 'saving'" class="flex items-center gap-1">
              <button
                v-if="folder.status === 'done' && folder.savedId"
                class="p-1 text-gray-400 hover:text-pink-600 transition rounded"
                title="Edit"
                @click="openEdit(folder)"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" />
                </svg>
              </button>
              <button
                class="p-1 text-gray-300 hover:text-red-400 transition rounded"
                title="Remove"
                @click="removeFolder(folder.id)"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        <!-- Performer match legend -->
        <div v-if="folders.some(f => f.performers.length)" class="mt-3 flex items-center gap-4 text-xs text-gray-400">
          <span class="flex items-center gap-1.5">
            <span class="w-2 h-2 rounded-full bg-pink-500 inline-block" /> Matched in library
          </span>
          <span class="flex items-center gap-1.5">
            <span class="w-2 h-2 rounded-full bg-gray-300 inline-block" /> Not in library (will be skipped)
          </span>
        </div>
      </div>
    </div>
  </div>

  <EditMediaModal
    :video-id="editingId"
    :show="showEditModal"
    @close="showEditModal = false"
    @saved="showEditModal = false"
  />
</template>
