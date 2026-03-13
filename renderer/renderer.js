/**
 * renderer.js – DRBplyr renderer logic
 *
 * Handles: intro video → main menu → video player (with seek / jump / frame
 * step / simulated reverse) and PDF viewer (using PDF.js).
 *
 * The media server at http://127.0.0.1:13765 decrypts .enc files on the fly.
 */
'use strict';

// ─── Constants ────────────────────────────────────────────────────────────
const SERVER = window.drbAPI.serverBase();
const FPS = 25;           // assumed frame rate for frame-step
const FRAME = 1 / FPS;
const JUMP_SHORT = 5;     // seconds
const JUMP_LONG = 25;     // seconds
const REV_INTERVAL = 50;  // ms between reverse-sim ticks

// ─── DOM helpers ─────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(id).classList.add('active');
}

let toastTimer = null;
function showToast(msg, ms = 1800) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function fmtTime(sec) {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

// ─── Screen refs ─────────────────────────────────────────────────────────
const introVideo  = $('intro-video');
const playerVideo = $('player-video');
const seekBar     = $('seek-bar');
const timeCurrent = $('time-current');
const timeTotal   = $('time-total');
const playbackInfo = $('playback-info');
const btnPlay     = $('btn-play');
const btnReverse  = $('btn-reverse');

// ─────────────────────────────────────────────────────────────────────────
// INTRO SCREEN
// ─────────────────────────────────────────────────────────────────────────
function initIntro() {
  const src = `${SERVER}/video/intro`;
  introVideo.src = src;
  introVideo.load();
  introVideo.play().catch(() => {
    // Autoplay blocked – proceed to menu automatically
    goToMenu();
  });

  introVideo.addEventListener('ended', goToMenu, { once: true });
  $('intro-skip').addEventListener('click', goToMenu);
}

function goToMenu() {
  introVideo.pause();
  showScreen('screen-menu');
  buildMenu();
}

// ─────────────────────────────────────────────────────────────────────────
// MAIN MENU
// ─────────────────────────────────────────────────────────────────────────
const ROUTES = [
  { name: 'run01', label: 'Section 01 – Northern Loop',   detail: 'Route video · run01' },
  { name: 'run02', label: 'Section 02 – Eastern Branch',  detail: 'Route video · run02' },
];

function buildMenu() {
  const grid = $('route-grid');
  grid.innerHTML = '';

  ROUTES.forEach(r => {
    const card = document.createElement('div');
    card.className = 'route-card';
    card.innerHTML = `
      <span class="rc-icon">🎬</span>
      <span class="rc-title">${r.label}</span>
      <span class="rc-detail">${r.detail}</span>`;
    card.addEventListener('click', () => openVideo(r.name, r.label));
    grid.appendChild(card);
  });

  $('btn-mapbook').addEventListener('click', openMapbook);
}

// ─────────────────────────────────────────────────────────────────────────
// VIDEO PLAYER
// ─────────────────────────────────────────────────────────────────────────
let reverseMode = false;
let reverseTimer = null;

function clearReverseTimer() {
  if (reverseTimer) { clearInterval(reverseTimer); reverseTimer = null; }
}

function openVideo(name, label) {
  $('player-title').textContent = label;
  playerVideo.src = `${SERVER}/video/${name}`;
  playerVideo.load();
  reverseMode = false;
  playbackInfo.classList.remove('visible');
  btnReverse.classList.remove('active');
  showScreen('screen-video');
  playerVideo.play().then(() => {
    btnPlay.textContent = '⏸ Pause';
  }).catch(() => {});
}

function formatAndUpdateTime() {
  timeCurrent.textContent = fmtTime(playerVideo.currentTime);
  if (playerVideo.duration && !isNaN(playerVideo.duration)) {
    timeTotal.textContent = fmtTime(playerVideo.duration);
    seekBar.value = (playerVideo.currentTime / playerVideo.duration) * 1000;
  }
}

playerVideo.addEventListener('timeupdate', formatAndUpdateTime);
playerVideo.addEventListener('loadedmetadata', formatAndUpdateTime);

playerVideo.addEventListener('ended', () => {
  btnPlay.textContent = '▶ Play';
  clearReverseTimer();
});

playerVideo.addEventListener('play',  () => { btnPlay.textContent = '⏸ Pause'; });
playerVideo.addEventListener('pause', () => { btnPlay.textContent = '▶ Play'; });

// Seek bar drag
seekBar.addEventListener('input', () => {
  if (playerVideo.duration) {
    playerVideo.currentTime = (seekBar.value / 1000) * playerVideo.duration;
  }
});

// Jump buttons
function jump(delta) {
  clearReverseTimer();
  reverseMode = false;
  playbackInfo.classList.remove('visible');
  btnReverse.classList.remove('active');
  playerVideo.currentTime = Math.max(0, Math.min(playerVideo.duration || 0, playerVideo.currentTime + delta));
  showToast(delta > 0 ? `+${Math.abs(delta)}s` : `−${Math.abs(delta)}s`);
}

$('btn-back25').addEventListener('click', () => jump(-JUMP_LONG));
$('btn-back5').addEventListener('click',  () => jump(-JUMP_SHORT));
$('btn-fwd5').addEventListener('click',   () => jump(JUMP_SHORT));
$('btn-fwd25').addEventListener('click',  () => jump(JUMP_LONG));

// Keyboard shortcuts: Shift + arrow for 25s, plain arrow for 5s
document.addEventListener('keydown', e => {
  if ($('screen-video').classList.contains('active')) {
    if (e.key === 'ArrowLeft')  { jump(e.shiftKey ? -JUMP_LONG : -JUMP_SHORT); e.preventDefault(); }
    if (e.key === 'ArrowRight') { jump(e.shiftKey ?  JUMP_LONG :  JUMP_SHORT); e.preventDefault(); }
    if (e.key === ' ')          { togglePlay(); e.preventDefault(); }
  }
});

// Frame step
$('btn-frame-back').addEventListener('click', () => {
  clearReverseTimer();
  reverseMode = false;
  playbackInfo.classList.remove('visible');
  btnReverse.classList.remove('active');
  playerVideo.pause();
  playerVideo.currentTime = Math.max(0, playerVideo.currentTime - FRAME);
  showToast('◀| frame');
});
$('btn-frame-fwd').addEventListener('click', () => {
  clearReverseTimer();
  reverseMode = false;
  playbackInfo.classList.remove('visible');
  btnReverse.classList.remove('active');
  playerVideo.pause();
  playerVideo.currentTime = Math.min(playerVideo.duration || 0, playerVideo.currentTime + FRAME);
  showToast('|▶ frame');
});

// Play / Pause
function togglePlay() {
  if (reverseMode) {
    stopReverse();
    return;
  }
  if (playerVideo.paused) {
    playerVideo.play().catch(() => {});
  } else {
    playerVideo.pause();
  }
}
btnPlay.addEventListener('click', togglePlay);

// Simulated reverse playback
function startReverse() {
  playerVideo.pause();
  reverseMode = true;
  playbackInfo.textContent = '⏪ REV';
  playbackInfo.classList.add('visible');
  btnReverse.classList.add('active');
  btnPlay.textContent = '⏸ Pause';

  reverseTimer = setInterval(() => {
    const step = (REV_INTERVAL / 1000); // advance 1× real-time in reverse
    playerVideo.currentTime = Math.max(0, playerVideo.currentTime - step);
    if (playerVideo.currentTime <= 0) stopReverse();
  }, REV_INTERVAL);
}

function stopReverse() {
  clearReverseTimer();
  reverseMode = false;
  playbackInfo.classList.remove('visible');
  btnReverse.classList.remove('active');
  btnPlay.textContent = '▶ Play';
}

btnReverse.addEventListener('click', () => {
  if (reverseMode) { stopReverse(); } else { startReverse(); }
});

// Back to menu
$('video-back-btn').addEventListener('click', () => {
  clearReverseTimer();
  playerVideo.pause();
  playerVideo.src = '';
  showScreen('screen-menu');
});

// ─────────────────────────────────────────────────────────────────────────
// PDF VIEWER (PDF.js via CDN or cached module)
// ─────────────────────────────────────────────────────────────────────────
let pdfDoc = null;
let pdfCurrentPage = 1;

async function openMapbook() {
  showScreen('screen-pdf');
  $('pdf-canvas-container').innerHTML = '';
  $('pdf-loading').style.display = 'block';
  $('pdf-loading').textContent = 'Loading mapbook…';

  const url = `${SERVER}/pdf/mapbook`;

  try {
    // Wait for pdfjsLib to be available (loaded via <script> tag)
    const pdfjsLib = await getPdfjsLib();
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.9.124/pdf.worker.min.mjs';

    pdfDoc = await pdfjsLib.getDocument(url).promise;
    pdfCurrentPage = 1;
    $('pdf-loading').style.display = 'none';
    await renderPdfPage(pdfCurrentPage);
    updatePdfNav();
  } catch (err) {
    $('pdf-loading').textContent = `Error loading PDF: ${err.message}`;
  }
}

async function getPdfjsLib() {
  // pdfjsLib is exposed globally by the CDN script
  if (typeof window.pdfjsLib !== 'undefined') return window.pdfjsLib;
  // Give the CDN script a moment to evaluate
  await new Promise(r => setTimeout(r, 500));
  if (typeof window.pdfjsLib !== 'undefined') return window.pdfjsLib;
  // Try dynamic import as fallback
  const mod = await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.9.124/pdf.min.mjs');
  return mod;
}

async function renderPdfPage(pageNum) {
  const container = $('pdf-canvas-container');
  container.innerHTML = '';
  const page = await pdfDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale: 1.4 });

  const canvas = document.createElement('canvas');
  canvas.width  = viewport.width;
  canvas.height = viewport.height;
  container.appendChild(canvas);

  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  updatePdfNav();
}

function updatePdfNav() {
  if (!pdfDoc) return;
  $('pdf-page-info').textContent = `Page ${pdfCurrentPage} / ${pdfDoc.numPages}`;
}

$('pdf-prev').addEventListener('click', async () => {
  if (!pdfDoc || pdfCurrentPage <= 1) return;
  pdfCurrentPage--;
  await renderPdfPage(pdfCurrentPage);
});

$('pdf-next').addEventListener('click', async () => {
  if (!pdfDoc || pdfCurrentPage >= pdfDoc.numPages) return;
  pdfCurrentPage++;
  await renderPdfPage(pdfCurrentPage);
});

$('pdf-back-btn').addEventListener('click', () => {
  pdfDoc = null;
  showScreen('screen-menu');
});

// ─────────────────────────────────────────────────────────────────────────
// BOOT
// ─────────────────────────────────────────────────────────────────────────
initIntro();
