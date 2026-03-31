import fs from 'fs'
import axios from 'axios'
import FormData from 'form-data'

const IMGBB_UPLOAD = 'https://api.imgbb.com/1/upload'
const SERPAPI_SEARCH = 'https://serpapi.com/search.json'

/**
 * Upload a local image to imgbb and return its public URL.
 * @param {string} filePath
 * @param {string} imgbbKey
 * @returns {Promise<string>}
 */
async function uploadToImgbb(filePath, imgbbKey) {
  const base64 = fs.readFileSync(filePath, { encoding: 'base64' })
  const form = new FormData()
  form.append('key', imgbbKey)
  form.append('image', base64)

  const res = await axios.post(IMGBB_UPLOAD, form, { headers: form.getHeaders() })

  const url = res.data?.data?.url
  if (!url) throw new Error('imgbb did not return an image URL')
  return url
}

/**
 * Reverse image search via SerpAPI Yandex Images.
 * @param {string} imageUrl   Public URL of the image
 * @param {string} serpApiKey
 * @returns {Promise<Array<{title,link,source,thumbnail}>>}
 */
async function searchWithYandex(imageUrl, serpApiKey) {
  const res = await axios.get(SERPAPI_SEARCH, {
    params: {
      engine: 'yandex_images',
      url: imageUrl,
      api_key: serpApiKey
    },
    timeout: 30000
  })

  const data = res.data
  if (data.error) throw new Error(data.error)

  // Yandex Images returns results in `image_results`
  const results = data.image_results || data.inline_images || data.visual_matches || []

  if (results.length === 0) {
    throw new Error('No results found for this image.')
  }

  return results.map((m) => ({
    title: m.title || m.snippet || '',
    link: m.link || m.original || '',
    source: m.source || m.domain || '',
    thumbnail: m.thumbnail || m.image || ''
  }))
}

/**
 * Main entry point.
 * Uploads the local image to imgbb, then reverse-searches via SerpAPI Yandex Images.
 *
 * @param {string} filePath   Absolute path to the local image file
 * @param {string} serpApiKey SerpAPI key
 * @param {string} imgbbKey   imgbb API key (free at api.imgbb.com)
 * @returns {Promise<{ success: true, results: Array<{title,link,source,thumbnail}> }>}
 */
export async function lensSearch(filePath, serpApiKey, imgbbKey) {
  if (!serpApiKey) throw new Error('SerpAPI key is required')
  if (!imgbbKey) throw new Error('imgbb API key is required (free at api.imgbb.com)')

  const imageUrl = await uploadToImgbb(filePath, imgbbKey)
  const results = await searchWithYandex(imageUrl, serpApiKey)
  return { success: true, results }
}
