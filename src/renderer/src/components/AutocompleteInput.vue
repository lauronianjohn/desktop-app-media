<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'

const props = defineProps({
  modelValue: { type: String, default: '' },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: 'Search...' },
})
const emit = defineEmits(['update:modelValue'])

const inputVal = ref(props.modelValue)
const open = ref(false)
const root = ref(null)

watch(() => props.modelValue, (val) => {
  if (val !== inputVal.value) inputVal.value = val
})

const filtered = computed(() => {
  const q = (inputVal.value || '').toLowerCase().trim()
  if (!q) return props.options.slice(0, 50)
  return props.options.filter(o => o.toLowerCase().includes(q)).slice(0, 50)
})

function onInput(e) {
  inputVal.value = e.target.value
  emit('update:modelValue', e.target.value)
  open.value = true
}

function select(opt) {
  inputVal.value = opt
  emit('update:modelValue', opt)
  open.value = false
}

function onClickOutside(e) {
  if (root.value && !root.value.contains(e.target)) open.value = false
}

onMounted(() => document.addEventListener('mousedown', onClickOutside))
onBeforeUnmount(() => document.removeEventListener('mousedown', onClickOutside))
</script>

<template>
  <div ref="root" class="relative">
    <input
      :value="inputVal"
      :placeholder="placeholder"
      type="text"
      class="w-full px-4 py-2 rounded-lg bg-[#F0F4FF] border border-gray-200 text-sm text-[#111111] placeholder-gray-400 outline-none focus:border-[#0B3D91] transition"
      @input="onInput"
      @focus="open = true"
    />
    <ul
      v-if="open && filtered.length"
      class="absolute z-50 left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-white border border-gray-200 rounded-lg shadow-lg"
    >
      <li
        v-for="opt in filtered"
        :key="opt"
        class="px-4 py-2 text-sm text-[#111111] cursor-pointer hover:bg-[#F0F4FF] transition"
        @mousedown.prevent="select(opt)"
      >
        {{ opt }}
      </li>
    </ul>
  </div>
</template>
