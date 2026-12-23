import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    manifest:true,
    // Cache the framework separately from frequently changing workspace code.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {name: 'react-runtime', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/},
          ],
        },
      },
    },
  },
  server: {host:'127.0.0.1', port:5173, strictPort:true},
});
