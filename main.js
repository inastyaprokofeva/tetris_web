// === CANVAS & UI ===
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const nextCanvas = document.getElementById("next");
const nextCtx = nextCanvas.getContext("2d");

const holdCanvas = document.getElementById("hold");
const holdCtx = holdCanvas.getContext("2d");

const scoreEl = document.getElementById("score");
const bestEl  = document.getElementById("best");
const levelEl = document.getElementById("level");
const linesEl = document.getElementById("lines");
const pauseBtn = document.getElementById("pauseBtn");

// === FIELD CONSTS ===
const COLS = 10;
const ROWS = 20;
const BLOCK_SIZE = 30;
canvas.width = COLS * BLOCK_SIZE;
canvas.height = ROWS * BLOCK_SIZE;

// === GAME STATE ===
const grid = createMatrix(COLS, ROWS);
let score = 0;
let bestScore = Number(localStorage.getItem("tetris_best") || 0);
let level = 1;
let clearedLinesTotal = 0;

const SPEED_BY_LEVEL = [NaN, 800, 700, 600, 500, 420, 360, 300, 260, 220, 180, 160, 140, 120, 100, 90, 80];
let dropInterval = SPEED_BY_LEVEL[level] || 800;

// Soft lock delay
const LOCK_DELAY_MS = 450;
let lockElapsed = 0;
let softDrop = false;

// === TETROMINOES ===
const TETROMINOES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // 1: I
  [[1,0,0],[1,1,1],[0,0,0]],                 // 2: J
  [[0,0,1],[1,1,1],[0,0,0]],                 // 3: L
  [[1,1],[1,1]],                             // 4: O
  [[0,1,1],[1,1,0],[0,0,0]],                 // 5: S
  [[0,1,0],[1,1,1],[0,0,0]],                 // 6: T
  [[1,1,0],[0,1,1],[0,0,0]],                 // 7: Z
];

// === PASTEL COLORS ===
const COLORS = {
  1: "#A7E3FF", // I — нежно-голубой
  2: "#AEB8FE", // J — лавандово-синий
  3: "#FFD6A5", // L — персиковый
  4: "#FFF1A8", // O — пастельно-жёлтый
  5: "#BEE8C6", // S — мятный
  6: "#D7B9FF", // T — сиреневый
  7: "#FFB3C1", // Z — розовый
};

// === AUDIO (WebAudio beeps) ===
let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch {}
  }
}
function beep(freq = 600, dur = 0.06, type = "sine", gain = 0.02) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + dur);
}
const SFX = {
  move:  () => beep(280, 0.04, "square",   0.01),
  rotate:() => beep(420, 0.06, "triangle", 0.015),
  lock:  () => beep(180, 0.08, "sawtooth", 0.02),
  drop:  () => beep(520, 0.04, "square",   0.015),
  line:  () => { beep(700,0.06,"sine",0.03); setTimeout(()=>beep(900,0.05,"sine",0.025),50); },
  level: () => { beep(500,0.06,"triangle",0.03); setTimeout(()=>beep(650,0.05,"triangle",0.025),60); },
  pause: () => beep(240, 0.07, "sine",     0.02),
  resume:() => beep(520, 0.07, "sine",     0.02),
};

// === RUNTIME STATE ===
let bag = [];
let piece = null;
let nextQueue = [];
let holdPieceId = null;
let holdUsedThisTurn = false;

// === HELPERS ===
function createMatrix(w, h) {
  return Array.from({ length: h }, () => new Array(w).fill(0));
}
function refillBag() {
  bag = [1,2,3,4,5,6,7];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
}
function popFromBag() { if (bag.length === 0) refillBag(); return bag.pop(); }
function matrixClone(m) { return m.map(r => r.slice()); }
function nextPieceFromId(id) {
  const shape = matrixClone(TETROMINOES[id]);
  return { id, matrix: shape, x: ((COLS/2)|0) - ((shape[0].length/2)|0), y: 0 };
}
function ensureNextQueue(n = 5) { while (nextQueue.length < n) nextQueue.push(popFromBag()); }

// === GAMEPLAY ===
function spawn() {
  ensureNextQueue(5);
  const id = nextQueue.shift();
  piece = nextPieceFromId(id);
  holdUsedThisTurn = false;
  lockElapsed = 0;

  if (collide(grid, piece)) { resetGame(); return; }
  updateUI();
}

function resetGame() {
  for (let y = 0; y < ROWS; y++) grid[y].fill(0);
  score = 0;
  level = 1;
  clearedLinesTotal = 0;
  dropInterval = SPEED_BY_LEVEL[level] || 800;
  bag.length = 0; nextQueue.length = 0;
  holdPieceId = null;
  lockElapsed = 0;
  spawn();
  updateUI();
}

function merge(grid, p) {
  const {matrix, x, y, id} = p;
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      if (matrix[r][c]) grid[y + r][x + c] = id;
    }
  }
}

function collide(grid, p) {
  const {matrix, x, y} = p;
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      if (!matrix[r][c]) continue;
      const yy = y + r, xx = x + c;
      if (yy < 0 || yy >= ROWS || xx < 0 || xx >= COLS) return true;
      if (grid[yy][xx]) return true;
    }
  }
  return false;
}

function rotate(mat, dir) {
  for (let y = 0; y < mat.length; y++) {
    for (let x = 0; x < y; x++) [mat[x][y], mat[y][x]] = [mat[y][x], mat[x][y]];
  }
  if (dir > 0) mat.forEach(row => row.reverse()); else mat.reverse();
}

function rotatePiece(dir) {
  if (!piece) return;
  const prev = matrixClone(piece.matrix);
  const posX = piece.x;
  rotate(piece.matrix, dir);

  let offset = 0;
  while (collide(grid, piece)) {
    offset = offset === 0 ? 1 : -(offset + (offset > 0 ? 1 : -1));
    piece.x = posX + offset;
    if (Math.abs(offset) > 2) {
      piece.matrix = prev; piece.x = posX;
      return;
    }
  }
  lockElapsed = 0;
  ensureAudio(); SFX.rotate();
}

function tryMove(dx, dy) {
  if (!piece) return false;
  piece.x += dx; piece.y += dy;
  if (collide(grid, piece)) { piece.x -= dx; piece.y -= dy; return false; }
  return true;
}

function move(dx, dy) {
  const moved = tryMove(dx, dy);
  if (moved && (dx !== 0 || dy !== 0)) {
    if (dx !== 0) { ensureAudio(); SFX.move(); }
    lockElapsed = 0;
  }
  return moved;
}

function hardDrop() {
  if (!piece) return;
  ensureAudio(); SFX.drop();
  while (tryMove(0, 1)) {}
  lockPiece();
}

function lockPiece() {
  if (!piece) return;
  if (collide(grid, piece)) piece.y--;
  merge(grid, piece);
  ensureAudio(); SFX.lock();

  const lines = sweep();
  if (lines > 0) {
    ensureAudio(); SFX.line();
    const points = [0, 100, 300, 500, 800][lines] ?? (lines * 200);
    score += points;
    clearedLinesTotal += lines;

    const newLevel = 1 + Math.floor(clearedLinesTotal / 10);
    if (newLevel !== level) {
      level = Math.min(newLevel, 16);
      dropInterval = SPEED_BY_LEVEL[level] || Math.max(60, 800 - level * 40);
      ensureAudio(); SFX.level();
    }
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem("tetris_best", String(bestScore));
    }
    updateUI();
  }
  spawn();
}

function sweep() {
  let lines = 0;
  outer: for (let y = ROWS - 1; y >= 0; y--) {
    for (let x = 0; x < COLS; x++) if (grid[y][x] === 0) continue outer;
    grid.splice(y, 1);
    grid.unshift(new Array(COLS).fill(0));
    y++;
    lines++;
  }
  return lines;
}

function getGhostY(p) {
  const g = { id: p.id, matrix: p.matrix, x: p.x, y: p.y };
  while (!collide(grid, g)) g.y++;
  return g.y - 1;
}

function holdSwap() {
  if (!piece || holdUsedThisTurn) return;
  ensureAudio();

  const currentId = piece.id;
  if (holdPieceId == null) {
    holdPieceId = currentId;
    holdUsedThisTurn = true;
    spawn();
  } else {
    const swapId = holdPieceId;
    holdPieceId = currentId;
    piece = nextPieceFromId(swapId);
    piece.y = 0;
    holdUsedThisTurn = true;
    if (collide(grid, piece)) { resetGame(); return; }
  }
  lockElapsed = 0;
  drawHold();
  updateUI();
}

// === DRAWING ===
function drawCell(ctx2d, x, y, size, color) {
  ctx2d.fillStyle = color;
  ctx2d.fillRect(x * size, y * size, size, size);
  ctx2d.strokeStyle = "rgba(59,47,47,0.15)"; // тёплая тонкая рамка
  ctx2d.strokeRect(x * size, y * size, size, size);
}

function drawGridLines() {
  ctx.strokeStyle = "#E8DECF"; // мягкая бежево-серая сетка
  for (let x = 0; x <= COLS; x++) {
    ctx.beginPath(); ctx.moveTo(x * BLOCK_SIZE, 0);
    ctx.lineTo(x * BLOCK_SIZE, ROWS * BLOCK_SIZE); ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.beginPath(); ctx.moveTo(0, y * BLOCK_SIZE);
    ctx.lineTo(COLS * BLOCK_SIZE, y * BLOCK_SIZE); ctx.stroke();
  }
}

function drawField() {
  // сливочный фон поля
  ctx.fillStyle = "#FFF8E6";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // приклеенные блоки
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const id = grid[y][x];
      if (id) drawCell(ctx, x, y, BLOCK_SIZE, COLORS[id]);
    }
  }

  // ghost (полупрозрачный)
  if (piece) {
    const gy = getGhostY(piece);
    const { matrix, x, id } = piece;
    ctx.globalAlpha = 0.18;
    for (let r = 0; r < matrix.length; r++)
      for (let c = 0; c < matrix[r].length; c++)
        if (matrix[r][c]) drawCell(ctx, x + c, gy + r, BLOCK_SIZE, COLORS[id]);
    ctx.globalAlpha = 1;

    const { y } = piece;
    for (let r = 0; r < matrix.length; r++)
      for (let c = 0; c < matrix[r].length; c++)
        if (matrix[r][c]) drawCell(ctx, x + c, y + r, BLOCK_SIZE, COLORS[id]);
  }

  drawGridLines();

  // оверлей паузы
  if (paused) {
    ctx.fillStyle = "rgba(255,248,230,0.7)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#3B2F2F"; // тёплый тёмный текст
    ctx.font = "bold 28px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PAUSED", canvas.width/2, canvas.height/2);
  }
}

function drawNext() {
  nextCtx.fillStyle = "#FFF1CC"; // сливочный мини-фон
  nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);

  const CELL = 20, gap = 6;
  let offsetY = 0;
  for (let i = 0; i < Math.min(5, nextQueue.length); i++) {
    const id = nextQueue[i], shape = TETROMINOES[id];
    const w = shape[0].length, h = shape.length;
    const startX = Math.floor((nextCanvas.width / CELL - w) / 2);
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++)
        if (shape[r][c]) drawCell(nextCtx, startX + c, Math.floor(offsetY / CELL) + r, CELL, COLORS[id]);
    offsetY += (h * CELL + gap);
  }
}

function drawHold() {
  holdCtx.fillStyle = "#FFF1CC"; // сливочный мини-фон
  holdCtx.fillRect(0, 0, holdCanvas.width, holdCanvas.height);
  if (holdPieceId == null) return;
  const shape = TETROMINOES[holdPieceId];
  const CELL = 20, w = shape[0].length, h = shape.length;
  const startX = Math.floor((holdCanvas.width / CELL - w) / 2);
  const startY = Math.floor((holdCanvas.height / CELL - h) / 2);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++)
      if (shape[r][c]) drawCell(holdCtx, startX + c, startY + r, CELL, COLORS[holdPieceId]);
}

function updateUI() {
  scoreEl.textContent = `Score: ${score}`;
  bestEl.textContent  = `Best: ${bestScore}`;
  levelEl.textContent = `Level: ${level}`;
  linesEl.textContent = `Lines: ${clearedLinesTotal}`;
  drawNext();
  drawHold();
}

function draw() { drawField(); }

// === INPUT ===
document.addEventListener("keydown", (e) => {
  if (e.key === "p" || e.key === "P") { togglePause(); return; }
  if (paused) return;

  ensureAudio(); // первый юзер-жест для аудио (требуется браузером)

  switch (e.key) {
    case "ArrowLeft":  move(-1, 0); break;
    case "ArrowRight": move(1, 0);  break;
    case "ArrowDown":  softDrop = true; break;
    case "ArrowUp":    rotatePiece(1);  break;
    case " ": e.preventDefault(); hardDrop(); break;
    case "c":
    case "C": holdSwap(); break;
  }
});
document.addEventListener("keyup", (e) => {
  if (e.key === "ArrowDown") softDrop = false;
});
pauseBtn.addEventListener("click", () => togglePause());

// === PAUSE ===
let paused = false;
function togglePause() {
  paused = !paused;
  pauseBtn.textContent = paused ? "▶ Resume" : "⏸ Pause";
  ensureAudio();
  (paused ? SFX.pause : SFX.resume)();
}

// === GAME LOOP ===
let lastTime = 0;
let dropCounter = 0;

function update(time = 0) {
  const delta = time - lastTime;
  lastTime = time;

  if (!paused) {
    const speed = softDrop ? 30 : dropInterval;
    dropCounter += delta;

    if (dropCounter >= speed) {
      if (tryMove(0, 1)) {
        lockElapsed = 0;           // двигаемся вниз — не на земле
      } else {
        lockElapsed += dropCounter; // стоим на земле — накапливаем задержку
        if (lockElapsed >= LOCK_DELAY_MS) {
          lockElapsed = 0;
          lockPiece();
        }
      }
      dropCounter = 0;
    }
  }

  draw();
  requestAnimationFrame(update);
}

// === INIT ===
function boot() {
  bestScore = Number(localStorage.getItem("tetris_best") || 0);
  refillBag();
  ensureNextQueue(5);
  spawn();
  updateUI();
  update();
}
boot();