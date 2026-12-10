import { defineConfig, loadEnv, type Plugin } from 'vite'
import path from 'path'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { overpassDevProxy } from './vite-plugin-overpass-dev'

// Vite restarts the dev server when these files emit a watcher "change" event.
const CONFIG_FILES = [
  path.resolve(__dirname, 'vite.config.ts'),
  path.resolve(__dirname, 'vite-plugin-overpass-dev.ts'),
]

function configDigest(): string {
  const h = createHash('sha256')
  for (const f of CONFIG_FILES) {
    try { h.update(readFileSync(f)) } catch { /* ignore: vite will surface missing-config errors itself */ }
  }
  return h.digest('hex')
}

// This repo lives in ~/Desktop, which is under iCloud Desktop & Documents sync.
// fileproviderd rewrites xattrs/metadata on files WITHOUT changing content; chokidar
// reports that as "change", so vite logs "vite.config.ts changed, restarting server..."
// in an endless loop. Each restart kills dependency optimization mid-flight, every
// module request 504s, and the app hangs on "Loading FUN…" forever.
// Gate restarts on the config content actually changing. Tradeoff: the terminal "r"
// shortcut is gated too — kill and rerun `npm run dev` to force a manual restart.
function phantomRestartGuard(): Plugin {
  let lastDigest = configDigest()
  return {
    name: 'fun-phantom-restart-guard',
    configureServer(server) {
      const realRestart = server.restart.bind(server)
      server.restart = async (forceOptimize?: boolean) => {
        const now = configDigest()
        if (now === lastDigest) {
          server.config.logger.info('[fun] ignored phantom config-change restart (content unchanged — likely iCloud/fileprovider event)')
          return
        }
        lastDigest = now
        return realRestart(forceOptimize)
      }
    },
  }
}

function supabasePreconnect(env: Record<string, string>): Plugin {
  return {
    name: 'fun-supabase-preconnect',
    transformIndexHtml(html) {
      const raw = env.VITE_SUPABASE_URL?.trim()
      if (!raw) return html
      try {
        const origin = new URL(raw).origin
        const tags = `<link rel="preconnect" href="${origin}" crossorigin />\n    <link rel="dns-prefetch" href="${origin}" />`
        return html.replace('</head>', `    ${tags}\n  </head>`)
      } catch {
        return html
      }
    },
  }
}

/**
 * Absolute URLs for the share card.
 *
 * `og:image` and `og:url` have to be absolute — a relative one is resolved by
 * some crawlers and dropped by others, which is why the card never showed. The
 * origin is not knowable at author time, so it is substituted at build: set
 * `VITE_PUBLIC_ORIGIN` for the custom domain, and Vercel's own
 * `VERCEL_PROJECT_PRODUCTION_URL` covers a preview or a default deployment.
 * With neither, the placeholder collapses to a root-relative path — the same
 * behaviour as before, rather than a URL that is confidently wrong.
 */
function publicOrigin(env: Record<string, string>): string {
  const fromEnv = (env.VITE_PUBLIC_ORIGIN || '').trim().replace(/\/+$/, '')
  const vercel = (
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL ||
    ''
  ).trim()
  return fromEnv || (vercel ? `https://${vercel.replace(/^https?:\/\//, '')}` : '')
}

function ogOrigin(env: Record<string, string>): Plugin {
  const origin = publicOrigin(env)
  return {
    name: 'fun-og-origin',
    transformIndexHtml(html) {
      return html.replaceAll('%OG_ORIGIN%', origin)
    },
  }
}

/**
 * robots.txt and sitemap.xml, written at build from the same origin as the share
 * card. Hand-written copies in public/ would hard-code today's vercel.app URL and
 * go stale the day a custom domain lands. With no origin (a local build), robots
 * ships without its Sitemap line and no sitemap is written: sitemap URLs must be
 * absolute, and a relative one is worse than none.
 */
function seoFiles(env: Record<string, string>): Plugin {
  const origin = publicOrigin(env)
  return {
    name: 'fun-seo-files',
    apply: 'build',
    generateBundle() {
      // `/g/` is NOT disallowed on purpose. Those pages carry `noindex` instead
      // (see api/invite-preview.ts): a Disallow would stop Facebook's and
      // Slack's scrapers fetching the page at all, which is the one thing the
      // share preview exists to allow. noindex keeps them out of Google while
      // still letting a chat app read the og: tags.
      const robots = [
        'User-agent: *',
        'Disallow: /api/',
        'Disallow: /profile',
        'Disallow: /account-setup',
        'Disallow: /reset-password',
        // A shopper's own pages. The catalog itself stays crawlable, but it is not in
        // the sitemap below while the shop runs on Stripe test keys — add '/shop'
        // there the day it sells for real.
        'Disallow: /shop/cart',
        'Disallow: /shop/saved',
        'Disallow: /shop/orders',
      ]
      if (origin) robots.push('', `Sitemap: ${origin}/sitemap.xml`)
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `${robots.join('\n')}\n` })
      if (!origin) return

      // Only pages a stranger can actually read, and that say something. The
      // map is the product; the four legal pages are real, substantive text and
      // carry the trust signals a new site needs. Deliberately absent: venue
      // and city pages. FUN holds 92,615 venues but only OSM's own facts about
      // them — 1 review, 1 comment, 0 photos site-wide — so generating them
      // today would publish thousands of pages that re-state what Google
      // already has from OSM, which is the shape of thin content that drags a
      // whole domain down. They become worth building when FUN knows something
      // about a venue that nobody else does; the threshold is in the PR.
      const paths = ['/', '/terms', '/privacy', '/guidelines', '/child-safety']
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source:
          '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
          paths.map((p) => `  <url><loc>${origin}${p}</loc></url>`).join('\n') +
          '\n</urlset>\n',
      })
    },
  }
}

// FCP fix: Vite emits the app + mapbox stylesheets as render-blocking
// `<link rel="stylesheet">` in <head>. The browser refuses to paint ANYTHING —
// including our fully inline-styled #root orbit loader — until those sheets
// download + parse, which was the dominant cost in a 2.49s P75 desktop FCP.
// The loader needs none of that CSS, so load every build stylesheet
// non-blocking (media="print" → swap to "all" on load) with a <noscript>
// fallback for no-JS clients. First paint then lands at ~TTFB; the real UI's
// CSS (downloaded in parallel) is applied well before React renders past the
// loader. Build-only — dev serves CSS via the JS graph, no <link> tags exist.
function asyncCriticalCss(): Plugin {
  return {
    name: 'fun-async-critical-css',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html) {
      return html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, (tag) => {
        if (/\bmedia=/.test(tag)) return tag // respect any explicit media query
        const asyncTag = tag.replace(
          /\s*\/?>$/,
          ` media="print" onload="this.onload=null;this.media='all'">`,
        )
        return `${asyncTag}<noscript>${tag}</noscript>`
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, '')
  return {
  plugins: [
    phantomRestartGuard(),
    supabasePreconnect(env),
    ogOrigin(env),
    seoFiles(env),
    // Dev-only: same behavior as `api/overpass.ts` (multi-mirror). Vite `server.proxy` often 504s on slow Overpass.
    overpassDevProxy(),
    // The React and Tailwind plugins are both required for Make, even if
    // Tailwind is not being actively used – do not remove them
    //
    // React Compiler auto-memoises components and values, which this codebase
    // needed more than the raw hook count suggests: it had 105 useMemo and 112
    // useCallback against exactly **one** React.memo, and a memoised callback
    // handed to an unmemoised child saves nothing. The compiler does both ends.
    //
    // Safe to turn on here because its own healthcheck compiles 396 of 396
    // components with zero bailouts and finds no incompatible libraries. If that
    // ever stops being true, `npx react-compiler-healthcheck` says so, and
    // removing this block is the whole rollback.
    react({
      babel: {
        plugins: [['babel-plugin-react-compiler', {}]],
      },
    }),
    tailwindcss(),
    asyncCriticalCss(),
  ],
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
  },

  optimizeDeps: {
    // Pre-bundle ALL runtime deps at server start. Anything discovered lazily after
    // startup triggers a mid-session re-optimize + full page reload, which is the
    // source of the "stuck on Loading FUN…" dev hangs.
    include: [
      'react',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-dom',
      'react-dom/client',
      'react-router',
      '@supabase/supabase-js',
      // mapbox-gl MUST be prebundled and must never go in `exclude`: the package is
      // "type": "module" but its `main` is a UMD file with no ESM exports. Excluded,
      // dev serves that file raw and `import mapboxgl from "mapbox-gl"` fails to link
      // (=> "accessToken on undefined" / "Map export missing" / black map). esbuild's
      // CJS interop produces a correct default export (~4s, no hang on this machine).
      'mapbox-gl',
      '@radix-ui/react-accordion',
      '@radix-ui/react-avatar',
      '@radix-ui/react-collapsible',
      '@radix-ui/react-dialog',
      '@radix-ui/react-label',
      '@radix-ui/react-popover',
      '@radix-ui/react-progress',
      '@radix-ui/react-scroll-area',
      '@radix-ui/react-select',
      '@radix-ui/react-slider',
      '@radix-ui/react-slot',
      '@radix-ui/react-switch',
      'class-variance-authority',
      'clsx',
      'date-fns',
      'embla-carousel-react',
      'lucide-react',
      'motion/react',
      'ogl',
      'react-day-picker',
      'react-easy-crop',
      'tailwind-merge',
    ],
  },

  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Rollup's CommonJS interop shims (getDefaultExportFromCjs, etc.) live in
          // a single virtual `\0commonjsHelpers.js` module shared by nearly every
          // CJS dependency (sonner, etc.). Left unassigned, Rollup parked it INSIDE
          // the 1.7MB mapbox chunk — so the eagerly-loaded entry statically imported
          // mapbox just to grab a ~30-byte helper, forcing all of mapbox-gl to
          // download on every route before React could mount. Pin the helpers to a
          // tiny standalone chunk so mapbox-gl stays purely lazy (loaded only when
          // the map mounts). No-op if the id ever stops matching.
          if (id.includes("commonjsHelpers")) return "cjs-helpers";
          // React itself, in its own chunk. Left unassigned, Rollup folded
          // react-dom + scheduler into `radix`, react core into `icons` and the
          // JSX runtime into `motion` — so every profile and Lighthouse report
          // billed React's render time to a UI library that was not running.
          // The trailing slashes matter: `react-router` must not match here.
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules/scheduler/")
          )
            return "react";
          if (id.includes("node_modules/mapbox-gl")) return "mapbox";
          if (id.includes("node_modules/three")) return "three";

          // lucide-react ships one ES module per icon. Rollup promotes any
          // module reachable from two or more async chunks into its own shared
          // chunk — and since App plus ~11 lazy page chunks each pull
          // overlapping icon sets, that produced roughly THIRTY sub-1.5KB
          // requests on first navigation (chevron-down.js at 0.85KB,
          // loader-circle.js at 0.86KB, lock.js at 0.92KB, and so on). 117
          // distinct icons are imported across 77 sites, all via the barrel.
          // One chunk for the icon set trades a few KB of over-fetch for ~30
          // fewer round trips.
          if (id.includes("node_modules/lucide-react")) return "icons";
          // Same shape, smaller blast radius: the Radix primitives are pulled
          // by both eager and lazy components.
          if (id.includes("node_modules/@radix-ui")) return "radix";
          if (id.includes("node_modules/motion") || id.includes("node_modules/framer-motion"))
            return "motion";
        },
      },
    },
  },

  server: {
    host: true,
    watch: {
      // .env: tooling touches it while the server runs.
      // dist/node_modules/.git: mass writes there (npm run build, re-optimize)
      // overflow macOS fsevents and make chokidar emit phantom "vite.config.ts
      // changed" events → endless restart loop + 504 transforms ("Loading FUN…"
      // forever). Never run `npm run build` against this tree while reproducing
      // dev issues without these ignores.
      ignored: ['**/.env', '**/.env.*', '**/dist/**', '**/node_modules/**', '**/.git/**'],
    },
  },

  // File types to support raw imports. Never add .css, .tsx, or .ts files to this.
  assetsInclude: ['**/*.svg', '**/*.csv'],
  }
})
