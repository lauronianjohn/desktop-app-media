import api from './api.js'

export const ratingApi = {
  getByVideoId: (videoId) => api.get(`/videos/${videoId}/ratings`),
  addRating: (videoId, data) => api.post(`/videos/${videoId}/ratings`, data),
  getMine: (videoId) => api.get(`/videos/${videoId}/ratings/mine`),
  delete: (videoId) => api.delete(`/videos/${videoId}/ratings`)
}
