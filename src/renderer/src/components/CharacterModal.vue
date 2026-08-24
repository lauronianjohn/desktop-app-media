<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import CharacterViewer from './CharacterViewer.vue'
import { useCharacterStore } from '../stores/character'
import { useMediaPath } from '../composables/useMediaPath.js'
import MultiSelectDropdown from './MultiSelectDropdown.vue'
import { actressOptions } from '../constants/actressOptions'

const breastSizeOptions = actressOptions.breastSize
const currentYear = new Date().getFullYear()
const yearOptions = Array.from({ length: currentYear - 1970 + 1 }, (_, i) => String(currentYear - i))

const props = defineProps({
  show: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'submit', 'select'])
const character = useCharacterStore()

// Refresh filter options from the DB each time the modal opens, so edits made in
// Settings > Manage Filter Values (e.g. renaming a hair color) show up here.
watch(() => props.show, (val) => { if (val) character.loadDetailOptions() }, { immediate: true })
const { resolveImagePath } = useMediaPath()

const gender = ref([])
const genderOptions = ['Female', 'Male', 'Customizable']

function toggleBreastSize(size) {
  const idx = character.details.breastSizes.indexOf(size.label)
  if (idx === -1) character.details.breastSizes.push(size.label)
  else character.details.breastSizes.splice(idx, 1)
  if (character.details.breastSizes.length === 1) {
    const target = character.categories.breast.sizes.find(s => s.label === character.details.breastSizes[0])
    if (target) character.applySize(target)
  }
}

function buildPreviewFilters() {
  return {
    gender: gender.value.length ? gender.value.join(',') : undefined,
    ethnicity: character.details.ethnicity?.length ? character.details.ethnicity.join(',') : undefined,
    hair_color: Array.isArray(character.details.hairColor)
      ? (character.details.hairColor.length ? character.details.hairColor.join(',') : undefined)
      : (character.details.hairColor || undefined),
    tattoo: character.details.tattoos.length ? character.details.tattoos.join(',') : undefined,
    piercing: character.details.piercings.length ? character.details.piercings.join(',') : undefined,
    breast_sizes: character.details.breastSizes.length ? [...character.details.breastSizes] : undefined,
    birthday: character.details.birthday || undefined,
    active_years: character.details.activeYears.length ? [...character.details.activeYears] : undefined,
    limit: previewPerPage,
    offset: (previewPage.value - 1) * previewPerPage,
  }
}

const previewPerformers = ref([])
const previewLoading = ref(false)
const previewPage = ref(1)
const previewTotal = ref(0)
const previewPerPage = 24
const previewTotalPages = computed(() => Math.max(1, Math.ceil(previewTotal.value / previewPerPage)))
const viewMode = ref('grid')
const showModel = ref(false)

async function loadPreview() {
  previewLoading.value = true
  try {
    const f = buildPreviewFilters()
    const [performers, total] = await Promise.all([
      window.db.performers.getAll(f),
      window.db.performers.count(f)
    ])
    previewPerformers.value = performers
    previewTotal.value = total
  } catch {
    previewPerformers.value = []
    previewTotal.value = 0
  } finally {
    previewLoading.value = false
  }
}

// Reload preview whenever any filter changes (reset to page 1)
watch(
  [gender, () => character.details.ethnicity, () => character.details.hairColor,
   () => character.details.tattoos, () => character.details.piercings,
   () => character.details.breastSizes, () => character.details.birthday,
   () => character.details.activeYears],
  () => { previewPage.value = 1; loadPreview() },
  { deep: true }
)
watch(previewPage, loadPreview)

function submitFilter() {
  emit('submit', {
    gender: gender.value.length ? gender.value.join(',') : undefined,
    ethnicity: character.details.ethnicity?.length ? character.details.ethnicity.join(',') : undefined,
    hairColor: Array.isArray(character.details.hairColor)
      ? (character.details.hairColor.length ? character.details.hairColor.join(',') : undefined)
      : (character.details.hairColor || undefined),
    tattoo: character.details.tattoos.length ? character.details.tattoos.join(',') : undefined,
    piercing: character.details.piercings.length ? character.details.piercings.join(',') : undefined,
    breastSizes: character.details.breastSizes.length ? [...character.details.breastSizes] : undefined,
    birthday: character.details.birthday || undefined,
    activeYears: character.details.activeYears.length ? [...character.details.activeYears] : undefined,
  })
  loadPreview()
}

function clearAll() {
  gender.value = []
  character.resetAll()
}

const categoryKeys = Object.keys(character.categories)

// Load on first open
loadPreview()
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="show" class="fixed inset-0 z-[100] flex items-center justify-center">
        <div class="absolute inset-0 bg-black/60 backdrop-blur-sm" @click="emit('close')" />

        <div class="relative w-[95vw] max-w-[1600px] h-[92vh] bg-white rounded-2xl border border-gray-200 shadow-2xl flex flex-col overflow-hidden">
          <div class="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
            <h2 class="text-2xl font-bold italic font-serif text-[#111111]">Performer Filter</h2>
            <button
              class="p-2 rounded-lg text-gray-500 hover:text-[#111111] hover:bg-gray-100 transition"
              @click="emit('close')"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div class="flex flex-1 overflow-hidden p-4 gap-4">
            <!-- Left: filter fields -->
            <div class="w-[440px] bg-[#F0F4FF] rounded-2xl border border-gray-200 overflow-y-auto shrink-0 p-6">
              <div class="flex gap-6 mb-6 border-b border-gray-200 pb-3">
                <button
                  v-for="key in categoryKeys"
                  :key="key"
                  class="text-base font-semibold transition pb-1"
                  :class="
                    character.activeCategory === key
                      ? 'text-[#0B3D91] border-b-2 border-[#0B3D91]'
                      : 'text-gray-400 hover:text-[#111111]'
                  "
                  @click="character.activeCategory = key"
                >
                  {{ character.categories[key].label }}
                </button>
              </div>

              <div v-if="character.activeCategory === 'breast'">
                <div class="space-y-4 mb-8">

                  <!-- Sex -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-1">Sex</label>
                    <MultiSelectDropdown
                      v-model="gender"
                      :options="genderOptions"
                      placeholder="Search sex..."
                    />
                  </div>

                  <!-- Breast size -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-1">Breast size</label>
                    <MultiSelectDropdown
                      v-model="character.details.breastSizes"
                      :options="breastSizeOptions"
                      :allow-custom="true"
                      placeholder="Search breast size..."
                    />
                  </div>

                  <!-- Ethnicity -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-1">Ethnicity</label>
                    <MultiSelectDropdown
                      :model-value="Array.isArray(character.details.ethnicity) ? character.details.ethnicity : (character.details.ethnicity ? [character.details.ethnicity] : [])"
                      :options="character.detailOptions.ethnicity"
                      placeholder="Search ethnicity..."
                      @update:model-value="character.details.ethnicity = $event"
                    />
                  </div>

                  <!-- Hair color -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-1">Hair color</label>
                    <MultiSelectDropdown
                      :model-value="Array.isArray(character.details.hairColor) ? character.details.hairColor : (character.details.hairColor ? [character.details.hairColor] : [])"
                      :options="character.detailOptions.hairColor"
                      placeholder="Search hair color..."
                      @update:model-value="character.details.hairColor = $event"
                    />
                  </div>

                  <!-- Tattoo -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-1">Tattoo</label>
                    <MultiSelectDropdown
                      v-model="character.details.tattoos"
                      :options="character.detailOptions.tattoo"
                      :allow-custom="true"
                      placeholder="Search tattoo..."
                    />
                  </div>

                  <!-- Piercing -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-1">Piercing</label>
                    <MultiSelectDropdown
                      v-model="character.details.piercings"
                      :options="character.detailOptions.piercing"
                      :allow-custom="true"
                      placeholder="Search piercing..."
                    />
                  </div>

                  <!-- Birthday -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-1">Birthday <span class="text-gray-400 font-normal text-xs">(same day &amp; month)</span></label>
                    <input
                      v-model="character.details.birthday"
                      type="date"
                      class="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm text-[#111111] outline-none focus:border-[#0B3D91] transition"
                    />
                  </div>

                  <!-- Year of active career -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-1">Year of active career</label>
                    <MultiSelectDropdown
                      v-model="character.details.activeYears"
                      :options="yearOptions"
                      :allow-custom="true"
                      placeholder="Search year..."
                    />
                  </div>

                </div>
              </div>

              <div v-else-if="character.activeCategory === 'nose'">
                <div v-for="slider in character.categories.nose.sliders" :key="slider.key" class="mb-6">
                  <div class="flex justify-between mb-2">
                    <label class="text-sm font-medium text-[#111111]">{{ slider.label }}</label>
                    <span class="text-sm text-gray-500">{{ Math.round(character.morphTargets[slider.key] * 100) }}%</span>
                  </div>
                  <input type="range" :min="0" :max="100" :value="character.morphTargets[slider.key] * 100" class="w-full accent-[#0B3D91]" @input="character.setMorph(slider.key, $event.target.value / 100)" />
                </div>
              </div>

              <div v-else-if="character.activeCategory === 'hair'">
                <h3 class="text-lg font-bold mb-4 text-[#111111]">Hair Style</h3>
                <div class="grid grid-cols-3 gap-3">
                  <button
                    v-for="style in character.categories.hair.styles"
                    :key="style"
                    class="px-4 py-3 rounded-xl text-sm font-medium transition border"
                    :class="character.selectedHairStyle === style ? 'bg-[#0B3D91] text-white border-[#0B3D91]' : 'text-gray-500 hover:text-[#111111] border-gray-200 hover:border-[#0B3D91]'"
                    @click="character.selectedHairStyle = style"
                  >{{ style }}</button>
                </div>
              </div>

              <div v-else-if="character.categories[character.activeCategory]?.sliders">
                <div v-for="slider in character.categories[character.activeCategory].sliders" :key="slider.key" class="mb-6">
                  <div class="flex justify-between mb-2">
                    <label class="text-sm font-medium text-[#111111]">{{ slider.label }}</label>
                    <span class="text-sm text-gray-500">{{ Math.round(character.morphTargets[slider.key] * 100) }}%</span>
                  </div>
                  <input type="range" :min="0" :max="100" :value="character.morphTargets[slider.key] * 100" class="w-full accent-[#0B3D91]" @input="character.setMorph(slider.key, $event.target.value / 100)" />
                </div>
              </div>

              <div class="mt-8 pt-6 border-t border-gray-200 flex items-center gap-3">
                <button
                  class="flex-1 py-2.5 rounded-full border border-gray-300 text-gray-500 hover:bg-gray-100 hover:text-[#111111] transition text-sm font-medium"
                  @click="clearAll()"
                >
                  Clear All
                </button>
                <button
                  class="flex-1 py-2.5 rounded-full bg-[#0B3D91] hover:bg-[#0a3580] text-white transition text-sm font-bold"
                  @click="submitFilter"
                >
                  Search
                </button>
              </div>
            </div>

            <!-- Right: results or 3D model -->
            <div class="flex-1 bg-[#F0F4FF] rounded-2xl border border-gray-200 overflow-hidden flex flex-col">

              <!-- Panel header -->
              <div class="flex items-center justify-between px-5 py-3 border-b border-gray-200 shrink-0">
                <div class="flex items-center gap-3">
                  <span class="text-sm font-semibold text-[#1a3a6e]">
                    {{ showModel ? '3D Model' : 'Results' }}
                  </span>
                  <span v-if="!showModel" class="text-xs text-gray-400">
                    {{ previewTotal }} performer{{ previewTotal !== 1 ? 's' : '' }}
                  </span>
                </div>
                <div class="flex items-center gap-2">
                  <!-- Grid/List toggle (only in results view) -->
                  <template v-if="!showModel">
                    <button
                      class="p-1.5 rounded-lg transition"
                      :class="viewMode === 'grid' ? 'bg-[#0B3D91] text-white' : 'text-gray-400 hover:text-[#111111]'"
                      title="Grid view"
                      @click="viewMode = 'grid'"
                    >
                      <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                        <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>
                      </svg>
                    </button>
                    <button
                      class="p-1.5 rounded-lg transition"
                      :class="viewMode === 'list' ? 'bg-[#0B3D91] text-white' : 'text-gray-400 hover:text-[#111111]'"
                      title="List view"
                      @click="viewMode = 'list'"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>
                      </svg>
                    </button>
                  </template>
                  <!-- Toggle model/results -->
                  <button
                    class="ml-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition"
                    :class="showModel ? 'bg-[#0B3D91] text-white border-[#0B3D91]' : 'bg-white text-gray-500 border-gray-200 hover:border-[#0B3D91] hover:text-[#111111]'"
                    @click="showModel = !showModel"
                  >
                    {{ showModel ? 'Show Results' : 'Show 3D Model' }}
                  </button>
                </div>
              </div>

              <!-- 3D Model -->
              <div v-if="showModel" class="flex-1 overflow-hidden">
                <CharacterViewer />
              </div>

              <!-- Results -->
              <template v-else>
                <div v-if="previewLoading" class="flex-1 flex items-center justify-center">
                  <svg class="w-6 h-6 animate-spin text-[#0B3D91]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8" /></svg>
                </div>
                <div v-else-if="previewPerformers.length === 0" class="flex-1 flex flex-col items-center justify-center gap-2 text-gray-400">
                  <svg class="w-10 h-10" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" stroke-linecap="round"/></svg>
                  <p class="text-sm">No performers match these filters</p>
                </div>

                <!-- Grid view -->
                <div v-else-if="viewMode === 'grid'" class="flex-1 overflow-y-auto p-4">
                  <div class="grid grid-cols-4 gap-3">
                    <div
                      v-for="p in previewPerformers" :key="p.id"
                      class="bg-white rounded-xl border border-gray-200 overflow-hidden cursor-pointer hover:shadow-md transition flex flex-col"
                      @click="emit('select', p)"
                    >
                      <div class="aspect-[3/4] bg-gray-100 overflow-hidden">
                        <img
                          v-if="p.profile_image_path"
                          :src="resolveImagePath(p.profile_image_path)"
                          :alt="p.name"
                          class="w-full h-full object-cover"
                        />
                        <div v-else class="w-full h-full flex items-center justify-center bg-gray-200">
                          <svg class="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" stroke-linecap="round"/></svg>
                        </div>
                      </div>
                      <div class="px-2 py-1.5">
                        <p class="text-xs font-semibold truncate text-[#111111]">{{ p.name }}</p>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- List view -->
                <div v-else class="flex-1 overflow-y-auto">
                  <div
                    v-for="p in previewPerformers" :key="p.id"
                    class="flex items-center gap-3 px-4 py-2.5 border-b border-gray-100 hover:bg-white/60 transition cursor-pointer"
                    @click="emit('select', p)"
                  >
                    <div class="w-10 h-10 rounded-full overflow-hidden bg-gray-200 shrink-0">
                      <img
                        v-if="p.profile_image_path"
                        :src="resolveImagePath(p.profile_image_path)"
                        :alt="p.name"
                        class="w-full h-full object-cover"
                      />
                      <div v-else class="w-full h-full flex items-center justify-center">
                        <svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" stroke-linecap="round"/></svg>
                      </div>
                    </div>
                    <div class="flex-1 min-w-0">
                      <p class="text-sm font-semibold text-[#111111] truncate">{{ p.name }}</p>
                      <p v-if="p.ethnicity" class="text-xs text-gray-400 truncate">{{ p.ethnicity }}</p>
                    </div>
                  </div>
                </div>

                <!-- Pagination -->
                <div v-if="previewTotalPages > 1" class="shrink-0 flex items-center justify-center gap-1 px-4 py-2 border-t border-gray-200 bg-white">
                  <button
                    class="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:text-[#0B3D91] hover:bg-blue-50 transition disabled:opacity-30"
                    :disabled="previewPage === 1"
                    @click="previewPage--"
                  >
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>
                  </button>
                  <template v-for="p in previewTotalPages" :key="p">
                    <button
                      v-if="p === 1 || p === previewTotalPages || Math.abs(p - previewPage) <= 1"
                      class="w-7 h-7 rounded text-xs font-semibold transition"
                      :class="p === previewPage ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-[#0B3D91] hover:bg-blue-50'"
                      @click="previewPage = p"
                    >{{ p }}</button>
                    <span v-else-if="p === 2 && previewPage > 3" class="text-gray-400 text-xs px-1">…</span>
                    <span v-else-if="p === previewTotalPages - 1 && previewPage < previewTotalPages - 2" class="text-gray-400 text-xs px-1">…</span>
                  </template>
                  <button
                    class="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:text-[#0B3D91] hover:bg-blue-50 transition disabled:opacity-30"
                    :disabled="previewPage === previewTotalPages"
                    @click="previewPage++"
                  >
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
                  </button>
                </div>
              </template>

            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.3s ease;
}
.modal-enter-active .relative,
.modal-leave-active .relative {
  transition: transform 0.3s ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-from .relative {
  transform: scale(0.95);
}
</style>
