<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import TopBar from '../components/TopBar.vue'
import { useSettingsStore } from '../stores/settings.js'
import { useAuthStore } from '../stores/auth.js'
import { syncNow, startSyncOrchestrator, isOnline, isSyncing, lastSyncedAt, connectionOverride, setConnectionOverride } from '../services/syncOrchestrator.js'
import { syncProgress, fixLocalPaths, pushAllLocalToServer } from '../services/syncService.js'
import { useToastStore } from '../stores/toast.js'

const router = useRouter()
const settings = useSettingsStore()
const auth = useAuthStore()
const toast = useToastStore()

const backgroundImage = ref('')
const backgroundColor = ref('')
const globalBgColor = ref('')
const sidebarColor = ref('')
const cardColor = ref('')
const textColor = ref('')
const buttonColor = ref('')
const buttonTextColor = ref('')
const appTitle = ref('')
const welcomeMessage = ref('')
const userName = ref('')
const videoDirectory = ref('')
const imageDirectory = ref('')
const coverDirectory = ref('')
const apiBaseUrl = ref('http://localhost:8000/api/v1')
const darkMode = ref(false)
const serpApiKey = ref('')
const imgbbApiKey = ref('')
const scrappeyApiKey = ref('')

// Connect to Server
const connectMode = ref('login') // 'login' or 'register'
const connectEmail = ref('')
const connectPassword = ref('')
const connectFirstname = ref('')
const connectLastname = ref('')
const connectLoading = ref(false)
const connectMsg = ref('')
const connectMsgType = ref('error') // 'error' or 'success'
const isLocalUser = computed(() => auth.token === 'local-offline-token')
const isConnected = computed(() => auth.isAuthenticated && !isLocalUser.value)

const { ipcRenderer } = window.electron

onMounted(async () => {
  await settings.load()
  backgroundImage.value = settings.backgroundImage
  backgroundColor.value = settings.backgroundColor
  globalBgColor.value = settings.globalBgColor
  sidebarColor.value = settings.sidebarColor
  cardColor.value = settings.cardColor
  textColor.value = settings.textColor
  buttonColor.value = settings.buttonColor
  buttonTextColor.value = settings.buttonTextColor
  appTitle.value = settings.appTitle
  welcomeMessage.value = settings.welcomeMessage
  userName.value = settings.userName
  videoDirectory.value = settings.videoDirectory
  imageDirectory.value = settings.imageDirectory
  coverDirectory.value = settings.coverDirectory
  apiBaseUrl.value = settings.apiBaseUrl
  darkMode.value = settings.darkMode
  serpApiKey.value = settings.serpApiKey
  imgbbApiKey.value = settings.imgbbApiKey
  scrappeyApiKey.value = settings.scrappeyApiKey
})

const browseBackgroundImage = async () => {
  const path = await ipcRenderer.invoke('select-file', [
    { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }
  ])
  if (path) backgroundImage.value = path
}

const browseVideoDirectory = async () => {
  const path = await ipcRenderer.invoke('select-directory')
  if (path) videoDirectory.value = path
}

const browseImageDirectory = async () => {
  const path = await ipcRenderer.invoke('select-directory')
  if (path) imageDirectory.value = path
}

const browseCoverDirectory = async () => {
  const path = await ipcRenderer.invoke('select-directory')
  if (path) coverDirectory.value = path
}

const handleConnect = async () => {
  if (!connectEmail.value.trim() || !connectPassword.value.trim()) {
    connectMsg.value = 'Email and password are required'
    connectMsgType.value = 'error'
    return
  }
  connectLoading.value = true
  connectMsg.value = ''

  try {
    let result
    if (connectMode.value === 'register') {
      if (!connectFirstname.value.trim()) {
        connectMsg.value = 'First name is required'
        connectMsgType.value = 'error'
        connectLoading.value = false
        return
      }
      result = await auth.register({
        firstname: connectFirstname.value.trim(),
        lastname: connectLastname.value.trim(),
        email: connectEmail.value.trim(),
        password: connectPassword.value.trim(),
        password_confirmation: connectPassword.value.trim()
      })
    } else {
      result = await auth.login(connectEmail.value.trim(), connectPassword.value.trim())
    }

    if (result.success) {
      // Save credentials so init() auto-logins on every subsequent startup
      await window.db.settings.set('auth_email', connectEmail.value.trim())
      await window.db.settings.set('auth_password', connectPassword.value.trim())
      settings.authEmail = connectEmail.value.trim()
      settings.authPassword = connectPassword.value.trim()

      connectMsg.value = 'Connected! Syncing your data...'
      connectMsgType.value = 'success'
      startSyncOrchestrator()
      await syncNow()
      toast.add('Connected and synced successfully!', 'success')
      connectMsg.value = ''
      connectEmail.value = ''
      connectPassword.value = ''
      connectFirstname.value = ''
      connectLastname.value = ''
    } else {
      connectMsg.value = result.message
      connectMsgType.value = 'error'
      toast.add(result.message || 'Connection failed.', 'error')
    }
  } catch {
    connectMsg.value = 'Connection failed. Check your API URL and try again.'
    connectMsgType.value = 'error'
    toast.add('Connection failed. Check your API URL and try again.', 'error')
  } finally {
    connectLoading.value = false
  }
}

function toggleDarkMode() {
  darkMode.value = !darkMode.value
  settings.darkMode = darkMode.value  // apply immediately
}

const save = async () => {
  settings.backgroundImage = backgroundImage.value
  settings.backgroundColor = backgroundColor.value
  settings.globalBgColor = globalBgColor.value
  settings.sidebarColor = sidebarColor.value
  settings.cardColor = cardColor.value
  settings.textColor = textColor.value
  settings.buttonColor = buttonColor.value
  settings.buttonTextColor = buttonTextColor.value
  settings.appTitle = appTitle.value
  settings.welcomeMessage = welcomeMessage.value
  settings.userName = userName.value
  settings.videoDirectory = videoDirectory.value
  settings.imageDirectory = imageDirectory.value
  settings.coverDirectory = coverDirectory.value
  settings.apiBaseUrl = apiBaseUrl.value
  settings.darkMode = darkMode.value
  settings.serpApiKey = serpApiKey.value
  settings.imgbbApiKey = imgbbApiKey.value
  settings.scrappeyApiKey = scrappeyApiKey.value
  await settings.save()
  toast.add('Settings saved!', 'success')
  router.push({ name: 'Home' })
}

const cancel = () => {
  router.back()
}

const handleSyncNow = async () => {
  const result = await syncNow()
  if (!result) toast.add('Cannot sync while offline', 'warning')
  else toast.add('Sync completed!', 'success')
}

const forceFullResync = async () => {
  if (!confirm('This will re-download all data from the server to fix missing links (performers, etc.). Continue?')) return
  await window.db.syncQueue.clearSyncMeta()
  toast.add('Sync reset. Starting full re-sync...', 'info')
  const result = await syncNow()
  if (!result) toast.add('Cannot sync while offline', 'warning')
  else toast.add('Full re-sync complete!', 'success')
}

const uploadLocalLibrary = async () => {
  if (!confirm('This will upload all your local data (categories, studios, performers, videos) to the server. Video files will NOT be uploaded — only metadata. Continue?')) return
  await pushAllLocalToServer()
  toast.add('Local library uploaded to server!', 'success')
}

const updatingPaths = ref(false)
const updatePathsResult = ref(null)

// Filter Value Manager
const filterCategories = [
  { key: 'location', label: 'Location', type: 'media' },
  { key: 'distributor', label: 'Distributor', type: 'media' },
  { key: 'topic', label: 'Topic', type: 'media' },
  { key: 'clothing', label: 'Clothing', type: 'media' },
  { key: 'keywords', label: 'Keywords', type: 'media' },
  { key: 'country_of_origin', label: 'Country', type: 'media' },
  { key: 'cast_scene', label: 'Cast', type: 'media' },
  { key: 'cumshot_location', label: 'Cumshot', type: 'media' },
  { key: 'year_of_production', label: 'Year of Production', type: 'video_year' },
  { key: 'studio', label: 'Production Studio', type: 'studio' },
  { key: 'hair_color', label: 'Hair Color', type: 'performer' },
  { key: 'ethnicity', label: 'Ethnicity', type: 'performer' },
  { key: 'breast_size', label: 'Breast Size', type: 'performer' },
  { key: 'tattoos_desc', label: 'Tattoo', type: 'performer_csv' },
  { key: 'piercings_desc', label: 'Piercing', type: 'performer_csv' },
  { key: 'birthdate', label: 'Birthday', type: 'performer_field' },
  { key: 'career_start', label: 'Career Start Year', type: 'performer_field' },
  { key: 'career_end', label: 'Career End Year', type: 'performer_field' },
]
const activeFilterCat = ref('location')
const filterValues = ref([])
const filterSearch = ref('')
const filterLoading = ref(false)
const editingValue = ref(null) // { old: string, new: string }
const deletingValue = ref(null) // value string pending confirmation
const showDeleteAllConfirm = ref(false)
const deletingAll = ref(false)

const filteredValues = computed(() => {
  const q = filterSearch.value.trim().toLowerCase()
  if (!q) return filterValues.value
  return filterValues.value.filter(v => v.toLowerCase().includes(q))
})

const activeCatMeta = computed(() => filterCategories.find(c => c.key === activeFilterCat.value))
const isYearField = computed(() => activeFilterCat.value === 'career_start' || activeFilterCat.value === 'career_end')
const currentYear = new Date().getFullYear()
const YEAR_OPTIONS = Array.from({ length: currentYear - 1969 }, (_, i) => String(currentYear - i))

async function loadFilterValues() {
  filterLoading.value = true
  editingValue.value = null
  deletingValue.value = null
  filterSearch.value = ''
  try {
    const cat = activeCatMeta.value
    if (cat?.type === 'performer_csv') {
      filterValues.value = await window.db.performers.getDistinctCsvAttributeValues(cat.key)
    } else if (cat?.type === 'performer') {
      filterValues.value = await window.db.performers.getDistinctAttributeValues(cat.key)
    } else if (cat?.type === 'performer_field') {
      filterValues.value = await window.db.performers.getDistinctFieldValues(cat.key)
    } else if (cat?.type === 'video_year') {
      filterValues.value = await window.db.videos.getDistinctProductionYears()
    } else if (cat?.type === 'studio') {
      filterValues.value = await window.db.studios.getDistinctNames()
    } else if (activeFilterCat.value === 'keywords') {
      filterValues.value = await window.db.videos.getDistinctKeywords()
    } else {
      filterValues.value = await window.db.videos.getDistinctValues(activeFilterCat.value)
    }
  } catch { filterValues.value = [] }
  filterLoading.value = false
}

watch(activeFilterCat, loadFilterValues)

async function saveRename() {
  if (!editingValue.value) return
  const { old: oldVal, new: newVal } = editingValue.value
  if (!newVal.trim() || newVal.trim() === oldVal) { editingValue.value = null; return }
  try {
    const cat = activeCatMeta.value
    if (cat?.type === 'performer_csv') {
      await window.db.performers.renameCsvAttributeValue(cat.key, oldVal, newVal.trim())
    } else if (cat?.type === 'performer') {
      await window.db.performers.renameAttributeValue(cat.key, oldVal, newVal.trim())
    } else if (cat?.type === 'performer_field') {
      await window.db.performers.renameFieldValue(cat.key, oldVal, newVal.trim())
    } else if (cat?.type === 'video_year') {
      await window.db.videos.renameProductionYear(oldVal, newVal.trim())
    } else if (cat?.type === 'studio') {
      await window.db.studios.renameByName(oldVal, newVal.trim())
    } else if (activeFilterCat.value === 'keywords') {
      await window.db.videos.renameKeyword(oldVal, newVal.trim())
    } else {
      await window.db.videos.renameFilterValue(activeFilterCat.value, oldVal, newVal.trim())
    }
    toast.add('Value renamed.', 'success')
  } catch { toast.add('Rename failed.', 'error') }
  editingValue.value = null
  await loadFilterValues()
}

async function confirmDelete(value) {
  try {
    const cat = activeCatMeta.value
    if (cat?.type === 'performer_csv') {
      await window.db.performers.deleteCsvAttributeValue(cat.key, value)
    } else if (cat?.type === 'performer') {
      await window.db.performers.deleteAttributeValue(cat.key, value)
    } else if (cat?.type === 'performer_field') {
      await window.db.performers.deleteFieldValue(cat.key, value)
    } else if (cat?.type === 'video_year') {
      await window.db.videos.deleteProductionYear(value)
    } else if (cat?.type === 'studio') {
      await window.db.studios.deleteByName(value)
    } else if (activeFilterCat.value === 'keywords') {
      await window.db.videos.deleteKeyword(value)
    } else {
      await window.db.videos.deleteFilterValue(activeFilterCat.value, value)
    }
    toast.add('Value removed.', 'success')
  } catch { toast.add('Delete failed.', 'error') }
  deletingValue.value = null
  await loadFilterValues()
}

async function deleteAllValues() {
  deletingAll.value = true
  try {
    const cat = activeCatMeta.value
    for (const val of filterValues.value) {
      if (cat?.type === 'performer_csv') {
        await window.db.performers.deleteCsvAttributeValue(cat.key, val)
      } else if (cat?.type === 'performer') {
        await window.db.performers.deleteAttributeValue(cat.key, val)
      } else if (cat?.type === 'performer_field') {
        await window.db.performers.deleteFieldValue(cat.key, val)
      } else if (cat?.type === 'video_year') {
        await window.db.videos.deleteProductionYear(val)
      } else if (cat?.type === 'studio') {
        await window.db.studios.deleteByName(val)
      } else if (activeFilterCat.value === 'keywords') {
        await window.db.videos.deleteKeyword(val)
      } else {
        await window.db.videos.deleteFilterValue(activeFilterCat.value, val)
      }
    }
    toast.add('All values deleted.', 'success')
  } catch { toast.add('Delete failed.', 'error') }
  showDeleteAllConfirm.value = false
  deletingAll.value = false
  await loadFilterValues()
}

async function updateAllPaths() {
  const vDir = videoDirectory.value
  const iDir = imageDirectory.value
  const cDir = coverDirectory.value
  if (!vDir && !iDir && !cDir) {
    toast.add('Please set at least one directory first.', 'warning')
    return
  }
  // Save directories first so they persist
  settings.videoDirectory = vDir
  settings.imageDirectory = iDir
  settings.coverDirectory = cDir
  await settings.save()

  updatingPaths.value = true
  updatePathsResult.value = null
  const logLines = []
  try {
    let videoCount = 0
    let perfCount = 0
    await fixLocalPaths(vDir, iDir, (msg) => {
      logLines.push(msg)
      const mv = msg.match(/Local paths fixed: (\d+) videos updated/)
      if (mv) videoCount = parseInt(mv[1])
      const mp = msg.match(/Performer images fixed: (\d+) performers updated/)
      if (mp) perfCount = parseInt(mp[1])
    }, cDir)
    updatePathsResult.value = `Done — ${videoCount} video paths, ${perfCount} performer images updated`
    console.log('[UpdateAllPaths]\n' + logLines.join('\n'))
    toast.add('Paths updated successfully!', 'success')
  } catch (e) {
    console.error('[UpdateAllPaths] error:', e)
    updatePathsResult.value = `Error: ${e.message}`
    toast.add('Failed to update paths.', 'error')
  } finally {
    updatingPaths.value = false
  }
}
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar />

    <div class="flex-1 flex flex-col overflow-hidden">
      <TopBar title="Settings" :show-back="true" />

      <div class="flex-1 overflow-y-auto px-8 py-8">
        <div class="max-w-2xl mx-auto space-y-8">

          <!-- Theme -->
          <!-- <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Theme</label>
            <div class="flex items-center gap-4">
              <svg class="w-5 h-5 shrink-0" :class="darkMode ? 'text-gray-400' : 'text-amber-500'" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2a1 1 0 011 1v1a1 1 0 01-2 0V3a1 1 0 011-1zm6.364 2.636a1 1 0 010 1.414l-.707.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM21 11a1 1 0 010 2h-1a1 1 0 010-2h1zM17.657 17.657a1 1 0 01-1.414 0l-.707-.707a1 1 0 011.414-1.414l.707.707a1 1 0 010 1.414zM12 20a1 1 0 011 1v1a1 1 0 01-2 0v-1a1 1 0 011-1zM6.343 17.657a1 1 0 010-1.414l.707-.707A1 1 0 118.464 16.95l-.707.707a1 1 0 01-1.414 0zM4 11a1 1 0 010 2H3a1 1 0 010-2h1zm2.343-5.657a1 1 0 011.414 0l.707.707A1 1 0 118.05 7.464l-.707-.707a1 1 0 010-1.414zM12 7a5 5 0 100 10A5 5 0 0012 7z"/>
              </svg>

              <button
                type="button"
                class="relative w-14 h-7 rounded-full transition-colors duration-300 focus:outline-none shrink-0"
                :class="darkMode ? 'bg-[#0B3D91]' : 'bg-gray-200'"
                @click="toggleDarkMode"
              >
                <span
                  class="absolute top-0.5 left-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform duration-300"
                  :class="darkMode ? 'translate-x-7' : 'translate-x-0'"
                />
              </button>

              <svg class="w-5 h-5 shrink-0" :class="darkMode ? 'text-[#0B3D91]' : 'text-gray-400'" fill="currentColor" viewBox="0 0 24 24">
                <path d="M21 12.79A9 9 0 1111.21 3a7 7 0 009.79 9.79z"/>
              </svg>

              <span class="text-sm font-medium text-[#111111]">{{ darkMode ? 'Dark' : 'Light' }}</span>
            </div>
          </div> -->

          <!-- Divider -->
          <div class="border-t border-gray-200" />

          <!-- Background -->
          <div class="space-y-3">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Background</label>

            <!-- Preview strip -->
            <div
              class="w-full h-10 rounded-lg border border-gray-200 overflow-hidden"
              :style="backgroundImage
                ? { backgroundImage: `url('${backgroundImage}')`, backgroundSize: 'cover', backgroundPosition: 'center' }
                : { backgroundColor: backgroundColor || '#f8f9ff' }"
            />

            <!-- Image row -->
            <div class="flex gap-3 items-center">
              <span class="text-xs text-gray-400 w-12 shrink-0">Image</span>
              <input
                v-model="backgroundImage"
                type="text"
                readonly
                placeholder="No file selected"
                class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
              />
              <button
                class="px-4 py-2 bg-[#0B3D91]/80 hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg border border-gray-100 transition shrink-0"
                @click="browseBackgroundImage"
              >Browse</button>
              <button
                v-if="backgroundImage"
                class="px-3 py-2 bg-red-900/30 hover:bg-red-800/40 text-red-400 text-sm rounded-lg border border-red-800/30 transition shrink-0"
                @click="backgroundImage = ''"
              >Clear</button>
            </div>

            <!-- Color row -->
            <div class="flex gap-3 items-center">
              <span class="text-xs text-gray-400 w-12 shrink-0">Color</span>
              <div class="flex items-center gap-3 flex-1">
                <input
                  v-model="backgroundColor"
                  type="color"
                  class="w-10 h-10 rounded-lg cursor-pointer border border-gray-200 bg-transparent p-0.5"
                  :disabled="!!backgroundImage"
                  :title="backgroundImage ? 'Clear image first to use color' : 'Pick background color'"
                />
                <input
                  v-model="backgroundColor"
                  type="text"
                  placeholder="#f8f9ff"
                  :disabled="!!backgroundImage"
                  class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91] disabled:opacity-40"
                />
                <button
                  v-if="backgroundColor"
                  class="px-3 py-2 bg-red-900/30 hover:bg-red-800/40 text-red-400 text-sm rounded-lg border border-red-800/30 transition shrink-0"
                  :disabled="!!backgroundImage"
                  @click="backgroundColor = ''"
                >Clear</button>
              </div>
            </div>

            <p v-if="backgroundImage" class="text-xs text-amber-400/60">Image is active — clear it to use a color instead.</p>
          </div>

          <!-- Divider -->
          <div class="border-t border-gray-200" />

          <!-- Colors -->
          <div class="space-y-4">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Colors</label>

            <!-- Preview row -->
            <div class="flex gap-3 p-4 rounded-xl border border-gray-200 items-center"
              :style="{ backgroundColor: globalBgColor || '#f8f9ff' }">
              <div class="flex-1 p-2 rounded-lg" :style="{ backgroundColor: cardColor || '#ffffff' }">
                <span class="text-sm font-medium" :style="{ color: textColor || '#111111' }">Sample text on card</span>
              </div>
              <button
                class="px-4 py-1.5 rounded-lg text-sm font-semibold shrink-0"
                :style="{ backgroundColor: buttonColor || '#0B3D91', color: buttonTextColor || '#ffffff' }"
              >Button</button>
            </div>

            <!-- Global Background Color -->
            <div class="space-y-1">
              <label class="block text-xs text-gray-400">Global Background Color</label>
              <div class="flex items-center gap-3">
                <input
                  v-model="globalBgColor"
                  type="color"
                  class="w-10 h-10 rounded-lg cursor-pointer border border-gray-200 bg-transparent p-0.5 shrink-0"
                />
                <input
                  v-model="globalBgColor"
                  type="text"
                  placeholder="#ffffff"
                  class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
                />
                <button
                  v-if="globalBgColor"
                  class="px-3 py-2 bg-red-900/30 hover:bg-red-800/40 text-red-400 text-sm rounded-lg border border-red-800/30 transition shrink-0"
                  @click="globalBgColor = ''"
                >Clear</button>
              </div>
            </div>

            <!-- Sidebar Color -->
            <div class="space-y-1">
              <label class="block text-xs text-gray-400">Sidebar Color</label>
              <div class="flex items-center gap-3">
                <input
                  v-model="sidebarColor"
                  type="color"
                  class="w-10 h-10 rounded-lg cursor-pointer border border-gray-200 bg-transparent p-0.5 shrink-0"
                />
                <input
                  v-model="sidebarColor"
                  type="text"
                  placeholder="#F8F9FF"
                  class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
                />
                <button
                  v-if="sidebarColor"
                  class="px-3 py-2 bg-red-900/30 hover:bg-red-800/40 text-red-400 text-sm rounded-lg border border-red-800/30 transition shrink-0"
                  @click="sidebarColor = ''"
                >Clear</button>
              </div>
            </div>

            <!-- Card / Panel Color -->
            <div class="space-y-1">
              <label class="block text-xs text-gray-400">Card / Panel Color <span class="text-gray-300">(cards, modals, inputs)</span></label>
              <div class="flex items-center gap-3">
                <input
                  v-model="cardColor"
                  type="color"
                  class="w-10 h-10 rounded-lg cursor-pointer border border-gray-200 bg-transparent p-0.5 shrink-0"
                />
                <input
                  v-model="cardColor"
                  type="text"
                  placeholder="#ffffff"
                  class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
                />
                <button
                  v-if="cardColor"
                  class="px-3 py-2 bg-red-900/30 hover:bg-red-800/40 text-red-400 text-sm rounded-lg border border-red-800/30 transition shrink-0"
                  @click="cardColor = ''"
                >Clear</button>
              </div>
            </div>

            <!-- Text Color -->
            <div class="space-y-1">
              <label class="block text-xs text-gray-400">Text Color <span class="text-gray-300">(main text + labels)</span></label>
              <div class="flex items-center gap-3">
                <input
                  v-model="textColor"
                  type="color"
                  class="w-10 h-10 rounded-lg cursor-pointer border border-gray-200 bg-transparent p-0.5 shrink-0"
                />
                <input
                  v-model="textColor"
                  type="text"
                  placeholder="#111111"
                  class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
                />
                <button
                  v-if="textColor"
                  class="px-3 py-2 bg-red-900/30 hover:bg-red-800/40 text-red-400 text-sm rounded-lg border border-red-800/30 transition shrink-0"
                  @click="textColor = ''"
                >Clear</button>
              </div>
            </div>

            <!-- Button Color -->
            <div class="space-y-1">
              <label class="block text-xs text-gray-400">Primary Color <span class="text-gray-300">(buttons, sidebar, accents)</span></label>
              <div class="flex items-center gap-3">
                <input
                  v-model="buttonColor"
                  type="color"
                  class="w-10 h-10 rounded-lg cursor-pointer border border-gray-200 bg-transparent p-0.5 shrink-0"
                />
                <input
                  v-model="buttonColor"
                  type="text"
                  placeholder="#0B3D91"
                  class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
                />
                <button
                  v-if="buttonColor"
                  class="px-3 py-2 bg-red-900/30 hover:bg-red-800/40 text-red-400 text-sm rounded-lg border border-red-800/30 transition shrink-0"
                  @click="buttonColor = ''"
                >Clear</button>
              </div>
            </div>

            <!-- Button Text Color -->
            <div class="space-y-1">
              <label class="block text-xs text-gray-400">Primary Text Color <span class="text-gray-300">(text on primary-colored elements)</span></label>
              <div class="flex items-center gap-3">
                <input
                  v-model="buttonTextColor"
                  type="color"
                  class="w-10 h-10 rounded-lg cursor-pointer border border-gray-200 bg-transparent p-0.5 shrink-0"
                />
                <input
                  v-model="buttonTextColor"
                  type="text"
                  placeholder="#ffffff"
                  class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
                />
                <button
                  v-if="buttonTextColor"
                  class="px-3 py-2 bg-red-900/30 hover:bg-red-800/40 text-red-400 text-sm rounded-lg border border-red-800/30 transition shrink-0"
                  @click="buttonTextColor = ''"
                >Clear</button>
              </div>
            </div>
          </div>

          <!-- User Name -->
          <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">User Name</label>
            <input
              v-model="userName"
              type="text"
              placeholder="Enter your name..."
              class="w-full bg-white border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
            />
            <p class="text-xs text-gray-400">This name will appear on the welcome screen when the app starts.</p>
          </div>

          <!-- App Title -->
          <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">App Title</label>
            <input
              v-model="appTitle"
              type="text"
              placeholder="e.g. My Private Collection"
              class="w-full bg-white border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
            />
            <p class="text-xs text-gray-400">Displayed above the welcome message on the home screen.</p>
          </div>

          <!-- Welcome Message -->
          <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Welcome Message</label>
            <input
              v-model="welcomeMessage"
              type="text"
              placeholder="Enter welcome message..."
              class="w-full bg-white border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
            />
          </div>

          <!-- Divider -->
          <div class="border-t border-gray-200" />

          <!-- Select Video Directory -->
          <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Select Video Directory</label>
            <div class="flex gap-3">
              <input
                v-model="videoDirectory"
                type="text"
                readonly
                placeholder="No directory selected"
                class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
              />
              <button
                class="px-5 py-2.5 bg-[#0B3D91]/80 hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg border border-gray-100 transition"
                @click="browseVideoDirectory"
              >
                Browse
              </button>
            </div>
          </div>

          <!-- Select Image Directory -->
          <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Select Image Directory</label>
            <div class="flex gap-3">
              <input
                v-model="imageDirectory"
                type="text"
                readonly
                placeholder="No directory selected"
                class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
              />
              <button
                class="px-5 py-2.5 bg-[#0B3D91]/80 hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg border border-gray-100 transition"
                @click="browseImageDirectory"
              >
                Browse
              </button>
            </div>
          </div>

          <!-- Select Cover Directory -->
          <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Select Cover Directory</label>
            <p class="text-xs text-gray-400">Folder containing cover images for media and performer headshots</p>
            <div class="flex gap-3">
              <input
                v-model="coverDirectory"
                type="text"
                readonly
                placeholder="No directory selected"
                class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
              />
              <button
                class="px-5 py-2.5 bg-[#0B3D91]/80 hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg border border-gray-100 transition"
                @click="browseCoverDirectory"
              >
                Browse
              </button>
            </div>
          </div>

          <!-- SerpAPI Key -->
          <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">SerpAPI Key</label>
            <p class="text-xs text-gray-400">Used for reverse image search (Google Lens). Get your key at serpapi.com</p>
            <input
              v-model="serpApiKey"
              type="password"
              placeholder="Enter your SerpAPI key..."
              class="w-full bg-white border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
            />
          </div>

          <!-- imgbb API Key -->
          <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">imgbb API Key</label>
            <p class="text-xs text-gray-400">Required for Media Identifier — free key at api.imgbb.com (sign up → API)</p>
            <input
              v-model="imgbbApiKey"
              type="password"
              placeholder="Enter your imgbb API key..."
              class="w-full bg-white border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
            />
          </div>

          <!-- Scrappey API Key (hidden) -->

          <!-- Update All Local Paths -->
          <div class="flex items-center justify-between bg-white border border-gray-200 rounded-xl px-5 py-4">
            <div>
              <p class="text-sm font-semibold text-[#1a3a6e]">Update All Local Paths</p>
              <p class="text-xs text-gray-400 mt-0.5">
                Scan the directories above and auto-link all videos &amp; thumbnails by filename.
                Replaces "Find in Library" for every video at once.
              </p>
              <p v-if="updatePathsResult" class="text-xs text-green-600 font-medium mt-1">✓ {{ updatePathsResult }}</p>
            </div>
            <button
              class="ml-6 shrink-0 flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition"
              :disabled="updatingPaths"
              @click="updateAllPaths"
            >
              <svg v-if="updatingPaths" class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
              </svg>
              <svg v-else class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              {{ updatingPaths ? 'Scanning...' : 'Update All Paths' }}
            </button>
          </div>

          <!-- Divider -->
          <div class="border-t border-gray-200" />

          <!-- Sync Status -->
          <div class="space-y-2">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Sync Status</label>
            <div class="flex items-center gap-4 bg-white border border-gray-200 rounded-lg px-4 py-3">
              <div class="flex items-center gap-2">
                <span
                  class="w-2.5 h-2.5 rounded-full"
                  :class="isOnline ? 'bg-green-400' : 'bg-red-400'"
                />
                <span class="text-sm text-[#111111]">{{ isOnline ? 'Online' : 'Offline' }}</span>
                <span v-if="connectionOverride !== null" class="text-xs px-1.5 py-0.5 rounded bg-amber-800/40 text-amber-300 border border-amber-700/30">Manual</span>
              </div>
              <span v-if="lastSyncedAt" class="text-xs text-gray-400">
                Last synced: {{ new Date(lastSyncedAt).toLocaleString() }}
              </span>
              <div class="flex-1" />
              <button
                class="px-4 py-1.5 bg-[#0B3D91]/80 hover:bg-[#0B3D91]/90 text-white text-xs font-semibold rounded-lg transition disabled:opacity-40"
                :disabled="!isOnline || isSyncing"
                @click="handleSyncNow"
              >
                {{ isSyncing ? 'Syncing...' : 'Sync Now' }}
              </button>
            </div>

            <!-- Connection Override -->
            <div class="flex items-center gap-2 pt-1">
              <span class="text-xs text-gray-400 shrink-0">Override:</span>
              <div class="flex gap-1.5">
                <button
                  class="px-3 py-1 text-xs font-semibold rounded-lg border transition"
                  :class="connectionOverride === null
                    ? 'bg-[#0B3D91] border-[#0B3D91] text-white'
                    : 'bg-transparent border-gray-200 text-gray-400 hover:text-[#111111] hover:border-[#0B3D91]'"
                  @click="setConnectionOverride(null)"
                >Auto</button>
                <button
                  v-if="isOnline || connectionOverride !== null"
                  class="px-3 py-1 text-xs font-semibold rounded-lg border transition"
                  :class="connectionOverride === true
                    ? 'bg-green-700 border-green-600 text-white'
                    : 'bg-transparent border-gray-200 text-gray-400 hover:text-[#111111] hover:border-green-700/60'"
                  @click="setConnectionOverride(true)"
                >Force Online</button>
                <button
                  class="px-3 py-1 text-xs font-semibold rounded-lg border transition"
                  :class="connectionOverride === false
                    ? 'bg-[#B00020] border-red-700 text-white'
                    : 'bg-transparent border-gray-200 text-gray-400 hover:text-[#111111] hover:border-red-800/60'"
                  @click="setConnectionOverride(false)"
                >Force Offline</button>
              </div>
            </div>
          </div>

          <!-- Divider -->
          <div class="border-t border-gray-200" />

          <!-- Connect to Server -->
          <div class="space-y-4">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Connect to Server</label>

            <!-- Already connected -->
            <div v-if="isConnected" class="bg-white border border-gray-200 rounded-lg px-4 py-4 space-y-2">
              <div class="flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full bg-green-400" />
                <span class="text-sm text-green-300 font-medium">Connected to server</span>
              </div>
              <p class="text-xs text-gray-500">
                Logged in as <span class="text-[#111111] font-medium">{{ auth.user?.email }}</span>
              </p>
            </div>

            <!-- Not connected / local user -->
            <div v-else class="bg-white border border-gray-200 rounded-lg px-5 py-5 space-y-4">
              <p class="text-xs text-gray-500">
                Link your local account to the server to sync your data across devices.
              </p>

              <!-- Toggle login/register -->
              <div class="flex gap-2">
                <button
                  class="px-4 py-1.5 text-xs font-semibold rounded-lg transition"
                  :class="connectMode === 'login'
                    ? 'bg-[#0B3D91] text-white'
                    : 'bg-gray-100 text-gray-500 hover:bg-[#0B3D91]/80 hover:text-white'"
                  @click="connectMode = 'login'"
                >
                  Login
                </button>
                <button
                  class="px-4 py-1.5 text-xs font-semibold rounded-lg transition"
                  :class="connectMode === 'register'
                    ? 'bg-[#0B3D91] text-white'
                    : 'bg-gray-100 text-gray-500 hover:bg-[#0B3D91]/80 hover:text-white'"
                  @click="connectMode = 'register'"
                >
                  Register
                </button>
              </div>

              <!-- Register fields -->
              <div v-if="connectMode === 'register'" class="flex gap-3">
                <input
                  v-model="connectFirstname"
                  type="text"
                  placeholder="First name"
                  class="flex-1 bg-[#F0F4FF] border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
                />
                <input
                  v-model="connectLastname"
                  type="text"
                  placeholder="Last name"
                  class="flex-1 bg-[#F0F4FF] border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
                />
              </div>

              <input
                v-model="connectEmail"
                type="email"
                placeholder="Email"
                class="w-full bg-[#F0F4FF] border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
              />
              <input
                v-model="connectPassword"
                type="password"
                placeholder="Password"
                class="w-full bg-[#F0F4FF] border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
              />

              <p v-if="connectMsg" class="text-xs" :class="connectMsgType === 'success' ? 'text-green-400' : 'text-red-400'">
                {{ connectMsg }}
              </p>

              <button
                :disabled="connectLoading || !isOnline"
                class="px-6 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition disabled:opacity-40"
                @click="handleConnect"
              >
                {{ connectLoading ? 'Connecting...' : (connectMode === 'register' ? 'Register & Connect' : 'Login & Connect') }}
              </button>

              <p v-if="!isOnline" class="text-xs text-red-400/70">You must be online to connect to the server.</p>
            </div>
          </div>

          <!-- Divider -->
          <div class="border-t border-gray-200" />

          <!-- Manage Filter Values -->
          <div class="space-y-4">
            <label class="block text-sm font-semibold text-[#1a3a6e]">Manage Filter Values</label>
            <p class="text-xs text-gray-400">Fix typos, remove duplicates, or delete misplaced filter values across all media and performer records.</p>

            <!-- Category tabs -->
            <div class="space-y-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-12 shrink-0">Media</span>
                <button
                  v-for="cat in filterCategories.filter(c => c.type === 'media' || c.type === 'video_year' || c.type === 'studio')"
                  :key="cat.key"
                  class="px-3 py-1 text-xs font-semibold rounded-full border transition"
                  :class="activeFilterCat === cat.key
                    ? 'bg-[#0B3D91] border-[#0B3D91] text-white'
                    : 'bg-white border-gray-200 text-gray-500 hover:border-[#0B3D91] hover:text-[#0B3D91]'"
                  @click="activeFilterCat = cat.key; loadFilterValues(); showDeleteAllConfirm = false"
                >{{ cat.label }}</button>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[10px] font-bold uppercase tracking-widest text-gray-400 w-12 shrink-0">Perf.</span>
                <button
                  v-for="cat in filterCategories.filter(c => c.type === 'performer' || c.type === 'performer_csv' || c.type === 'performer_field')"
                  :key="cat.key"
                  class="px-3 py-1 text-xs font-semibold rounded-full border transition"
                  :class="activeFilterCat === cat.key
                    ? 'bg-[#0B3D91] border-[#0B3D91] text-white'
                    : 'bg-white border-gray-200 text-gray-500 hover:border-[#0B3D91] hover:text-[#0B3D91]'"
                  @click="activeFilterCat = cat.key; loadFilterValues(); showDeleteAllConfirm = false"
                >{{ cat.label }}</button>
              </div>
            </div>

            <!-- Search + Delete All -->
            <div class="flex items-center gap-2">
              <input
                v-model="filterSearch"
                type="text"
                :placeholder="`Search ${filterCategories.find(c => c.key === activeFilterCat)?.label ?? ''} values...`"
                class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
              />
              <template v-if="showDeleteAllConfirm">
                <span class="text-xs text-gray-500 shrink-0">Delete all {{ filterValues.length }} values?</span>
                <button
                  class="px-3 py-2 text-xs font-semibold bg-red-500 hover:bg-red-600 text-white rounded-lg transition shrink-0"
                  :disabled="deletingAll"
                  @click="deleteAllValues"
                >{{ deletingAll ? '…' : 'Yes, Delete All' }}</button>
                <button
                  class="px-3 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg transition shrink-0"
                  @click="showDeleteAllConfirm = false"
                >Cancel</button>
              </template>
              <button
                v-else-if="filterValues.length > 0"
                class="px-3 py-2 text-xs font-semibold border border-red-300 text-red-400 rounded-lg hover:bg-red-500 hover:text-white transition shrink-0"
                @click="showDeleteAllConfirm = true"
              >Delete All</button>
            </div>

            <!-- List -->
            <div class="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <!-- Loading -->
              <div v-if="filterLoading" class="flex items-center justify-center py-8">
                <svg class="w-5 h-5 animate-spin text-[#0B3D91]" fill="none" viewBox="0 0 24 24">
                  <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                  <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                </svg>
              </div>

              <!-- Empty -->
              <div v-else-if="filteredValues.length === 0" class="py-8 text-center text-sm text-gray-400">
                {{ filterValues.length === 0 ? 'No values found for this category.' : 'No matches.' }}
              </div>

              <!-- Value rows -->
              <div v-else class="divide-y divide-gray-100 max-h-72 overflow-y-auto">
                <div
                  v-for="val in filteredValues"
                  :key="val"
                  class="flex items-center gap-3 px-4 py-2.5 group hover:bg-[#F0F4FF] transition"
                >
                  <!-- Inline rename input -->
                  <template v-if="editingValue && editingValue.old === val">
                    <select
                      v-if="isYearField"
                      v-model="editingValue.new"
                      class="flex-1 bg-white border border-[#0B3D91] rounded-lg px-3 py-1 text-sm text-[#111111] focus:outline-none"
                      @keydown.enter="saveRename"
                      @keydown.escape="editingValue = null"
                    >
                      <option v-for="y in YEAR_OPTIONS" :key="y" :value="y">{{ y }}</option>
                    </select>
                    <input
                      v-else
                      v-model="editingValue.new"
                      type="text"
                      class="flex-1 bg-white border border-[#0B3D91] rounded-lg px-3 py-1 text-sm text-[#111111] focus:outline-none"
                      @keydown.enter="saveRename"
                      @keydown.escape="editingValue = null"
                    />
                    <button
                      class="px-3 py-1 text-xs font-semibold bg-[#0B3D91] hover:bg-[#0a3580] text-white rounded-lg transition shrink-0"
                      @click="saveRename"
                    >Save</button>
                    <button
                      class="px-3 py-1 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg transition shrink-0"
                      @click="editingValue = null"
                    >Cancel</button>
                  </template>

                  <!-- Delete confirmation -->
                  <template v-else-if="deletingValue === val">
                    <span class="flex-1 text-sm text-red-500 font-medium">Remove "{{ val }}" from all videos?</span>
                    <button
                      class="px-3 py-1 text-xs font-semibold bg-red-500 hover:bg-red-600 text-white rounded-lg transition shrink-0"
                      @click="confirmDelete(val)"
                    >Yes, remove</button>
                    <button
                      class="px-3 py-1 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg transition shrink-0"
                      @click="deletingValue = null"
                    >Cancel</button>
                  </template>

                  <!-- Normal row -->
                  <template v-else>
                    <span class="flex-1 text-sm text-[#111111] truncate">{{ val }}</span>
                    <button
                      class="px-3 py-1 text-xs font-semibold border border-[#0B3D91]/40 text-[#0B3D91] rounded-lg opacity-0 group-hover:opacity-100 transition hover:bg-[#0B3D91] hover:text-white shrink-0"
                      @click="editingValue = { old: val, new: val }"
                    >Rename</button>
                    <button
                      class="px-3 py-1 text-xs font-semibold border border-red-300 text-red-400 rounded-lg opacity-0 group-hover:opacity-100 transition hover:bg-red-500 hover:text-white shrink-0"
                      @click="deletingValue = val"
                    >Delete</button>
                  </template>
                </div>
              </div>
            </div>

            <p class="text-xs text-gray-400">{{ filterValues.length }} value{{ filterValues.length !== 1 ? 's' : '' }} in this category. Click a row to rename or delete.</p>
          </div>

          <!-- Divider -->
          <div class="border-t border-gray-200" />

          <!-- Actions -->
          <div class="flex items-center gap-4 pt-4 flex-wrap">
            <button
              class="px-8 py-2.5 bg-[#0B3D91] hover:bg-[#0a3580] text-white text-sm font-semibold rounded-lg transition"
              @click="save"
            >
              Save
            </button>
            <button
              class="px-8 py-2.5 bg-gray-100 hover:bg-gray-200 text-[#111111] text-sm font-semibold rounded-lg border border-gray-200 transition"
              @click="cancel"
            >
              Cancel
            </button>
            <button
              class="px-8 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold rounded-lg transition ml-auto"
              @click="forceFullResync"
            >
              Force Full Re-sync
            </button>
            <button
              class="px-8 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg transition"
              @click="uploadLocalLibrary"
            >
              Upload Local Library
            </button>
          </div>

        </div>
      </div>
    </div>

    <!-- Full Re-sync Progress Overlay -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="syncProgress.active" class="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div class="bg-white rounded-2xl shadow-2xl p-8 w-[420px] flex flex-col gap-5">
            <!-- Header -->
            <div class="flex items-center gap-3">
              <svg class="w-6 h-6 text-amber-500 animate-spin shrink-0" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 00-8 8h4z"/>
              </svg>
              <h2 class="text-lg font-bold text-[#111111]">{{ syncProgress.title }}</h2>
            </div>

            <!-- Progress bar -->
            <div>
              <div class="flex justify-between text-sm text-gray-500 mb-1.5">
                <span>{{ syncProgress.step || 'Preparing...' }}</span>
                <span class="font-semibold text-[#0B3D91]">{{ syncProgress.percent }}%</span>
              </div>
              <div class="w-full h-3 bg-gray-100 rounded-full overflow-hidden">
                <div
                  class="h-full bg-[#0B3D91] rounded-full transition-all duration-500"
                  :style="{ width: syncProgress.percent + '%' }"
                />
              </div>
            </div>

          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity 0.2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
