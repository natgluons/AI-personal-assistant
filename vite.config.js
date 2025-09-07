import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  // By default, Vite targets modern browsers that support native ES Modules,
  // which includes support for 'import.meta.env'.
  // The warning you encountered suggests your build environment might be
  // incorrectly configured to target an older JavaScript version (like es2015).
  // This standard configuration file ensures Vite uses a modern build target.
})
