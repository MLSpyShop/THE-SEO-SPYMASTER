# The SEO Spymaster

Read-only 400-point technical SEO, Core Web Vitals, WCAG 2.2 accessibility, and AI search visibility (AEO/GEO) audit application built on the **SEO Master v1.0.0** specification (`LI-SEO-2026.11-RC1`).

The application performs diagnostic inspection only and applies no automated modifications to target websites.

## Features

- **20 Modules / 400 Controls (`SM-01-01` – `SM-20-20`)**: Covers governance, HTTP/TLS, robots.txt and AI crawlers (`Googlebot`, `Bingbot`, `OAI-SearchBot`, `GPTBot`), canonicalization, XML sitemaps, crawl architecture, headless Chromium JS rendering parity, on-page search appearance, structured data (JSON-LD), WCAG 2.2 AA (`axe-core`), Core Web Vitals lab telemetry, media/PDF indexability, international/local SEO, e-commerce feeds, analytics hygiene, AI search (AEO/GEO), and migration readiness.
- **Zero-Hallucination Scoring**: Separates weighted **Readiness Score** (tested public controls) from **URL-Only Coverage**, marks private-access or manual checks strictly as `NOT TESTED`, marks inapplicable conditional modules as `N/A`, and highlights unresolved **P0 Critical Gates**.
- **Downloadable Exports**:
  - `GET /api/checklist-pdf`: Full 27-page **SEO Master 400-Point Audit Checklist (v1.0.0)** PDF.
  - Per-site **PDF report**, **printable PDF-in-HTML report** with embedded `<script type="application/json" id="spymaster-audit-manifest">`, and standalone **JSON** ledger.
- **Security Controls**: Blocks SSRF against loopback, RFC 1918 private networks, link-local metadata endpoints, and `.local`/`.internal` hostnames across initial DNS checks, HTTP redirects, and headless Chromium subrequests; enforces strict report filename validation and directory confinement.

## Requirements

- **Node.js `>=22.6.0`** (uses native TypeScript type stripping via `node server.ts`)
- **Chromium** (auto-detected from `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, system paths, or installed via `npx playwright-core install chromium`)

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

### CLI One-Shot Audit

```bash
node server.ts --audit https://example.com
```

### Verification Commands

```bash
npm run lint    # TypeScript type-check (tsc --noEmit)
npm test        # Unit tests for catalog, scoring, SSRF, and evaluator
npm run build   # Build production Vite frontend to dist/
```

## Production & GitHub Deployment

### 1. Direct Node Deployment (Railway, Render, Fly.io, VPS)

Ensure Chromium and its OS libraries are available (`npx playwright-core install --with-deps chromium`), then:

```bash
npm install
npm run build
NODE_ENV=production PORT=3000 npm start
```

Health check endpoint: `GET /api/health`

### 2. Docker / Cloud Run / Container Deployment

```bash
docker build -t the-seo-spymaster .
docker run -p 3000:3000 -e PORT=3000 the-seo-spymaster
```

### 3. GitHub Pages (Static Frontend)

`.github/workflows/pages.yml` builds the Vite bundle (`dist/` with relative `./` asset paths) and deploys it to GitHub Pages.

1. In your GitHub repository, open **Settings → Pages → Build and deployment**.
2. Set **Source** to **GitHub Actions** (do not select *Deploy from a branch*, which serves the unbuilt source `index.html` and results in a blank page).
3. *(Optional)* GitHub Pages automatically runs **Browser Audit Mode** directly in the browser (DNS-over-HTTPS, `robots.txt`, XML sitemaps, HTML metadata, JSON-LD, analytics, and AEO/GEO checks, plus printable HTML and JSON exports). To upgrade GitHub Pages to full TLS socket, bot User-Agent, headless Chromium CWV/WCAG, and PDF generation, deploy the Node/Docker backend (for example on Cloud Run or Render) and either set `VITE_API_BASE_URL` under **Settings → Secrets and variables → Actions → Variables** or paste the backend URL in the UI's **Connect Full Server Backend** setting.

### 4. GitHub Actions CI

`.github/workflows/ci.yml` automatically runs TypeScript validation (`npm run lint`), unit tests (`npm test`), production build (`npm run build`), and a live production server smoke check on every push and pull request targeting `main`.

## Environment Variables

See `.env.example`:

- `PORT`: Listening HTTP port (default `3000`)
- `NODE_ENV`: `development` or `production`
- `APP_URL`: Public URL where the app is deployed
- `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`: Optional explicit path to Chromium / `chrome-headless-shell`
- `VITE_API_BASE_URL`: Optional backend API origin when serving the static frontend separately (e.g., GitHub Pages)
- `CORS_ORIGIN`: Optional CORS origin allowlist on the backend `/api/*` endpoints (defaults to `*`)
