import { defineStore } from 'pinia'
import { ref, reactive } from 'vue'
import { actressOptions } from '../constants/actressOptions'

export const useCharacterStore = defineStore('character', () => {
  const activeCategory = ref('breast')
  const activeSubTab = ref(null)

  const morphTargets = reactive({
    MT_Waist: 0,
    MT_Shoulders: 0,
    MT_Weight: 0,
    MT_Breast: 0,
    MT_HipWidth: 0,
    MT_NoseWidth: 0,
    MT_JawWidth: 0,
    MT_CheekFullness: 0
  })

  const categories = {
    breast: {
      label: 'Filter',
      shapes: [
        { label: 'Perky', key: 'MT_Breast', presetValue: 0.3 },
        { label: 'Busty', key: 'MT_Breast', presetValue: 0.8 },
        { label: 'Athletic', key: 'MT_Breast', presetValue: 0.1 },
        { label: 'Round', key: 'MT_Breast', presetValue: 0.6 },
        { label: 'Relaxed', key: 'MT_Breast', presetValue: 0.4 }
      ],
      sizes: [
        { label: 'x-small', breast: 0.1 },
        { label: 'small', breast: 0.3 },
        { label: 'medium', breast: 0.5 },
        { label: 'large', breast: 0.7 },
        { label: 'x-large', breast: 0.9 }
      ]
    },
  }

  const selectedShape = ref('Perky')
  const selectedSize = ref('medium')
  const breastSize = ref(0.5)
  const selectedHairStyle = ref('Short')
  const details = reactive({
    ethnicity: '',
    hairColor: [],
    tattoos: [],
    piercings: [],
    breastSizes: [],
    birthday: '',
    activeYears: [],
    gender: '',
    genderCustom: ''
  })

  // Seeded with the static fallback list; loadDetailOptions() replaces these with the
  // live distinct values from the database so edits made in Settings > Manage Filter
  // Values are reflected here instead of only ever showing the hardcoded defaults.
  const detailOptions = reactive({
    ethnicity: [...actressOptions.ethnicity],
    hairColor: [...actressOptions.hairColor],
    tattoo: [...actressOptions.tattoos],
    piercing: [...actressOptions.piercings]
  })

  async function loadDetailOptions() {
    try {
      const [ethnicity, hairColor, tattoo, piercing] = await Promise.all([
        window.db.performers.getDistinctAttributeValues('ethnicity'),
        window.db.performers.getDistinctAttributeValues('hair_color'),
        window.db.performers.getDistinctCsvAttributeValues('tattoos_desc'),
        window.db.performers.getDistinctCsvAttributeValues('piercings_desc'),
      ])
      if (ethnicity?.length) detailOptions.ethnicity = ethnicity
      if (hairColor?.length) detailOptions.hairColor = hairColor
      if (tattoo?.length) detailOptions.tattoo = tattoo
      if (piercing?.length) detailOptions.piercing = piercing
    } catch {
      // Keep the static fallback if the DB query fails
    }
  }

  function setMorph(key, value) {
    if (key in morphTargets) {
      morphTargets[key] = Math.max(0, Math.min(1, value))
    }
  }

  function applyPreset(shape) {
    selectedShape.value = shape.label
    setMorph(shape.key, shape.presetValue)
  }

  function applySize(size) {
    selectedSize.value = size.label
    breastSize.value = size.breast
    setMorph('MT_Breast', size.breast)
  }

  function resetAll() {
    for (const key in morphTargets) {
      morphTargets[key] = 0
    }
    selectedShape.value = 'Perky'
    selectedSize.value = 'medium'
    breastSize.value = 0.5
    details.tattoos = []
    details.piercings = []
    details.breastSizes = []
    details.birthday = ''
    details.ethnicity = ''
    details.hairColor = []
    details.activeYears = []
    details.gender = ''
    details.genderCustom = ''
  }

  return {
    activeCategory,
    activeSubTab,
    morphTargets,
    categories,
    selectedShape,
    selectedSize,
    breastSize,
    selectedHairStyle,
    details,
    detailOptions,
    loadDetailOptions,
    setMorph,
    applyPreset,
    applySize,
    resetAll
  }
})
