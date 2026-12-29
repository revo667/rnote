import { defineConfig } from 'vite'

export default defineConfig({
  clearScreen: false,
  server: { port: 1430, strictPort: true },
  // The WebKit of macOS 13, the oldest system the app runs on
  build: { target: 'safari16', chunkSizeWarningLimit: 1500 },
})
