import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(({mode}) => {
  const appletConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');

  return {
    base: '/Prototype_PriyaFurniture/',
    plugins: [
      react(),
      tailwindcss(),
      // SEC-03: Never bundle AI Studio sandbox firebase-applet-config.json into production or preview builds.
      {
        name: 'strip-applet-config-in-prod-and-preview',
        apply: 'build',
        enforce: 'pre' as const,
        resolveId(source: string, importer?: string): string | null {
          const normalizedMode = mode.toLowerCase();
          if (normalizedMode === 'development' || normalizedMode === 'test' || !importer) {
            return null;
          }
          const cleanSource = source.split('?')[0];
          const resolvedPath = cleanSource.startsWith('@/')
            ? path.resolve(__dirname, cleanSource.slice(2))
            : path.resolve(path.dirname(importer.split('?')[0]), cleanSource);
          if (resolvedPath === appletConfigPath) {
            return '\0virtual:disabled-applet-config';
          }
          return null;
        },
        load(id: string): string | null {
          if (id === '\0virtual:disabled-applet-config') {
            return 'export default null;';
          }
          return null;
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify-file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
