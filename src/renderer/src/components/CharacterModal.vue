<script setup>
import CharacterViewer from './CharacterViewer.vue'
import { useCharacterStore } from '../stores/character'
import MultiSelectDropdown from './MultiSelectDropdown.vue'

defineProps({
  show: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'submit'])
const character = useCharacterStore()

function toggleBreastSize(size) {
  const idx = character.details.breastSizes.indexOf(size.label)
  if (idx === -1) character.details.breastSizes.push(size.label)
  else character.details.breastSizes.splice(idx, 1)
  // Only apply to model when exactly 1 size is selected
  if (character.details.breastSizes.length === 1) {
    const target = character.categories.breast.sizes.find(s => s.label === character.details.breastSizes[0])
    if (target) character.applySize(target)
  }
}


function submitFilter() {
  emit('submit', {
    ethnicity: character.details.ethnicity?.length ? character.details.ethnicity.join(',') : undefined,
    hairColor: character.details.hairColor || undefined,
    tattoo: character.details.tattoos.length ? character.details.tattoos.join(',') : undefined,
    piercing: character.details.piercings.length ? character.details.piercings.join(',') : undefined,
    breastSizes: character.details.breastSizes.length ? character.details.breastSizes : undefined,
    birthday: character.details.birthday || undefined,
    activeYearFrom: character.details.activeYearFrom || undefined,
    activeYearTo: character.details.activeYearTo || undefined,
  })
  emit('close')
}

const categoryKeys = Object.keys(character.categories)
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="fixed inset-0 z-[100] flex items-center justify-center"
      >
        <div
          class="absolute inset-0 bg-black/60 backdrop-blur-sm"
          @click="emit('close')"
        />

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

                  <!-- Breast size — multi-select pills; 1 selected = apply to model -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-2">
                      Breast size
                      <span v-if="character.details.breastSizes.length > 1" class="ml-1 text-xs text-gray-400">(multiple = filter only)</span>
                    </label>
                    <div class="flex flex-wrap gap-2">
                      <button
                        v-for="size in character.categories.breast.sizes"
                        :key="size.label"
                        type="button"
                        class="px-3 py-1 rounded-full text-xs font-semibold border transition"
                        :class="character.details.breastSizes.includes(size.label)
                          ? 'bg-[#0B3D91] border-[#0B3D91] text-white'
                          : 'bg-white border-gray-200 text-gray-500 hover:border-[#0B3D91] hover:text-[#111111]'"
                        @click="toggleBreastSize(size)"
                      >{{ size.label }}</button>
                    </div>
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
                    <label class="block text-sm text-[#1a3a6e] mb-1">Birthday</label>
                    <input
                      v-model="character.details.birthday"
                      type="date"
                      class="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm text-[#111111] outline-none focus:border-[#0B3D91] transition"
                    />
                  </div>

                  <!-- Year of active career -->
                  <div>
                    <label class="block text-sm text-[#1a3a6e] mb-1">Year of active career</label>
                    <div class="flex items-center gap-2">
                      <input
                        v-model="character.details.activeYearFrom"
                        type="number"
                        min="1900"
                        max="2100"
                        placeholder="From"
                        class="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm text-[#111111] outline-none focus:border-[#0B3D91] transition"
                      />
                      <span class="text-gray-500 text-sm">to</span>
                      <input
                        v-model="character.details.activeYearTo"
                        type="number"
                        min="1900"
                        max="2100"
                        placeholder="To"
                        class="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm text-[#111111] outline-none focus:border-[#0B3D91] transition"
                      />
                    </div>
                  </div>

                </div>
              </div>

              <div v-else-if="character.activeCategory === 'nose'">
                <div
                  v-for="slider in character.categories.nose.sliders"
                  :key="slider.key"
                  class="mb-6"
                >
                  <div class="flex justify-between mb-2">
                    <label class="text-sm font-medium text-[#111111]">{{ slider.label }}</label>
                    <span class="text-sm text-gray-500">
                      {{ Math.round(character.morphTargets[slider.key] * 100) }}%
                    </span>
                  </div>
                  <input
                    type="range"
                    :min="0"
                    :max="100"
                    :value="character.morphTargets[slider.key] * 100"
                    class="w-full accent-[#0B3D91]"
                    @input="character.setMorph(slider.key, $event.target.value / 100)"
                  />
                </div>
              </div>

              <div v-else-if="character.activeCategory === 'hair'">
                <h3 class="text-lg font-bold mb-4 text-[#111111]">Hair Style</h3>
                <div class="grid grid-cols-3 gap-3">
                  <button
                    v-for="style in character.categories.hair.styles"
                    :key="style"
                    class="px-4 py-3 rounded-xl text-sm font-medium transition border"
                    :class="
                      character.selectedHairStyle === style
                        ? 'bg-[#0B3D91] text-white border-[#0B3D91]'
                        : 'text-gray-500 hover:text-[#111111] border-gray-200 hover:border-[#0B3D91]'
                    "
                    @click="character.selectedHairStyle = style"
                  >
                    {{ style }}
                  </button>
                </div>
              </div>

              <div v-else-if="character.categories[character.activeCategory]?.sliders">
                <div
                  v-for="slider in character.categories[character.activeCategory].sliders"
                  :key="slider.key"
                  class="mb-6"
                >
                  <div class="flex justify-between mb-2">
                    <label class="text-sm font-medium text-[#111111]">{{ slider.label }}</label>
                    <span class="text-sm text-gray-500">
                      {{ Math.round(character.morphTargets[slider.key] * 100) }}%
                    </span>
                  </div>
                  <input
                    type="range"
                    :min="0"
                    :max="100"
                    :value="character.morphTargets[slider.key] * 100"
                    class="w-full accent-[#0B3D91]"
                    @input="character.setMorph(slider.key, $event.target.value / 100)"
                  />
                </div>
              </div>

              <div class="mt-8 pt-6 border-t border-gray-200 flex items-center gap-3">
                <button
                  class="flex-1 py-2.5 rounded-full border border-gray-300 text-gray-500 hover:bg-gray-100 hover:text-[#111111] transition text-sm font-medium"
                  @click="character.resetAll()"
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

            <div class="flex-1 bg-[#F0F4FF] rounded-2xl border border-gray-200 overflow-hidden">
              <CharacterViewer />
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
