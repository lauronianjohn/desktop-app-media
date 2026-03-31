import api from './api.js'

export const videoApi = {
  getAll: (params) => api.get('/videos', { params }),
  search: (query) => api.get('/videos/search/query', { params: { q: query } }),
  getById: (id) => api.get(`/videos/${id}`),
  create: (data) => api.post('/videos', data),
  update: (id, data) => api.put(`/videos/${id}`, data),
  delete: (id) => api.delete(`/videos/${id}`),
  download: (id) => api.get(`/videos/${id}/download`, { responseType: 'blob' })
}
