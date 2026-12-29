import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
export default defineConfig({
  base: './',
  plugins: [react(), VitePWA({ registerType: 'autoUpdate', workbox: { globPatterns: ['**/*.{js,mjs,css,html,svg}'], maximumFileSizeToCacheInBytes: 4_000_000 }, includeAssets: ['icon.svg'],
    manifest: { name: 'GéoBoard', short_name: 'GéoBoard', display: 'standalone', orientation: 'any',
      theme_color: '#fbfcfd', background_color: '#fbfcfd',
      icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }] } })]
})
