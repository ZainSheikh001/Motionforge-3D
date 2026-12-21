import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

const mediapipeVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
  .dependencies['@mediapipe/pose']

// Cross-origin isolation (COOP + COEP): lets onnxruntime-web use multi-threaded WASM for the food models.
// Checked on every page (landing, login, dashboard, workout setup + live MediaPipe, analytics, gamification,
// nutrition): nothing breaks — all cross-origin requests are CORS (API, Google Fonts, model hosts).
// The production host must send the same two headers (docs/food-model-hosting.md).
const ISOLATION_HEADERS = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }

export default defineConfig({
  server: { headers: ISOLATION_HEADERS },
  // port 5173 like dev: it is in the backend's CORS_ORIGINS (preview's default 4173 is not)
  preview: { headers: ISOLATION_HEADERS, port: 5173, strictPort: true },
  build: {
    rollupOptions: {
      external: ['@mediapipe/pose', '@mediapipe/camera_utils'],
    },
  },
  optimizeDeps: {
    exclude: ['@mediapipe/pose', '@mediapipe/camera_utils'],
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png'],
      manifest: {
        name: 'MotionForge 3D',
        short_name: 'MotionForge',
        description: 'AI-powered real-time 3D exercise posture correction',
        theme_color: '#050505',
        background_color: '#050505',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            // the figure sits well inside the maskable safe zone (centre 80%)
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // the self-hosted MediaPipe files (public/mediapipe, ~51 MB) are cached on first use
        // below, not precached on install
        globIgnores: ['mediapipe/**', 'models/**', 'ort/**', 'warmups/**'],
        runtimeCaching: [
          {
            // self-hosted MediaPipe Pose (scripts/copy-mediapipe.mjs): model, wasm, graph, JS.
            // The cache name carries the pinned version, so an upgrade never serves stale files.
            urlPattern: ({ url }) => url.pathname.startsWith('/mediapipe/'),
            handler: 'CacheFirst',
            options: {
              cacheName: `mediapipe-${mediapipeVersion}`,
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 90
              },
              cacheableResponse: {
                statuses: [200]
              }
            }
          },
          {
            // self-hosted food models (scripts/copy-food-models.mjs): detector, classifier, ORT wasm.
            // Downloaded once, then served from this cache (offline too). Bump the name to replace them.
            urlPattern: ({ url }) => url.pathname.startsWith('/models/') || url.pathname.startsWith('/ort/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'food-models-v1',
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 180 },
              cacheableResponse: { statuses: [200] },
              rangeRequests: true,
            }
          },
          {
            // warm-up GIFs (public/warmups, ~2.7 MB): cached the first time each is shown, never precached
            urlPattern: ({ url }) => url.pathname.startsWith('/warmups/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'warmup-gifs-v1',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 180 },
              cacheableResponse: { statuses: [200] },
            }
          },
          {
            urlPattern: /^http:\/\/localhost:8000\/api\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              expiration: {
                maxEntries: 50,
                maxAgeSeconds: 60 * 5
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          }
        ]
      }
    })
  ]
})
