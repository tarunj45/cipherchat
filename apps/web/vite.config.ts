import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  plugins: [solid()],
  optimizeDeps: {
    include: ['idb', 'matrix-js-sdk', 'matrix-encrypt-attachment'],
    exclude: ['@matrix-org/matrix-sdk-crypto-wasm'],
  },
});
