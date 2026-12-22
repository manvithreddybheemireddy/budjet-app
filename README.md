# DayLedger — Daily Budget Tracker (Android-Installable PWA)

DayLedger is a lightweight, offline-first budget tracker designed for Android phones. It stores your **day-wise expenses and income** locally on your device using IndexedDB and visualizes them with interactive **Bar** and **Pie / Donut** graphs.

## Key Features

- **Interactive Bar Graphs**
  - **Daily** view with optional daily spend-limit line (bars turn red when over budget)
  - **Category** spending comparison
  - **Income vs Expense** side-by-side grouped bars
  - Tap any bar to inspect the exact amount and jump straight to that day's log
- **Interactive Pie & Donut Graphs**
  - Switch between **Pie** and **Donut** styles
  - Toggle between **Expenses** and **Income**
  - Tap slices or legend rows to highlight exact totals, percentages, and entry counts
- **Day-wise Storage & Calendar**
  - Month calendar heat-map showing daily spend totals at a glance
  - Tap any date to view, add, edit, or delete entries for that exact day
  - Stores data persistently offline via **IndexedDB** (with automatic `localStorage` fallback)
- **Android-Ready & Offline**
  - Zero external CDN dependencies — loads fast and works completely offline
  - Installable as a standalone full-screen app on Android via Chrome (`manifest.webmanifest` + Service Worker)
  - Light & Dark themes, haptics, currency selector (`INR ₹`, `USD $`, `EUR €`, `GBP £`, etc.), custom categories
- **Backup & Export**
  - Export **CSV** for Excel / Google Sheets
  - Export and restore full **JSON** backups

## Install on Your Android Phone

Chrome on Android unlocks the full **Install app** prompt (app drawer icon + offline caching) when served over **HTTPS**:

1. Upload this `dayledger` folder to any free static HTTPS host:
   - **Netlify Drop**: Drag and drop the `dayledger` folder onto https://app.netlify.com/drop
   - **GitHub Pages** or **Cloudflare Pages** or **Vercel**
2. Open the generated `https://...` link in **Chrome on your Android phone**.
3. Tap **⋮ (Menu)** → **Install app** (or **Add to Home screen**) → **Install**.
4. DayLedger installs directly to your phone's app drawer and works offline!

> Note: Your budget data stays private on your phone inside the browser's IndexedDB storage. Use **Settings → Backup JSON** regularly if you switch phones or clear browser data.

## Local Preview on Mac / PC

```bash
cd dayledger
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your browser.

## Project Structure

- `index.html` — App shell and mobile-first views
- `styles.css` — Themeable light/dark Material-inspired design system
- `db.js` — Offline IndexedDB day-wise storage layer, backup/restore, CSV export
- `charts.js` — Zero-dependency, high-DPI Canvas Bar and Pie/Donut charts
- `app.js` — UI state, calendar, filters, modal sheet, and PWA install logic
- `manifest.webmanifest` — Android PWA manifest and home-screen shortcuts
- `sw.js` — Offline-first Service Worker cache
- `icons/` — App icons (`192px`, `512px`, `maskable 512px`, `svg`)
