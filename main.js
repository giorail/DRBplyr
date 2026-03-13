'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const express = require('express');

// ─── Configuration ────────────────────────────────────────────────────────────
const MEDIA_SERVER_PORT = 13765;
const CONTENT_DIR = path.join(__dirname, 'content');
const LICENSE_PATH = path.join(__dirname, 'license.json');

// Encrypted file format constants
const MAGIC = Buffer.from('DRBenc1\0');
const MAGIC_LEN = 8;
const SALT_LEN = 16;
const IV_LEN = 16;
const HMAC_LEN = 32;
const HEADER_LEN = MAGIC_LEN + SALT_LEN + IV_LEN + HMAC_LEN; // 72 bytes

// ─── License loading ──────────────────────────────────────────────────────────
function loadPassword() {
  try {
    const lic = JSON.parse(fs.readFileSync(LICENSE_PATH, 'utf8'));
    if (!lic.password) throw new Error('No password field in license.json');
    return lic.password;
  } catch (err) {
    console.error('[DRBplyr] Failed to load license:', err.message);
    app.quit();
    return null;
  }
}

// ─── Crypto helpers ───────────────────────────────────────────────────────────

/**
 * Derive a 32-byte AES key from password + salt using PBKDF2-SHA256.
 * Returns a Buffer.
 */
function deriveKey(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
}

/**
 * Read the header from an .enc file and return { salt, iv, hmac, plaintextSize }.
 */
function readEncHeader(encPath) {
  const fd = fs.openSync(encPath, 'r');
  const header = Buffer.alloc(HEADER_LEN);
  const bytesRead = fs.readSync(fd, header, 0, HEADER_LEN, 0);
  fs.closeSync(fd);
  if (bytesRead < HEADER_LEN) throw new Error('File too short: ' + encPath);

  const magic = header.slice(0, MAGIC_LEN);
  if (!magic.equals(MAGIC)) throw new Error('Invalid magic bytes in: ' + encPath);

  const salt = header.slice(MAGIC_LEN, MAGIC_LEN + SALT_LEN);
  const iv = header.slice(MAGIC_LEN + SALT_LEN, MAGIC_LEN + SALT_LEN + IV_LEN);
  const hmac = header.slice(MAGIC_LEN + SALT_LEN + IV_LEN, HEADER_LEN);
  const fileSize = fs.statSync(encPath).size;
  const plaintextSize = fileSize - HEADER_LEN;

  return { salt, iv, hmac, plaintextSize };
}

/**
 * Increment the lower 8 bytes of a 16-byte IV buffer by `n` (BigInt arithmetic).
 * Used for AES-CTR block seeking: each block is 16 bytes.
 */
function incrementIV(iv, n) {
  const result = Buffer.from(iv);
  let carry = BigInt(n);
  for (let i = 15; i >= 8 && carry > 0n; i--) {
    carry += BigInt(result[i]);
    result[i] = Number(carry & 0xffn);
    carry >>= 8n;
  }
  return result;
}

// ─── Express media server ─────────────────────────────────────────────────────
function createMediaServer(password) {
  const expressApp = express();

  /**
   * Serve a decrypted stream for an .enc file.
   * Supports HTTP Range requests for seeking (video playback).
   *
   * @param {string} encPath - Absolute path to the .enc file
   * @param {string} contentType - MIME type to serve (e.g. 'video/mp4')
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   */
  function serveDecrypted(encPath, contentType, req, res) {
    if (!fs.existsSync(encPath)) {
      res.status(404).send('Asset not found');
      return;
    }

    let header;
    try {
      header = readEncHeader(encPath);
    } catch (err) {
      console.error('[media] Header error:', err.message);
      res.status(500).send('Asset header error');
      return;
    }

    const { salt, iv, plaintextSize } = header;
    const key = deriveKey(password, salt);

    // Parse Range header
    const rangeHeader = req.headers.range;
    let start = 0;
    let end = plaintextSize - 1;
    let partial = false;

    if (rangeHeader) {
      const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (match) {
        start = match[1] ? parseInt(match[1], 10) : 0;
        end = match[2] ? parseInt(match[2], 10) : plaintextSize - 1;
        end = Math.min(end, plaintextSize - 1);
        partial = true;
      }
    }

    const chunkSize = end - start + 1;

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', chunkSize);
    if (partial) {
      res.setHeader('Content-Range', `bytes ${start}-${end}/${plaintextSize}`);
      res.status(206);
    } else {
      res.status(200);
    }

    // AES-256-CTR seeking:
    // CTR block size = 16 bytes.
    // To start at plaintext offset `start`:
    //   block_index = Math.floor(start / 16)
    //   byte_skip   = start % 16
    // We increment the IV by block_index, create a cipher from that IV,
    // then skip the first byte_skip decrypted bytes before piping.
    const blockIndex = Math.floor(start / 16);
    const byteSkip = start % 16;
    const seekIV = incrementIV(iv, blockIndex);

    const cipher = crypto.createDecipheriv('aes-256-ctr', key, seekIV);

    // File read starts from: HEADER_LEN + (start - byteSkip)
    const fileReadStart = HEADER_LEN + start - byteSkip;
    // We need to read enough cipher bytes to produce chunkSize plaintext bytes
    // after skipping byteSkip bytes.
    const fileReadLength = byteSkip + chunkSize;

    const fileStream = fs.createReadStream(encPath, {
      start: fileReadStart,
      end: fileReadStart + fileReadLength - 1
    });

    let skipped = 0;
    let sent = 0;

    fileStream.on('error', (err) => {
      console.error('[media] File read error:', err.message);
      if (!res.headersSent) res.status(500).send('Read error');
    });

    cipher.on('error', (err) => {
      console.error('[media] Cipher error:', err.message);
    });

    fileStream.pipe(cipher);

    cipher.on('data', (chunk) => {
      if (skipped < byteSkip) {
        const need = byteSkip - skipped;
        if (chunk.length <= need) {
          skipped += chunk.length;
          return; // skip entire chunk
        }
        // partial skip
        const remainder = chunk.slice(need);
        skipped = byteSkip;
        chunk = remainder;
      }
      if (sent >= chunkSize) return;
      const remaining = chunkSize - sent;
      if (chunk.length > remaining) chunk = chunk.slice(0, remaining);
      sent += chunk.length;
      res.write(chunk);
    });

    cipher.on('end', () => {
      res.end();
    });
  }

  // ── Routes ─────────────────────────────────────────────────────────────────

  /** Validate that a route name contains only safe characters (no path traversal). */
  function isSafeName(name) {
    return /^[\w\-.]+$/.test(name);
  }

  expressApp.get('/video/:name', (req, res) => {
    if (!isSafeName(req.params.name)) { res.status(400).send('Bad name'); return; }
    const encPath = path.join(CONTENT_DIR, req.params.name + '.enc');
    serveDecrypted(encPath, 'video/mp4', req, res);
  });

  expressApp.get('/pdf/:name', (req, res) => {
    if (!isSafeName(req.params.name)) { res.status(400).send('Bad name'); return; }
    const encPath = path.join(CONTENT_DIR, req.params.name + '.enc');
    serveDecrypted(encPath, 'application/pdf', req, res);
  });

  // Simple health check
  expressApp.get('/ping', (_req, res) => res.send('ok'));

  const server = http.createServer(expressApp);
  server.listen(MEDIA_SERVER_PORT, '127.0.0.1', () => {
    console.log(`[DRBplyr] Media server listening on http://127.0.0.1:${MEDIA_SERVER_PORT}`);
  });

  return server;
}

// ─── Electron window ─────────────────────────────────────────────────────────
let mainWindow = null;
let mediaServer = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#0a0a0a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    },
    title: 'DRBplyr – Driver Route Briefing Player',
    icon: path.join(__dirname, 'renderer', 'icon.png')
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  const password = loadPassword();
  if (!password) return;

  mediaServer = createMediaServer(password);

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (mediaServer) mediaServer.close();
  if (process.platform !== 'darwin') app.quit();
});

// IPC: renderer can ask for the media server base URL
ipcMain.handle('get-media-url', () => {
  return `http://127.0.0.1:${MEDIA_SERVER_PORT}`;
});
