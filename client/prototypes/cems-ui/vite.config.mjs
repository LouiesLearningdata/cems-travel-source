import { defineConfig } from 'vite';
import { cpSync } from 'node:fs';
import { resolve } from 'node:path';

export default defineConfig({
  resolve: { alias: { vue: 'vue/dist/vue.esm-bundler.js' } },
  define: { __VUE_OPTIONS_API__: true, __VUE_PROD_DEVTOOLS__: false, __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false },
  plugins: [{ name: 'copy-review-assets', closeBundle() { cpSync(resolve('assets'), resolve('review-build/assets'), { recursive: true }); } }],
  server: {
    host: '127.0.0.1', port: 5193, strictPort: true,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.impeccable/**', '**/PRODUCT.md', '**/DESIGN.md', '**/README.md', '**/review/**'] },
  },
  build: { outDir: 'review-build', emptyOutDir: true },
});
