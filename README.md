# DRBplyr – Driver Briefing Player (Electron Prototype)

A Windows-focused Electron prototype that demonstrates **encrypted media playback** (route videos + PDF mapbook) from a USB drive without writing plaintext files to disk.

---

## Features

| Feature | Detail |
|---|---|
| Intro video | Auto-plays on launch, then transitions to main menu |
| Main menu | Route video cards + PDF mapbook shortcut |
| Video player | HTML5 `<video>` with full controls |
| Seeking | Draggable seek bar with live timestamp |
| Jump controls | −25 s / −5 s / +5 s / +25 s buttons (or Shift+Arrow / Arrow keys) |
| Frame step | Step forward or back one frame (~1/25 s) |
| Reverse mode | Simulated reverse playback (real-time step-back timer) |
| PDF viewer | PDF.js canvas renderer, page-by-page navigation |
| Encryption | AES-256-CTR + HMAC-SHA256, key derived via PBKDF2 |
| No plaintext on disk | Decryption happens in-memory inside the Electron main process |
| Range support | HTTP Range header support for seeking without full decode |

---

## Architecture

```
USB/
├── DRBplyr.exe          ← packaged Electron app (electron-builder)
├── license.json         ← per-USB password / key config
└── content/
    ├── intro.enc        ← encrypted intro video
    ├── run01.enc        ← encrypted route video
    └── mapbook.enc      ← encrypted PDF mapbook
```

**Data flow:**

```
Renderer (HTML/JS)
  │  requests: http://127.0.0.1:13765/video/intro
  ▼
Electron main (Node HTTP server)
  │  reads content/intro.enc
  │  derives keys from license.json password + salt
  │  verifies HMAC-SHA256
  │  decrypts AES-256-CTR slice (Range-aware)
  ▼
Browser <video> / PDF.js  ← never touches plaintext on disk
```

---

## Encryption scheme

| Field | Value |
|---|---|
| Algorithm | AES-256-CTR |
| Integrity | HMAC-SHA256 |
| Key derivation | PBKDF2-SHA256 · 100 000 iterations · 64-byte output |
| File magic | `DRB1` (4 bytes) |
| Header layout | `[4 magic][32 salt][16 IV][32 HMAC][…ciphertext…]` |

CTR mode lets the server seek to any byte offset without decrypting from the start, which is essential for video scrubbing.

---

## Quick start

```bash
# 1. Install dependencies
npm install

# 2. Start the app (development)
npm start

# 3. App plays intro video → shows main menu → play a route or open mapbook
```

> **Requires Node.js ≥ 18 and Electron ≥ 41.**

---

## Encrypting your own content

Use `encrypt.js` to convert plaintext files to `.enc` files:

```bash
# Encrypt a video
node encrypt.js /path/to/my-route.mp4 content/run01.enc

# Encrypt the PDF mapbook
node encrypt.js /path/to/mapbook.pdf content/mapbook.enc
```

The password is read from `license.json` automatically.

---

## Configuring routes

Edit the `ROUTES` array in `renderer/renderer.js` to add or rename route entries:

```js
const ROUTES = [
  { name: 'run01', label: 'Section 01 – Northern Loop',  detail: 'Route video · run01' },
  { name: 'run02', label: 'Section 02 – Eastern Branch', detail: 'Route video · run02' },
  // add more here …
];
```

Each `name` must match a corresponding `content/<name>.enc` file.

---

## Building for distribution (Windows)

```bash
npm install --save-dev electron-builder
npx electron-builder --win --dir
```

Copy the built output and your `content/` + `license.json` to the USB drive.

---

## Demo content

The `content/` folder includes tiny demo assets generated for testing:

| File | Description |
|---|---|
| `intro-demo.mp4` | Minimal H.264 black-frame video (plaintext source) |
| `run01-demo.mp4` | Minimal H.264 black-frame video (plaintext source) |
| `mapbook-demo.pdf` | 4-page sample PDF |
| `intro.enc` | Encrypted intro video |
| `run01.enc` | Encrypted route video |
| `mapbook.enc` | Encrypted mapbook |

---

## ⚠️ Security notes (prototype vs production)

This prototype ships a **plaintext demo password** in `license.json`. This is intentional for easy testing but **must not be used in production**.

### Recommended production approach

| Risk | Mitigation |
|---|---|
| Password visible in files | Replace with per-USB asymmetric key: sign a license token with a private key stored off-device; verify with the public key embedded in the app binary. |
| Password in source | Strip from source; inject at USB-mastering time via a secure build step. |
| ASAR extraction | Use `asar` + `electron-builder` with code obfuscation; consider `bytenode` to compile renderer JS to V8 bytecode. |
| Memory scraping | Accept as a residual risk for local offline players; mitigate with chunked AES-GCM + short-lived session keys. |
| Online activation | For higher assurance, implement a license server that issues time-limited decryption tokens; revoke on USB loss. |
| Physical USB copying | Combine with USB serial-number binding: embed the USB serial in the license, verify at startup. |

---

## File overview

| File | Purpose |
|---|---|
| `main.js` | Electron main process; HTTP media server; decryption engine |
| `preload.js` | contextBridge API exposed to renderer |
| `encrypt.js` | CLI tool to encrypt content files |
| `license.json` | Demo password (replace in production) |
| `renderer/index.html` | UI: intro, menu, video player, PDF viewer |
| `renderer/renderer.js` | UI logic: playback controls, PDF rendering |
| `content/*.enc` | Encrypted demo assets |
