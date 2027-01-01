import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // на сервере админка открывается по адресу /admin/
  base: './',
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      '/api/admin': 'http://localhost:4000',
    },
  },
});
