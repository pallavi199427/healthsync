import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';

// Cert paths: local deploy path first, fallback to legacy ubuntu path
const CERT_PATHS = [
  { key: '/opt/healthsync/shared/certs/privkey.pem', cert: '/opt/healthsync/shared/certs/fullchain.pem' },
  { key: '/home/ubuntu/certs/privkey.pem', cert: '/home/ubuntu/certs/fullchain.pem' },
];

function loadHttps() {
  for (const p of CERT_PATHS) {
    if (fs.existsSync(p.key) && fs.existsSync(p.cert)) {
      return { key: fs.readFileSync(p.key), cert: fs.readFileSync(p.cert) };
    }
  }
  return undefined; // no certs found — dev server runs HTTP
}

export default defineConfig({
  cacheDir: '/tmp/vite-cache',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'd3': ['d3'],
          'react-vendor': ['react', 'react-dom'],
          'utils': ['date-fns']
        }
      }
    }
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    https: loadHttps(),
    hmr: {
      ...(process.env.VITE_HMR_HOST ? { host: process.env.VITE_HMR_HOST } : {}),
      clientPort: 3000
    }
  }
});
