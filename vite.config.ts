import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative base: the app is served from a sub-path on GitHub Pages.
export default defineConfig({
  base: './',
  plugins: [react()],
})
