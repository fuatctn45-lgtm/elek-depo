import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['akg-logo.svg', 'icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png', 'manifest.json'],
        manifest: false,
        workbox: {
          cacheId: 'elektrik-depo-v1',
          globPatterns: ['**/*.{js,css,ico,png,svg,woff,woff2,json}'],
          globIgnores: ['**/qr/**', 'qr/**', '**/aistudio/**', 'assets/aistudio/**', 'qr-terminal.html', 'qr-sw.js', 'qr-manifest.json'],
          navigateFallback: null,
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: ({request, url}) => request.mode === 'navigate' && !/\/qr(\/|$)|qr-terminal\.html/i.test(url.pathname),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'elkdepo-pages-v1',
                matchOptions: {ignoreSearch: true},
                networkTimeoutSeconds: 4,
                expiration: {maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 7},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'elkdepo-gfonts-v1',
                expiration: {maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'elkdepo-gstatic-v1',
                expiration: {maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: /^https:\/\/(cdn\.jsdelivr\.net|unpkg\.com)\/.*jsqr.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'elkdepo-jsqr-v1',
                expiration: {maxEntries: 5, maxAgeSeconds: 60 * 60 * 24 * 90},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      {
        name: 'qr-subpath-index',
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            if (req.url && /^\/qr\/?(\?.*)?$/i.test(req.url)) {
              const qIdx = req.url.indexOf('?');
              req.url = '/qr/index.html' + (qIdx >= 0 ? req.url.slice(qIdx) : '');
            }
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use((req, _res, next) => {
            if (req.url && /^\/qr\/?(\?.*)?$/i.test(req.url)) {
              const qIdx = req.url.indexOf('?');
              req.url = '/qr/index.html' + (qIdx >= 0 ? req.url.slice(qIdx) : '');
            }
            next();
          });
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
          const distIndex = path.resolve(distDir, 'index.html');
          if (fs.existsSync(distIndex)) {
            const html = fs.readFileSync(distIndex, 'utf8');
            const fixed = html.replace(/href="\.\/assets\/manifest-[^"]+\.json(?:\?[^"]*)?"/g, 'href="./manifest.json?v=2"');
            if (fixed !== html) {
              fs.writeFileSync(distIndex, fixed, 'utf8');
            }
          }
          const distRegSw = path.resolve(distDir, 'registerSW.js');
          if (fs.existsSync(distRegSw)) {
            const reg = fs.readFileSync(distRegSw, 'utf8');
            const patched = reg.replace("{ scope: './' }", "{ scope: './', updateViaCache: 'none' }");
            if (patched !== reg) {
              fs.writeFileSync(distRegSw, patched, 'utf8');
            }
          }
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          for (const extraFile of ['qr-terminal.html', '.nojekyll']) {
            const srcFile = path.resolve(__dirname, extraFile);
            const distFile = path.resolve(distDir, extraFile);
            if (fs.existsSync(distDir) && fs.existsSync(srcFile)) {
              fs.copyFileSync(srcFile, distFile);
            }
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
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
