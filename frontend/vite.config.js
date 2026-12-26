import { cpSync, existsSync, readFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// PDF.js 6 loads CMaps, standard-font data, WASM image decoders
// (JPEG2000/JBIG2 scanned pages) and ICC profiles as separate files at
// runtime. Without them scanned/non-embedded-font books download fine
// but render blank or fail to open. Copy them from the exact installed
// pdfjs-dist into dist/pdfjs/ (served at /pdfjs/...) and serve the same
// paths in dev. No CDN: the reader must work offline-of-third-parties
// and the asset version must always match the bundled library/worker.
const PDFJS_ASSET_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs']
const PDFJS_MIME = {
  '.wasm': 'application/wasm',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.icc': 'application/octet-stream',
}
function pdfjsAssetsPlugin() {
  const here = dirname(fileURLToPath(import.meta.url))
  const root = join(here, 'node_modules', 'pdfjs-dist')
  return {
    name: 'horemow-pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const rel = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/+/, '')
        if (!PDFJS_ASSET_DIRS.some((dir) => rel.startsWith(`${dir}/`)) || rel.includes('..')) return next()
        const file = join(root, rel)
        if (!existsSync(file)) return next()
        res.setHeader('Content-Type', PDFJS_MIME[extname(file)] || 'application/octet-stream')
        res.end(readFileSync(file))
      })
    },
    closeBundle() {
      for (const dir of PDFJS_ASSET_DIRS) {
        const from = join(root, dir)
        if (existsSync(from)) cpSync(from, join(here, 'dist', 'pdfjs', dir), { recursive: true })
      }
    },
  }
}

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
    plugins: [react(), pdfjsAssetsPlugin()],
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
