import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // caminhos relativos: o mesmo build serve na web e dentro do app (Capacitor)
  base: './',
  server: { port: 5190 },
})
