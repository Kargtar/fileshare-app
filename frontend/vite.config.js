import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // locally /api goes to the backend, in the cluster the ALB does that
  server: { proxy: { '/api': 'http://localhost:3000' } },
})
