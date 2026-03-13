'use strict';

// ── Routes catalogue ──────────────────────────────────────────────────────────
// Add entries here to show more routes in the menu.
const ROUTES = [
  {
    id: 'intro',
    title: 'Introduction',
    desc: 'Operator welcome & safety overview',
    badge: 'INTRO',
    icon: '🚂'
  },
  {
    id: 'run01',
    title: 'Run 01 – Main Line',
    desc: 'Full route from depot to terminus',
    badge: 'ROUTE',
    icon: '🛤️'
  }
];

// ── DOM refs ──────────────────────────────────────────────────────────────────
const introScreen  = document.getElementById('intro-screen');
const menuScreen   = document.getElementById('menu-screen');
const playerScreen = document.getElementById('player-screen');
const pdfScreen    = document.getElementById('pdf-screen');
const loading      = document.getElementById('loading-overlay');

const introVideo = document.getElementById('intro-video');
const mainVideo  = document.getElementById('main-video');
const pdfFrame   = document.getElementById('pdf-frame');

const runGrid      = document.getElementById('run-grid');
const playerTitle  = document.getElementById('player-title');
const modeBadge    = document.getElementById('mode-badge');
const timeDisplay  = document.getElementById('time-display');
const seekFill     = document.getElementById('seek-fill');
const seekThumb    = document.getElementById('seek-thumb');
const seekBar      = document.getElementById('seek-bar');
const btnPlay      = document.getElementById('btn-play');
const btnReverse   = document.getElementById('btn-reverse');
const btnJumpFwd   = document.getElementById('btn-jump-fwd');
const btnJumpBack  = document.getElementById('btn-jump-back');
const btnFrameFwd  = document.getElementById('btn-frame-fwd');
const btnFrameBack = document.getElementById('btn-frame-back');

// Icon spans inside control buttons (preserves .btn-label child)
const playIcon = btnPlay.querySelector('.btn-icon');

// ── State ─────────────────────────────────────────────────────────────────────
let mediaURL = '';
let reverseInterval = null;
let isSeeking = false;
// Frame rate assumed for frame-step. Adjust to match your source footage (24, 25, 30, 60 fps).
const FPS = 25;

// ── Screen helpers ────────────────────────────────────────────────────────────
function showScreen(screen) {
  [introScreen, menuScreen, playerScreen, pdfScreen].forEach(s => {
    s.classList.remove('active');
    s.style.display = 'none';
  });
  screen.style.display = 'flex';
  screen.classList.add('active');
}

function showLoading(visible) {
  loading.classList.toggle('visible', visible);
}

// ── Intro ─────────────────────────────────────────────────────────────────────
async function startIntro() {
  showLoading(true);
  mediaURL = await window.drbAPI.getMediaURL();
  showLoading(false);

  showScreen(introScreen);
  introVideo.src = `${mediaURL}/video/intro`;
  introVideo.play().catch(() => { /* autoplay may be blocked – skip to menu */ });

  // Transition to menu when intro ends (or on error)
  const goMenu = () => {
    introVideo.src = '';
    showMenu();
  };
  introVideo.addEventListener('ended',  goMenu, { once: true });
  introVideo.addEventListener('error',  goMenu, { once: true });

  // Safety timeout: if intro hasn't finished after 60s, go to menu anyway
  setTimeout(goMenu, 60_000);
}

// ── Menu ──────────────────────────────────────────────────────────────────────
function showMenu() {
  showScreen(menuScreen);
  stopReverse();
  mainVideo.pause();
  mainVideo.src = '';
}

function buildMenu() {
  runGrid.innerHTML = '';
  ROUTES.forEach(route => {
    const card = document.createElement('div');
    card.className = 'run-card';
    card.innerHTML = `
      <div class="card-icon">${route.icon}</div>
      <div class="card-title">${route.title}</div>
      <div class="card-desc">${route.desc}</div>
      <div class="card-badge">${route.badge}</div>
    `;
    card.addEventListener('click', () => openPlayer(route));
    runGrid.appendChild(card);
  });
}

// ── Video player ──────────────────────────────────────────────────────────────
function openPlayer(route) {
  stopReverse();
  playerTitle.textContent = route.title;
  modeBadge.textContent = '▶ FORWARD';
  modeBadge.classList.remove('rev');
  playIcon.textContent = '⏸';
  btnReverse.classList.remove('active');
  showScreen(playerScreen);

  const src = `${mediaURL}/video/${route.id}`;
  mainVideo.src = src;
  mainVideo.load();
  mainVideo.play().catch(err => console.warn('[player] play error:', err));
}

// ── Reverse play (simulated) ──────────────────────────────────────────────────
// Chromium cannot play video in reverse; we simulate by decrementing currentTime
// at a steady interval.  We pause the native player and step manually.
const REVERSE_INTERVAL_MS = 40; // ~25fps

function startReverse() {
  mainVideo.pause();
  stopReverse(); // clear any existing interval
  reverseInterval = setInterval(() => {
    if (mainVideo.currentTime <= 0) {
      mainVideo.currentTime = 0;
      stopReverse();
      return;
    }
    mainVideo.currentTime = Math.max(0, mainVideo.currentTime - (REVERSE_INTERVAL_MS / 1000));
  }, REVERSE_INTERVAL_MS);
  modeBadge.textContent = '◀ REVERSE';
  modeBadge.classList.add('rev');
  btnReverse.classList.add('active');
  playIcon.textContent = '▶';
}

function stopReverse() {
  if (reverseInterval) {
    clearInterval(reverseInterval);
    reverseInterval = null;
  }
}

function isReversing() {
  return reverseInterval !== null;
}

// ── Playback controls ─────────────────────────────────────────────────────────
btnPlay.addEventListener('click', () => {
  if (isReversing()) {
    stopReverse();
    modeBadge.textContent = '▶ FORWARD';
    modeBadge.classList.remove('rev');
    btnReverse.classList.remove('active');
    mainVideo.play();
    playIcon.textContent = '⏸';
    return;
  }
  if (mainVideo.paused) {
    mainVideo.play();
    playIcon.textContent = '⏸';
    modeBadge.textContent = '▶ FORWARD';
    modeBadge.classList.remove('rev');
  } else {
    mainVideo.pause();
    playIcon.textContent = '▶';
  }
});

btnReverse.addEventListener('click', () => {
  if (isReversing()) {
    stopReverse();
    modeBadge.textContent = '⏸ PAUSED';
    modeBadge.classList.remove('rev');
    btnReverse.classList.remove('active');
    playIcon.textContent = '▶';
  } else {
    startReverse();
  }
});

btnJumpFwd.addEventListener('click', (e) => {
  stopReverse();
  const secs = e.shiftKey ? 25 : 5;
  mainVideo.currentTime = Math.min(mainVideo.duration || 0, mainVideo.currentTime + secs);
  btnJumpFwd.querySelector('.btn-label').textContent = e.shiftKey ? '+25s' : '+5s';
});

btnJumpBack.addEventListener('click', (e) => {
  const secs = e.shiftKey ? 25 : 5;
  mainVideo.currentTime = Math.max(0, mainVideo.currentTime - secs);
  btnJumpBack.querySelector('.btn-label').textContent = e.shiftKey ? '−25s' : '−5s';
});

btnFrameFwd.addEventListener('click', () => {
  stopReverse();
  mainVideo.pause();
  mainVideo.currentTime = Math.min(mainVideo.duration || 0, mainVideo.currentTime + 1 / FPS);
  playIcon.textContent = '▶';
});

btnFrameBack.addEventListener('click', () => {
  stopReverse();
  mainVideo.pause();
  mainVideo.currentTime = Math.max(0, mainVideo.currentTime - 1 / FPS);
  playIcon.textContent = '▶';
});

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (playerScreen.classList.contains('active')) {
    switch (e.key) {
      case ' ':
        e.preventDefault();
        btnPlay.click();
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (e.shiftKey) {
          mainVideo.currentTime = Math.min(mainVideo.duration || 0, mainVideo.currentTime + 25);
        } else {
          mainVideo.currentTime = Math.min(mainVideo.duration || 0, mainVideo.currentTime + 5);
        }
        stopReverse();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        mainVideo.currentTime = Math.max(0, mainVideo.currentTime - (e.shiftKey ? 25 : 5));
        break;
      case 'r':
      case 'R':
        btnReverse.click();
        break;
      case 'Escape':
        document.getElementById('player-back').click();
        break;
    }
  }
});

// ── Seek bar ──────────────────────────────────────────────────────────────────
function updateSeekBar() {
  const pct = mainVideo.duration
    ? (mainVideo.currentTime / mainVideo.duration) * 100
    : 0;
  seekFill.style.width = pct + '%';
  seekThumb.style.left  = pct + '%';
  timeDisplay.textContent = `${formatTime(mainVideo.currentTime)} / ${formatTime(mainVideo.duration || 0)}`;
}

function formatTime(secs) {
  if (!isFinite(secs)) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

mainVideo.addEventListener('timeupdate', updateSeekBar);
mainVideo.addEventListener('durationchange', updateSeekBar);

mainVideo.addEventListener('ended', () => {
  stopReverse();
  playIcon.textContent = '▶';
  modeBadge.textContent = '⏹ ENDED';
  modeBadge.classList.remove('rev');
  btnReverse.classList.remove('active');
});

mainVideo.addEventListener('pause', () => {
  if (!isReversing()) playIcon.textContent = '▶';
});

mainVideo.addEventListener('play', () => {
  if (!isReversing()) playIcon.textContent = '⏸';
});

// Draggable seek bar
function seekToPosition(e) {
  const rect = seekBar.getBoundingClientRect();
  const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  if (mainVideo.duration && isFinite(mainVideo.duration)) {
    mainVideo.currentTime = pct * mainVideo.duration;
  }
}

seekBar.addEventListener('mousedown', (e) => {
  stopReverse();
  isSeeking = true;
  seekToPosition(e);
  mainVideo.pause();
  playIcon.textContent = '▶';
});

document.addEventListener('mousemove', (e) => {
  if (isSeeking) seekToPosition(e);
});

document.addEventListener('mouseup', (e) => {
  if (isSeeking) {
    isSeeking = false;
    seekToPosition(e);
    mainVideo.play().catch(() => {});
    playIcon.textContent = '⏸';
  }
});

// ── Back buttons ──────────────────────────────────────────────────────────────
document.getElementById('player-back').addEventListener('click', showMenu);
document.getElementById('pdf-back').addEventListener('click', showMenu);

// ── Mapbook (PDF viewer) ──────────────────────────────────────────────────────
function openMapbook() {
  showScreen(pdfScreen);
  // Serve the decrypted PDF from the local media server.
  // Chromium's built-in PDF viewer handles application/pdf served via iframe.
  pdfFrame.src = `${mediaURL}/pdf/mapbook`;
}

document.getElementById('btn-mapbook').addEventListener('click', openMapbook);
document.getElementById('btn-mapbook-sidebar').addEventListener('click', openMapbook);
document.getElementById('btn-routes').addEventListener('click', () => {
  document.querySelector('.menu-main').scrollTo({ top: 0, behavior: 'smooth' });
});

// ── Init ──────────────────────────────────────────────────────────────────────
buildMenu();
startIntro();
