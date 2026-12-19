import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser calls /api on the Vite origin; Vite forwards it to NestJS.
    // Same origin for the browser, so no CORS setup is needed.
    proxy: { '/api': 'http://localhost:3000' },
  },
  test: { environment: 'jsdom' },
})
