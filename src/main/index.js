import { app, shell, BrowserWindow, ipcMain, dialog, session, nativeImage, Menu } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { getDatabase, closeDatabase } from './database/index.js'

import { registerDatabaseHandlers } from './ipc/databaseHandlers.js'
import { registerSceneHandlers } from './ipc/sceneHandlers.js'
import { lensSearch } from './imageLensSearch.js'
import { searchPerformer, scrapePerformerByUrl, scrapeIafdTitle, searchIafdTitles } from './performerScraper.js'
import { scrapeAfdbPerformerByUrl, scrapeAfdbTitle } from './afdbScraper.js'

function createWindow() {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      webSecurity: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.maximize()
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// Enable HEVC/H.265 decoding via the platform media framework (Windows 11 has built-in support)
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport')

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Enable Cut / Copy / Paste / Select All via keyboard shortcuts
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    }
  ]))

  // IPC test
  ipcMain.on('ping', () => console.log('pong'))

  ipcMain.handle('app:quit', () => app.quit())
  ipcMain.handle('open-external-url', (_event, url) => shell.openExternal(url))

  // Set window title from renderer
  ipcMain.handle('set-title', (_, title) => {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
    if (win) win.setTitle(title || 'Media Library')
  })

  // Initialize database and register IPC handlers
  getDatabase()
  registerDatabaseHandlers()
  registerSceneHandlers()

  ipcMain.handle('lens:search', async (_event, { filePath, apiKey, imgbbKey }) => {
    try {
      return await lensSearch(filePath, apiKey, imgbbKey)
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  // Proxy remote images through main process with spoofed Referer header
  // Needed for Yandex CDN thumbnails which block cross-origin requests
  ipcMain.handle('image:proxy', async (_event, url) => {
    try {
      const axios = (await import('axios')).default
      const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 10000,
        headers: {
          'Referer': 'https://yandex.com/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        }
      })
      const base64 = Buffer.from(res.data).toString('base64')
      const contentType = res.headers['content-type'] || 'image/jpeg'
      return `data:${contentType};base64,${base64}`
    } catch {
      return null
    }
  })

  ipcMain.handle('performer:search', async (_event, name, source = 'iafd') => {
    try {
      if (source === 'afdb') {
        return { success: false, error: 'AFDB requires a direct URL. Switch to URL mode and paste the AFDB performer link.' }
      }
      return await searchPerformer(name)
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('performer:scrape-url', async (_event, url) => {
    try {
      if (/adultfilmdatabase\.com/i.test(url)) {
        return await scrapeAfdbPerformerByUrl(url)
      }
      const result = await scrapePerformerByUrl(url)
      console.log('[scrape-url] aka:', result?.data?.aka, '| name:', result?.data?.name)
      return result
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('performer:scrape-title', async (_event, url) => {
    try {
      if (/adultfilmdatabase\.com/i.test(url)) return await scrapeAfdbTitle(url)
      return await scrapeIafdTitle(url)
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('media:search-titles', async (_event, query) => {
    try {
      return await searchIafdTitles(query)
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  // Dialog handlers
  ipcMain.handle('select-directory', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory']
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('select-file', async (_, filters) => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: filters || [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }]
    })
    return result.canceled ? null : result.filePaths[0]
  })

  // Multi-file select — returns array of paths (or empty array if canceled)
  ipcMain.handle('select-files', async (_, filters, defaultPath) => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: filters || [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }],
      ...(defaultPath ? { defaultPath } : {})
    })
    return result.canceled ? [] : result.filePaths
  })

  // Multi-directory select — returns array of folder paths (or empty array if canceled)
  ipcMain.handle('select-directories', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'multiSelections']
    })
    return result.canceled ? [] : result.filePaths
  })

  ipcMain.handle('get-video-thumbnail', async (_, filePath) => {
    if (!filePath) return null
    try {
      const img = await nativeImage.createThumbnailFromPath(filePath, { width: 320, height: 180 })
      return img.isEmpty() ? null : img.toDataURL()
    } catch {
      return null
    }
  })

  ipcMain.handle('read-file-as-dataurl', (_, filePath) => {
    if (!filePath) return null
    const { readFileSync, existsSync } = require('fs')
    const { extname } = require('path')
    if (!existsSync(filePath)) return null
    const ext = extname(filePath).toLowerCase().slice(1)
    const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' }[ext] || 'image/jpeg'
    const buffer = readFileSync(filePath)
    return `data:${mime};base64,${buffer.toString('base64')}`
  })

  // Read all image files from a directory. Returns array of full paths.
  ipcMain.handle('read-image-dir', (_, dirPath) => {
    if (!dirPath) return []
    const { readdirSync, existsSync, statSync } = require('fs')
    const { join, extname } = require('path')
    if (!existsSync(dirPath)) return []
    const imageExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'])
    try {
      return readdirSync(dirPath)
        .filter((f) => {
          try { return statSync(join(dirPath, f)).isFile() } catch { return false }
        })
        .filter((f) => imageExts.has(extname(f).toLowerCase()))
        .map((f) => join(dirPath, f))
    } catch {
      return []
    }
  })

  // Show a file highlighted in its containing folder (Windows Explorer / Finder)
  ipcMain.handle('shell:showItemInFolder', (_, filePath) => {
    if (!filePath) return
    shell.showItemInFolder(filePath)
  })

  // Open a directory directly in the OS file manager
  ipcMain.handle('shell:openPath', (_, dirPath) => {
    if (!dirPath) return
    shell.openPath(dirPath)
  })

  ipcMain.handle('file-exists', (_, filePath) => {
    if (!filePath) return false
    const { existsSync } = require('fs')
    return existsSync(filePath)
  })

  ipcMain.handle('delete-file', (_, filePath) => {
    if (!filePath) return false
    const { unlinkSync, existsSync } = require('fs')
    if (!existsSync(filePath)) return false
    try { unlinkSync(filePath); return true } catch { return false }
  })

  // Copy a file into a destination directory. Returns the new full path.
  ipcMain.handle('copy-file-to-dir', async (_, srcPath, destDir) => {
    const { copyFileSync, mkdirSync, existsSync } = require('fs')
    const { join, basename } = require('path')
    if (!srcPath || !destDir) throw new Error('Missing srcPath or destDir')
    if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true })
    const destPath = join(destDir, basename(srcPath))
    copyFileSync(srcPath, destPath)
    return destPath
  })

  // Download a file from a URL into a destination directory. Returns the saved local path.
  ipcMain.handle('download-url-to-dir', async (_, url, destDir) => {
    const { createWriteStream, mkdirSync, existsSync } = require('fs')
    const { join, basename } = require('path')
    if (!url || !destDir) throw new Error('Missing url or destDir')
    if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true })
    const filename = basename(new URL(url).pathname) || `file_${Date.now()}`
    const destPath = join(destDir, filename)
    const protocol = url.startsWith('https') ? require('https') : require('http')
    return new Promise((resolve, reject) => {
      const file = createWriteStream(destPath)
      protocol.get(url, (res) => {
        if (res.statusCode !== 200) {
          file.close()
          reject(new Error(`Download failed: HTTP ${res.statusCode}`))
          return
        }
        res.pipe(file)
        file.on('finish', () => { file.close(); resolve(destPath) })
      }).on('error', (err) => { file.close(); reject(err) })
    })
  })

  // Upload a local file to the server (which stores it on S3).
  // Returns the parsed JSON response — server must return { url: '...' }.
  ipcMain.handle('upload-file', async (_, filePath, uploadUrl, authToken) => {
    const fs = require('fs')
    const path = require('path')
    const http = require('http')
    const https = require('https')

    const stat = fs.statSync(filePath)
    const fileSize = stat.size
    const filename = path.basename(filePath)
    const boundary = `----FormBoundary${Date.now().toString(16)}`

    const preamble = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`
    )
    const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`)
    const contentLength = preamble.length + fileSize + epilogue.length

    const parsedUrl = new URL(uploadUrl)
    const isHttps = parsedUrl.protocol === 'https:'
    const lib = isHttps ? https : http

    const headers = {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': contentLength
    }
    if (authToken) headers['Authorization'] = `Bearer ${authToken}`

    return new Promise((resolve) => {
      const req = lib.request({
        method: 'POST',
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (isHttps ? 443 : 80),
        path: parsedUrl.pathname + parsedUrl.search,
        headers
      }, (res) => {
        let data = ''
        res.on('data', chunk => { data += chunk })
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            resolve({ error: `Upload failed (${res.statusCode}): ${data}` })
          } else {
            try { resolve(JSON.parse(data)) } catch { resolve({ raw: data }) }
          }
        })
      })
      req.on('error', (err) => resolve({ error: err.message }))
      req.write(preamble)
      const readStream = fs.createReadStream(filePath)
      readStream.on('data', chunk => req.write(chunk))
      readStream.on('end', () => { req.write(epilogue); req.end() })
      readStream.on('error', (err) => resolve({ error: err.message }))
    })
  })

  // Search a directory (recursively up to depth 3) for a file matching the given name.
  // Returns the full path if found, null otherwise.
  ipcMain.handle('find-file-in-directory', (_, directory, filename) => {
    if (!directory || !filename) return null
    const { readdirSync, statSync } = require('fs')
    const { join } = require('path')

    function search(dir, depth) {
      if (depth > 3) return null
      let entries
      try { entries = readdirSync(dir) } catch { return null }

      // Check files first (exact filename, case-insensitive)
      for (const entry of entries) {
        if (entry.toLowerCase() === filename.toLowerCase()) {
          return join(dir, entry)
        }
      }

      // Recurse into sub-folders
      for (const entry of entries) {
        const full = join(dir, entry)
        try {
          if (statSync(full).isDirectory()) {
            const found = search(full, depth + 1)
            if (found) return found
          }
        } catch { /* skip inaccessible */ }
      }
      return null
    }

    return search(directory, 0)
  })

  // Recursively scan a directory and return a flat map { filename_lower: fullAbsolutePath }
  ipcMain.handle('scan-directory-flat', (_, dirPath) => {
    if (!dirPath) return {}
    const { readdirSync } = require('fs')
    const { join } = require('path')
    const result = {}
    function walk(dir, depth) {
      if (depth > 5) return
      try {
        const entries = readdirSync(dir, { withFileTypes: true })
        for (const e of entries) {
          const full = join(dir, e.name)
          if (e.isDirectory()) walk(full, depth + 1)
          else result[e.name.toLowerCase()] = full
        }
      } catch {}
    }
    walk(dirPath, 0)
    return result
  })


  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; connect-src 'self' http://13.229.60.173 http://13.229.60.173/* http://63.178.63.34 http://63.178.63.34/* https://*.amazonaws.com; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: file: http: https:; media-src 'self' blob: file: http: https:; font-src 'self' data:"
        ]
      }
    })
  })

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  closeDatabase()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
