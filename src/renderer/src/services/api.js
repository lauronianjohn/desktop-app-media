import axios from 'axios'

const API_BASE_URL = 'http://13.229.60.173/api/v1'
// const API_BASE_URL = 'http://localhost:8000/api/v1'

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: { Accept: 'application/json' }
})

// On 401: silently re-login with stored credentials and retry the original request.
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true
      try {
        const email    = import.meta.env.VITE_AUTH_EMAIL
        const password = import.meta.env.VITE_AUTH_PASSWORD
        if (email && password) {
          const { useAuthStore } = await import('../stores/auth.js')
          const auth = useAuthStore()
          const result = await auth.login(email, password)
          if (result.success) {
            originalRequest.headers['Authorization'] = `Bearer ${auth.token}`
            return api(originalRequest)
          }
        }
      } catch {
        // Re-login failed — fall through and reject
      }
    }
    return Promise.reject(error)
  }
)

export default api

export function setBaseURL(url) {
  api.defaults.baseURL = url
}

export function setToken(token) {
  if (token) {
    api.defaults.headers.common['Authorization'] = `Bearer ${token}`
  } else {
    delete api.defaults.headers.common['Authorization']
  }
}
