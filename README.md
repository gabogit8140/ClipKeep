<p align="center">
  <img src="public/apple-touch-icon.png" alt="Clipkeep App Icon" width="120" height="120" style="border-radius: 26px;" />
</p>

<h1 align="center">Clipkeep</h1>

<p align="center">
  A static iOS PWA hosted on <strong>GitHub Pages</strong> that runs <code>yt-dlp</code> on demand via Apple Shortcuts and <strong>a-Shell mini</strong>, saves downloaded videos and audio straight into your offline Vault, and exits immediately — nothing runs in the background.
</p>

## Live GitHub Pages URL

- **GitHub Pages App:** https://gabogit8140.github.io/ClipKeep/

## Setup on iPhone / iPad (15 seconds, one time)

1. Open Apple **Shortcuts**, create a shortcut named **`Clipkeep a-Shell`**, add **a-Shell mini → Execute Command**, and set **Command** to **Shortcut Input**.
2. Open https://gabogit8140.github.io/ClipKeep/, go to **Shortcut Setup**, and tap **Install yt-dlp & Verify Shortcut**.
3. Clipkeep installs `yt-dlp`, marks setup complete once and for all, and exits immediately.

## How to Use

1. Paste any video or audio URL on the **Vault** page, pick **Video** or **Audio**, and tap **Download to Vault**.
2. a-Shell mini downloads the media via `yt-dlp`, moves the single copy straight into Clipkeep's offline **Vault** (automatically deleting the temporary file so no duplicate stays behind), and exits immediately.
3. Play saved videos and audio offline inside **Your Vault** with automatic resume where you left off, copy their direct stream URL, export to **iCloud Drive / iOS Files**, or delete the only stored copy cleanly.

## Automatic GitHub Pages Deployment

The workflow at `.github/workflows/deploy-pages.yml` builds and publishes Clipkeep automatically on every push to `main` with **zero environment variables**:

1. Push this repository to GitHub (`main` branch).
2. Open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push to `main` (or trigger **Actions → Deploy Clipkeep to GitHub Pages**).
