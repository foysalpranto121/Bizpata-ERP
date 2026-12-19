import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * The demo API's service worker sits in public/ so the dev server can serve it. A build with
 * mocks off never registers it, so it is left out of dist/ rather than shipped unused.
 */
function dropMockWorker(useMocks: boolean): Plugin {
  let outDir = ''
  return {
    name: 'bizpata:drop-mock-worker',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      if (!useMocks) rmSync(resolve(outDir, 'mockServiceWorker.js'), { force: true })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const useMocks = env.VITE_USE_MOCKS === 'true'
  // With mocks off, or with some modules live (hybrid demo, VITE_LIVE_MODULES), the dev and
  // preview servers forward API calls to the real backend (see .env.example).
  const hybrid = useMocks && (env.VITE_LIVE_MODULES ?? '').trim() !== ''
  const proxyTarget = !useMocks || hybrid ? env.API_PROXY_TARGET : undefined
  const proxy = proxyTarget ? { '/api': proxyTarget, '/health': proxyTarget } : undefined

  return {
    plugins: [react(), tailwindcss(), dropMockWorker(useMocks)],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: { port: 5173, proxy },
    preview: { proxy },
    build: {
      // The demo build carries the whole demo server (about 700 kB, loaded once) in one file; the real build has none.
      chunkSizeWarningLimit: useMocks ? 800 : 500,
      rolldownOptions: {
        output: {
          // Libraries every screen needs, and the word list, get their own files: they change
          // less often than the screens, so browsers keep them between releases. Charts stay
          // with the screens that draw them.
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router|@tanstack)[\\/]/ },
              { name: 'words', test: /src[\\/]i18n[\\/](messages|glossary)\.ts$/ },
            ],
          },
        },
      },
    },
  }
})
