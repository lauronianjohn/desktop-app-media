// ---------------------------------------------------------------------------
// Performer Scraper — uses Electron's built-in BrowserWindow (no Playwright needed)
// Scrappey API is kept below as a commented-out alternative.
// ---------------------------------------------------------------------------

import { BrowserWindow } from 'electron'
import * as cheerio from 'cheerio'

const IAFD_SEARCH = 'https://www.iafd.com/results.asp'
const TIMEOUT = 30000

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function cleanText(str) {
  return (str || '').replace(/\s+/g, ' ').trim()
}

function parseHeightCm(str) {
  const cm = str.match(/\((\d{2,3})\s*cm\)/)
  if (cm) return parseInt(cm[1])
  const cm2 = str.match(/^(\d{2,3})\s*cm/)
  if (cm2) return parseInt(cm2[1])
  const ft = str.match(/(\d+)\s*feet?,?\s*(\d+)\s*inch/)
  if (ft) return Math.round((parseInt(ft[1]) * 12 + parseInt(ft[2])) * 2.54)
  return null
}

function parseWeightKg(str) {
  const kg = str.match(/\((\d+)\s*kg\)/)
  if (kg) return parseInt(kg[1])
  const lbs = str.match(/(\d+)\s*lbs?/)
  if (lbs) return Math.round(parseInt(lbs[1]) * 0.453592)
  return null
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

function isNoData(str) {
  return !str || /^no data$/i.test(str.trim())
}

// ---------------------------------------------------------------------------
// getStat — find a stat value from IAFD's label→next-sibling <p> pattern.
// ---------------------------------------------------------------------------
function getStat($, ...labels) {
  let value = null

  $('p').each((_, el) => {
    const $el = $(el)
    const text = $el.text().trim().toUpperCase()

    const matched = labels.some((l) => text === l.toUpperCase())
    if (!matched) return

    const val = cleanText($el.next('p').text())

    if (!isNoData(val) && val.length <= 200) {
      value = val
      return false
    }
  })

  return value
}

// ---------------------------------------------------------------------------
// Parse awards from raw HTML (works on both initial page and awards tab HTML)
// ---------------------------------------------------------------------------
function parseAwardsFromHtml(rawHtml) {
  const awards = []

  // Convert HTML to plain text lines
  const lines = rawHtml
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(div|p|tr|td|li|h[1-6]|section|span|b|strong|em|a)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#\d+;/g, '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)

  // Lenient org pattern: any line ending with Award(s)/Prize(s)/etc, not starting with Nominee/Winner
  const orgPattern   = /^(?!Nominee|Winner|Inducted|Honoree).{2,80}(?:Awards?|Prizes?|Inductions?|Hall\s+of\s+Fame)$/i
  const yearPattern  = /^\d{4}$/
  const entryPattern = /^(Nominee|Winner|Inducted(?:\s+[^:]+)?|Honoree):\s*(.+)/i

  let curOrg = null
  let curYear = null

  for (const line of lines) {
    if (orgPattern.test(line)) {
      curOrg = line
      curYear = null
    } else if (yearPattern.test(line) && curOrg) {
      curYear = parseInt(line)
    } else if (curOrg && curYear) {
      const m = line.match(entryPattern)
      if (m) {
        const result = /winner|inducted|honoree/i.test(m[1]) ? 'Winner' : 'Nominee'
        const title = m[2].replace(/,\s+\S.*\(\d{4}\)\s*$/, '').trim()
        awards.push({ organization: curOrg, year: curYear, result, title })
      }
    }
  }

  return awards
}

// ---------------------------------------------------------------------------
// Parse IAFD performer page HTML
// ---------------------------------------------------------------------------
function parseIafdPage(html, pageUrl) {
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
    iafd_url: pageUrl,
    socials: {
      twitter: null,
      instagram: null,
      tiktok: null,
      facebook: null,
      youtube: null
    }
  }

  out.name = cleanText($('h1').first().text()) || null

  // ── Awards ─────────────────────────────────────────────────────────────────
  out.awards = parseAwardsFromHtml($.html('body') || '')

  const photoSelectors = ['#perfheader img', '.perfpic img', 'img[src*="/img/"]']
  for (const sel of photoSelectors) {
    const el = $(sel).first()
    if (!el.length) continue
    const src = el.attr('src') || ''
    if (src && !src.includes('logo') && !src.includes('flag')) {
      out.photo_url = src.startsWith('http')
        ? src
        : src.startsWith('//')
          ? `https:${src}`
          : `https://www.iafd.com${src}`
      break
    }
  }

  const akaRaw = getStat($, 'PERFORMER AKA', 'AKA')
  if (akaRaw) out.aka = akaRaw

  const bdRaw = getStat($, 'BIRTHDAY', 'BIRTH DATE', 'BORN')
  if (bdRaw) out.birthdate = parseDate(bdRaw.split('(')[0].trim())

  const bpRaw = getStat($, 'BIRTHPLACE', 'PLACE OF BIRTH', 'CITY OF ORIGIN')
  if (bpRaw) out.birthplace = bpRaw

  const genderRaw = getStat($, 'GENDER')
  if (genderRaw) out.gender = genderRaw

  const yearRaw = getStat($, 'YEAR ACTIVE', 'YEARS ACTIVE', 'ACTIVE')
  if (yearRaw) out.year_active = yearRaw

  const ethRaw = getStat($, 'ETHNICITY')
  if (ethRaw) out.ethnicity = ethRaw

  const natRaw = getStat($, 'NATIONALITY')
  if (natRaw) out.nationality = natRaw

  const htRaw = getStat($, 'HEIGHT')
  if (htRaw) out.height_cm = parseHeightCm(htRaw)

  const wtRaw = getStat($, 'WEIGHT')
  if (wtRaw) out.weight_kg = parseWeightKg(wtRaw)

  const measRaw = getStat($, 'MEASUREMENTS')
  if (measRaw) out.breast_size = parseBreastSize(measRaw)

  const hairRaw = getStat($, 'HAIR COLOR', 'HAIR COLORS', 'HAIR')
  if (hairRaw) out.hair_color = hairRaw.split(/[,/]/)[0].trim()

  const eyeRaw = getStat($, 'EYE COLOR', 'EYES')
  if (eyeRaw) out.eye_color = eyeRaw.split(/[,/]/)[0].trim()

  const tattRaw = getStat($, 'TATTOOS', 'TATTOO')
  if (tattRaw) out.tattoos = [tattRaw]

  const pierRaw = getStat($, 'PIERCINGS', 'PIERCING')
  if (pierRaw) out.piercings = [pierRaw]

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || ''
    if (!out.socials.twitter && /twitter\.com|x\.com/i.test(href)) out.socials.twitter = href
    if (!out.socials.instagram && /instagram\.com/i.test(href)) out.socials.instagram = href
    if (!out.socials.tiktok && /tiktok\.com/i.test(href)) out.socials.tiktok = href
    if (!out.socials.facebook && /facebook\.com/i.test(href)) out.socials.facebook = href
    if (!out.socials.youtube && /youtube\.com/i.test(href)) out.socials.youtube = href
  })

  return out
}

// ---------------------------------------------------------------------------
// Electron BrowserWindow scraper — uses the app's built-in Chromium
// ---------------------------------------------------------------------------

function loadUrlInWindow(url) {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        javascript: true
      }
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
          reject(new Error('IAFD blocked the request. Try again in a few seconds.'))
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

// Like loadUrlInWindow but executes custom JS after load and returns its result
function loadUrlInWindowWithJS(url, js) {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, javascript: true }
    })

    const timer = setTimeout(() => { win.destroy(); reject(new Error('Timeout')) }, TIMEOUT)

    win.webContents.on('did-finish-load', async () => {
      try {
        const result = await win.webContents.executeJavaScript(js)
        clearTimeout(timer)
        win.destroy()
        resolve(result)
      } catch (err) {
        clearTimeout(timer)
        win.destroy()
        reject(err)
      }
    })

    win.webContents.on('did-fail-load', (_e, code, desc) => {
      clearTimeout(timer)
      win.destroy()
      reject(new Error(`Failed to load: ${desc} (${code})`))
    })

    win.loadURL(url, {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    })
  })
}

// ---------------------------------------------------------------------------
// IAFD search → find performer URL
// ---------------------------------------------------------------------------
function findIafdPerformerUrl(html) {
  const $ = cheerio.load(html)
  let perfUrl = null

  $('a[href]').each((_, el) => {
    if (perfUrl) return
    const href = $(el).attr('href') || ''
    if (href.includes('/person.rme/') || href.includes('/person/')) {
      perfUrl = href
    }
  })

  if (!perfUrl) return null
  return perfUrl.startsWith('http') ? perfUrl : `https://www.iafd.com${perfUrl}`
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
// Public API
// ---------------------------------------------------------------------------

export async function searchPerformer(name) {
  if (!name?.trim()) throw new Error('Performer name is required')

  try {
    const searchUrl = `${IAFD_SEARCH}?searchtype=comprehensive&searchstring=${encodeURIComponent(name.trim())}`
    const searchHtml = await loadUrlInWindow(searchUrl)

    const perfUrl = findIafdPerformerUrl(searchHtml)
    if (!perfUrl) {
      return { success: false, error: `No results found for "${name.trim()}" on IAFD` }
    }

    const perfHtml = await loadUrlInWindow(perfUrl)
    const data = parseIafdPage(perfHtml, perfUrl)
    if (!data.name) data.name = name.trim()

    // Try awards tab if none found
    if (!data.awards.length) {
      try {
        const awardsHtml = await loadUrlInWindowWithJS(perfUrl,
          `(function(){
            var links = Array.from(document.querySelectorAll('a, li'));
            var awardsLink = links.find(el => /^\\s*awards?\\s*$/i.test(el.textContent.trim()));
            if (awardsLink) awardsLink.click();
            return new Promise(r => setTimeout(() => r(document.documentElement.outerHTML), 3000));
          })()`)
        const awardsFromTab = parseAwardsFromHtml(awardsHtml)
        if (awardsFromTab.length) data.awards = awardsFromTab
      } catch {}
    }

    return { success: true, data }
  } catch (err) {
    return { success: false, error: classifyError(err) }
  }
}

export async function scrapePerformerByUrl(url) {
  if (!url?.trim()) throw new Error('URL is required')

  try {
    // Load main page first
    const html = await loadUrlInWindow(url.trim())
    const data = parseIafdPage(html, url.trim())

    // If no awards found, click the Awards tab and wait for AJAX content
    if (!data.awards.length) {
      try {
        const awardsHtml = await loadUrlInWindowWithJS(url.trim(),
          `(function(){
            var links = Array.from(document.querySelectorAll('a, li'));
            var awardsLink = links.find(el => /^\\s*awards?\\s*$/i.test(el.textContent.trim()));
            if (awardsLink) awardsLink.click();
            return new Promise(r => setTimeout(() => r(document.documentElement.outerHTML), 3000));
          })()`
        )
        const awardsFromTab = parseAwardsFromHtml(awardsHtml)
        if (awardsFromTab.length) data.awards = awardsFromTab
      } catch {}
    }

    return { success: true, data }
  } catch (err) {
    return { success: false, error: classifyError(err) }
  }
}

// ---------------------------------------------------------------------------
// Scrape IAFD title page → performers + media metadata
// ---------------------------------------------------------------------------
export async function scrapeIafdTitle(url) {
  if (!url?.trim()) throw new Error('URL is required')

  try {
    const html = await loadUrlInWindow(url.trim())
    const $ = cheerio.load(html)

    // Performer names from cast links
    const names = []
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href') || ''
      if (href.includes('/person.rme/') || href.includes('/person/')) {
        const name = cleanText($(el).text())
        if (name && !names.includes(name)) names.push(name)
      }
    })

    // Media metadata
    const title = cleanText($('h1').first().text()) || null

    const directorRaw  = getStat($, 'DIRECTOR', 'DIRECTED BY')
    const studioRaw    = getStat($, 'STUDIO', 'PRODUCTION COMPANY', 'LABEL')
    const distribRaw   = getStat($, 'DISTRIBUTOR', 'DISTRIBUTED BY')
    const yearRaw      = getStat($, 'YEAR OF PRODUCTION', 'YEAR PRODUCED', 'YEAR')
    const countryRaw   = getStat($, 'COUNTRY', 'COUNTRY OF ORIGIN')
    const durationRaw  = getStat($, 'RUNNING TIME', 'DURATION', 'MINUTES')

    // Parse year → YYYY-01-01
    let publishedAt = null
    if (yearRaw) {
      const m = yearRaw.match(/\d{4}/)
      if (m) publishedAt = `${m[0]}-01-01`
    }

    // Parse duration → seconds
    let duration = null
    if (durationRaw) {
      const mh = durationRaw.match(/(\d+)\s*h/i)
      const mm = durationRaw.match(/(\d+)\s*m/i)
      const ms = durationRaw.match(/(\d+)\s*s/i)
      const h = mh ? parseInt(mh[1]) : 0
      const mi = mm ? parseInt(mm[1]) : 0
      const s = ms ? parseInt(ms[1]) : 0
      const total = h * 3600 + mi * 60 + s
      if (total > 0) duration = total
      // plain number = minutes
      if (!duration) {
        const plain = durationRaw.match(/^(\d+)$/)
        if (plain) duration = parseInt(plain[1]) * 60
      }
    }

    return {
      success: true,
      names,
      meta: {
        title,
        director: directorRaw || null,
        studio: studioRaw || null,
        distributor: distribRaw || null,
        published_at: publishedAt,
        country_of_origin: countryRaw || null,
        duration: duration || null,
      }
    }
  } catch (err) {
    return { success: false, error: classifyError(err) }
  }
}

// ---------------------------------------------------------------------------
// SCRAPPEY FALLBACK (commented out — uncomment to switch back)
// ---------------------------------------------------------------------------
//
// import axios from 'axios'
// const SCRAPPEY_ENDPOINT = 'https://publisher.scrappey.com/api/v1'
//
// async function scrappeyFetch(url, apiKey, session) {
//   const body = { cmd: 'request.get', url }
//   if (session) body.session = session
//   const { data } = await axios.post(`${SCRAPPEY_ENDPOINT}?key=${apiKey}`, body, { timeout: 30000 })
//   if (!data?.solution?.response) throw new Error(data?.message || 'Scrappey returned no response')
//   return data.solution.response
// }
//
// async function scrappeyCreateSession(apiKey) {
//   const { data } = await axios.post(`${SCRAPPEY_ENDPOINT}?key=${apiKey}`, { cmd: 'sessions.create' }, { timeout: 10000 })
//   return data?.session || null
// }
//
// async function scrappeyDestroySession(apiKey, session) {
//   if (!session) return
//   await axios.post(`${SCRAPPEY_ENDPOINT}?key=${apiKey}`, { cmd: 'sessions.destroy', session }, { timeout: 10000 }).catch(() => {})
// }
//
// export async function searchPerformerScrappey(name, scrappeyApiKey) { ... }
// export async function scrapePerformerByUrlScrappey(url, scrappeyApiKey) { ... }
