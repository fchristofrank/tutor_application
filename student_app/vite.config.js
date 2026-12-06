import { defineConfig } from 'vite';

// base './' so the built files load from the app's local WebView origin.
export default defineConfig({ base: './', build: { outDir: 'dist', target: 'es2020' } });
