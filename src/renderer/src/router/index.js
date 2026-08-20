import { createRouter, createWebHashHistory } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import Login from '../pages/Login.vue'
import Home from '../pages/Home.vue'
import Media from '../pages/Media.vue'
import AddMedia from '../pages/AddMedia.vue'
import EditMedia from '../pages/EditMedia.vue'
import Welcome from '../pages/Welcome.vue'
import Actress from '../pages/Actress.vue'
import AddActress from '../pages/AddActress.vue'
import EditActress from '../pages/EditActress.vue'
import Settings from '../pages/Settings.vue'
import MediaIdentifier from '../pages/MediaIdentifier.vue'
import Scraper from '../pages/Scraper.vue'
import AddContent from '../pages/AddContent.vue'
import SyncScreen from '../pages/SyncScreen.vue'
import SceneCutter from '../pages/SceneCutter.vue'
import BulkAddMedia from '../pages/BulkAddMedia.vue'
import BulkAddPictureSets from '../pages/BulkAddPictureSets.vue'

const routes = [
  {
    path: '/',
    name: 'Welcome',
    component: Welcome,
    meta: { requiresAuth: true }
  },
  {
    path: '/login',
    name: 'Login',
    component: Login
  },
  {
    path: '/home',
    name: 'Home',
    component: Home,
    meta: { requiresAuth: true }
  },
  {
    path: '/media',
    name: 'Media',
    component: Media,
    meta: { requiresAuth: true }
  },
  {
    path: '/media/add',
    name: 'AddMedia',
    component: AddMedia,
    meta: { requiresAuth: true }
  },
  {
    path: '/media/:id/edit',
    name: 'EditMedia',
    component: EditMedia,
    meta: { requiresAuth: true }
  },
  {
    path: '/actress',
    name: 'Actress',
    component: Actress,
    meta: { requiresAuth: true }
  },
  {
    path: '/actress/add',
    name: 'AddActress',
    component: AddActress,
    meta: { requiresAuth: true }
  },
  {
    path: '/actress/:id/edit',
    name: 'EditActress',
    component: EditActress,
    meta: { requiresAuth: true }
  },
  {
    path: '/settings',
    name: 'Settings',
    component: Settings
    // No requiresAuth — Settings must be reachable on first launch to enter credentials
  },
  {
    path: '/sync',
    name: 'SyncScreen',
    component: SyncScreen,
    meta: { requiresAuth: true }
  },
  {
    path: '/media-identifier',
    name: 'MediaIdentifier',
    component: MediaIdentifier,
    meta: { requiresAuth: true }
  },
  {
    path: '/scraper',
    name: 'Scraper',
    component: Scraper,
    meta: { requiresAuth: true }
  },
  {
    path: '/add',
    name: 'AddContent',
    component: AddContent,
    meta: { requiresAuth: true }
  },
  {
    path: '/scene-cutter/:id',
    name: 'SceneCutter',
    component: SceneCutter,
    meta: { requiresAuth: true }
  },
  {
    path: '/media/bulk-add',
    name: 'BulkAddMedia',
    component: BulkAddMedia,
    meta: { requiresAuth: true }
  },
  {
    path: '/media/bulk-add-pictures',
    name: 'BulkAddPictureSets',
    component: BulkAddPictureSets,
    meta: { requiresAuth: true }
  }
]

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

router.beforeEach((to) => {
  const auth = useAuthStore()

  // Unauthenticated → send to Settings to enter credentials
  if (to.meta.requiresAuth && !auth.isAuthenticated) {
    return { name: 'Settings' }
  }

  // Authenticated users hitting Login → send to Home
  if (to.name === 'Login' && auth.isAuthenticated) {
    return { name: 'Home' }
  }
})

export default router
