import { ref, watch } from 'vue'
import { fullSync, pushPendingChanges } from './syncService.js'
import api from './api.js'

const isOnline = ref(false) // false until confirmed by real ping
const isSyncing = ref(false)
const lastSyncedAt = ref(null)
// null = auto-detect, true = force online, false = force offline
const connectionOverride = ref(null)
let syncInterval = null
let pingInterval = null
let isOrchestratorStarted = false

// Real connectivity check
async function checkConnectivity() {
  // If a manual override is active, don't touch isOnline
  if (connectionOverride.value !== null) return connectionOverride.value

  // Fast-fail if the browser itself says no network interface
  if (!navigator.onLine) {
    isOnline.value = false
    return false
  }

  const baseURL = api.defaults.baseURL || ''
  const isLocal = /localhost|127\.0\.0\.1/.test(baseURL)

  // Always do a real ping — for localhost this checks if the dev server is actually running
  try {
    const origin = new URL(baseURL).origin
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), isLocal ? 2000 : 5000)
    await fetch(origin, { method: 'HEAD', signal: controller.signal, cache: 'no-store' })
    clearTimeout(timeoutId)
    isOnline.value = true
    return true
  } catch {
    isOnline.value = false
    return false
  }
}

// Set manual override: true = force online, false = force offline, null = auto
export function setConnectionOverride(value) {
  connectionOverride.value = value
  if (value !== null) {
    isOnline.value = value
  } else {
    // Cleared — re-run auto-detection immediately
    checkConnectivity()
  }
}

function handleOnlineEvent() {
  checkConnectivity()
}

function handleOfflineEvent() {
  if (connectionOverride.value === null) isOnline.value = false
}

export function startSyncOrchestrator() {
  // Prevent multiple orchestrator starts (idempotent)
  if (isOrchestratorStarted) return
  isOrchestratorStarted = true

  window.addEventListener('online', handleOnlineEvent)
  window.addEventListener('offline', handleOfflineEvent)

  // Sync as soon as connectivity is restored
  watch(isOnline, async (online, wasOnline) => {
    if (online && !wasOnline) {
      await runSync()
    }
  })

  // Re-check connectivity every 30 seconds
  // pingInterval = setInterval(checkConnectivity, 30 * 1000)

  // Periodic sync disabled - performers only push once when created via pushAfterWrite
  // syncInterval = setInterval(async () => {
  //   if (!isSyncing.value) {
  //     await runSync()
  //   }
  // }, 2 * 60 * 1000)

  // Initial check on startup
  checkConnectivity().then((online) => {
    if (online) runSync()
  })
}

export function stopSyncOrchestrator() {
  if (syncInterval) { clearInterval(syncInterval); syncInterval = null }
  if (pingInterval) { clearInterval(pingInterval); pingInterval = null }
  window.removeEventListener('online', handleOnlineEvent)
  window.removeEventListener('offline', handleOfflineEvent)
}

async function runSync() {
  if (isSyncing.value) return
  isSyncing.value = true
  try {
    await fullSync()
    lastSyncedAt.value = new Date().toISOString()
  } catch (err) {
    console.error('Sync orchestrator error:', err)
  } finally {
    isSyncing.value = false
  }
}

// Manual sync trigger
export async function syncNow() {
  if (!isOnline.value) return false
  await runSync()
  return true
}

// Try to push immediately after a local write (non-blocking)
export function pushAfterWrite() {
  // Always try to push - if offline, pushPendingChanges will handle the queue
  // The function will skip if there's nothing to push, but won't fail if offline
  pushPendingChanges().catch((err) => console.error('Immediate push failed:', err))
}

export { isOnline, isSyncing, lastSyncedAt, connectionOverride }
