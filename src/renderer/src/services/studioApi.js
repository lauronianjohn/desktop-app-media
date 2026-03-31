import api from './api.js'

export const studioApi = {
  getAll: (params) => api.get('/studios', { params }),
  search: (query) => api.get('/studios/search/query', { params: { q: query } }),
  getById: (id) => api.get(`/studios/${id}`),
  create: (data) => api.post('/studios', data),
  update: (id, data) => api.put(`/studios/${id}`, data),
  delete: (id) => api.delete(`/studios/${id}`),
  getVideos: (id) => api.get(`/studios/${id}/videos`)
}
