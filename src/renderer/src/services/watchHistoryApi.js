import api from './api.js'

export const watchHistoryApi = {
  getAll: (params) => api.get('/watch-history', { params }),
  getByVideoId: (videoId) => api.get(`/watch-history/${videoId}`),
  update: (videoId, data) => api.put(`/watch-history/${videoId}`, data),
  delete: (videoId) => api.delete(`/watch-history/${videoId}`),
  clear: () => api.delete('/watch-history')
}
