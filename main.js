'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');

// ─── Config ────────────────────────────────────────────────────────────────
const SERVER_PORT = 13765;
const SERVER_HOST = '127.0.0.1';
const CONTENT_DIR = path.join(__dirname, 'content');
const LICENSE_PATH = path.join(__dirname, 'license.json');

// File format: "DRB1" + 32-byte salt + 16-byte IV + 32-byte HMAC + ciphertext
const MAGIC = Buffer.from('DRB1');
const HEADER_SIZE = 4 + 32 + 16 + 32; // magic + salt + IV + HMAC

// ─── Key derivation ────────────────────────────────────────────────────────
function deriveKeys(password, salt) {
  const material = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha256');
  return { aesKey: material.slice(0, 32), hmacKey: material.slice(32) };
}

// ─── Load password from license ───────────────────────────────────────────
function loadPassword() {
  try {
    const lic = JSON.parse(fs.readFileSync(LICENSE_PATH, 'utf8'));
    return lic.password || '';
  } catch {
    return '';
  }
}

// ─── Stream decrypted bytes with Range support ─────────────────────────────
function serveDecrypted(req, res, encPath) {
  if (!fs.existsSync(encPath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const password = loadPassword();
  const fd = fs.openSync(encPath, 'r');

  // Read and validate header
  const header = Buffer.alloc(HEADER_SIZE);
  fs.readSync(fd, header, 0, HEADER_SIZE, 0);

  if (!header.slice(0, 4).equals(MAGIC)) {
    fs.closeSync(fd);
    res.writeHead(500);
    res.end('Invalid encrypted file');
    return;
  }

  const salt = header.slice(4, 36);
  const iv = header.slice(36, 52);
  const storedHmac = header.slice(52, 84);

  const { aesKey, hmacKey } = deriveKeys(password, salt);

  // Get total encrypted content length
  const stat = fs.fstatSync(fd);
  const cipherLen = stat.size - HEADER_SIZE;

  // Verify HMAC (read all ciphertext)
  const cipherBuf = Buffer.alloc(cipherLen);
  fs.readSync(fd, cipherBuf, 0, cipherLen, HEADER_SIZE);
  const computedHmac = crypto.createHmac('sha256', hmacKey).update(cipherBuf).digest();
  if (!crypto.timingSafeEqual(storedHmac, computedHmac)) {
    fs.closeSync(fd);
    res.writeHead(403);
    res.end('Integrity check failed');
    return;
  }

  // Decrypt everything (CTR mode: we can seek by adjusting the counter)
  const plainLen = cipherLen; // CTR: plaintext length == ciphertext length

  // Parse Range header
  let start = 0;
  let end = plainLen - 1;
  let status = 200;

  const rangeHeader = req.headers['range'];
  if (rangeHeader) {
    const m = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      start = m[1] !== '' ? parseInt(m[1], 10) : plainLen - parseInt(m[2], 10);
      end = m[2] !== '' ? parseInt(m[2], 10) : plainLen - 1;
      end = Math.min(end, plainLen - 1);
      status = 206;
    }
  }

  const chunkLen = end - start + 1;

  // Determine content-type
  const ext = path.extname(encPath.replace('.enc', '')).toLowerCase();
  const contentTypes = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
  };
  const contentType = contentTypes[ext] || 'application/octet-stream';

  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': chunkLen,
    'Accept-Ranges': 'bytes',
    ...(status === 206
      ? { 'Content-Range': `bytes ${start}-${end}/${plainLen}` }
      : {}),
  });

  if (req.method === 'HEAD') {
    fs.closeSync(fd);
    res.end();
    return;
  }

  // AES-256-CTR: to seek to byte offset in plaintext we need to advance the counter.
  // CTR block size is 16. Block number = Math.floor(start / 16).
  // Build a new IV that represents the correct counter value.
  const blockOffset = Math.floor(start / 16);
  const byteOffsetInBlock = start % 16;

  // Increment the base IV by blockOffset (big-endian 128-bit addition)
  const ivBuf = Buffer.from(iv);
  let carry = blockOffset;
  for (let i = 15; i >= 0 && carry > 0; i--) {
    const sum = ivBuf[i] + (carry & 0xff);
    ivBuf[i] = sum & 0xff;
    carry = (carry >>> 8) + (sum >>> 8);
  }

  const decipher = crypto.createDecipheriv('aes-256-ctr', aesKey, ivBuf);
  // Feed dummy bytes to align to byteOffsetInBlock within the first block
  if (byteOffsetInBlock > 0) {
    decipher.update(Buffer.alloc(byteOffsetInBlock));
  }

  // Slice the ciphertext we need
  const slicedCipher = cipherBuf.slice(start, end + 1);
  const plain = decipher.update(slicedCipher);
  res.end(plain);

  fs.closeSync(fd);
}

// ─── Express-like HTTP server ──────────────────────────────────────────────
function createServer() {
  const server = http.createServer((req, res) => {
    // CORS for local requests
    res.setHeader('Access-Control-Allow-Origin', `http://${SERVER_HOST}:${SERVER_PORT}`);
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD');

    const url = new URL(req.url, `http://${SERVER_HOST}:${SERVER_PORT}`);
    const parts = url.pathname.split('/').filter(Boolean);

    if (parts.length < 2) {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }

    const [type, ...nameParts] = parts;
    const name = nameParts.join('/');

    // Sanitise name: no path traversal
    if (!name || name.includes('..') || path.isAbsolute(name)) {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }

    if (type === 'video' || type === 'pdf' || type === 'image') {
      const encPath = path.join(CONTENT_DIR, `${name}.enc`);
      serveDecrypted(req, res, encPath);
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  server.listen(SERVER_PORT, SERVER_HOST, () => {
    console.log(`DRBplyr media server running at http://${SERVER_HOST}:${SERVER_PORT}`);
  });

  return server;
}

// ─── Electron window ───────────────────────────────────────────────────────
let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#0a0a0a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Allow local media server requests
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          `default-src 'self' http://${SERVER_HOST}:${SERVER_PORT};` +
          ` script-src 'self' https://cdnjs.cloudflare.com 'unsafe-inline';` +
          ` style-src 'self' 'unsafe-inline';` +
          ` media-src 'self' http://${SERVER_HOST}:${SERVER_PORT} blob:;` +
          ` worker-src blob:;` +
          ` connect-src 'self' http://${SERVER_HOST}:${SERVER_PORT} https://cdnjs.cloudflare.com;`,
        ],
      },
    });
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

// ─── IPC: list available content ─────────────────────────────────────────
ipcMain.handle('list-content', () => {
  try {
    const files = fs.readdirSync(CONTENT_DIR)
      .filter(f => f.endsWith('.enc'))
      .map(f => f.replace('.enc', ''));
    return files;
  } catch {
    return [];
  }
});

// ─── App lifecycle ────────────────────────────────────────────────────────
app.whenReady().then(() => {
  createServer();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
