import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const withHttps = (raw: string) => (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  const rawSiteUrl =
    env.VITE_SITE_URL ||
    (env.VERCEL_PROJECT_PRODUCTION_URL ? withHttps(env.VERCEL_PROJECT_PRODUCTION_URL) : '') ||
    (env.VERCEL_URL ? withHttps(env.VERCEL_URL) : '');
  const siteUrl = rawSiteUrl.trim().replace(/\/+$/, '');

  return {
    plugins: [
      react(),
      {
        name: 'inject-og-site-url',
        transformIndexHtml(html) {
          return html.replace(/__SITE_URL__/g, siteUrl);
        },
      },
    ],
    build: {
      target: 'es2020',
      cssMinify: true,
      rollupOptions: {
        output: {
          manualChunks: undefined,
        },
      },
    },
  };
});
