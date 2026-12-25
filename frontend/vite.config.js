import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  // Load every env key (not just VITE_*) so API_BASE_URL can be configured from .env.
  const env = loadEnv(mode, process.cwd(), '')
  // Dev (`npm run dev`, mode=development) talks to the local backend;
  // production builds (Vercel) talk to Render.
  // - development: API_BASE_URL (local .env) -> VITE_API_BASE_URL -> localhost
  // - production:  VITE_API_BASE_URL -> VITE_API_URL -> Render
  //   (the unprefixed API_BASE_URL in a local .env is ignored in production
  //   so a dev .env can never poison a production build)
  const apiBaseUrl = (mode === 'production'
    ? (env.VITE_API_BASE_URL || env.VITE_API_URL || 'https://assignment-app-c76c.onrender.com/api')
    : (env.API_BASE_URL || env.VITE_API_BASE_URL || env.VITE_API_URL || 'http://localhost:4000/api')
  ).replace(/\/$/, '')

  return {
    plugins: [react()],
    // Makes API_BASE_URL available as a compile-time constant in frontend code.
    define: {
      API_BASE_URL: JSON.stringify(apiBaseUrl),
      BUILD_ID: JSON.stringify(`${Date.now()}`),
    },
    server: {
      port: 5173,
      host: true,
    },
  }
})
