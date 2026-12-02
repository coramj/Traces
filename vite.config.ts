import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
export default defineConfig({
  plugins: [react(), tailwindcss(), VitePWA({
    registerType: 'autoUpdate',
    includeAssets: ['favicon.svg', 'assets/trace.png'],
    manifest: { name: 'TRACES — travel journal', short_name: 'TRACES', description: 'A shared map for the moments you want to keep.', theme_color: '#101113', background_color: '#101113', display: 'standalone', start_url: '/', icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }] },
    workbox: { navigateFallback: '/index.html', globPatterns: ['**/*.{js,css,html,svg,webmanifest}'], globIgnores: ['**/mapbox-*.js'] },
  })],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/mapbox-gl/')) return 'mapbox'
          if (id.includes('/node_modules/@supabase/')) return 'supabase'
        },
      },
    },
  },
})
