# DRBplyr – Driver Route Briefing Player

> **Windows USB prototype** — Electron app for offline playback of encrypted route videos and PDF mapbooks from a USB drive. No plaintext media files are written to disk during playback.

---

## ⚠️ Security Notice

`license.json` contains a **demo password in plaintext**. This is **intentionally insecure** and exists only to let the prototype run out of the box for evaluation. **Do not use this in production.** See [Production Recommendations](#production-recommendations) below.

---

## Features

- 🎬 **Encrypted playback** — videos stored as `.enc` files, streamed-decrypted on-the-fly via a local Express server (no plaintext written to disk)
- 📖 **Encrypted PDF viewer** — mapbook served decrypted through the same local server
- 🔐 **AES-256-CTR + HMAC-SHA256** — seekable decryption with integrity check
- ⏩ **Full playback controls** — play/pause, jump ±5 s / ±25 s (Shift), frame step, draggable seek bar
- ◀ **Simulated reverse play** — smooth reverse playback at normal frame rate
- 🖱️ **Keyboard shortcuts** — Space (play/pause), ← / → (±5 s), Shift+← / Shift+→ (±25 s), R (reverse), Esc (menu)

---

## Prerequisites

- **Node.js ≥ 16** — <https://nodejs.org/>
- **Windows** recommended (prototype is Windows-focused); also runs on macOS/Linux for development

---

## Quick Start (Developer Mode)

```bash
# 1. Clone / copy the repository to your machine or USB
git clone https://github.com/giorail/DRBplyr.git
cd DRBplyr

# 2. Install dependencies (requires internet once)
npm install

# 3. Run the app
npm start
```

The app will:
1. Play the **intro video** (`content/intro.enc`) full-screen
2. Show the **main menu** with route cards and mapbook button
3. Selecting a route plays the encrypted route video with full controls
4. Selecting **Mapbook** opens the encrypted PDF in the built-in viewer

---

## Preparing Encrypted Content

### Encrypt a file

```bash
node encrypt.js <input-file> <output-file> <password>
```

Example:

```bash
node encrypt.js my-video.mp4       content/intro.enc   "DRBdemo2024!"
node encrypt.js route01.mp4        content/run01.enc   "DRBdemo2024!"
node encrypt.js route-mapbook.pdf  content/mapbook.enc "DRBdemo2024!"
```

> The password must match the `password` field in `license.json`.

### Included demo files

| Plaintext (source)       | Encrypted (served)      | Description                       |
|--------------------------|-------------------------|-----------------------------------|
| `content/intro-demo.mp4` | `content/intro.enc`     | 4-second branded intro video      |
| `content/run01-demo.mp4` | `content/run01.enc`     | 10-second demo route video        |
| `content/mapbook-demo.pdf` | `content/mapbook.enc` | 2-page demo PDF mapbook           |

Replace the demo source files with your real content and re-encrypt.

### Adding a new route

1. Add an encrypted `.enc` file to `content/` (e.g. `content/run02.enc`)
2. Add an entry to the `ROUTES` array at the top of `renderer/renderer.js`:

```js
{ id: 'run02', title: 'Run 02 – Branch Line', desc: 'Depot to branch terminus', badge: 'ROUTE', icon: '🚃' }
```

---

## File Format (`encrypt.js`)

```
DRBenc1\0  (8 bytes  – magic header)
SALT       (16 bytes – PBKDF2 salt, random per file)
IV         (16 bytes – AES-CTR IV; high 8 bytes = nonce, low 8 = counter=0)
HMAC       (32 bytes – HMAC-SHA256(key, SALT || IV || CIPHERTEXT))
CIPHERTEXT (N bytes  – AES-256-CTR encrypted plaintext, same length as input)
```

**Key derivation:** `PBKDF2-SHA256(password, SALT, 100 000 iterations, 32 bytes)`

**Seeking:** AES-CTR allows random access — to decrypt from plaintext offset `n`, advance the counter by `⌊n/16⌋` and skip `n mod 16` bytes. This enables HTTP Range requests for smooth video seeking.

---

## Architecture

```
┌──────────────────────────────────────────────────────┐
│  Electron Main Process (main.js)                     │
│  ┌─────────────────────────────────────────────────┐ │
│  │  Express media server  :13765 (127.0.0.1 only)  │ │
│  │  GET /video/:name  →  stream-decrypt .enc        │ │
│  │  GET /pdf/:name    →  stream-decrypt .enc        │ │
│  │  Range support for seek  (AES-CTR counter seek)  │ │
│  └─────────────────────────────────────────────────┘ │
│  preload.js  →  exposes getMediaURL() to renderer    │
└──────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────┐
│  Renderer (Chromium)                                 │
│  index.html + renderer.js                            │
│  Intro screen → Menu → Player / PDF viewer           │
└──────────────────────────────────────────────────────┘
```

---

## Packaging (Windows)

Build a portable Windows executable:

```bash
# Requires Windows or CI with Wine for cross-compilation
npx electron-builder --windows
```

Output lands in `dist/`. For best results, build on a Windows machine or Windows CI runner. The build configuration in `package.json` targets a portable `.exe`.

---

## Production Recommendations

This prototype uses a plaintext password in `license.json` for simplicity. In production:

| Area | Recommendation |
|------|----------------|
| **Key storage** | Replace plaintext password with a per-USB asymmetric key pair. Embed the public key in the app; sign the license with the private key offline. |
| **Encryption** | Migrate to **chunked AES-256-GCM** (authenticated encryption per chunk) for better integrity guarantees during streaming. |
| **License binding** | Tie the license to the USB volume serial number or a hardware fingerprint to make copied USBs harder to use. |
| **Online activation** | Issue short-lived tokens from a license server; the player exchanges a hardware ID for a time-limited decryption key. |
| **Code protection** | Build the Electron app with ASAR packaging and consider obfuscation/minification to raise the bar for key extraction. |
| **No plaintext on disk** | This prototype already streams decrypted bytes directly to the player — never writing plaintext files. Maintain this in production. |
| **Audit** | Commission a security audit before distributing to students/drivers. |

---

## Keyboard Shortcuts (Player)

| Key | Action |
|-----|--------|
| `Space` | Play / Pause |
| `→` | Jump +5 seconds |
| `Shift+→` | Jump +25 seconds |
| `←` | Jump −5 seconds |
| `Shift+←` | Jump −25 seconds |
| `R` | Toggle reverse play |
| `Esc` | Return to menu |

---

## License

MIT – see `LICENSE`
