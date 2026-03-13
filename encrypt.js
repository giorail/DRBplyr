#!/usr/bin/env node
'use strict';

/**
 * encrypt.js – DRBplyr asset encryptor
 *
 * Usage:
 *   node encrypt.js <input-file> <output-file> <password>
 *
 * Encryption scheme (prototype – NOT production DRM):
 *   File layout: MAGIC(8) | SALT(16) | IV(16) | HMAC(32) | CIPHERTEXT
 *
 *   - MAGIC     : 'DRBenc1\0'
 *   - SALT      : 16 random bytes for PBKDF2 key derivation
 *   - IV        : 16 random bytes (high 8 = nonce, low 8 = counter, starts at 0)
 *   - HMAC      : HMAC-SHA256(key, SALT || IV || CIPHERTEXT) – integrity check
 *   - CIPHERTEXT: AES-256-CTR encrypted plaintext (same length as input)
 *
 *   Key derivation: PBKDF2-SHA256(password, SALT, 100000 iterations, 32 bytes)
 *
 * AES-256-CTR is used because the counter mode is seekable: to decrypt bytes
 * starting at offset n, advance the counter by floor(n/16) blocks.
 *
 * ⚠  SECURITY NOTICE: This is a prototype scheme only. The password in
 *    license.json is stored in plaintext and should be replaced with a
 *    proper signed per-USB key in production. See README for details.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAGIC = Buffer.from('DRBenc1\0');

const [, , inputFile, outputFile, password] = process.argv;

if (!inputFile || !outputFile || !password) {
  console.error('Usage: node encrypt.js <input-file> <output-file> <password>');
  console.error('Example: node encrypt.js intro.mp4 content/intro.enc "MySecret"');
  process.exit(1);
}

if (!fs.existsSync(inputFile)) {
  console.error(`Error: input file not found: ${inputFile}`);
  process.exit(1);
}

const plaintext = fs.readFileSync(inputFile);
const salt = crypto.randomBytes(16);
const iv = crypto.randomBytes(16);
// Zero the lower 8 bytes so the counter starts at 0 (nonce in high 8 bytes)
iv.fill(0, 8, 16);

const key = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');

const cipher = crypto.createCipheriv('aes-256-ctr', key, iv);
const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);

// HMAC over salt + iv + ciphertext to allow integrity verification
const hmac = crypto.createHmac('sha256', key);
hmac.update(salt);
hmac.update(iv);
hmac.update(ciphertext);
const mac = hmac.digest();

const outDir = path.dirname(outputFile);
if (outDir && outDir !== '.' && !fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

fs.writeFileSync(outputFile, Buffer.concat([MAGIC, salt, iv, mac, ciphertext]));

console.log(`Encrypted: ${inputFile} → ${outputFile}`);
console.log(`  Input size : ${plaintext.length} bytes`);
console.log(`  Output size: ${MAGIC.length + 16 + 16 + 32 + ciphertext.length} bytes (header + ciphertext)`);
