import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useSettingsStore = defineStore('settings', () => {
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
  const authEmail = ref('')
  const authPassword = ref('')
  const darkMode = ref(false)
  const serpApiKey = ref('')
  const imgbbApiKey = ref('')
  const scrappeyApiKey = ref('')

  async function load() {
    const all = await window.db.settings.getAll()
    backgroundImage.value = all.background_image || ''
    backgroundColor.value = all.background_color || ''
    globalBgColor.value = all.global_bg_color || ''
    sidebarColor.value = all.sidebar_color || ''
    cardColor.value = all.card_color || ''
    textColor.value = all.text_color || ''
    buttonColor.value = all.button_color || ''
    buttonTextColor.value = all.button_text_color || ''
    appTitle.value = all.app_title || ''
    welcomeMessage.value = all.welcome_message || ''
    userName.value = all.user_name || ''
    videoDirectory.value = all.video_directory || ''
    imageDirectory.value = all.image_directory || ''
    coverDirectory.value = all.cover_directory || ''
    apiBaseUrl.value = all.api_base_url || 'http://localhost:8000/api/v1'
    authEmail.value = all.auth_email || ''
    authPassword.value = all.auth_password || ''
    darkMode.value = all.dark_mode === 'true'
    serpApiKey.value = all.serp_api_key || ''
    imgbbApiKey.value = all.imgbb_api_key || ''
    scrappeyApiKey.value = all.scrappey_api_key || ''
  }

  async function save() {
    await window.db.settings.set('background_image', backgroundImage.value)
    await window.db.settings.set('background_color', backgroundColor.value)
    await window.db.settings.set('global_bg_color', globalBgColor.value)
    await window.db.settings.set('sidebar_color', sidebarColor.value)
    await window.db.settings.set('card_color', cardColor.value)
    await window.db.settings.set('text_color', textColor.value)
    await window.db.settings.set('button_color', buttonColor.value)
    await window.db.settings.set('button_text_color', buttonTextColor.value)
    await window.db.settings.set('app_title', appTitle.value)
    await window.db.settings.set('welcome_message', welcomeMessage.value)
    await window.db.settings.set('user_name', userName.value)
    await window.db.settings.set('video_directory', videoDirectory.value)
    await window.db.settings.set('image_directory', imageDirectory.value)
    await window.db.settings.set('cover_directory', coverDirectory.value)
    await window.db.settings.set('api_base_url', apiBaseUrl.value)
    await window.db.settings.set('auth_email', authEmail.value)
    await window.db.settings.set('auth_password', authPassword.value)
    await window.db.settings.set('dark_mode', String(darkMode.value))
    await window.db.settings.set('serp_api_key', serpApiKey.value)
    await window.db.settings.set('imgbb_api_key', imgbbApiKey.value)
    await window.db.settings.set('scrappey_api_key', scrappeyApiKey.value)
  }

  async function set(key, value) {
    await window.db.settings.set(key, value)
  }

  async function get(key) {
    return await window.db.settings.get(key)
  }

  return { appTitle, backgroundImage, backgroundColor, globalBgColor, sidebarColor, cardColor, textColor, buttonColor, buttonTextColor, welcomeMessage, userName, videoDirectory, imageDirectory, coverDirectory, apiBaseUrl, authEmail, authPassword, darkMode, serpApiKey, imgbbApiKey, scrappeyApiKey, load, save, set, get }
})
