import { defineStore } from 'pinia'
import { ref } from 'vue'
import { authApi } from '../services/authApi.js'
import { setToken } from '../services/api.js'

export const useAuthStore = defineStore('auth', () => {
  const isAuthenticated = ref(false)
  const user = ref(null)
  const token = ref(null)

  async function init() {
    const email    = import.meta.env.VITE_AUTH_EMAIL
    const password = import.meta.env.VITE_AUTH_PASSWORD
    if (email && password) {
      // Try a fresh login with baked-in credentials
      const result = await login(email, password)
      if (!result.success) {
        // API unreachable (offline) — fall back to cached token
        await loginOffline()
      }
    }
  }

  async function login(email, password) {
    try {
      const response = await authApi.login({ email, password })
      // Server wraps payload in response.data.data: { token, user }
      const payload = response.data?.data || response.data
      token.value = payload.token
      user.value = payload.user
      isAuthenticated.value = true

      localStorage.setItem('auth_token', payload.token)
      setToken(payload.token)
      await window.db.settings.set('auth_token', payload.token)
      await window.db.settings.set('auth_user', JSON.stringify(payload.user))
      if (payload.user) await window.db.users.upsert(payload.user)
      return { success: true }
    } catch (error) {
      return { success: false, message: error.response?.data?.message || 'Login failed' }
    }
  }

  async function register(data) {
    try {
      const response = await authApi.register(data)
      // Server wraps payload in response.data.data: { token, user }
      const payload = response.data?.data || response.data
      token.value = payload.token
      user.value = payload.user
      isAuthenticated.value = true

      localStorage.setItem('auth_token', payload.token)
      setToken(payload.token)
      await window.db.settings.set('auth_token', payload.token)
      await window.db.settings.set('auth_user', JSON.stringify(payload.user))
      if (payload.user) await window.db.users.upsert(payload.user)
      return { success: true }
    } catch (error) {
      return { success: false, message: error.response?.data?.message || 'Registration failed' }
    }
  }

  async function logout() {
    try {
      await authApi.logout()
    } catch {
      // Ignore API error on logout
    }
    token.value = null
    user.value = null
    isAuthenticated.value = false
    localStorage.removeItem('auth_token')
    setToken(null)
    await window.db.settings.set('auth_token', '')
    await window.db.settings.set('auth_user', '')
  }

  // Offline login - restore previous session from local DB
  async function loginOffline() {
    const savedToken = await window.db.settings.get('auth_token')
    const savedUser = await window.db.settings.get('auth_user')
    if (savedToken && savedUser) {
      token.value = savedToken
      user.value = JSON.parse(savedUser)
      isAuthenticated.value = true
      localStorage.setItem('auth_token', savedToken)
      setToken(savedToken)
      return true
    }
    return false
  }

  return { isAuthenticated, user, token, init, login, register, logout, loginOffline }
})
