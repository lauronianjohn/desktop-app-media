<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: 'Search...' },
  allowCustom: { type: Boolean, default: false }
})

const emit = defineEmits(['update:modelValue'])
const open = ref(false)
const search = ref('')
const container = ref(null)
const inputEl = ref(null)

function onOutsideClick(e) {
  if (container.value && !e.composedPath().includes(container.value)) open.value = false
}
onMounted(() => document.addEventListener('mousedown', onOutsideClick))
onUnmounted(() => document.removeEventListener('mousedown', onOutsideClick))

const sortedSelected = computed(() =>
  [...props.modelValue].sort((a, b) => a.localeCompare(b))
)

const filtered = computed(() => {
  const q = search.value.toLowerCase().trim()
  return [...props.options]
    .sort((a, b) => a.localeCompare(b))
    .filter(o => !props.modelValue.includes(o) && (!q || o.toLowerCase().includes(q)))
})

function select(opt) {
  emit('update:modelValue', [...props.modelValue, opt].sort((a, b) => a.localeCompare(b)))
  search.value = ''
  nextTick(() => inputEl.value?.focus())
}

function addCustom() {
  const val = search.value.trim()
  if (!val || props.modelValue.includes(val)) { search.value = ''; return }
  emit('update:modelValue', [...props.modelValue, val].sort((a, b) => a.localeCompare(b)))
  search.value = ''
  nextTick(() => inputEl.value?.focus())
}

function remove(opt) {
  emit('update:modelValue', props.modelValue.filter(o => o !== opt))
}

function onKeydown(e) {
  if (e.key === 'Enter' && props.allowCustom) {
    e.preventDefault()
    addCustom()
  }
}
</script>

<template>
  <div ref="container" class="relative">
    <div v-if="modelValue.length" class="flex flex-wrap gap-1 mb-1.5">
      <span
        v-for="val in sortedSelected" :key="val"
        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[#0B3D91]/10 text-[#0B3D91] border border-[#0B3D91]/20"
      >
        {{ val }}
        <button type="button" class="leading-none hover:text-red-500 transition" @click="remove(val)">×</button>
      </span>
    </div>
    <input
      ref="inputEl"
      v-model="search"
      type="text"
      :placeholder="placeholder"
      class="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
      @focus="open = true"
      @keydown="onKeydown"
    />
    <div
      v-if="open"
      class="absolute z-50 top-full mt-1 left-0 right-0 bg-white border border-gray-200 rounded-lg shadow-xl max-h-48 overflow-y-auto"
    >
      <button
        v-if="allowCustom && search.trim() && !options.map(o => o.toLowerCase()).includes(search.trim().toLowerCase())"
        type="button"
        class="w-full text-left px-3 py-2 text-sm text-[#0B3D91] font-medium hover:bg-blue-50 transition"
        @mousedown.prevent="addCustom"
      >
        Add "{{ search.trim() }}"
      </button>
      <button
        v-for="opt in filtered" :key="opt"
        type="button"
        class="w-full text-left px-3 py-2 text-sm text-[#111111] hover:bg-gray-50 transition"
        @mousedown.prevent="select(opt)"
      >
        {{ opt }}
      </button>
      <div
        v-if="filtered.length === 0 && !(allowCustom && search.trim())"
        class="px-3 py-2 text-sm text-gray-400"
      >
        {{ modelValue.length === options.length && options.length > 0 ? 'All options selected' : 'No results' }}
      </div>
    </div>
  </div>
</template>
