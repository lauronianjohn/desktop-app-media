<script setup>
import { ref, computed } from 'vue'
import { useRouter, onBeforeRouteLeave } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import EditMediaModal from '../components/EditMediaModal.vue'
import { useAuthStore } from '../stores/auth.js'
import { useToastStore } from '../stores/toast.js'
import { useSettingsStore } from '../stores/settings.js'

const router = useRouter()
const auth = useAuthStore()
const toast = useToastStore()
const settings = useSettingsStore()

// ── filename parsing (same logic as AddMedia) ──────────────────────────────
function parseFilename(filePath) {
  const basename = filePath.replace(/\\/g, '/').split('/').pop() || ''
  const nameNoExt = basename.replace(/\.[^.]+$/, '').trim()
  const parts = nameNoExt.split(',').map(p => p.trim()).filter(Boolean)
  const lastPart = parts[parts.length - 1] || ''
  const sceneMatch = lastPart.match(/^Scene\s+(\d+)$/i)

  if (sceneMatch && parts.length >= 3) {
    return { title: parts[parts.length - 2], video_type: 'scene', scene_number: sceneMatch[1] }
  } else if (parts.length >= 3) {
    return { title: parts[1], video_type: 'full', scene_number: '' }
  } else {
    return { title: nameNoExt, video_type: 'full', scene_number: '' }
  }
}

// ── file list ──────────────────────────────────────────────────────────────
let nextId = 0
const files = ref([])

async function selectFiles() {
  const paths = await window.electron.ipcRenderer.invoke(
    'select-files',
    [{ name: 'Videos', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'm4v', 'flv', 'ts', 'mpg', 'mpeg'] }],
    settings.videoDirectory || undefined
  )
  if (!paths.length) return

  const existing = new Set(files.value.map(f => f.filePath))
  const newPaths = paths.filter(p => !existing.has(p))
  if (!newPaths.length) return

  // For each path compute the would-be destination after copy so we can detect
  // duplicates even when the user picks the file from a different location (e.g. Downloads)
  // but it was previously copied into the video directory.
  function destPath(p) {
    if (!settings.videoDirectory) return p
    const normalDest = settings.videoDirectory.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()
    const normalSrc = p.replace(/\\/g, '/').toLowerCase()
    if (normalSrc.startsWith(normalDest + '/')) return p // already in dest
    const filename = p.replace(/\\/g, '/').split('/').pop()
    return settings.videoDirectory.replace(/[/\\]$/, '') + '\\' + filename
  }

  const destPaths = newPaths.map(destPath)
  const allCheckPaths = [...new Set([...newPaths, ...destPaths])]

  // Parse titles up front so we can check them against the DB too
  const parsedList = newPaths.map(p => parseFilename(p))
  const titlesToCheck = parsedList.map(parsed => parsed.title).filter(Boolean)

  const [dbPathMatches, dbTitleMatches] = await Promise.all([
    window.electron.ipcRenderer.invoke('db:videos:checkPaths', allCheckPaths),
    window.electron.ipcRenderer.invoke('db:videos:checkTitles', titlesToCheck),
  ])
  const dbPathMap = new Map(dbPathMatches.map(r => [r.local_video_path, r.id]))
  const dbTitleMap = new Map(dbTitleMatches.map(r => [r.title.toLowerCase().trim(), r.id]))

  for (let i = 0; i < newPaths.length; i++) {
    const p = newPaths[i]
    const parsed = parsedList[i]
    const basename = p.replace(/\\/g, '/').split('/').pop() || p
    const existingId = dbPathMap.get(p) || dbPathMap.get(destPaths[i])
      || dbTitleMap.get(parsed.title.toLowerCase().trim()) || null
    files.value.push({
      id: ++nextId,
      filePath: p,
      filename: basename,
      title: parsed.title,
      video_type: parsed.video_type,
      scene_number: parsed.scene_number,
      selected: !existingId,
      status: existingId ? 'duplicate' : 'pending',
      savedId: existingId || null,
      errorMsg: ''
    })
  }
}

function removeFile(id) {
  files.value = files.value.filter(f => f.id !== id)
}

function toggleAll(val) {
  files.value.forEach(f => { if (f.status === 'pending') f.selected = val })
}

// ── computed helpers ───────────────────────────────────────────────────────
const pendingFiles = computed(() => files.value.filter(f => f.status === 'pending'))
const selectedCount = computed(() => pendingFiles.value.filter(f => f.selected).length)
const doneCount = computed(() => files.value.filter(f => f.status === 'done').length)
const errorCount = computed(() => files.value.filter(f => f.status === 'error').length)
const duplicateCount = computed(() => files.value.filter(f => f.status === 'duplicate').length)
const allSelected = computed(() =>
  pendingFiles.value.length > 0 && pendingFiles.value.every(f => f.selected)
)

// ── save ───────────────────────────────────────────────────────────────────
const saving = ref(false)
const editingId = ref(null)
const showEditModal = ref(false)

// ── leave guard ────────────────────────────────────────────────────────────
const showLeaveConfirm = ref(false)
let pendingNavigation = null

const hasUnsavedFiles = computed(() =>
  files.value.some(f => f.status === 'pending' || f.status === 'saving')
)

onBeforeRouteLeave((_to, _from, next) => {
  if (!hasUnsavedFiles.value) { next(); return }
  pendingNavigation = next
  showLeaveConfirm.value = true
})

function confirmLeave() {
  showLeaveConfirm.value = false
  if (pendingNavigation) { pendingNavigation(); pendingNavigation = null }
}

function cancelLeave() {
  showLeaveConfirm.value = false
  if (pendingNavigation) { pendingNavigation(false); pendingNavigation = null }
}

function openEdit(file) {
  editingId.value = file.savedId
  showEditModal.value = true
}

async function addSelected() {
  const toAdd = files.value.filter(f => f.selected && f.status === 'pending')
  if (!toAdd.length) return
  saving.value = true

  for (const file of toAdd) {
    if (!file.title.trim()) {
      file.status = 'error'
      file.errorMsg = 'Title is required'
      continue
    }
    file.status = 'saving'
    try {
      let localPath = file.filePath

      // Copy to the configured video directory if the file isn't already there
      if (settings.videoDirectory) {
        const normalDest = settings.videoDirectory.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()
        const normalSrc = file.filePath.replace(/\\/g, '/').toLowerCase()
        if (!normalSrc.startsWith(normalDest + '/')) {
          try {
            localPath = await window.api.copyFileToDir(file.filePath, settings.videoDirectory)
          } catch {
            // Copy failed — keep original path so the record still saves
          }
        }
      }

      const created = await window.db.videos.create({
        title: file.title.trim(),
        video_type: file.video_type,
        local_video_path: localPath,
        scene_number: file.video_type === 'scene' && file.scene_number ? Number(file.scene_number) : null,
        is_published: 1,
      })
      file.savedId = created?.id || null
      file.status = 'done'
    } catch (e) {
      file.status = 'error'
      file.errorMsg = e?.message || 'Save failed'
    }
  }

  saving.value = false
  const done = files.value.filter(f => f.status === 'done').length
  if (done > 0) {
    toast.add(`Successfully added ${done} video${done !== 1 ? 's' : ''} to library. Click the pencil icon to edit details.`, 'success', 5000)
  }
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
          <h1 class="text-3xl font-bold italic font-serif">Bulk Add Media</h1>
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
            class="flex items-center gap-2 px-5 py-2.5 bg-[#0B3D91] hover:bg-[#0a357f] text-white text-sm font-semibold rounded-lg transition"
            @click="selectFiles"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Select Files
          </button>

          <template v-if="files.length">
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
              <span>{{ files.length }} file{{ files.length !== 1 ? 's' : '' }} loaded</span>
              <span v-if="doneCount" class="text-emerald-600 font-medium">{{ doneCount }} added</span>
              <span v-if="errorCount" class="text-red-500 font-medium">{{ errorCount }} failed</span>
              <span v-if="duplicateCount" class="text-amber-600 font-medium">{{ duplicateCount }} already in library</span>
            </div>
          </template>
        </div>

        <!-- Empty state -->
        <div v-if="!files.length" class="flex flex-col items-center justify-center py-24 text-gray-400">
          <svg class="w-16 h-16 mb-4 opacity-30" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
          </svg>
          <p class="text-lg font-medium">No files selected</p>
          <p class="text-sm mt-1">Click "Select Files" to pick multiple videos at once</p>
        </div>

        <!-- File table -->
        <div v-else class="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <!-- Table header -->
          <div class="grid grid-cols-[auto_1fr_160px_120px_72px] gap-4 items-center px-4 py-3 bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase tracking-wide">
            <input
              type="checkbox"
              :checked="allSelected"
              class="w-4 h-4 rounded accent-[#0B3D91] cursor-pointer"
              @change="toggleAll($event.target.checked)"
            />
            <span>Title</span>
            <span>Type</span>
            <span>Filename</span>
            <span></span>
          </div>

          <!-- Rows -->
          <div
            v-for="file in files"
            :key="file.id"
            class="grid grid-cols-[auto_1fr_160px_120px_72px] gap-4 items-center px-4 py-3 border-b border-gray-100 last:border-0 hover:bg-gray-50 transition"
            :class="{
              'bg-emerald-50 hover:bg-emerald-50': file.status === 'done',
              'bg-red-50 hover:bg-red-50': file.status === 'error',
              'bg-amber-50 hover:bg-amber-50': file.status === 'duplicate',
              'opacity-60': file.status === 'saving',
            }"
          >
            <!-- Checkbox / status icon -->
            <div class="flex items-center justify-center w-5">
              <svg v-if="file.status === 'done'" class="w-5 h-5 text-emerald-500" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
              <svg v-else-if="file.status === 'error'" class="w-5 h-5 text-red-500" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
              <svg v-else-if="file.status === 'saving'" class="w-5 h-5 text-[#0B3D91] animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path d="M4 12a8 8 0 018-8" />
              </svg>
              <svg v-else-if="file.status === 'duplicate'" class="w-5 h-5 text-amber-500" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
              <input
                v-else
                type="checkbox"
                v-model="file.selected"
                class="w-4 h-4 rounded accent-[#0B3D91] cursor-pointer"
              />
            </div>

            <!-- Title + filename -->
            <div class="min-w-0">
              <input
                v-if="file.status === 'pending'"
                v-model="file.title"
                type="text"
                class="w-full px-3 py-1.5 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] outline-none focus:border-[#0B3D91] transition"
                placeholder="Title"
              />
              <div v-else class="flex items-center gap-2 min-w-0">
                <p class="text-sm font-medium truncate">{{ file.title }}</p>
                <span v-if="file.status === 'duplicate'" class="shrink-0 px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-700 border border-amber-200">Already in library</span>
              </div>
              <p class="text-xs text-gray-400 truncate mt-0.5" :title="file.filename">{{ file.filename }}</p>
              <p v-if="file.status === 'error'" class="text-xs text-red-500 mt-0.5">{{ file.errorMsg }}</p>
            </div>

            <!-- Type toggle -->
            <div class="flex gap-1" v-if="file.status === 'pending'">
              <button
                class="px-2.5 py-1 text-xs font-semibold rounded-full transition border"
                :class="file.video_type === 'full' ? 'bg-[#0B3D91] border-[#0B3D91] text-white' : 'bg-transparent border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
                @click="file.video_type = 'full'; file.scene_number = ''"
              >Full</button>
              <button
                class="px-2.5 py-1 text-xs font-semibold rounded-full transition border"
                :class="file.video_type === 'scene' ? 'bg-violet-600 border-violet-500 text-white' : 'bg-transparent border-gray-200 text-gray-500 hover:border-violet-500'"
                @click="file.video_type = 'scene'"
              >Scene</button>
              <button
                class="px-2.5 py-1 text-xs font-semibold rounded-full transition border"
                :class="file.video_type === 'picture' ? 'bg-pink-600 border-pink-500 text-white' : 'bg-transparent border-gray-200 text-gray-500 hover:border-pink-500'"
                @click="file.video_type = 'picture'; file.scene_number = ''"
              >Pic</button>
            </div>
            <div v-else class="flex items-center">
              <span
                class="px-2.5 py-1 text-xs font-semibold rounded-full"
                :class="{
                  'bg-[#0B3D91]/10 text-[#0B3D91]': file.video_type === 'full',
                  'bg-violet-100 text-violet-700': file.video_type === 'scene',
                  'bg-pink-100 text-pink-700': file.video_type === 'picture',
                }"
              >{{ file.video_type === 'full' ? 'Full' : file.video_type === 'scene' ? 'Scene' : 'Pic' }}</span>
            </div>

            <!-- Filename (truncated path) -->
            <p class="text-xs text-gray-400 truncate hidden sm:block" :title="file.filePath">
              {{ file.filePath.replace(/\\/g, '/').split('/').slice(-2, -1)[0] || '' }}
            </p>

            <!-- Edit + Remove -->
            <div v-if="file.status !== 'saving'" class="flex items-center gap-1">
              <button
                v-if="(file.status === 'done' || file.status === 'duplicate') && file.savedId"
                class="p-1 text-gray-400 hover:text-[#0B3D91] transition rounded"
                title="Edit"
                @click="openEdit(file)"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" />
                </svg>
              </button>
              <button
                class="p-1 text-gray-300 hover:text-red-400 transition rounded"
                title="Remove"
                @click="removeFile(file.id)"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        <!-- Scene number hint -->
        <p v-if="files.some(f => f.video_type === 'scene')" class="mt-3 text-xs text-gray-400">
          Tip: scene numbers are auto-detected from filenames like <span class="font-mono">Performers, Title, Scene 4.mp4</span>. You can edit them after adding via Edit Media.
        </p>
      </div>
    </div>
  </div>

  <EditMediaModal
    :video-id="editingId"
    :show="showEditModal"
    @close="showEditModal = false"
    @saved="showEditModal = false"
  />

  <!-- Leave page confirmation -->
  <Teleport to="body">
    <div v-if="showLeaveConfirm" class="fixed inset-0 z-[600] flex items-center justify-center">
      <div class="fixed inset-0 bg-black/50" @click="cancelLeave" />
      <div class="relative z-10 bg-white rounded-2xl shadow-2xl p-8 max-w-md w-full mx-4">
        <div class="flex items-center gap-3 mb-4">
          <div class="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
            <svg class="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
            </svg>
          </div>
          <h3 class="text-lg font-bold text-[#111111]">Leave without uploading?</h3>
        </div>
        <p class="text-sm text-gray-500 mb-6">
          You have <span class="font-semibold text-[#111111]">{{ pendingFiles.length }} file{{ pendingFiles.length !== 1 ? 's' : '' }}</span> that {{ pendingFiles.length !== 1 ? 'have' : 'has' }} not been added to the library yet. If you leave now, your selection will be lost.
        </p>
        <div class="flex gap-3 justify-end">
          <button
            class="px-5 py-2 rounded-lg border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition"
            @click="cancelLeave"
          >Stay &amp; Continue</button>
          <button
            class="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-semibold transition"
            @click="confirmLeave"
          >Leave Anyway</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
