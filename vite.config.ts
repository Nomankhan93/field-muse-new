import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Only application-owned public environment variables
  // are exposed through import.meta.env.
  // Vercel-generated VITE_VERCEL_* metadata stays private.
  envPrefix: ['VITE_SUPABASE_', 'VITE_PUBLIC_APP_'],

  plugins: [react()],

  build: {
    manifest: true,

    // Cache the framework separately from frequently changing workspace code.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-runtime',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
          ],
        },
      },
    },
  },

  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
});