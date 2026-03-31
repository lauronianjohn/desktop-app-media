# Offline/Online Sync Architecture Plan

## Overview
Add SQLite local database + Laravel API sync to the Electron app. Works fully offline, syncs when online.

## Phase 1: Foundation (Database + IPC)
1. Install `better-sqlite3` and `axios`
2. Update `electron-builder.yml` — set `npmRebuild: true`
3. Update `electron.vite.config.mjs` — externalize `better-sqlite3`
4. Create `src/main/database/index.js` — DB init, migrations, singleton
5. Create `src/main/database/repositories/` — CRUD for each entity (media, actresses, favorites, watchHistory, settings, characters, syncQueue)
6. Create `src/main/ipc/databaseHandlers.js` — register all `db:*` IPC handlers
7. Wire into `src/main/index.js`
8. Update `src/preload/index.js` — expose `window.db` bridge

## Phase 2: HTTP Client + Auth
9. Create `src/renderer/src/services/api.js` — axios instance with token interceptors
10. Create API service files per entity (mediaApi, actressApi, etc.)
11. Rewrite `src/renderer/src/stores/auth.js` — real login via API + token persistence in SQLite

## Phase 3: Pinia Stores (read from SQLite, write to SQLite + sync queue)
12. Create stores: media, actress, favorites, watchHistory, settings, studio
13. Modify character store for persistence
14. Update page components to use stores instead of hardcoded data

## Phase 4: Sync Engine
15. Create `src/renderer/src/composables/useNetwork.js` — online/offline detection
16. Create `src/renderer/src/services/syncService.js` — push/pull logic
17. Create `src/renderer/src/services/syncOrchestrator.js` — auto-sync on reconnect + periodic
18. Add online/offline indicator to TopBar
19. Add "Sync Now" button to Settings

## DB Schema (SQLite tables)
- actresses, media, studios, media_actresses, actress_awards
- favorites, watch_history, settings, characters
- sync_queue, sync_meta (for tracking offline changes)

## Sync Strategy
- All reads from local SQLite (instant, works offline)
- All writes to local SQLite first, then queued for API sync
- On reconnect/periodic: push pending changes → pull server updates
- Conflict resolution: last-write-wins by `updated_at`
