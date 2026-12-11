# Counters

A personal, phone-first counter app. Folders hold counters; each counter is +1 / −1 with Day / Week / Month views.
Plain static site (HTML/CSS/JS, no build step), data in `localStorage`, works offline.

## Time rules
- A day runs 3:00 am – 2:59 am local time (a 1:30 am tap counts for the previous day).
- Weeks run Monday–Sunday and months start on the 1st, both from that same 3 am day.

## Files
| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app and its screens |
| `core.js` | Time rules and totals (pure functions, tested) |
| `store.js` | Folders, counters and entries in `localStorage` (tested) |
| `manifest.webmanifest`, `sw.js`, `icons/` | Home-screen install and offline support |
| `tests/` | Unit tests: `npm test` (Node 18+; no installs needed) |
| `tools/make-icons.mjs` | Regenerates the icons: `npm run icons` |

## Run locally
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000. (Opening `index.html` directly from disk won't work, because ES modules need a server.)

## Publish on GitHub Pages
1. Create a new repository on GitHub (e.g. `counters`). It can be public or private, but Pages on a private repo needs a paid plan.
2. Push this folder to it:
   ```bash
   git init && git add . && git commit -m "Counters" && git branch -M main
   git remote add origin https://github.com/<you>/counters.git && git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder `/ (root)` → Save**.
4. After a minute or two the site is at `https://<you>.github.io/counters/`.
5. On iPhone: open that URL in **Safari → Share → Add to Home Screen**. Then always open it from the icon (the installed app keeps its data separately from Safari tabs).

## Shipping an update
Push the change. The app serves its cached copy immediately and fetches the new files in the background, so the update appears the **next** time you open it.
If you add or rename a file, add it to `SHELL` in `sw.js` and bump `CACHE` (e.g. `counters-v2`).
