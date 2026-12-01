import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/postcss';
const path=(relative:string)=>fileURLToPath(new URL(relative,import.meta.url));
const rawBase = process.env.VITE_BASE?.trim() ?? '/';
const base = rawBase === '' || rawBase === '/' ? '/' : `/${rawBase.replace(/^\/+|\/+$/g, '')}/`;
export default defineConfig({
  base,
  root: path('./web'),
  publicDir: path('./public'),
  plugins: [react()],
  resolve: { alias: { '@': path('./') } },
  css: { postcss: { plugins: [tailwindcss()] } },
  server: { watch: { usePolling: true } },
  build: {
    outDir: path('./dist'),
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-three', test: /[\\/]node_modules[\\/]three[\\/]/ },
            { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
});
