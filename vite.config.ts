import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  // GitHub Pages（https://shav964.github.io/alicegame/）はサブパスで配信されるため
  base: '/alicegame/',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    // 画像を差し替えたとき、ブラウザに古い画像が残らないよう URL に付ける目印
    __BUILD_ID__: JSON.stringify(String(Date.now())),
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'assets/**/*'],
      manifest: {
        name: 'アリスゲーム',
        short_name: 'アリスゲーム',
        description: 'ローゼンメイデン × コピット（個人用ファンメイド）',
        lang: 'ja',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'any',
        background_color: '#140b18',
        theme_color: '#140b18',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,jpg,jpeg,webp,svg}'],
        // 背景画像も電車内（オフライン）で表示できるよう、大きめのファイルもキャッシュする
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // 画像URLの ?v=（ビルドごとの目印）はオフライン用キャッシュでは無視して同じ画像として扱う
        ignoreURLParametersMatching: [/^v$/],
      },
    }),
  ],
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
