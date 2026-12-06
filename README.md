<p align="center">
  <img src="public/apple-touch-icon.png" alt="Clipkeep App Icon" width="120" height="120" style="border-radius: 26px;" />
</p>

<h1 align="center">Clipkeep</h1>

<p align="center">
  A static iOS PWA hosted on <strong>GitHub Pages</strong> that runs <code>yt-dlp</code> locally on your iPhone or iPad via <strong>a-Shell mini</strong> — no external server, no cloud sign-in, and no environment variables.
</p>

## Live GitHub Pages URL

- **GitHub Pages App:** https://gabogit8140.github.io/ClipKeep/

## How to Use on iPhone / iPad with a-Shell mini

### Option 1 — Live a-Shell mini Bridge (Full In-App Experience)

1. Open **Clipkeep** at https://gabogit8140.github.io/ClipKeep/, go to **a-Shell Setup**, and tap **Set Up & Open a-Shell mini** (or run this single command once inside a-Shell mini):
   ```bash
   python3 -c "(__import__('urllib.request').request.urlretrieve('https://gabogit8140.github.io/ClipKeep/clipkeep_bridge.py','clipkeep_bridge.py'),__import__('runpy').run_path('clipkeep_bridge.py',run_name='__main__'))"
   ```
2. Switch back to **Clipkeep** — it automatically verifies setup and connects privately over loopback (`http://127.0.0.1:8787`) to inspect links, display direct video/audio stream URLs, save files to your local **Offline Vault**, and export to **iOS Files** (including iCloud Drive or any cloud drive in the Files app).

### Option 2 — Apple Shortcut + a-Shell mini Execute Command

1. In Apple **Shortcuts**, create a shortcut named **`Clipkeep a-Shell`** with one action: a-Shell mini's native **Execute Command** taking *Shortcut Input*.
2. Paste any link in Clipkeep and tap **Run in a-Shell mini Shortcut** — media downloads straight into **Files → On My iPhone → a-Shell mini**, and can be imported into Clipkeep's **Offline Vault** anytime.

## Automatic GitHub Pages Deployment

The workflow at `.github/workflows/deploy-pages.yml` builds and publishes Clipkeep automatically on every push to `main` with **zero environment variables**:

1. Push this repository to GitHub (`main` branch).
2. Open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push to `main` (or trigger **Actions → Deploy Clipkeep to GitHub Pages → Run workflow**).

## Local Development

```bash
npm install
npm run dev
```
