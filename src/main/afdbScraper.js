// ---------------------------------------------------------------------------
// AFDB (adultfilmdatabase.com) Performer Scraper
// Returns the same PerformerData shape as performerScraper.js so that
// fillPerformerFromData in the renderer requires no changes.
// ---------------------------------------------------------------------------

import { BrowserWindow } from 'electron'
import * as cheerio from 'cheerio'

const AFDB_BASE = 'https://www.adultfilmdatabase.com'
const TIMEOUT = 30000

// ---------------------------------------------------------------------------
// Shared helpers (duplicated from performerScraper.js to keep files independent)
// ---------------------------------------------------------------------------

function cleanText(str) {
  return (str || '').replace(/\s+/g, ' ').trim()
}

function parseDate(str) {
  if (!str) return null
  const d = new Date(str)
  return isNaN(d.getTime()) ? null : d.toISOString().split('T')[0]
}

function parseBreastSize(str) {
  const m = str.match(/^(\d{2,3}[A-Z]{1,3})/i)
  return m ? m[1].toUpperCase() : null
}

// Handles: "5'2"", "5'10"", "5 feet 2 inches", "157 cm", "(157 cm)"
function parseHeightCm(str) {
  if (!str) return null
  const cm = str.match(/\((\d{2,3})\s*cm\)/)
  if (cm) return parseInt(cm[1])
  const cm2 = str.match(/^(\d{2,3})\s*cm/)
  if (cm2) return parseInt(cm2[1])
  // 5'2" or 5'10" format (AFDB style)
  const ftIn = str.match(/(\d+)'(\d+)"?/)
  if (ftIn) return Math.round((parseInt(ftIn[1]) * 12 + parseInt(ftIn[2])) * 2.54)
  // "6 feet 2 inches" / "6 feet, 2 inch"
  const ftWords = str.match(/(\d+)\s*feet?,?\s*(\d+)\s*inch/)
  if (ftWords) return Math.round((parseInt(ftWords[1]) * 12 + parseInt(ftWords[2])) * 2.54)
  return null
}

function classifyError(err) {
  const msg = err.message || ''
  if (msg.includes('net::ERR') || msg.includes('ERR_NAME_NOT_RESOLVED')) {
    return 'Network error. Check your internet connection.'
  }
  if (msg.toLowerCase().includes('timeout')) return 'Request timed out. Try again.'
  return msg || 'Scrape failed'
}

// ---------------------------------------------------------------------------
// Electron BrowserWindow loader
// ---------------------------------------------------------------------------

function loadUrlInWindow(url) {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, javascript: true }
    })

    const timer = setTimeout(() => {
      win.destroy()
      reject(new Error('Request timed out. Try again.'))
    }, TIMEOUT)

    win.webContents.on('did-finish-load', async () => {
      try {
        const html = await win.webContents.executeJavaScript('document.documentElement.outerHTML')
        clearTimeout(timer)
        win.destroy()

        if (
          html.toLowerCase().includes('access denied') ||
          html.toLowerCase().includes('403 forbidden') ||
          html.toLowerCase().includes('captcha')
        ) {
          reject(new Error('AFDB blocked the request. Try again in a few seconds.'))
          return
        }

        resolve(html)
      } catch (err) {
        clearTimeout(timer)
        win.destroy()
        reject(err)
      }
    })

    win.webContents.on('did-fail-load', (_e, code, desc) => {
      clearTimeout(timer)
      win.destroy()
      reject(new Error(`Failed to load page: ${desc} (${code})`))
    })

    win.loadURL(url, {
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    })
  })
}

// ---------------------------------------------------------------------------
// Parse AFDB performer page HTML
// AFDB structure: <h1> name, sections separated by <h2>/<h3> headings,
// each followed by a <ul><li> list with "Key: Value" text.
// ---------------------------------------------------------------------------

function parseAfdbPage(html, pageUrl) {
  const $ = cheerio.load(html)

  const out = {
    name: null,
    aka: null,
    birthdate: null,
    birthplace: null,
    gender: null,
    year_active: null,
    bio: null,
    ethnicity: null,
    nationality: null,
    height_cm: null,
    weight_kg: null,
    breast_size: null,
    hair_color: null,
    hair_length: null,
    eye_color: null,
    body_type: null,
    tattoos: [],
    piercings: [],
    awards: [],
    photo_url: null,
    iafd_url: null,
    afdb_url: pageUrl,
    socials: {
      twitter: null,
      instagram: null,
      tiktok: null,
      facebook: null,
      youtube: null
    }
  }

  // Name from <h1>
  out.name = cleanText($('h1').first().text()) || null

  // Photo: /Graphics/PornStars/name_id.jpg
  $('img').each((_, el) => {
    if (out.photo_url) return false
    const src = $(el).attr('src') || ''
    if (src.includes('/Graphics/PornStars/') || src.includes('/Graphics/pornstars/')) {
      out.photo_url = src.startsWith('http') ? src : `${AFDB_BASE}${src}`
      return false
    }
  })

  // Walk section headings and parse following <ul><li> items
  $('h2, h3').each((_, heading) => {
    const sectionTitle = cleanText($(heading).text()).toLowerCase()
    const $ul = $(heading).next('ul')
    if (!$ul.length) return

    if (sectionTitle === 'aliases') {
      const names = []
      $ul.find('li').each((_, li) => {
        const name = cleanText($(li).text())
        if (name) names.push(name)
      })
      if (names.length) out.aka = names.join(', ')
      return
    }

    if (sectionTitle === 'appearance') {
      $ul.find('li').each((_, li) => {
        const text = cleanText($(li).text())
        const colonIdx = text.indexOf(':')
        if (colonIdx === -1) return
        const key = text.slice(0, colonIdx).trim().toLowerCase()
        const value = text.slice(colonIdx + 1).trim()
        if (!value) return

        if (key === 'height') out.height_cm = parseHeightCm(value)
        else if (key === 'measurements') out.breast_size = parseBreastSize(value)
        else if (key.includes('eye')) out.eye_color = value
        else if (key.includes('hair color') || key === 'hair') out.hair_color = value.split(/[,/]/)[0].trim()
        else if (key.includes('hair length')) out.hair_length = value
        else if (key === 'body type' || key === 'build') out.body_type = value
      })
      return
    }

    if (sectionTitle === 'origin') {
      $ul.find('li').each((_, li) => {
        const text = cleanText($(li).text())
        const colonIdx = text.indexOf(':')
        if (colonIdx === -1) return
        const key = text.slice(0, colonIdx).trim().toLowerCase()
        const value = text.slice(colonIdx + 1).trim()
        if (!value) return

        if (key.includes('birth') && key.includes('date')) out.birthdate = parseDate(value)
        else if (key === 'birth date' || key === 'birthday') out.birthdate = parseDate(value)
        else if (key === 'nationality') out.nationality = value
        else if (key === 'ethnicity' || key === 'race') out.ethnicity = value
        else if (key === 'birthplace' || key === 'city' || key === 'place of birth') out.birthplace = value
        else if (key === 'gender') out.gender = value
      })
      return
    }

    if (sectionTitle === 'timeline') {
      $ul.find('li').each((_, li) => {
        const text = cleanText($(li).text())
        const colonIdx = text.indexOf(':')
        if (colonIdx === -1) {
          // Plain year line
          const m = text.match(/\b(19|20)\d{2}\b/)
          if (m && !out.year_active) out.year_active = m[0]
          return
        }
        const key = text.slice(0, colonIdx).trim().toLowerCase()
        const value = text.slice(colonIdx + 1).trim()
        if (key.includes('start') || key.includes('begin') || key.includes('career')) {
          const m = value.match(/\b(19|20)\d{2}\b/)
          if (m) out.year_active = m[0]
        }
      })
      return
    }

    if (sectionTitle === 'links' || sectionTitle === 'vendor links') {
      $ul.find('a[href]').each((_, el) => {
        const href = $(el).attr('href') || ''
        if (!out.socials.twitter && /twitter\.com|x\.com/i.test(href)) out.socials.twitter = href
        if (!out.socials.instagram && /instagram\.com/i.test(href)) out.socials.instagram = href
        if (!out.socials.tiktok && /tiktok\.com/i.test(href)) out.socials.tiktok = href
        if (!out.socials.facebook && /facebook\.com/i.test(href)) out.socials.facebook = href
        if (!out.socials.youtube && /youtube\.com/i.test(href)) out.socials.youtube = href
      })
      return
    }
  })

  // Fallback: scan all links for socials if Links section wasn't found
  if (!out.socials.instagram && !out.socials.twitter) {
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href') || ''
      if (!out.socials.twitter && /twitter\.com|x\.com/i.test(href)) out.socials.twitter = href
      if (!out.socials.instagram && /instagram\.com/i.test(href)) out.socials.instagram = href
      if (!out.socials.tiktok && /tiktok\.com/i.test(href)) out.socials.tiktok = href
      if (!out.socials.facebook && /facebook\.com/i.test(href)) out.socials.facebook = href
      if (!out.socials.youtube && /youtube\.com/i.test(href)) out.socials.youtube = href
    })
  }

  return out
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Parse AFDB video/title page HTML
// Metadata uses <strong> labels ("Studio:", "Year:", "Runtime:", etc.)
// followed by text or link nodes. Cast uses <a href="/actor/..."> links.
// ---------------------------------------------------------------------------

function parseAfdbTitlePage(html, pageUrl) {
  const $ = cheerio.load(html)

  // Title from <h1>
  const title = cleanText($('h1').first().text()) || null

  // Cover image: /Graphics/Boxes/200/Front/[id].jpg
  let thumbnailUrl = null
  $('img[src*="/Graphics/Boxes/"]').each((_, el) => {
    if (thumbnailUrl) return false
    const src = $(el).attr('src') || ''
    if (src.includes('/Front/') || src.includes('/front/')) {
      thumbnailUrl = src.startsWith('http') ? src : `${AFDB_BASE}${src}`
      return false
    }
  })
  // Fallback: any box image
  if (!thumbnailUrl) {
    const src = $('img[src*="/Graphics/Boxes/"]').first().attr('src') || ''
    if (src) thumbnailUrl = src.startsWith('http') ? src : `${AFDB_BASE}${src}`
  }

  // Cast: all performer links /actor/slug-id/ or /actor/slug/id/
  const names = []
  $('a[href*="/actor/"]').each((_, el) => {
    const name = cleanText($(el).text())
    if (name && !names.includes(name)) names.push(name)
  })

  // Metadata from <strong> labels
  let director = null
  let studio = null
  let releaseYear = null
  let publishedAt = null
  let duration = null
  let synopsis = null
  let topic = null

  // Walk each <strong> element and grab its following content
  $('strong').each((_, el) => {
    const label = cleanText($(el).text()).replace(/:$/, '').toLowerCase()

    // Get text that immediately follows the <strong> — could be a text node, <a>, or <span>
    let value = ''
    const next = $(el)[0].nextSibling
    if (next && next.nodeType === 3 /* TEXT_NODE */) {
      value = cleanText(next.nodeValue || '')
    }
    // Also try next sibling element
    if (!value) {
      value = cleanText($(el).next().text())
    }
    // Fallback: text of parent minus the label itself
    if (!value) {
      const parentText = cleanText($(el).parent().text())
      const labelText = cleanText($(el).text())
      value = parentText.replace(labelText, '').trim()
    }

    if (!value) return

    if (label === 'studio' || label === 'company') studio = value
    else if (label === 'director' || label === 'directed by') {
      if (!/^unknown$/i.test(value)) director = value
    }
    else if (label === 'year' || label === 'release year') {
      const m = value.match(/\b(19|20)\d{2}\b/)
      if (m) { releaseYear = parseInt(m[0]); publishedAt = `${m[0]}-01-01` }
    }
    else if (label === 'runtime' || label === 'duration' || label === 'running time') {
      // Parse HH:MM:SS or MM:SS or plain minutes
      const hms = value.match(/^(\d+):(\d+):(\d+)/)
      const ms  = value.match(/^(\d+):(\d+)$/)
      const plain = value.match(/^(\d+)$/)
      if (hms) duration = parseInt(hms[1]) * 3600 + parseInt(hms[2]) * 60 + parseInt(hms[3])
      else if (ms) duration = parseInt(ms[1]) * 60 + parseInt(ms[2])
      else if (plain) duration = parseInt(plain[1]) * 60
    }
    else if (label === 'description' || label === 'synopsis') synopsis = value
  })

  if (synopsis) {
    synopsis = synopsis.replace(/^(synopsis|plot\s+summary|plot|description|overview)[:\s]*/i, '').trim()
    if (!synopsis) synopsis = null
  }

  // Fallback year: H1 "(YYYY)" or page <title>
  if (!releaseYear) {
    const h1 = cleanText($('h1').first().text())
    const m = h1.match(/\((\d{4})\)\s*$/)
    if (m) { releaseYear = parseInt(m[1]); publishedAt = `${m[1]}-01-01` }
  }
  if (!releaseYear) {
    const pt = cleanText($('title').text())
    const m = pt.match(/\b(19|20)\d{2}\b/)
    if (m) { releaseYear = parseInt(m[0]); publishedAt = `${m[0]}-01-01` }
  }

  // Genres: links pointing to /browse.cfm?...cf=...
  const genres = []
  $('a[href*="cf="]').each((_, el) => {
    const g = cleanText($(el).text())
    if (g && !genres.includes(g)) genres.push(g)
  })
  if (genres.length) topic = genres.join(', ')

  return {
    success: true,
    names,
    meta: {
      title,
      alternative_title: null,
      director,
      studio,
      distributor: studio, // AFDB doesn't separate studio/distributor
      published_at: publishedAt,
      release_year: releaseYear,
      country_of_origin: null,
      duration,
      synopsis,
      thumbnail_url: thumbnailUrl,
      topic,
    }
  }
}

export async function scrapeAfdbTitle(url) {
  if (!url?.trim()) throw new Error('URL is required')

  try {
    const html = await loadUrlInWindow(url.trim())
    return parseAfdbTitlePage(html, url.trim())
  } catch (err) {
    return { success: false, error: classifyError(err) }
  }
}

export async function scrapeAfdbPerformerByUrl(url) {
  if (!url?.trim()) throw new Error('URL is required')

  try {
    const html = await loadUrlInWindow(url.trim())
    const data = parseAfdbPage(html, url.trim())

    if (!data.name) {
      return { success: false, error: 'Could not find performer data on this AFDB page.' }
    }

    return { success: true, data }
  } catch (err) {
    return { success: false, error: classifyError(err) }
  }
}
