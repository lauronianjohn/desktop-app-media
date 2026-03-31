import api from './api.js'

export const performerApi = {
  getAll: (params) => api.get('/performers', { params }),
  search: (query) => api.get('/performers/search/query', { params: { q: query } }),
  getById: (id) => api.get(`/performers/${id}`),
  create: (data) => api.post('/performers', data),
  update: (id, data) => api.put(`/performers/${id}`, data),
  delete: (id) => api.delete(`/performers/${id}`),
  getVideos: (id) => api.get(`/performers/${id}/videos`),
  awards: {
    getAll: (performerId) => api.get(`/performers/${performerId}/awards`),
    create: (performerId, data) => api.post(`/performers/${performerId}/awards`, data),
    update: (performerId, awardId, data) => api.put(`/performers/${performerId}/awards/${awardId}`, data),
    delete: (performerId, awardId) => api.delete(`/performers/${performerId}/awards/${awardId}`),
  }
}
