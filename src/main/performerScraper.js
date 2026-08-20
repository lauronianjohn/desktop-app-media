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
  // 5'2" or 5'10" format
  const ftIn = str.match(/(\d+)'(\d+)"?/)
  if (ftIn) return Math.round((parseInt(ftIn[1]) * 12 + parseInt(ftIn[2])) * 2.54)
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

  function extractAkaText(rawHtml) {
    if (!rawHtml) return null
    const lines = rawHtml
      .split(/<br\s*\/?>/i)
      .join('\n')
      .split('\n')
      .map(l => l.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim())
      .filter(l => l && !isNoData(l))
    return lines.length ? lines.join(', ') : null
  }

  // IAFD structure: .bioheading element (p or div) with text "AKA" or "Performer AKA"
  // followed by .biodata element containing names separated by <br>
  $('.bioheading').each((_, el) => {
    const $el = $(el)
    if (!/^(performer\s+aka|aka)$/i.test($el.text().trim())) return
    const $data = $el.next('.biodata, div.biodata, p.biodata')
    if (!$data.length) return
    const val = extractAkaText($data.html() || '')
    if (val) { out.aka = val; return false }
  })

  // Fallback: regex directly on raw HTML in case DOM traversal fails
  if (!out.aka) {
    const rawHtml = $.html()
    const m = rawHtml.match(/(?:Performer\s+AKA|AKA)<\/(?:p|div)>\s*<(?:div|p)[^>]*>([\s\S]*?)<\/(?:div|p)>/i)
    if (m) out.aka = extractAkaText(m[1]) || null
  }

  console.log('[AKA result]', out.aka)

  const bdRaw = getStat($, 'BIRTHDAY', 'BIRTH DATE', 'BORN')
  if (bdRaw) out.birthdate = parseDate(bdRaw.split('(')[0].trim())

  const bpRaw = getStat($, 'BIRTHPLACE', 'PLACE OF BIRTH', 'CITY OF ORIGIN')
  if (bpRaw) out.birthplace = bpRaw

  const genderRaw = getStat($, 'GENDER')
  if (genderRaw) out.gender = genderRaw

  const yearRaw = getStat($, 'YEARS ACTIVE AS PERFORMER', 'YEAR ACTIVE AS PERFORMER', 'YEAR ACTIVE', 'YEARS ACTIVE', 'ACTIVE', 'CAREER', 'CAREER DATES', 'ACTIVE YEARS')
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

    if (!data.awards.length) {
      try {
        const awardsHtml = await loadUrlInWindowWithJS(perfUrl,
          `(function(){
            var awardsLink = Array.from(document.querySelectorAll('a, li'))
              .find(el => /^\\s*awards?\\s*$/i.test(el.textContent.trim()));
            if (awardsLink) awardsLink.click();
            return new Promise(r => setTimeout(() => r(document.documentElement.outerHTML), 2000));
          })()`
        )
        const parsed = parseAwardsFromHtml(awardsHtml)
        if (parsed.length) data.awards = parsed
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
    const html = await loadUrlInWindow(url.trim())
    const data = parseIafdPage(html, url.trim())

    if (!data.awards.length) {
      try {
        const awardsHtml = await loadUrlInWindowWithJS(url.trim(),
          `(function(){
            var awardsLink = Array.from(document.querySelectorAll('a, li'))
              .find(el => /^\\s*awards?\\s*$/i.test(el.textContent.trim()));
            if (awardsLink) awardsLink.click();
            return new Promise(r => setTimeout(() => r(document.documentElement.outerHTML), 2000));
          })()`
        )
        const parsed = parseAwardsFromHtml(awardsHtml)
        if (parsed.length) data.awards = parsed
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

    // Media metadata — strip trailing (YYYY) from H1 title
    const h1Raw = cleanText($('h1').first().text())
    const title = h1Raw.replace(/\s*\(\d{4}\)\s*$/, '').trim() || null

    // AKA / alternative title (only if different from main title)
    const akaTitleRaw = getStat($, 'AKA', 'ALTERNATE TITLE', 'ALTERNATIVE TITLE')
    const alternativeTitle = (akaTitleRaw && akaTitleRaw !== title) ? akaTitleRaw : null

    const directorRaw  = getStat($, 'DIRECTORS', 'DIRECTOR', 'DIRECTED BY')
    // Remove directors from performer list — IAFD links both with /person.rme/
    if (directorRaw) {
      const directorSet = new Set(directorRaw.split(/[,\/]/).map(d => d.trim().toLowerCase()).filter(Boolean))
      for (let i = names.length - 1; i >= 0; i--) {
        if (directorSet.has(names[i].toLowerCase())) names.splice(i, 1)
      }
    }
    const studioRaw    = getStat($, 'STUDIO', 'PRODUCTION COMPANY', 'LABEL')
    const distribRaw   = getStat($, 'DISTRIBUTOR', 'DISTRIBUTED BY')
    const yearRaw      = getStat($, 'YEAR OF PRODUCTION', 'YEAR PRODUCED', 'YEAR', 'RELEASE YEAR', 'RELEASED', 'RELEASE DATE')
    const countryRaw   = getStat($, 'COUNTRY', 'COUNTRY OF ORIGIN')
    const durationRaw  = getStat($, 'RUNNING TIME', 'DURATION', 'MINUTES')

    // Parse year from stat (handles full dates like "Oct 08, 2022")
    let publishedAt = null
    let releaseYear = null
    if (yearRaw) {
      const m = yearRaw.match(/\b(19|20\d{2})\b/)
      if (m) {
        releaseYear = parseInt(m[0])
        publishedAt = `${m[0]}-01-01`
      }
    }
    // Fallback: year from H1 "(YYYY)" suffix
    if (!releaseYear) {
      const h1Year = h1Raw.match(/\((\d{4})\)\s*$/)
      if (h1Year) { releaseYear = parseInt(h1Year[1]); publishedAt = `${h1Year[1]}-01-01` }
    }
    // Fallback: pull year from page <title> tag (e.g. "Movie Name (2024) - IAFD")
    if (!releaseYear) {
      const pageTitle = cleanText($('title').text())
      const m = pageTitle.match(/\b(19|20)\d{2}\b/)
      if (m) {
        releaseYear = parseInt(m[0])
        publishedAt = publishedAt || `${m[0]}-01-01`
      }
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
      if (!duration) {
        const plain = durationRaw.match(/^(\d+)$/)
        if (plain) duration = parseInt(plain[1]) * 60
      }
    }

    // Synopsis — IAFD uses a stat label pattern but the value can be very long.
    // Try multiple patterns in order.
    let synopsis = null

    // Pattern 1: standard stat label → next <p> (no length limit)
    $('p').each((_, el) => {
      const $el = $(el)
      const text = $el.text().trim().toUpperCase()
      if (['SYNOPSIS', 'PLOT', 'PLOT SUMMARY', 'DESCRIPTION', 'OVERVIEW'].includes(text)) {
        const val = cleanText($el.next('p').text())
        if (val && !isNoData(val)) { synopsis = val; return false }
      }
    })

    // Pattern 2: div/section with id or class containing "synopsis"
    if (!synopsis) {
      $('[id*="synopsis" i], [class*="synopsis" i], [id*="plot" i], [class*="plot" i]').each((_, el) => {
        let text = cleanText($(el).text())
        text = text.replace(/^(synopsis|plot\s+summary|plot|description|overview)[:\s]*/i, '').trim()
        if (text && text.length > 30 && !isNoData(text)) { synopsis = text; return false }
      })
    }

    // Pattern 3: heading (h3/h4/strong/b) labelled SYNOPSIS → next sibling
    if (!synopsis) {
      $('h3, h4, strong, b').each((_, el) => {
        const heading = cleanText($(el).text()).toUpperCase()
        if (['SYNOPSIS', 'PLOT', 'DESCRIPTION'].includes(heading)) {
          const val = cleanText($(el).parent().next().text() || $(el).next().text())
          if (val && !isNoData(val)) { synopsis = val; return false }
        }
      })
    }

    // Final safety: strip any leading label word that slipped through
    if (synopsis) {
      synopsis = synopsis.replace(/^(synopsis|plot\s+summary|plot|description|overview)[:\s]*/i, '').trim()
      if (!synopsis || isNoData(synopsis)) synopsis = null
    }

    // Cover/thumbnail image — look for box cover or primary image
    let thumbnailUrl = null
    const coverSelectors = [
      'img#cover', 'img.cover', 'img.boxcover', 'img.box-cover',
      '#cover img', '.cover img', '.boxcover img',
      'img[src*="cover"]', 'img[src*="poster"]', 'img[src*="boxcover"]',
    ]
    for (const sel of coverSelectors) {
      const $img = $(sel).first()
      if ($img.length) {
        const src = $img.attr('src') || $img.attr('data-src') || ''
        if (src) {
          thumbnailUrl = src.startsWith('//') ? `https:${src}` : src
          break
        }
      }
    }

    return {
      success: true,
      names,
      meta: {
        title,
        alternative_title: alternativeTitle,
        director: directorRaw || null,
        studio: studioRaw || null,
        distributor: distribRaw || null,
        published_at: publishedAt,
        release_year: releaseYear,
        country_of_origin: countryRaw || null,
        duration: duration || null,
        synopsis: synopsis || null,
        thumbnail_url: thumbnailUrl || null,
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

// ---------------------------------------------------------------------------
// Search IAFD for titles by name — returns a list of { title, url, year, studio }
// ---------------------------------------------------------------------------
export async function searchIafdTitles(query) {
  if (!query?.trim()) throw new Error('Query is required')

  try {
    // Comprehensive search shows "Movie Titles - Top 50 Results" with Title/Year/Distributor/AKA columns
    const searchUrl = `${IAFD_SEARCH}?searchtype=comprehensive&searchstring=${encodeURIComponent(query.trim())}`
    const html = await loadUrlInWindow(searchUrl)
    const $ = cheerio.load(html)

    const results = []
    const seen = new Set()

    // Find every title link on the page — works regardless of exact table ID/class
    $('a[href*="/title.rme/"]').each((_, el) => {
      const $a = $(el)
      const href = $a.attr('href') || ''
      const url = href.startsWith('http') ? href : `https://www.iafd.com${href}`
      if (seen.has(url)) return
      seen.add(url)

      const title = cleanText($a.text())
      if (!title) return

      // Walk up to the table row and extract adjacent cells: Year, Distributor, AKA
      const $row = $a.closest('tr')
      const cells = $row.find('td')
      const year        = cleanText(cells.eq(1).text()) || null
      const distributor = cleanText(cells.eq(2).text()) || null
      const aka         = cleanText(cells.eq(3).text()) || null

      results.push({ title, url, year, studio: distributor, aka })
    })

    // Fallback: IAFD redirects straight to the title page when there's only one result
    if (results.length === 0) {
      const h1 = cleanText($('h1').first().text())
      const canonical = $('link[rel="canonical"]').attr('href') || ''
      if (h1 && canonical.includes('/title.rme/')) {
        results.push({ title: h1, url: canonical, year: null, studio: null, aka: null })
      }
    }

    return { success: true, results }
  } catch (err) {
    return { success: false, error: classifyError(err) }
  }
}
