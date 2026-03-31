import api from './api.js'

export const favoriteApi = {
  getVideos: (params = { per_page: 500 }) => api.get('/favorites/videos', { params }),
  addVideo: (videoId) => api.post(`/favorites/videos/${videoId}`),
  removeVideo: (videoId) => api.delete(`/favorites/videos/${videoId}`),
  checkVideo: (videoId) => api.get(`/favorites/videos/${videoId}/check`),
  getPerformers: (params = { per_page: 500 }) => api.get('/favorites/performers', { params }),
  addPerformer: (performerId) => api.post(`/favorites/performers/${performerId}`),
  removePerformer: (performerId) => api.delete(`/favorites/performers/${performerId}`),
  checkPerformer: (performerId) => api.get(`/favorites/performers/${performerId}/check`)
}
