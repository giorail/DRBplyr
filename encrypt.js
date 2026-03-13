#!/usr/bin/env node
/**
 * encrypt.js – DRBplyr file encryptor
 *
 * Usage:
 *   node encrypt.js <input-file> [output-file]
 *
 * Reads the password from license.json in the same directory.
 * If output-file is omitted it writes <input-file>.enc
 *
 * File format (binary):
 *   [4 bytes]  magic "DRB1"
 *   [32 bytes] random salt  (for PBKDF2)
 *   [16 bytes] random IV    (for AES-256-CTR)
 *   [32 bytes] HMAC-SHA256 of ciphertext (using derived hmacKey)
 *   [N bytes]  ciphertext   (AES-256-CTR)
 *
 * Key derivation:
 *   material = PBKDF2(password, salt, 100 000 iters, 64 bytes, SHA-256)
 *   aesKey  = material[0..31]
 *   hmacKey = material[32..63]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAGIC = Buffer.from('DRB1');

function deriveKeys(password, salt) {
  const material = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha256');
  return { aesKey: material.slice(0, 32), hmacKey: material.slice(32) };
}

function loadPassword(licPath) {
  const lic = JSON.parse(fs.readFileSync(licPath, 'utf8'));
  if (!lic.password) throw new Error('license.json missing "password" field');
  return lic.password;
}

function encryptFile(inputPath, outputPath) {
  const licPath = path.join(__dirname, 'license.json');
  const password = loadPassword(licPath);

  const plaintext = fs.readFileSync(inputPath);
  const salt = crypto.randomBytes(32);
  const iv = crypto.randomBytes(16);

  const { aesKey, hmacKey } = deriveKeys(password, salt);

  const cipher = crypto.createCipheriv('aes-256-ctr', aesKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);

  const hmac = crypto.createHmac('sha256', hmacKey).update(ciphertext).digest();

  const out = Buffer.concat([MAGIC, salt, iv, hmac, ciphertext]);
  fs.writeFileSync(outputPath, out);

  console.log(`Encrypted: ${inputPath} → ${outputPath} (${out.length} bytes)`);
}

// ─── CLI ──────────────────────────────────────────────────────────────────
const [, , inputArg, outputArg] = process.argv;
if (!inputArg) {
  console.error('Usage: node encrypt.js <input-file> [output-file]');
  process.exit(1);
}

const inputPath = path.resolve(inputArg);
const outputPath = outputArg ? path.resolve(outputArg) : `${inputPath}.enc`;

encryptFile(inputPath, outputPath);
