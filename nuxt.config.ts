// Nuxt configuration. All runtime settings come from environment variables (or, for the installed
// desktop copy, from %APPDATA%\PriceChangeExplainerExtended\settings.json); see server/utils/config.ts.
export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  devtools: { enabled: false },
  modules: ['@nuxt/eslint'],
  css: ['~/assets/main.css'],
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Price change explainer extended',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: 'Supplier price submissions, approval and cost explanations' },
      ],
    },
  },
  nitro: {
    // node:sqlite is part of Node.js (22.13+), so there is no native database driver to bundle.
    externals: { external: ['node:sqlite'] },
    serverAssets: [{ baseName: 'prompts', dir: '../prompts' }],
  },
  typescript: { strict: true },
  // An internal tool behind a sign-in: rendered in the browser, so no page holds data before sign-in.
  ssr: false,
  experimental: { payloadExtraction: false },
})
