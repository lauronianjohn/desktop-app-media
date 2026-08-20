<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import AutocompleteInput from '../components/AutocompleteInput.vue'
import MultiSelectDropdown from '../components/MultiSelectDropdown.vue'
import { useAuthStore } from '../stores/auth.js'
import { useToastStore } from '../stores/toast.js'
import { useSettingsStore } from '../stores/settings.js'
import { usePerformerStore } from '../stores/performer.js'
import { videoApi } from '../services/videoApi.js'
import { performerApi } from '../services/performerApi.js'
import { studioApi } from '../services/studioApi.js'
import { isOnline, pushAfterWrite } from '../services/syncOrchestrator.js'
import { uploadLocalFile } from '../services/syncService.js'
import { actressOptions } from '../constants/actressOptions'
import { useMediaPath } from '../composables/useMediaPath.js'

const { resolveImagePath } = useMediaPath()
const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const toast = useToastStore()
const settings = useSettingsStore()
const performerStore = usePerformerStore()

const activeTab = ref(route.query.tab || 'media')

// ═══════════════════════════════════════════════════════════════
// ADD MEDIA
// ═══════════════════════════════════════════════════════════════

const form = reactive({
  title: '', alternative_title: '', iafd_link: '', video_type: 'full',
  parent_video_id: null, scene_number: '', year_of_production: '', director: '',
  country_of_origin: '', quality: '', distributor: '', location: '', topic: '',
  description: '', video_path: null, local_video_path: null, duration: null,
  thumbnail_path: null, local_thumbnail_path: null, ethnicity: '', clothing: '',
  cumshot_location: '', keywords: '', cast_scene: '', is_interracial: false, is_lesbian: false,
})

const CUMSHOT_OPTIONS = [
  'Face', 'Mouth', 'Breast', 'Chest', 'Belly', 'Pussy', 'Ass/Butt', 'Back', 'Neck',
  'Hand', 'Feet', 'Body', 'Anal Creampie', 'Vaginal Creampie', 'Glasses', 'Condom', 'None'
]

const allStudios = ref([])
const selectedStudio = ref(null)
const studioNameModel = ref('')
const studioOptions = computed(() => allStudios.value.map(s => s.name))
watch(studioNameModel, (name) => { selectedStudio.value = allStudios.value.find(s => s.name === name) || null })

const allPerformers = ref([])
const selectedActresses = ref([])
const actressSearch = ref('')
const filteredPerformers = computed(() =>
  allPerformers.value.filter(p => !selectedActresses.value.find(s => s.id === p.id))
)
let actressSearchTimer = null
watch(actressSearch, (q) => {
  clearTimeout(actressSearchTimer)
  if (!q.trim()) { allPerformers.value = []; return }
  actressSearchTimer = setTimeout(async () => {
    allPerformers.value = await window.db.performers.getAll({ search: q.trim(), limit: 20 })
  }, 300)
})

const parentVideoSearch = ref('')
const selectedParentVideo = ref(null)
const showParentDropdown = ref(false)
const filteredFullVideos = ref([])
let parentSearchTimer = null
watch(parentVideoSearch, (q) => {
  clearTimeout(parentSearchTimer)
  parentSearchTimer = setTimeout(async () => {
    filteredFullVideos.value = await window.db.videos.getAll({ video_type: 'full', search: q.trim() || undefined, limit: 8 })
  }, 200)
}, { immediate: true })

const autoLinked = ref(false)
const titleSuggestedVideos = ref([])
watch(titleSuggestedVideos, (matches) => {
  if (matches.length === 1 && !selectedParentVideo.value) { selectParentVideo(matches[0]); autoLinked.value = true }
  else if (matches.length !== 1) { autoLinked.value = false }
})

function selectParentVideo(video) {
  selectedParentVideo.value = video; form.parent_video_id = video.id
  parentVideoSearch.value = ''; showParentDropdown.value = false
}
function hideParentDropdown() { setTimeout(() => { showParentDropdown.value = false }, 150) }
function clearParentVideo() {
  selectedParentVideo.value = null; form.parent_video_id = null; parentVideoSearch.value = ''; autoLinked.value = false
}

const sceneSuggestions = ref([])
const linkedScenes = ref([])
let sceneSuggestTimer = null, titleSuggestTimer = null
watch(() => [form.title, form.video_type], ([title, type]) => {
  clearTimeout(sceneSuggestTimer); sceneSuggestions.value = []
  if (type === 'full') {
    const q = title.trim()
    if (q.length >= 3) {
      sceneSuggestTimer = setTimeout(async () => {
        const results = await window.db.videos.getAll({ video_type: 'scene', search: q, limit: 20 })
        sceneSuggestions.value = results.filter(s => !linkedScenes.value.find(l => l.id === s.id))
      }, 300)
    }
  }
  clearTimeout(titleSuggestTimer); titleSuggestedVideos.value = []
  if (type === 'scene') {
    const q = title.trim()
    if (q.length >= 3) {
      titleSuggestTimer = setTimeout(async () => {
        titleSuggestedVideos.value = await window.db.videos.getAll({ video_type: 'full', search: q, limit: 5 })
      }, 300)
    }
  }
})

function addLinkedScene(scene) {
  if (!linkedScenes.value.find(l => l.id === scene.id)) {
    linkedScenes.value.push(scene)
    sceneSuggestions.value = sceneSuggestions.value.filter(s => s.id !== scene.id)
  }
}
function removeLinkedScene(sceneId) { linkedScenes.value = linkedScenes.value.filter(s => s.id !== sceneId) }

const currentYear = new Date().getFullYear()
const YEAR_OPTIONS = Array.from({ length: currentYear - 1979 }, (_, i) => String(currentYear - i))
const autocompleteOptions = reactive({ location: [], distributor: [], topic: [], clothing: [], keywords: [], ethnicity: [] })

const copiedFiles = ref([])
const pictureFolder = ref('')
async function pickPictureFolder() {
  const path = await window.api.selectDirectory()
  if (path) pictureFolder.value = path
}

const loadingVideo = ref(false)
const addingCovers = ref(false)
const coverImages = ref([])

function toFileUrl(p) {
  if (!p) return ''; if (p.startsWith('http')) return p
  return 'file:///' + p.replace(/\\/g, '/')
}

async function addCovers() {
  const baseDir = settings.coverDirectory || settings.imageDirectory
  if (!baseDir) { toast.add('Please set a Cover or Image Directory in Settings first.', 'error'); return }
  addingCovers.value = true
  try {
    const filePaths = await window.api.selectFiles([{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }])
    if (!filePaths?.length) return
    for (const filePath of filePaths) {
      try {
        const copied = await window.api.copyFileToDir(filePath, baseDir + '\\Cover Photo')
        coverImages.value.push({ localPath: copied }); copiedFiles.value.push(copied)
      } catch { coverImages.value.push({ localPath: filePath }) }
    }
  } finally { addingCovers.value = false }
}

function removeCover(index) {
  const img = coverImages.value[index]
  if (img && copiedFiles.value.includes(img.localPath)) {
    copiedFiles.value = copiedFiles.value.filter(f => f !== img.localPath)
    window.api.deleteFile(img.localPath)
  }
  coverImages.value.splice(index, 1)
}

function parseFilename(filePath) {
  const base = filePath.replace(/\\/g, '/').split('/').pop().replace(/\.[^.]+$/, '')
  const result = { title: '', scene_number: '', performerNames: [] }
  const sceneMatch = base.match(/[,\s]+[Ss]c(?:ene)?[\s.#]*(\d+)\s*$/i) || base.match(/\b[Ss]cene\s+(\d+)\b/i)
  if (sceneMatch) result.scene_number = sceneMatch[1]
  const withoutScene = base.replace(/[,\s]+[Ss]c(?:ene)?[\s.#]*\d+\s*$/i, '').trim()
  const parts = withoutScene.split(',').map(p => p.trim()).filter(Boolean)
  if (parts.length >= 2) {
    result.performerNames = parts[0].split('&').map(p => p.trim()).filter(Boolean)
    result.title = parts.slice(1).join(', ').trim()
  } else { result.title = withoutScene }
  return result
}

async function applyFilenameMetadata(filePath) {
  const parsed = parseFilename(filePath)
  if (!form.title && parsed.title) form.title = parsed.title
  if (!form.scene_number && parsed.scene_number) {
    form.scene_number = parsed.scene_number
    if (form.video_type === 'full') form.video_type = 'scene'
  }
  if (parsed.performerNames.length) {
    for (const name of parsed.performerNames) {
      if (selectedActresses.value.find(s => s.name.toLowerCase() === name.toLowerCase())) continue
      const matches = await window.db.performers.getAll({ search: name, limit: 5 })
      const exact = matches.find(p => p.name.toLowerCase() === name.toLowerCase())
      if (exact) addActress(exact)
    }
  }
}

async function pickVideoFile() {
  if (!settings.videoDirectory) { toast.add('Please set a Video Directory in Settings first.', 'error'); return }
  const filePath = await window.api.selectFile([{ name: 'Videos', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'm4v'] }])
  if (!filePath) return
  loadingVideo.value = true
  try {
    const copied = await window.api.copyFileToDir(filePath, settings.videoDirectory + '\\Video Media')
    if (form.local_video_path && copiedFiles.value.includes(form.local_video_path)) {
      copiedFiles.value = copiedFiles.value.filter(f => f !== form.local_video_path)
      await window.api.deleteFile(form.local_video_path)
    }
    form.local_video_path = copied; copiedFiles.value.push(copied)
  } catch { form.local_video_path = filePath }
  finally { loadingVideo.value = false }
  const secs = await window.api.getVideoDuration(form.local_video_path)
  if (secs) form.duration = Math.round(secs)
  await applyFilenameMetadata(filePath)
}

function addActress(performer) { selectedActresses.value.push(performer); actressSearch.value = ''; allPerformers.value = [] }
function removeActress(id) { selectedActresses.value = selectedActresses.value.filter(p => p.id !== id) }

const addingQuickActress = ref(false)
async function addQuickActress() {
  const name = actressSearch.value.trim(); if (!name) return
  addingQuickActress.value = true
  try {
    const pd = { name, slug: name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''), is_active: 1 }
    const created = await window.db.performers.create(pd); addActress(created)
    if (isOnline.value) { try { await performerApi.create(pd) } catch { await window.db.syncQueue.add('performers', created.id, 'create', pd) } }
    else { await window.db.syncQueue.add('performers', created.id, 'create', pd) }
  } catch { toast.add('Failed to create performer.', 'error') }
  finally { addingQuickActress.value = false }
}

const mediaSaving = ref(false)
async function handleMediaSave() {
  if (!form.title.trim()) { toast.add('Title is required.', 'error'); return }
  if (form.title.trim().length > 255) { toast.add('Title must be 255 characters or less.', 'error'); return }
  if (!['full', 'scene', 'picture'].includes(form.video_type)) { toast.add('Invalid video type.', 'error'); return }
  if (form.year_of_production) {
    const y = parseInt(form.year_of_production)
    if (isNaN(y) || y < 1900 || y > 2099) { toast.add('Year must be between 1900 and 2099.', 'error'); return }
  }
  mediaSaving.value = true
  try {
    const videoData = {
      title: form.title.trim(), alternative_title: form.alternative_title || null,
      iafd_link: form.iafd_link || null,
      slug: form.title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
      description: form.description || null, video_path: form.video_path || null,
      local_video_path: form.video_type === 'picture' ? (pictureFolder.value ? JSON.stringify([pictureFolder.value]) : null) : (form.local_video_path || null),
      duration: form.duration || null, thumbnail_path: null,
      local_thumbnail_path: coverImages.value[0]?.localPath || null,
      published_at: form.year_of_production ? `${form.year_of_production}-01-01` : null,
      is_published: 1, video_type: form.video_type,
      parent_video_id: form.video_type === 'scene' ? (form.parent_video_id || null) : null,
      scene_number: form.video_type === 'scene' && form.scene_number ? Number(form.scene_number) : null,
      topic: form.topic || null, director: form.director || null,
      country_of_origin: form.country_of_origin || null, quality: form.quality || null,
      distributor: form.distributor || null, location: form.location || null,
      cast_scene: form.cast_scene || null, ethnicity: form.ethnicity || null,
      clothing: form.clothing || null, cumshot_location: form.cumshot_location || null,
      keywords: form.keywords || null, is_interracial: form.is_interracial ? 1 : 0,
      is_lesbian: form.is_lesbian ? 1 : 0, studio_id: selectedStudio.value?.id || null,
      performer_ids: selectedActresses.value.map(p => p.id)
    }
    const created = await window.db.videos.create(videoData)
    if (created.id && coverImages.value.length) {
      try {
        await window.db.videoImages.setByVideoId(created.id, coverImages.value.map((img, i) => ({ path: img.localPath, is_primary: i === 0 ? 1 : 0 })))
      } catch (e) { console.warn('Failed to save cover images:', e) }
    }
    if (form.video_type === 'full' && linkedScenes.value.length && created.id) {
      for (const scene of linkedScenes.value) await window.db.videos.update(scene.id, { parent_video_id: created.id })
    }
    if (isOnline.value) {
      try {
        if (videoData.studio_id) {
          try { await studioApi.getById(videoData.studio_id) }
          catch (e) {
            if (e?.response?.status === 404) {
              const sn = selectedStudio.value?.name
              if (sn) {
                const res = await studioApi.create({ name: sn }); const sid = res.data?.data?.id || res.data?.id
                if (sid) {
                  if (sid !== videoData.studio_id) { await window.db.studios.update(videoData.studio_id, { id: sid }); selectedStudio.value = { ...selectedStudio.value, id: sid } }
                  videoData.studio_id = sid; await window.db.videos.update(created.id, { studio_id: sid })
                }
              } else { videoData.studio_id = null }
            }
          }
        }
        if (videoData.local_video_path && !videoData.video_path) {
          try { const s3Url = await uploadLocalFile(videoData.local_video_path, auth.token); if (s3Url) { videoData.video_path = s3Url; await window.db.videos.update(created.id, { video_path: s3Url }) } }
          catch (e) { console.warn('Video upload failed:', e.message) }
        }
        if (videoData.local_thumbnail_path && !videoData.thumbnail_path) {
          try { const s3Url = await uploadLocalFile(videoData.local_thumbnail_path, auth.token); if (s3Url) { videoData.thumbnail_path = s3Url; await window.db.videos.update(created.id, { thumbnail_path: s3Url }) } }
          catch (e) { console.warn('Thumbnail upload failed:', e.message) }
        }
        await videoApi.create(videoData)
      } catch { await window.db.syncQueue.add('videos', null, 'create', videoData) }
    } else { await window.db.syncQueue.add('videos', null, 'create', videoData) }
    copiedFiles.value = []
    toast.add('Media saved successfully!', 'success')
    router.push({ name: 'Media' })
  } catch { toast.add('Failed to save. Please try again.', 'error') }
  finally { mediaSaving.value = false }
}

// ═══════════════════════════════════════════════════════════════
// ADD PERFORMER
// ═══════════════════════════════════════════════════════════════

const perfSaving = ref(false)
const perfImagePreview = ref(null)
const perfCopiedImage = ref(null)

const perfForm = reactive({
  name: '', birthdate: '', bio: '', is_active: true, profile_image_path: null,
  iafd_url: '', alias: '', real_name: '', true_name: '', career_start: '', career_end: ''
})
const perfAttributes = reactive({ breast_size: '', hair_color: '', ethnicity: '', height_cm: '', tattoos: [], piercings: [] })

const perfInitialSnapshot = ref(JSON.stringify({ ...perfForm, ...perfAttributes }))
const perfIsDirty = computed(() => JSON.stringify({ ...perfForm, ...perfAttributes }) !== perfInitialSnapshot.value)

onBeforeRouteLeave(() => {
  if (perfIsDirty.value && activeTab.value === 'performer') {
    return window.confirm('You have unsaved changes. Leave without saving?')
  }
})

const perfScraperAwards = ref([])

onMounted(async () => {
  try {
    const [locs, dists, topics, clothings, keywords, ethnicities, studios] = await Promise.all([
      window.db.videos.getDistinctValues('distributor'),
      window.db.videos.getDistinctValues('location'),
      window.db.videos.getDistinctValues('topic'),
      window.db.videos.getDistinctValues('clothing'),
      window.db.videos.getDistinctKeywords(),
      window.db.videos.getDistinctValues('ethnicity'),
      window.db.studios.getAll({ limit: 300 }),
    ])
    autocompleteOptions.location = locs; autocompleteOptions.distributor = dists
    autocompleteOptions.topic = topics; autocompleteOptions.clothing = clothings
    autocompleteOptions.keywords = keywords; autocompleteOptions.ethnicity = ethnicities
    allStudios.value = studios
  } catch {}
  const raw = sessionStorage.getItem('scraper-prefill')
  if (raw) {
    sessionStorage.removeItem('scraper-prefill')
    try {
      const d = JSON.parse(raw)
      if (d.name) perfForm.name = d.name; if (d.birthdate) perfForm.birthdate = d.birthdate
      if (d.bio) perfForm.bio = d.bio; if (d.height_cm) perfAttributes.height_cm = String(d.height_cm)
      if (d.breast_size) perfAttributes.breast_size = d.breast_size
      if (d.hair_color) perfAttributes.hair_color = d.hair_color
      if (d.ethnicity) perfAttributes.ethnicity = d.ethnicity
      if (Array.isArray(d.tattoos) && d.tattoos.length) perfAttributes.tattoos = d.tattoos
      if (Array.isArray(d.piercings) && d.piercings.length) perfAttributes.piercings = d.piercings
      if (d.iafd_url) perfForm.iafd_url = d.iafd_url
      if (Array.isArray(d.awards) && d.awards.length) perfScraperAwards.value = d.awards
      activeTab.value = 'performer'
    } catch {}
  }
})

onBeforeUnmount(async () => {
  for (const filePath of copiedFiles.value) await window.api.deleteFile(filePath)
  if (perfCopiedImage.value) await window.api.deleteFile(perfCopiedImage.value)
})

function slugify(text) { return text.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') }

async function pickPerfImage() {
  const baseDir = settings.coverDirectory || settings.imageDirectory
  if (!baseDir) { toast.add('Please set a Cover or Image Directory in Settings first.', 'error'); return }
  const filePath = await window.api.selectFile([{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }])
  if (!filePath) return
  try {
    const copied = await window.api.copyFileToDir(filePath, baseDir + '\\Cover Photo')
    if (perfCopiedImage.value) await window.api.deleteFile(perfCopiedImage.value)
    perfForm.profile_image_path = copied; perfImagePreview.value = copied; perfCopiedImage.value = copied
  } catch { perfForm.profile_image_path = filePath; perfImagePreview.value = filePath }
}

async function handlePerformerSave() {
  if (!perfForm.name.trim()) { toast.add('Name is required.', 'error'); return }
  if (perfForm.birthdate) {
    const bd = new Date(perfForm.birthdate); const today = new Date(); today.setHours(0, 0, 0, 0)
    if (isNaN(bd.getTime())) { toast.add('Birthdate is not a valid date.', 'error'); return }
    if (bd >= today) { toast.add('Birthdate must be in the past.', 'error'); return }
  }
  if (perfAttributes.height_cm && (Number(perfAttributes.height_cm) < 100 || Number(perfAttributes.height_cm) > 250)) {
    toast.add('Height must be between 100 and 250 cm.', 'error'); return
  }
  perfSaving.value = true
  try {
    const data = {
      name: perfForm.name.trim(), slug: slugify(perfForm.name), bio: perfForm.bio || null,
      birthdate: perfForm.birthdate || null, profile_image_path: perfForm.profile_image_path || null,
      is_active: perfForm.is_active, iafd_url: perfForm.iafd_url.trim() || null,
      alias: perfForm.alias.trim() || null, real_name: perfForm.real_name.trim() || null,
      true_name: perfForm.true_name.trim() || null,
      career_start: perfForm.career_start ? Number(perfForm.career_start) : null,
      career_end: perfForm.career_end ? Number(perfForm.career_end) : null,
      attributes: {
        breast_size: perfAttributes.breast_size || null, hair_color: perfAttributes.hair_color || null,
        ethnicity: perfAttributes.ethnicity || null,
        height_cm: perfAttributes.height_cm ? Number(perfAttributes.height_cm) : null,
        tattoos: perfAttributes.tattoos.length ? perfAttributes.tattoos.join(', ') : null,
        piercings: perfAttributes.piercings.length ? perfAttributes.piercings.join(', ') : null
      }
    }
    const created = await performerStore.create(data)
    perfCopiedImage.value = null
    perfInitialSnapshot.value = JSON.stringify({ ...perfForm, ...perfAttributes })
    if (perfScraperAwards.value.length && created?.id) {
      for (const award of perfScraperAwards.value) {
        const awardData = { performer_id: created.id, organization: award.organization || null, year: award.year || null, result: award.result || null, title: award.title || null }
        await window.db.awards.create(awardData)
        if (isOnline.value) { try { await performerApi.awards.create(created.id, awardData) } catch {} }
      }
    }
    toast.add('Performer saved successfully!', 'success')
    router.push({ name: 'Actress' })
  } catch { toast.add('Failed to save. Please try again.', 'error') }
  finally { perfSaving.value = false }
}

// ═══════════════════════════════════════════════════════════════
// SCRAPER
// ═══════════════════════════════════════════════════════════════

const scraperSection = ref('performer')
const mode = ref('name')
const nameQuery = ref('')
const urlQuery = ref('')
const scraperLoading = ref(false)
const scraperError = ref(null)
const scraperResult = ref(null)
const existingPerformer = ref(null)
const savingPerformer = ref(false)

async function runSearch() {
  scraperError.value = null; scraperResult.value = null; existingPerformer.value = null
  const input = mode.value === 'url' ? urlQuery.value.trim() : nameQuery.value.trim()
  if (!input) return
  scraperLoading.value = true
  try {
    const channel = mode.value === 'url' ? 'performer:scrape-url' : 'performer:search'
    const res = await window.electron.ipcRenderer.invoke(channel, input)
    if (!res.success) throw new Error(res.error)
    scraperResult.value = res.data
    if (res.data?.name) {
      const matches = await window.db.performers.getAll({ search: res.data.name, limit: 10 })
      existingPerformer.value = (matches || []).find(p => p.name.toLowerCase() === res.data.name.toLowerCase()) || null
    }
  } catch (e) { scraperError.value = e.message }
  finally { scraperLoading.value = false }
}

function openUrl(url) { if (!url) return; window.electron.ipcRenderer.invoke('open-external-url', url) }

async function savePerformer() {
  if (!scraperResult.value) return
  savingPerformer.value = true
  const d = scraperResult.value
  const profileData = {
    name: d.name, slug: d.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
    bio: d.bio || null, birthdate: d.birthdate || null, iafd_url: d.iafd_url || null,
    attributes: {
      breast_size: d.breast_size || null, hair_color: d.hair_color || null,
      hair_length: d.hair_length || null, eye_color: d.eye_color || null,
      ethnicity: d.ethnicity || null, body_type: d.body_type || null, height_cm: d.height_cm || null,
      tattoos: d.tattoos?.length ? d.tattoos.join(', ') : null,
      piercings: d.piercings?.length ? d.piercings.join(', ') : null,
    }
  }
  try {
    let performerId
    if (existingPerformer.value) {
      performerId = existingPerformer.value.id; await performerStore.update(performerId, profileData)
      toast.add(`Updated "${d.name}".`, 'success')
    } else {
      const created = await performerStore.create(profileData); performerId = created.id
      toast.add(`Created "${d.name}".`, 'success')
    }
    if (d.awards?.length && performerId) {
      const existing = await window.db.awards.getByPerformer(performerId)
      for (const award of d.awards) {
        const isDupe = existing.some(e => e.title === award.title && e.year === award.year && e.organization === award.organization)
        if (!isDupe) {
          const awardData = { performer_id: performerId, organization: award.organization || null, year: award.year || null, result: award.result || null, title: award.title || null }
          await window.db.awards.create(awardData)
          if (isOnline.value) { try { await performerApi.awards.create(performerId, awardData) } catch {} }
        }
      }
    }
    scraperResult.value = null; existingPerformer.value = null; nameQuery.value = ''; urlQuery.value = ''
  } catch (e) { toast.add(e.message || 'Failed to save performer.', 'error') }
  finally { savingPerformer.value = false }
}

const displayFields = computed(() => {
  if (!scraperResult.value) return []
  const d = scraperResult.value
  return [
    { label: 'AKA', value: d.aka }, { label: 'Birthdate', value: d.birthdate },
    { label: 'Birthplace', value: d.birthplace }, { label: 'Nationality', value: d.nationality },
    { label: 'Ethnicity', value: d.ethnicity }, { label: 'Gender', value: d.gender },
    { label: 'Year Active', value: d.year_active },
    { label: 'Height', value: d.height_cm ? `${d.height_cm} cm` : null },
    { label: 'Weight', value: d.weight_kg ? `${d.weight_kg} kg` : null },
    { label: 'Measurements', value: d.breast_size }, { label: 'Hair Color', value: d.hair_color },
    { label: 'Hair Length', value: d.hair_length }, { label: 'Eye Color', value: d.eye_color },
    { label: 'Body Type', value: d.body_type },
    { label: 'Tattoos', value: d.tattoos?.length ? d.tattoos.join(', ') : 'No data', alwaysShow: true },
    { label: 'Piercings', value: d.piercings?.length ? d.piercings.join(', ') : 'No data', alwaysShow: true },
  ].filter(f => f.value || f.alwaysShow)
})

const socialLinks = computed(() => {
  if (!scraperResult.value?.socials) return []
  const s = scraperResult.value.socials
  return [
    { label: 'Twitter / X', url: s.twitter }, { label: 'Instagram', url: s.instagram },
    { label: 'TikTok', url: s.tiktok }, { label: 'Facebook', url: s.facebook }, { label: 'YouTube', url: s.youtube },
  ].filter(l => l.url)
})

const mediaUrl = ref('')
const mediaLoading = ref(false)
const mediaError = ref(null)
const mediaMatches = ref([])
const mediaMeta = ref(null)
const mediaSaveType = ref('full')
const existingVideo = ref(null)
const scraperSaving = ref(false)

async function scrapeMedia() {
  mediaError.value = null; mediaMatches.value = []; mediaMeta.value = null; existingVideo.value = null
  const url = mediaUrl.value.trim(); if (!url) return
  mediaLoading.value = true
  try {
    const res = await window.electron.ipcRenderer.invoke('performer:scrape-title', url)
    if (!res.success) throw new Error(res.error)
    mediaMeta.value = res.meta || {}; mediaSaveType.value = 'full'
    const allP = await window.db.performers.getAll({ limit: 9999 })
    const lowerMap = {}; for (const p of (allP || [])) lowerMap[p.name.toLowerCase()] = p
    mediaMatches.value = (res.names || []).map(name => ({ name, performer: lowerMap[name.toLowerCase()] || null, included: true }))
    const allVids = await window.db.videos.getAll({ limit: 99999 })
    existingVideo.value = (allVids || []).find(v => v.iafd_link === url) || null
  } catch (e) { mediaError.value = e.message }
  finally { mediaLoading.value = false }
}

async function saveToLibrary() {
  scraperSaving.value = true
  const url = mediaUrl.value.trim(); const meta = mediaMeta.value || {}
  try {
    const performerIds = []
    for (const m of mediaMatches.value.filter(m => m.included)) {
      if (m.performer) { performerIds.push(m.performer.id) }
      else {
        const slug = m.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + Date.now()
        const created = await window.db.performers.create({ name: m.name, slug })
        if (created?.id) { performerIds.push(created.id); await window.db.syncQueue.add('performers', created.id, 'create', { id: created.id, name: m.name, slug }) }
      }
    }
    const allP = await window.db.performers.getAll({ limit: 9999 })
    const lowerMap = {}; for (const p of (allP || [])) lowerMap[p.name.toLowerCase()] = p
    mediaMatches.value = mediaMatches.value.map(m => ({ ...m, performer: lowerMap[m.name.toLowerCase()] || null }))

    let studioId = null
    if (meta.studio) {
      const allSt = await window.db.studios.getAll({ limit: 9999 })
      const found = (allSt || []).find(s => s.name.toLowerCase() === meta.studio.toLowerCase())
      if (found) { studioId = found.id }
      else {
        const created = await window.db.studios.create({ name: meta.studio }); studioId = created?.id || null
        if (studioId && isOnline.value) { try { await window.electron.ipcRenderer.invoke('studios:create', { name: meta.studio }) } catch {} }
      }
    }

    let videoId = null
    if (existingVideo.value) {
      videoId = existingVideo.value.id
      const updateData = {
        director: meta.director || existingVideo.value.director || null,
        distributor: meta.distributor || existingVideo.value.distributor || null,
        published_at: meta.published_at || existingVideo.value.published_at || null,
        country_of_origin: meta.country_of_origin || existingVideo.value.country_of_origin || null,
        duration: meta.duration || existingVideo.value.duration || null,
        iafd_link: url, ...(studioId ? { studio_id: studioId } : {}),
      }
      await window.db.videos.update(videoId, updateData)
      if (isOnline.value) {
        try { await videoApi.update(videoId, { ...updateData, performer_ids: performerIds }) }
        catch { await window.db.syncQueue.add('videos', videoId, 'update', { ...updateData, performer_ids: performerIds }) }
      } else { await window.db.syncQueue.add('videos', videoId, 'update', { ...updateData, performer_ids: performerIds }) }
      toast.add(`Updated "${existingVideo.value.title}".`, 'success')
    } else {
      const title = meta.title || 'Untitled'
      const slug = title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + Date.now()
      const createData = { title, slug, video_type: mediaSaveType.value, is_published: 1, iafd_link: url, director: meta.director || null, distributor: meta.distributor || null, published_at: meta.published_at || null, country_of_origin: meta.country_of_origin || null, duration: meta.duration || null, studio_id: studioId }
      const created = await window.db.videos.create(createData); videoId = created?.id
      await window.db.syncQueue.add('videos', videoId, 'create', { ...createData, id: videoId, performer_ids: performerIds })
      toast.add(`Created "${title}" in your library.`, 'success')
    }
    if (videoId && performerIds.length) await window.db.performers.setVideoPerformers(videoId, performerIds)
    pushAfterWrite()
    mediaUrl.value = ''; mediaMatches.value = []; mediaMeta.value = null; existingVideo.value = null
  } catch (e) { toast.add(e.message || 'Failed to save.', 'error') }
  finally { scraperSaving.value = false }
}
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar />

    <div class="flex-1 flex flex-col overflow-hidden">

      <!-- ── Tab Header ── -->
      <header class="flex items-center gap-4 px-6 py-3 shrink-0 border-b border-gray-200 bg-white">
        <div class="flex gap-1">
          <button
            class="px-5 py-2 text-sm font-semibold rounded-xl transition"
            :class="activeTab === 'media' ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-[#0B3D91] hover:bg-[#0B3D91]/5'"
            @click="activeTab = 'media'"
          >Add Media</button>
          <button
            class="px-5 py-2 text-sm font-semibold rounded-xl transition"
            :class="activeTab === 'performer' ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-[#0B3D91] hover:bg-[#0B3D91]/5'"
            @click="activeTab = 'performer'"
          >Add Performer</button>
          <button
            class="px-5 py-2 text-sm font-semibold rounded-xl transition"
            :class="activeTab === 'scraper' ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-[#0B3D91] hover:bg-[#0B3D91]/5'"
            @click="activeTab = 'scraper'"
          >Scraper</button>
        </div>
        <div class="ml-auto flex items-center gap-3">
          <div class="text-right">
            <p class="text-sm font-medium text-[#111111]">{{ auth.user?.firstname || auth.user?.name || 'User' }}</p>
            <p class="text-xs text-gray-500">{{ auth.user?.email || '' }}</p>
          </div>
          <div class="w-9 h-9 rounded-full bg-[#0B3D91] flex items-center justify-center text-sm font-bold text-white">
            {{ (auth.user?.firstname || auth.user?.name || 'U').charAt(0).toUpperCase() }}
          </div>
        </div>
      </header>

      <!-- ══════════════════════════════════════════════════════════
           ADD MEDIA TAB
           ══════════════════════════════════════════════════════════ -->
      <div v-show="activeTab === 'media'" class="flex flex-1 overflow-hidden px-4 pb-4 pt-4 gap-4">

        <!-- Left Column -->
        <div class="flex-1 flex flex-col gap-4 overflow-y-auto pr-2">

          <!-- Video Details -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Video Details</h2>
            <div class="space-y-4">
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Title <span class="text-red-400">*</span></label>
                <div class="flex-1 flex flex-col gap-1">
                  <input v-model="form.title" type="text" placeholder="Video title"
                    class="w-full px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition" />
                  <div v-if="autoLinked && selectedParentVideo" class="flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                    <svg class="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" /></svg>
                    <span>Auto-linked to: <strong>{{ selectedParentVideo.title }}</strong></span>
                    <button @click="clearParentVideo()" class="ml-auto text-xs text-gray-400 hover:text-red-500 transition">Remove</button>
                  </div>
                  <div v-else-if="titleSuggestedVideos.length > 0 && !selectedParentVideo" class="border border-gray-200 rounded-lg bg-white shadow-sm overflow-hidden">
                    <p class="px-3 pt-2 pb-1 text-xs text-gray-500">Matching full videos — click to link as parent:</p>
                    <button v-for="v in titleSuggestedVideos" :key="v.id"
                      class="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 border-t border-gray-100 transition"
                      @click="selectParentVideo(v); autoLinked = true">{{ v.title }}</button>
                  </div>
                </div>
              </div>

              <!-- Scene Linking -->
              <div v-if="form.video_type === 'full' && (linkedScenes.length > 0 || sceneSuggestions.length > 0)" class="flex gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-1">Link Scenes</label>
                <div class="flex-1 space-y-2">
                  <div v-if="linkedScenes.length > 0" class="border border-[#0B3D91]/20 rounded-lg overflow-hidden">
                    <p class="px-3 py-2 text-xs font-semibold text-[#0B3D91] bg-[#0B3D91]/5 border-b border-[#0B3D91]/10">Linked Scenes ({{ linkedScenes.length }})</p>
                    <div v-for="scene in linkedScenes" :key="scene.id" class="flex items-center gap-3 px-3 py-2 border-b border-gray-100 last:border-0 bg-white">
                      <svg class="w-3.5 h-3.5 text-[#0B3D91] shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" /></svg>
                      <span class="flex-1 text-sm truncate">{{ scene.title }}</span>
                      <button class="text-xs text-red-400 hover:text-red-600 transition shrink-0" @click="removeLinkedScene(scene.id)">Remove</button>
                    </div>
                  </div>
                  <div v-if="sceneSuggestions.length > 0" class="border border-gray-200 rounded-lg overflow-hidden">
                    <p class="px-3 py-2 text-xs text-gray-500 bg-gray-50 border-b border-gray-100">Matching scenes — click to link:</p>
                    <div v-for="scene in sceneSuggestions" :key="scene.id"
                      class="flex items-center gap-3 px-3 py-2 border-b border-gray-100 last:border-0 hover:bg-gray-50 transition cursor-pointer"
                      @click="addLinkedScene(scene)">
                      <span class="flex-1 text-sm truncate">{{ scene.title }}</span>
                      <span class="text-xs text-[#0B3D91] font-semibold shrink-0">+ Link</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Media Type -->
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Media Type</label>
                <div class="flex gap-2">
                  <button class="px-5 py-1.5 rounded-full text-sm font-semibold transition border"
                    :class="form.video_type === 'full' ? 'bg-[#0B3D91] border-[#0B3D91] text-white' : 'bg-transparent border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
                    @click="form.video_type = 'full'; form.parent_video_id = null; form.scene_number = ''; selectedParentVideo = null">Full Video</button>
                  <button class="px-5 py-1.5 rounded-full text-sm font-semibold transition border"
                    :class="form.video_type === 'picture' ? 'bg-pink-600 border-pink-500 text-white' : 'bg-transparent border-gray-200 text-gray-500 hover:border-pink-500'"
                    @click="form.video_type = 'picture'; form.parent_video_id = null; form.scene_number = ''; selectedParentVideo = null">Picture Set</button>
                  <button class="px-5 py-1.5 rounded-full text-sm font-semibold transition border"
                    :class="form.video_type === 'scene' ? 'bg-violet-600 border-violet-500 text-white' : 'bg-transparent border-gray-200 text-gray-500 hover:border-violet-500'"
                    @click="form.video_type = 'scene'">Scene</button>
                </div>
              </div>

              <!-- Scene fields -->
              <template v-if="form.video_type === 'scene'">
                <div class="flex items-start gap-4">
                  <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Parent Full Video</label>
                  <div class="flex-1 relative">
                    <div v-if="selectedParentVideo" class="flex items-center gap-2 px-4 py-2 bg-[#F0F4FF] rounded-lg border border-gray-200">
                      <span class="flex-1 text-sm truncate">{{ selectedParentVideo.title }}</span>
                      <button class="text-gray-400 hover:text-red-400 transition shrink-0" @click="clearParentVideo">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"/></svg>
                      </button>
                    </div>
                    <div v-else>
                      <input v-model="parentVideoSearch" type="text" placeholder="Search full videos..."
                        class="w-full px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition"
                        @focus="showParentDropdown = true" @blur="hideParentDropdown" />
                      <div v-if="showParentDropdown && filteredFullVideos.length > 0" class="absolute z-10 w-full mt-1 bg-[#F0F4FF] border border-gray-200 rounded-lg max-h-44 overflow-y-auto shadow-xl">
                        <button v-for="video in filteredFullVideos" :key="video.id"
                          class="w-full flex items-center gap-3 px-3 py-2 hover:bg-blue-50 transition text-left"
                          @click="selectParentVideo(video)">
                          <div class="w-8 h-8 rounded bg-indigo-900 shrink-0 overflow-hidden flex items-center justify-center">
                            <img v-if="video.thumbnail_path" :src="video.thumbnail_path" class="w-full h-full object-cover" />
                            <svg v-else class="w-4 h-4 text-indigo-400/40" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><path d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9A2.25 2.25 0 0013.5 5.25h-9A2.25 2.25 0 002.25 7.5v9A2.25 2.25 0 004.5 18.75z"/></svg>
                          </div>
                          <span class="text-sm truncate">{{ video.title }}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <div class="flex items-center gap-4">
                  <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Scene Number</label>
                  <input v-model="form.scene_number" type="number" min="1" placeholder="e.g. 1"
                    class="w-28 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
                </div>
              </template>

              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Alternative Title</label>
                <input v-model="form.alternative_title" type="text" placeholder="Alternative or original title"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">IAFD Link</label>
                <input v-model="form.iafd_link" type="url" placeholder="https://www.iafd.com/title.rme/..."
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Year of Production</label>
                <div class="flex-1"><AutocompleteInput v-model="form.year_of_production" :options="YEAR_OPTIONS" placeholder="e.g. 2024" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Director</label>
                <input v-model="form.director" type="text" placeholder="Director name"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Country of Origin</label>
                <input v-model="form.country_of_origin" type="text" placeholder="e.g. USA"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Quality</label>
                <input v-model="form.quality" type="text" placeholder="e.g. 1080p, 4K"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Distributor</label>
                <div class="flex-1"><AutocompleteInput v-model="form.distributor" :options="autocompleteOptions.distributor" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Topic</label>
                <div class="flex-1"><AutocompleteInput v-model="form.topic" :options="autocompleteOptions.topic" placeholder="Main topic or genre" /></div>
              </div>
              <div class="flex items-start gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Description</label>
                <textarea v-model="form.description" rows="3" placeholder="Video description"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition resize-none" />
              </div>
            </div>
          </section>

          <!-- File Source -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">File Source</h2>
            <div class="space-y-4">
              <div v-if="form.video_type !== 'picture'" class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Local Video Path</label>
                <div class="flex-1 flex gap-2">
                  <input :value="form.local_video_path || ''" readonly placeholder="Select local video file..."
                    class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none truncate" />
                  <button class="px-4 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition shrink-0 flex items-center gap-2 disabled:opacity-60"
                    :disabled="loadingVideo" @click="pickVideoFile">
                    <svg v-if="loadingVideo" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                    {{ loadingVideo ? 'Copying...' : 'Select File...' }}
                  </button>
                </div>
              </div>
              <div v-if="form.video_type === 'picture'" class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Pictures Folder</label>
                <div class="flex-1 flex gap-2">
                  <input :value="pictureFolder" readonly placeholder="Select folder containing images..."
                    class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none" />
                  <button type="button" class="px-4 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition shrink-0" @click="pickPictureFolder">Browse...</button>
                </div>
              </div>
              <div class="flex items-start gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Cover Images</label>
                <div class="flex-1">
                  <div v-if="coverImages.length" class="flex flex-wrap gap-2 mb-3">
                    <div v-for="(img, i) in coverImages" :key="i" class="relative group shrink-0">
                      <div class="w-20 h-28 rounded-lg overflow-hidden bg-gray-100 border-2 transition"
                        :class="i === 0 ? 'border-[#0B3D91]' : 'border-gray-200'">
                        <img :src="toFileUrl(img.localPath)" class="w-full h-full object-cover" />
                      </div>
                      <span v-if="i === 0" class="absolute top-1 left-1 text-[9px] font-bold bg-[#0B3D91] text-white px-1 py-0.5 rounded leading-none">PRIMARY</span>
                      <button class="absolute top-1 right-1 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition" @click="removeCover(i)">
                        <svg class="w-3 h-3 text-white" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"/></svg>
                      </button>
                    </div>
                  </div>
                  <button class="px-4 py-2 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-lg transition flex items-center gap-2 disabled:opacity-60"
                    :disabled="addingCovers" @click="addCovers">
                    <svg v-if="addingCovers" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                    {{ addingCovers ? 'Copying...' : coverImages.length ? '+ Add More Covers' : 'Select Cover Images...' }}
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- Studio -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Studio Information</h2>
            <div class="flex items-start gap-4">
              <label class="w-36 text-sm text-[#1a3a6e] shrink-0 pt-2">Production Studio</label>
              <div class="flex-1"><AutocompleteInput v-model="studioNameModel" :options="studioOptions" placeholder="Search studio..." /></div>
            </div>
          </section>

          <!-- Scene Details -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Scene Details</h2>
            <div class="space-y-4">
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Location</label>
                <div class="flex-1"><AutocompleteInput v-model="form.location" :options="autocompleteOptions.location" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Ethnicity</label>
                <div class="flex-1"><AutocompleteInput v-model="form.ethnicity" :options="autocompleteOptions.ethnicity" placeholder="e.g. Caucasian, Asian" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Clothing</label>
                <div class="flex-1"><AutocompleteInput v-model="form.clothing" :options="autocompleteOptions.clothing" placeholder="e.g. Lingerie" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Cumshot Location</label>
                <div class="flex-1"><AutocompleteInput v-model="form.cumshot_location" :options="CUMSHOT_OPTIONS" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Keywords</label>
                <div class="flex-1"><AutocompleteInput v-model="form.keywords" :options="autocompleteOptions.keywords" placeholder="Comma-separated" /></div>
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Cast Scene</label>
                <input v-model="form.cast_scene" type="text" placeholder="Scene cast description"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-36 text-sm text-[#1a3a6e] shrink-0">Features</label>
                <div class="flex items-center gap-6">
                  <label class="flex items-center gap-2 cursor-pointer">
                    <div class="w-10 h-5 rounded-full transition relative" :class="form.is_interracial ? 'bg-emerald-500' : 'bg-gray-300'" @click="form.is_interracial = !form.is_interracial">
                      <div class="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all" :class="form.is_interracial ? 'left-5' : 'left-0.5'" />
                    </div>
                    <span class="text-sm">Interracial</span>
                  </label>
                  <label class="flex items-center gap-2 cursor-pointer">
                    <div class="w-10 h-5 rounded-full transition relative" :class="form.is_lesbian ? 'bg-emerald-500' : 'bg-gray-300'" @click="form.is_lesbian = !form.is_lesbian">
                      <div class="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all" :class="form.is_lesbian ? 'left-5' : 'left-0.5'" />
                    </div>
                    <span class="text-sm">Lesbian</span>
                  </label>
                </div>
              </div>
            </div>
          </section>
        </div>

        <!-- Right Column – Performers -->
        <aside class="w-96 bg-white rounded-2xl p-6 border border-gray-200 overflow-y-auto shrink-0 flex flex-col">
          <h2 class="text-xl font-bold font-serif mb-4">Select Performers</h2>
          <input v-model="actressSearch" type="text" placeholder="Search performers..."
            class="w-full px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition mb-3" />
          <div v-if="actressSearch" class="bg-[#F0F4FF] border border-gray-200 rounded-lg mb-3 overflow-hidden">
            <div class="max-h-40 overflow-y-auto">
              <button v-for="performer in filteredPerformers" :key="performer.id"
                class="w-full flex items-center gap-3 px-3 py-2 hover:bg-blue-50 transition text-left"
                @click="addActress(performer)">
                <div class="w-8 h-8 rounded-full bg-[#0B3D91] flex items-center justify-center text-xs font-bold shrink-0 overflow-hidden">
                  <img v-if="performer.profile_image_path" :src="performer.profile_image_path" class="w-full h-full object-cover" />
                  <span v-else class="text-white">{{ performer.name?.charAt(0).toUpperCase() }}</span>
                </div>
                <span class="text-sm truncate">{{ performer.name }}</span>
              </button>
            </div>
            <button class="w-full flex items-center gap-3 px-3 py-2 border-t border-gray-100 hover:bg-emerald-900/30 transition text-left disabled:opacity-50"
              :disabled="addingQuickActress" @click="addQuickActress">
              <div class="w-8 h-8 rounded-full bg-emerald-700/40 border border-emerald-500/40 flex items-center justify-center shrink-0">
                <svg class="w-4 h-4 text-emerald-400" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4" /></svg>
              </div>
              <span class="text-sm text-emerald-300 font-medium">{{ addingQuickActress ? 'Adding...' : `Add "${actressSearch}" as new performer` }}</span>
            </button>
          </div>
          <div class="flex-1">
            <p v-if="selectedActresses.length === 0" class="text-sm text-gray-400 text-center py-6">No performers selected.<br/>Search above to add.</p>
            <div class="flex flex-col gap-2">
              <div v-for="actress in selectedActresses" :key="actress.id"
                class="flex items-center gap-3 px-3 py-2 bg-[#F0F4FF] rounded-lg border border-gray-100">
                <div class="w-8 h-8 rounded-full bg-[#0B3D91] flex items-center justify-center text-xs font-bold shrink-0 overflow-hidden">
                  <img v-if="actress.profile_image_path" :src="actress.profile_image_path" class="w-full h-full object-cover" />
                  <span v-else class="text-white">{{ actress.name?.charAt(0).toUpperCase() }}</span>
                </div>
                <span class="flex-1 text-sm truncate">{{ actress.name }}</span>
                <button class="text-gray-400 hover:text-red-400 transition" @click="removeActress(actress.id)">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
            </div>
          </div>
          <button class="w-full mt-6 py-3 bg-[#0F7B0F] hover:bg-[#0a6a0a] disabled:opacity-50 text-white font-semibold rounded-xl transition"
            :disabled="mediaSaving" @click="handleMediaSave">
            {{ mediaSaving ? 'Saving...' : 'Save Media' }}
          </button>
        </aside>
      </div>

      <!-- ══════════════════════════════════════════════════════════
           ADD PERFORMER TAB
           ══════════════════════════════════════════════════════════ -->
      <div v-show="activeTab === 'performer'" class="flex flex-1 overflow-hidden px-4 pb-4 pt-4 gap-4">

        <!-- Left Column -->
        <div class="flex-1 flex flex-col gap-4 overflow-y-auto pr-2">

          <!-- Profile Image -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-5">Profile Image</h2>
            <div class="flex items-center gap-5">
              <div class="w-24 h-24 rounded-full overflow-hidden border-2 border-gray-200 shrink-0 bg-indigo-900 flex items-center justify-center">
                <img v-if="perfImagePreview" :src="resolveImagePath(perfImagePreview)" class="w-full h-full object-cover" />
                <svg v-else class="w-10 h-10 text-indigo-400/40" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
                  <path d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                </svg>
              </div>
              <div class="flex-1 min-w-0">
                <button class="px-5 py-2 bg-[#0B3D91] hover:bg-[#0a3580] text-white text-sm font-semibold rounded-full transition" @click="pickPerfImage">Choose Image</button>
                <p v-if="perfForm.profile_image_path" class="text-xs text-gray-500 mt-2 truncate">{{ perfForm.profile_image_path }}</p>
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
                <input v-model="perfForm.name" type="text" placeholder="Performer name"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Birthdate</label>
                <input v-model="perfForm.birthdate" type="date"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Status</label>
                <label class="flex items-center gap-2 cursor-pointer">
                  <div class="w-10 h-5 rounded-full transition relative" :class="perfForm.is_active ? 'bg-emerald-500' : 'bg-gray-300'" @click="perfForm.is_active = !perfForm.is_active">
                    <div class="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all" :class="perfForm.is_active ? 'left-5' : 'left-0.5'" />
                  </div>
                  <span class="text-sm" :class="perfForm.is_active ? 'text-emerald-400' : 'text-gray-500'">{{ perfForm.is_active ? 'Active' : 'Inactive' }}</span>
                </label>
              </div>
              <div class="flex items-start gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0 pt-2">Bio</label>
                <textarea v-model="perfForm.bio" rows="4" placeholder="Short biography..."
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition resize-none" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">IAFD Link</label>
                <input v-model="perfForm.iafd_url" type="url" placeholder="https://www.iafd.com/person.rme/id=..."
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Alias</label>
                <input v-model="perfForm.alias" type="text" placeholder="Stage name or alias"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Real Name</label>
                <input v-model="perfForm.real_name" type="text" placeholder="Legal / birth name"
                  class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
              </div>
              <div class="flex items-center gap-4">
                <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Years Active</label>
                <div class="flex-1 flex items-center gap-2">
                  <input v-model="perfForm.career_start" type="number" placeholder="From" min="1970" :max="currentYear"
                    class="w-24 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
                  <span class="text-gray-400 text-sm">—</span>
                  <input v-model="perfForm.career_end" type="number" placeholder="To" min="1970" :max="currentYear"
                    class="w-24 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
                </div>
              </div>
            </div>
          </section>
        </div>

        <!-- Right Column – Attributes -->
        <aside class="w-96 bg-white rounded-2xl p-6 border border-gray-200 overflow-y-auto shrink-0">
          <h2 class="text-xl font-bold font-serif mb-5">Physical Attributes</h2>
          <div class="space-y-4">
            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Height (cm)</label>
              <input v-model="perfAttributes.height_cm" type="number" placeholder="e.g. 165"
                class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
            </div>
            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Ethnicity</label>
              <select v-model="perfAttributes.ethnicity"
                class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition">
                <option value="">Select ethnicity</option>
                <option v-for="option in actressOptions.ethnicity" :key="option" :value="option">{{ option }}</option>
              </select>
            </div>
            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Hair Color</label>
              <div class="flex-1"><AutocompleteInput v-model="perfAttributes.hair_color" :options="actressOptions.hairColor" placeholder="Search hair color..." /></div>
            </div>
            <div class="flex items-center gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0">Breast Size</label>
              <input v-model="perfAttributes.breast_size" type="text" placeholder="e.g. 34B"
                class="flex-1 px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition" />
            </div>
            <div class="flex items-start gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0 pt-2">Tattoos</label>
              <div class="flex-1"><MultiSelectDropdown v-model="perfAttributes.tattoos" :options="actressOptions.tattoos" :allowCustom="true" placeholder="Select or type tattoo..." /></div>
            </div>
            <div class="flex items-start gap-4">
              <label class="w-28 text-sm text-[#1a3a6e] shrink-0 pt-2">Piercings</label>
              <div class="flex-1"><MultiSelectDropdown v-model="perfAttributes.piercings" :options="actressOptions.piercings" :allowCustom="true" placeholder="Select or type piercing..." /></div>
            </div>
          </div>
          <button class="w-full mt-8 py-3 bg-[#0F7B0F] hover:bg-[#0a6a0a] disabled:opacity-50 text-white font-semibold rounded-xl transition"
            :disabled="perfSaving" @click="handlePerformerSave">
            {{ perfSaving ? 'Saving...' : 'Save Performer' }}
          </button>
        </aside>
      </div>

      <!-- ══════════════════════════════════════════════════════════
           SCRAPER TAB
           ══════════════════════════════════════════════════════════ -->
      <div v-show="activeTab === 'scraper'" class="flex-1 overflow-y-auto bg-[#F8F9FF] p-8">

        <!-- Sub-tabs -->
        <div class="flex gap-2 mb-6">
          <button class="px-5 py-2 text-sm font-semibold rounded-xl transition"
            :class="scraperSection === 'performer' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
            @click="scraperSection = 'performer'">Performer Scraper</button>
          <button class="px-5 py-2 text-sm font-semibold rounded-xl transition"
            :class="scraperSection === 'media' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
            @click="scraperSection = 'media'">Media Scraper</button>
        </div>

        <!-- Performer Scraper -->
        <template v-if="scraperSection === 'performer'">
          <h1 class="text-2xl font-bold text-[#111111] mb-1">Performer Scraper</h1>
          <p class="text-sm text-gray-400 mb-6">Look up performer info from IAFD by name or direct link.</p>

          <div class="flex gap-2 mb-4">
            <button class="px-4 py-1.5 text-sm font-semibold rounded-lg transition"
              :class="mode === 'name' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
              @click="mode = 'name'">Search by Name</button>
            <button class="px-4 py-1.5 text-sm font-semibold rounded-lg transition"
              :class="mode === 'url' ? 'bg-[#0B3D91] text-white' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
              @click="mode = 'url'">Paste IAFD URL</button>
          </div>

          <div class="bg-white rounded-2xl border border-gray-200 p-6 mb-6">
            <div v-if="mode === 'name'" class="flex gap-3">
              <input v-model="nameQuery" type="text" placeholder="e.g. Sara Isabelle"
                class="flex-1 px-4 py-2.5 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition"
                @keydown.enter="runSearch" />
              <button class="px-6 py-2.5 bg-[#0B3D91] hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center gap-2"
                :disabled="scraperLoading || !nameQuery.trim()" @click="runSearch">
                <svg v-if="scraperLoading" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                {{ scraperLoading ? 'Searching…' : 'Search' }}
              </button>
            </div>
            <div v-else class="flex gap-3">
              <input v-model="urlQuery" type="text" placeholder="https://www.iafd.com/person.rme/id=..."
                class="flex-1 px-4 py-2.5 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition"
                @keydown.enter="runSearch" />
              <button class="px-6 py-2.5 bg-[#0B3D91] hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center gap-2"
                :disabled="scraperLoading || !urlQuery.trim()" @click="runSearch">
                <svg v-if="scraperLoading" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                {{ scraperLoading ? 'Scraping…' : 'Scrape' }}
              </button>
            </div>
            <p v-if="scraperLoading" class="mt-3 text-xs text-gray-400">Opening a headless browser — this takes 15–30 seconds…</p>
            <p v-if="scraperError" class="mt-3 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{{ scraperError }}</p>
          </div>

          <div v-if="scraperResult" class="flex gap-6 items-start">
            <div class="shrink-0 flex flex-col gap-3 w-44">
              <div class="w-44 h-56 rounded-2xl border border-gray-200 overflow-hidden bg-indigo-900 flex items-center justify-center">
                <img v-if="scraperResult.photo_url" :src="scraperResult.photo_url" class="w-full h-full object-cover object-top" @error="$event.target.style.display = 'none'" />
                <svg v-else class="w-16 h-16 text-indigo-400/30" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><path d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0" /></svg>
              </div>
              <button v-if="scraperResult.iafd_url" class="text-xs text-[#0B3D91] underline underline-offset-2 text-left" @click="openUrl(scraperResult.iafd_url)">View on IAFD ↗</button>
              <div v-if="existingPerformer" class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 text-center">Already in library</div>
              <div v-else class="text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg px-2.5 py-1.5 text-center">New performer</div>
              <button class="w-full px-4 py-2.5 text-white text-sm font-semibold rounded-xl transition disabled:opacity-50 flex items-center justify-center gap-2"
                :class="existingPerformer ? 'bg-[#0B3D91] hover:bg-[#0a3580]' : 'bg-emerald-600 hover:bg-emerald-700'"
                :disabled="savingPerformer" @click="savePerformer">
                <svg v-if="savingPerformer" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                {{ savingPerformer ? 'Saving…' : existingPerformer ? 'Update Performer' : '+ Add as Performer' }}
              </button>
            </div>
            <div class="flex-1 bg-white rounded-2xl border border-gray-200 p-6 space-y-5">
              <div>
                <h2 class="text-xl font-bold font-serif">{{ scraperResult.name }}</h2>
                <p v-if="scraperResult.aka" class="text-xs text-gray-400 mt-0.5">AKA: {{ scraperResult.aka }}</p>
              </div>
              <div class="grid grid-cols-2 gap-x-8 gap-y-3">
                <div v-for="field in displayFields" :key="field.label" class="flex items-start gap-2">
                  <span class="text-xs text-gray-400 w-28 shrink-0 pt-px">{{ field.label }}</span>
                  <span class="text-sm text-[#111111] font-medium">{{ field.value }}</span>
                </div>
              </div>
              <div v-if="socialLinks.length" class="border-t border-gray-100 pt-4">
                <p class="text-xs text-gray-400 mb-2 uppercase tracking-wide">Social Networks</p>
                <div class="flex flex-wrap gap-2">
                  <button v-for="link in socialLinks" :key="link.label"
                    class="px-3 py-1 text-xs font-semibold rounded-full border border-[#0B3D91]/30 text-[#0B3D91] hover:bg-[#0B3D91] hover:text-white transition"
                    @click="openUrl(link.url)">{{ link.label }} ↗</button>
                </div>
              </div>
              <div v-if="scraperResult.awards?.length" class="border-t border-gray-100 pt-4">
                <p class="text-xs text-gray-400 mb-3 uppercase tracking-wide">Awards ({{ scraperResult.awards.length }})</p>
                <div class="space-y-2 max-h-64 overflow-y-auto pr-1">
                  <div v-for="(award, i) in scraperResult.awards" :key="i" class="flex items-center gap-3 px-3 py-2 rounded-lg bg-gray-50">
                    <span class="text-xs text-gray-400 font-mono w-10 shrink-0">{{ award.year }}</span>
                    <div class="flex-1 min-w-0">
                      <p class="text-xs font-semibold text-[#111111] truncate">{{ award.title }}</p>
                      <p class="text-xs text-gray-400">{{ award.organization }}</p>
                    </div>
                    <span class="text-xs font-semibold px-2 py-0.5 rounded-full shrink-0"
                      :class="award.result === 'Winner' ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-500'">{{ award.result }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div v-else-if="!scraperLoading && !scraperError" class="text-center py-20 text-gray-400">
            <svg class="w-12 h-12 mx-auto mb-3 opacity-30" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197" /></svg>
            <p class="text-sm">Search by name or paste an IAFD link to look up a performer</p>
          </div>
        </template>

        <!-- Media Scraper -->
        <template v-if="scraperSection === 'media'">
          <h1 class="text-2xl font-bold text-[#111111] mb-1">Media Scraper</h1>
          <p class="text-sm text-gray-400 mb-6">Paste an IAFD title URL to extract media info and performers.</p>

          <div class="bg-white rounded-2xl border border-gray-200 p-6 mb-6">
            <div class="flex gap-3">
              <input v-model="mediaUrl" type="text" placeholder="https://www.iafd.com/title.rme/id=..."
                class="flex-1 px-4 py-2.5 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm outline-none focus:border-[#0B3D91] transition"
                @keydown.enter="scrapeMedia" />
              <button class="px-6 py-2.5 bg-[#0B3D91] hover:bg-[#0B3D91]/90 text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center gap-2"
                :disabled="mediaLoading || !mediaUrl.trim()" @click="scrapeMedia">
                <svg v-if="mediaLoading" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                {{ mediaLoading ? 'Scraping…' : 'Scrape' }}
              </button>
            </div>
            <p v-if="mediaLoading" class="mt-3 text-xs text-gray-400">Opening a headless browser — this takes 15–30 seconds…</p>
            <p v-if="mediaError" class="mt-3 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{{ mediaError }}</p>
          </div>

          <div v-if="mediaMeta" class="flex gap-6 items-start">
            <div class="w-72 shrink-0 bg-white rounded-2xl border border-gray-200 p-5">
              <div class="flex items-center justify-between mb-3">
                <h2 class="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  Cast <span class="ml-1 text-[#0B3D91]">({{ mediaMatches.filter(m => m.performer).length }}/{{ mediaMatches.length }} in library)</span>
                </h2>
                <button class="text-xs text-gray-400 hover:text-[#0B3D91] transition"
                  @click="mediaMatches.forEach(m => m.included = !mediaMatches.every(x => x.included))">toggle all</button>
              </div>
              <div class="space-y-1.5 max-h-96 overflow-y-auto">
                <label v-for="m in mediaMatches" :key="m.name"
                  class="flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer transition"
                  :class="[!m.included ? 'opacity-40' : '', m.performer ? 'bg-green-50 hover:bg-green-100' : 'bg-gray-50 hover:bg-gray-100']">
                  <input type="checkbox" v-model="m.included" class="w-3.5 h-3.5 accent-[#0B3D91] shrink-0" />
                  <svg v-if="m.performer" class="w-3.5 h-3.5 text-green-600 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
                  <svg v-else class="w-3.5 h-3.5 text-amber-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>
                  <span class="text-sm" :class="m.performer ? 'font-semibold text-green-800' : 'text-amber-700'">{{ m.name }}</span>
                  <span v-if="!m.performer" class="text-xs text-amber-500 ml-auto">new</span>
                </label>
                <p v-if="!mediaMatches.length" class="text-xs text-gray-400 py-4 text-center">No cast found.</p>
              </div>
            </div>

            <div class="flex-1 bg-white rounded-2xl border border-gray-200 p-6 flex flex-col gap-5">
              <div v-if="existingVideo" class="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-700">
                <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                Will <strong class="mx-1">update</strong> existing entry: "{{ existingVideo.title }}"
              </div>
              <div v-else class="flex items-center gap-2 px-3 py-2 bg-green-50 border border-green-200 rounded-xl text-sm text-green-700">
                <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                Will <strong class="mx-1">create new</strong> media entry
              </div>

              <div class="grid grid-cols-2 gap-x-6 gap-y-4">
                <div><p class="text-xs text-gray-400 mb-1">Title</p><p class="text-sm font-semibold">{{ mediaMeta.title || '—' }}</p></div>
                <div><p class="text-xs text-gray-400 mb-1">Director</p><p class="text-sm">{{ mediaMeta.director || '—' }}</p></div>
                <div><p class="text-xs text-gray-400 mb-1">Studio</p><p class="text-sm">{{ mediaMeta.studio || '—' }}</p></div>
                <div><p class="text-xs text-gray-400 mb-1">Distributor</p><p class="text-sm">{{ mediaMeta.distributor || '—' }}</p></div>
                <div><p class="text-xs text-gray-400 mb-1">Year</p><p class="text-sm">{{ mediaMeta.published_at ? mediaMeta.published_at.slice(0,4) : '—' }}</p></div>
                <div><p class="text-xs text-gray-400 mb-1">Country</p><p class="text-sm">{{ mediaMeta.country_of_origin || '—' }}</p></div>
                <div><p class="text-xs text-gray-400 mb-1">Duration</p><p class="text-sm">{{ mediaMeta.duration ? Math.round(mediaMeta.duration / 60) + ' min' : '—' }}</p></div>
              </div>

              <div class="border-t border-gray-100 pt-4 flex flex-col gap-4">
                <div v-if="!existingVideo">
                  <p class="text-xs text-gray-400 mb-2">Save as</p>
                  <div class="flex gap-2">
                    <button class="px-4 py-1.5 rounded-full text-sm font-semibold transition border"
                      :class="mediaSaveType === 'full' ? 'bg-[#0B3D91] border-[#0B3D91] text-white' : 'bg-transparent border-gray-200 text-gray-500 hover:border-[#0B3D91]'"
                      @click="mediaSaveType = 'full'">Full Video</button>
                    <button class="px-4 py-1.5 rounded-full text-sm font-semibold transition border"
                      :class="mediaSaveType === 'picture' ? 'bg-pink-600 border-pink-500 text-white' : 'bg-transparent border-gray-200 text-gray-500 hover:border-pink-500'"
                      @click="mediaSaveType = 'picture'">Picture Set</button>
                    <button class="px-4 py-1.5 rounded-full text-sm font-semibold transition border"
                      :class="mediaSaveType === 'scene' ? 'bg-violet-600 border-violet-500 text-white' : 'bg-transparent border-gray-200 text-gray-500 hover:border-violet-500'"
                      @click="mediaSaveType = 'scene'">Scene</button>
                  </div>
                </div>
                <button class="px-6 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition disabled:opacity-50 flex items-center gap-2 self-start"
                  :disabled="scraperSaving" @click="saveToLibrary">
                  <svg v-if="scraperSaving" class="w-4 h-4 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8"/></svg>
                  {{ scraperSaving ? 'Saving…' : existingVideo ? 'Update in Library' : 'Save to Library' }}
                </button>
              </div>
            </div>
          </div>

          <div v-else-if="!mediaLoading && !mediaError" class="text-center py-20 text-gray-400">
            <svg class="w-12 h-12 mx-auto mb-3 opacity-30" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg>
            <p class="text-sm">Paste an IAFD title URL to get started</p>
          </div>
        </template>

      </div>
    </div>
  </div>
</template>
