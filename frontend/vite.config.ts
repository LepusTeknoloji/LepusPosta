import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Geliştirmede /api istekleri FastAPI'ye (8055) gider; üretimde FastAPI dist/ klasörünü sunar.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:8055' } },
})
