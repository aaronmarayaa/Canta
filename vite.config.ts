import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const root = fileURLToPath(new URL('.', import.meta.url))
  const env = loadEnv(mode, root, 'VITE_SUPABASE_')
  const url = env.VITE_SUPABASE_URL?.trim()
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

  if (url || key) {
    const projectUrl = URL.parse(url ?? '')
    const isLoopback =
      projectUrl?.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(projectUrl.hostname)

    if (
      !projectUrl ||
      (projectUrl.protocol !== 'https:' && !isLoopback) ||
      projectUrl.username ||
      projectUrl.password ||
      projectUrl.pathname !== '/' ||
      projectUrl.search ||
      projectUrl.hash
    ) {
      throw new Error('Set VITE_SUPABASE_URL to the Supabase project URL. Use HTTPS for hosted projects.')
    }

    if (!key || !/^sb_publishable_[\w-]+$/.test(key)) {
      throw new Error('Set VITE_SUPABASE_PUBLISHABLE_KEY to a Supabase sb_publishable_ key.')
    }
  }

  return {
    root,
    plugins: [react(), tailwindcss(), viteStaticCopy({
      targets: ['cmaps', 'standard_fonts', 'wasm', 'iccs'].map(dir => ({
        src: `node_modules/pdfjs-dist/${dir}/*`, dest: `pdf-assets/${dir}`,
      })),
    })],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
  }
})
