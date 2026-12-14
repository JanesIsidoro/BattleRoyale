'use strict';
/**
 * Battle Royale 2D — servidor autoritativo
 * Node.js + Express + Socket.IO
 *
 *   /                -> tela do host (telão/PC): cria uma sessão, mostra QR Code, jogadores e mapa
 *   /play?room=CODE  -> tela do jogador (celular), entra na sessão CODE
 *
 * Cada host cria a própria sessão (sala) com um código; várias sessões rodam ao mesmo tempo.
 *
 * Variáveis de ambiente:
 *   PORT        porta HTTP (padrão 3000)
 *   PUBLIC_URL  URL pública (ex.: https://meujogo.onrender.com) usada no QR Code
 */
const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');

// ---------------- Configuração do jogo ----------------
const MAP = 3000;            // tamanho do mapa (quadrado)
const TICK_HZ = 30;          // simulação
const SEND_EVERY = 2;        // envia estado a cada 2 ticks (15 Hz)
const DT = 1 / TICK_HZ;
const MAX_PLAYERS = 40;      // por sessão
const MAX_ROOMS = 100;       // sessões simultâneas no servidor
const HOST_GONE_MS = 15 * 60 * 1000; // sessão sem host por 15 min é apagada
const EMPTY_ROOM_MS = 2 * 60 * 1000; // ... ou 2 min se também não tiver jogadores
const P_R = 22;              // raio do jogador
const SPEED = 345;           // px/s
// Espada: o golpe acerta todos à frente dentro de um arco
const SWORD_RANGE = 78;      // alcance a partir do centro do jogador
const SWORD_ARC = 60;        // metade do arco do golpe, em graus (60 = arco de 120°)
const SWORD_DMG = 100;       // um golpe derruba (não existe cura)
const SWING_CD = 0.22;       // intervalo entre golpes (s)
const HIT_DELAY = 0.08;      // o golpe acerta um instante depois do botão (dá tempo de as espadas se cruzarem)
const SWING_ACTIVE = 0.2;    // quanto tempo a espada fica "no ar" e pode se chocar com outra
const KNOCKBACK = 180;       // velocidade do empurrão ao levar golpe (≈30 px)
const CLASH_PUSH = 520;      // velocidade do empurrão quando as espadas se cruzam (≈85 px)
const CLASH_STUN = 0.3;      // depois do choque, espera extra antes de golpear de novo
const ATTACK_BUFFER = 0.25;  // botão apertado um pouco antes da hora ainda vale (fica na fila)
const MAX_HP = 100;
// Arco (power-up do mapa): substitui a espada enquanto houver flechas
const BOW_ARROWS = 5;        // flechas por arco pego
const ARROW_SPEED = 750;     // px/s (mais lenta que uma bala: dá para reagir e rebater com a espada)
const ARROW_RANGE = 700;     // distância máxima da flecha
const ARROW_SUBSTEPS = 4;    // sub-passos por tick (não atravessa paredes finas nem jogadores)
const ARROW_DMG = 100;       // uma flecha derruba
const BOW_CD = 0.55;         // intervalo entre flechas (s)
// Power-ups no chão: encostar pega; somem e reaparecem em outro lugar
const PICKUP_R = 18;
const PICKUP_MIN = 3, PICKUP_PER_PLAYER = 0.5, PICKUP_MAX = 12;
const PICKUP_RESPAWN = 25;   // segundos até reaparecer
const WATER_SLOW = 0.6;      // multiplicador de velocidade dentro d'água
const LAVA_DPS = 15;         // dano/s na lava (mapa Vulcão)
const THEMES = ['floresta', 'deserto', 'neve', 'cidade', 'vulcao'];
// Visual do boneco: cada campo é um índice (o cliente aplica o módulo pelo nº de opções)
const LOOK_KEYS = ['skin', 'hair', 'hairC', 'hat', 'hatC', 'shirt', 'shirtC', 'pants', 'pantsC', 'shoes', 'acc', 'back'];
const COUNTDOWN_MS = 5000;
const INTERMISSION_MS = 8000; // pausa entre rounds (mostra o placar)
const ROUNDS_MAX = 10;
const ROUND_MIN_S = 30, ROUND_MAX_S = 600;
const TIEBREAK_MAX_S = 60;   // duração máxima de um round de desempate
const MAX_TIEBREAKS = 3;     // depois disso, o empate é decidido pela colocação média
// Fases da zona: raio final, espera antes de fechar, duração do fechamento, dano/s fora dela
const PHASES = [
  { r: 1400, wait: 30, shrink: 20, dps: 2 },
  { r: 900,  wait: 25, shrink: 18, dps: 4 },
  { r: 500,  wait: 20, shrink: 15, dps: 7 },
  { r: 220,  wait: 15, shrink: 12, dps: 12 },
  { r: 0,    wait: 10, shrink: 15, dps: 20 },
];

// ---------------- HTTP ----------------
const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.get('/play', (req, res) => res.sendFile(path.join(__dirname, 'public', 'play.html')));
app.get('/healthz', (req, res) => res.send('ok'));

function lanIP() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) return n.address;
  }
  return 'localhost';
}
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O e 1/I
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
function joinUrl(req) {
  const code = normCode(req.query.room);
  const q = code ? `?room=${code}` : '';
  if (PUBLIC_URL) return PUBLIC_URL + '/play' + q;
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  // Se o host abriu em localhost, o celular precisa do IP da rede local
  if (/^(localhost|127\.|\[::1\])/.test(host)) return `http://${lanIP()}:${PORT}/play${q}`;
  return `${proto}://${host}/play${q}`;
}
app.get('/join-url', (req, res) => res.json({ url: joinUrl(req) }));
app.get('/qr.svg', async (req, res) => {
  try {
    const svg = await QRCode.toString(joinUrl(req), { type: 'svg', margin: 1, width: 360 });
    res.type('image/svg+xml').send(svg);
  } catch (e) {
    res.status(500).send('erro ao gerar QR');
  }
});

// ---------------- Utilitários ----------------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const r1 = (v) => Math.round(v * 10) / 10;

function circleRect(cx, cy, r, o) {
  const nx = clamp(cx, o.x, o.x + o.w), ny = clamp(cy, o.y, o.y + o.h);
  const dx = cx - nx, dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}
function pointInRect(x, y, o) {
  return x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h;
}
function pushOut(p, o) {
  const nx = clamp(p.x, o.x, o.x + o.w), ny = clamp(p.y, o.y, o.y + o.h);
  const dx = p.x - nx, dy = p.y - ny;
  const d2 = dx * dx + dy * dy;
  if (d2 >= P_R * P_R) return;
  if (d2 === 0) { // centro dentro do retângulo: empurra pelo lado mais próximo
    const l = p.x - o.x, r = o.x + o.w - p.x, t = p.y - o.y, b = o.y + o.h - p.y;
    const m = Math.min(l, r, t, b);
    if (m === l) p.x = o.x - P_R; else if (m === r) p.x = o.x + o.w + P_R;
    else if (m === t) p.y = o.y - P_R; else p.y = o.y + o.h + P_R;
    return;
  }
  const d = Math.sqrt(d2);
  p.x = nx + (dx / d) * P_R;
  p.y = ny + (dy / d) * P_R;
}

// ---------------- Sessões ----------------
// Cada sessão (sala) tem o próprio estado de jogo; createRoom devolve a interface usada pelas conexões.
function createRoom(code) {
  const ch = 'room:' + code; // canal do Socket.IO da sessão
  const token = crypto.randomBytes(16).toString('hex'); // só o host que criou consegue retomar a sessão
  let hostId = null, hostLeftAt = Date.now();
  const isHost = (sock) => sock.id === hostId;

  // ---------------- Estado ----------------
  let state = 'lobby'; // lobby | countdown | playing | intermission | ended
  // Partida com vários rounds: { rounds, dur (s), curDur, round, tie: Set(n) | null, tieRounds,
  //   totals: Map(n -> {n, name, color, kills, places, played, tb}) }
  let match = null;
  let roundEnd = 0, nextRoundAt = 0;
  const busy = () => state === 'countdown' || state === 'playing' || state === 'intermission';
  let countdownEnd = 0;
  let obstacles = [];
  let areas = [];      // regiões no chão: água (lenta), lava (dano), gelo, calçada…
  let mapInfo = null;  // o que é enviado aos clientes
  let mapChoice = 'aleatorio';
  let mapUsed = true;  // true = o mapa atual já foi jogado; a próxima partida gera outro
  let zone = null;
  let feed = [];
  let nextN = 1;
  let tickCount = 0;
  const players = new Map(); // socket.id -> player

  const colorFor = (n) => `hsl(${Math.round((n * 137.508) % 360)},85%,60%)`;

  function roster() {
    return [...players.values()].map((p) => ({ n: p.n, name: p.name, color: p.color, inMatch: p.inMatch, look: p.look }));
  }

  function cleanLook(l) {
    const o = {};
    for (const k of LOOK_KEYS) o[k] = Math.abs(Math.floor(Number(l && l[k]) || 0)) % 64;
    return o;
  }

  function uniqueName(base) {
    const taken = new Set([...players.values()].map((p) => p.name.toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let i = 2; ; i++) {
      const n = `${base.slice(0, 11)} ${i}`;
      if (!taken.has(n.toLowerCase())) return n;
    }
  }

  const inCircle = (x, y, a, extra = 0) => a.r !== undefined && Math.hypot(x - a.x, y - a.y) < a.r + extra;

  function freeSpot(r, avoidPlayers = false) {
    for (let k = 0; k < 200; k++) {
      const x = rnd(r + 40, MAP - r - 40), y = rnd(r + 40, MAP - r - 40);
      if (obstacles.some((o) => circleRect(x, y, r + 6, o))) continue;
      if (areas.some((a) => (a.k === 'lava' || a.k === 'water') && inCircle(x, y, a, r + 10))) continue;
      if (avoidPlayers && k < 150) {
        let ok = true;
        for (const p of players.values()) {
          if (p.inMatch && Math.hypot(p.x - x, p.y - y) < 260) { ok = false; break; }
        }
        if (!ok) continue;
      }
      return { x, y };
    }
    return { x: MAP / 2, y: MAP / 2 };
  }

  // ---------------- Geração de mapas ----------------
  // Obstáculos são retângulos {x,y,w,h,k}; k diz ao cliente como desenhar (árvore, pedra, prédio…).
  function rectFree(x, y, w, h, pad) {
    if (x < 60 || y < 60 || x + w > MAP - 60 || y + h > MAP - 60) return false;
    for (const o of obstacles) {
      if (x < o.x + o.w + pad && x + w + pad > o.x && y < o.y + o.h + pad && y + h + pad > o.y) return false;
    }
    for (const a of areas) {
      if (a.r === undefined) continue;
      const nx = clamp(a.x, x, x + w), ny = clamp(a.y, y, y + h);
      if (Math.hypot(a.x - nx, a.y - ny) < a.r + 25) return false;
    }
    return true;
  }
  function place(k, w, h, pad = 45, tries = 60, box = null) {
    w = Math.round(w); h = Math.round(h);
    for (let t = 0; t < tries; t++) {
      const x = Math.round(box ? rnd(box.x, box.x + box.w - w) : rnd(80, MAP - w - 80));
      const y = Math.round(box ? rnd(box.y, box.y + box.h - h) : rnd(80, MAP - h - 80));
      if (rectFree(x, y, w, h, pad)) { obstacles.push({ x, y, w, h, k }); return true; }
    }
    return false;
  }
  function placeMany(n, k, sizeFn, pad) {
    for (let i = 0; i < n; i++) { const [w, h] = sizeFn(); place(k, w, h, pad); }
  }
  function addPools(k, n, rmin, rmax) {
    for (let i = 0; i < n; i++) {
      for (let t = 0; t < 60; t++) {
        const r = Math.round(rnd(rmin, rmax));
        const x = Math.round(rnd(r + 150, MAP - r - 150)), y = Math.round(rnd(r + 150, MAP - r - 150));
        // deixa o centro livre (a zona costuma fechar por ali)
        if (Math.hypot(x - MAP / 2, y - MAP / 2) < r + 200) continue;
        if (areas.some((a) => a.r !== undefined && Math.hypot(a.x - x, a.y - y) < a.r + r + 160)) continue;
        areas.push({ k, x, y, r });
        break;
      }
    }
  }
  const sq = (a, b) => () => { const s = rnd(a, b); return [s, s]; };
  const wallSize = () => (Math.random() < 0.5 ? [rnd(160, 280), rnd(30, 40)] : [rnd(30, 40), rnd(160, 280)]);

  const GEN = {
    floresta() {
      addPools('water', 4, 110, 200);
      placeMany(55, 'tree', sq(70, 120), 45);
      placeMany(14, 'rock', () => [rnd(50, 110), rnd(40, 90)], 45);
      placeMany(7, 'wall', wallSize, 50);
    },
    deserto() {
      addPools('water', 2, 80, 120);
      placeMany(16, 'mesa', () => [rnd(110, 230), rnd(90, 180)], 60);
      placeMany(32, 'cactus', () => [rnd(30, 38), rnd(70, 130)], 45);
      placeMany(16, 'crate', sq(50, 70), 40);
    },
    neve() {
      addPools('ice', 4, 140, 240);
      placeMany(50, 'pine', sq(70, 110), 45);
      placeMany(14, 'iceblock', () => [rnd(60, 130), rnd(60, 130)], 45);
      placeMany(8, 'rock', () => [rnd(50, 110), rnd(40, 90)], 45);
    },
    cidade() {
      const B = 380, S = 150, N = 5;
      const off = (MAP - (N * B + (N - 1) * S)) / 2;
      const parks = new Set();
      while (parks.size < 4) {
        const i = Math.floor(Math.random() * N * N);
        if (i !== 12) parks.add(i); // 12 = quarteirão central (praça)
      }
      // faixas no meio das ruas (inclui o anel externo)
      const lines = [off / 2];
      for (let i = 0; i < N - 1; i++) lines.push(off + (i + 1) * B + i * S + S / 2);
      lines.push(MAP - off / 2);
      for (const c of lines) {
        areas.push({ k: 'lane', x: Math.round(c - 3), y: 40, w: 6, h: MAP - 80 });
        areas.push({ k: 'lane', x: 40, y: Math.round(c - 3), w: MAP - 80, h: 6 });
      }
      for (let by = 0; by < N; by++) {
        for (let bx = 0; bx < N; bx++) {
          const x = Math.round(off + bx * (B + S)), y = Math.round(off + by * (B + S));
          const i = by * N + bx;
          areas.push({ k: 'sidewalk', x: x - 22, y: y - 22, w: B + 44, h: B + 44 });
          if (i === 12) {
            areas.push({ k: 'plaza', x, y, w: B, h: B });
            areas.push({ k: 'water', x: x + B / 2, y: y + B / 2, r: 55 });
            continue;
          }
          if (parks.has(i)) {
            areas.push({ k: 'grass', x, y, w: B, h: B });
            const box = { x: x + 10, y: y + 10, w: B - 20, h: B - 20 };
            for (let t = 0; t < 5; t++) { const s = rnd(55, 85); place('tree', s, s, 35, 40, box); }
            continue;
          }
          const r = Math.random(), A = 50; // A = largura do beco
          let cells;
          if (r < 0.25) cells = [[0, 0, B, B]];
          else if (r < 0.6) {
            const h = Math.random() < 0.5, c = (B - A) / 2;
            cells = h ? [[0, 0, B, c], [0, c + A, B, c]] : [[0, 0, c, B], [c + A, 0, c, B]];
          } else {
            const c = (B - A) / 2;
            cells = [[0, 0, c, c], [c + A, 0, c, c], [0, c + A, c, c], [c + A, c + A, c, c]].filter(() => Math.random() < 0.85);
          }
          for (const [cx, cy, cw, ch] of cells) {
            const ix = rnd(0, 18), iy = rnd(0, 18), iw = rnd(0, 18), ih = rnd(0, 18);
            obstacles.push({ x: Math.round(x + cx + ix), y: Math.round(y + cy + iy), w: Math.round(cw - ix - iw), h: Math.round(ch - iy - ih), k: 'building' });
          }
        }
      }
      // carros estacionados nas ruas
      for (let i = 0; i < 26; i++) {
        for (let t = 0; t < 30; t++) {
          const c = lines[Math.floor(Math.random() * lines.length)];
          const along = rnd(100, MAP - 200), side = (Math.random() < 0.5 ? -1 : 1) * rnd(28, 45);
          const vert = Math.random() < 0.5;
          const w = vert ? 44 : 84, h = vert ? 84 : 44;
          const x = vert ? c + side - w / 2 : along, y = vert ? along : c + side - h / 2;
          if (place('car', w, h, 30, 1, { x, y, w, h })) break;
        }
      }
    },
    vulcao() {
      addPools('lava', 8, 70, 170);
      placeMany(48, 'basalt', () => [rnd(50, 150), rnd(50, 150)], 45);
      placeMany(6, 'basalt', wallSize, 55);
    },
  };

  function genMap(choice) {
    const theme = THEMES.includes(choice) ? choice : THEMES[Math.floor(Math.random() * THEMES.length)];
    obstacles = [];
    areas = [];
    GEN[theme]();
    mapInfo = { MAP, theme, choice, seed: Math.floor(Math.random() * 2 ** 31), obstacles, areas, cfg: { SPEED, P_R, WATER_SLOW, SWORD_RANGE, SWORD_ARC, SWING_CD, BOW_CD, ARROW_SPEED, BOW_ARROWS } };
    mapUsed = false;
  }
  function pickZoneTarget(r) {
    const maxOff = Math.max(0, zone.r - r);
    const ang = Math.random() * Math.PI * 2, d = Math.random() * maxOff;
    zone.tx = clamp(zone.x + Math.cos(ang) * d, 0, MAP);
    zone.ty = clamp(zone.y + Math.sin(ang) * d, 0, MAP);
    zone.tr = r;
  }

  const PHASE_TOTAL = PHASES.reduce((t, p) => t + p.wait + p.shrink, 0);

  // host inicia: número de rounds e duração de cada um (segundos)
  function startMatch(cfg) {
    if (busy() || players.size < 2) return;
    const rounds = clamp(Math.floor(+(cfg && cfg.rounds)) || 3, 1, ROUNDS_MAX);
    const dur = clamp(Math.floor(+(cfg && cfg.dur)) || 120, ROUND_MIN_S, ROUND_MAX_S);
    match = { rounds, dur, curDur: dur, round: 0, tie: null, tieRounds: 0, totals: new Map() };
    startRound();
  }

  function startRound() {
    // no desempate só entram os empatados; os outros assistem
    const ps = [...players.values()].filter((p) => !match.tie || match.tie.has(p.n));
    if (ps.length < 2) return finishMatch();
    for (const p of players.values()) if (!ps.includes(p)) { p.inMatch = false; p.alive = false; }
    match.round++;
    match.curDur = match.tie ? Math.min(match.dur, TIEBREAK_MAX_S) : match.dur;
    // o 1º round usa o mapa de prévia do lobby; os outros geram um mapa novo (mesma escolha do host)
    if (match.round > 1 || mapUsed || !mapInfo) genMap(mapChoice);
    mapUsed = true;
    feed = [];
    for (const p of ps) {
      Object.assign(p, { atkSeen: p.input.atk, hp: MAX_HP, kills: 0, swings: 0, arrows: 0, shots: 0, swingAt: -9, hitPending: false, clashed: new Set(), want: -1, kvx: 0, kvy: 0, alive: true, inMatch: true, cd: 0, place: 0, x: -9999, y: -9999 });
    }
    for (const p of ps) Object.assign(p, freeSpot(P_R, true));
    arrows = [];
    pickups = [];
    const nPick = Math.round(clamp(PICKUP_MIN + ps.length * PICKUP_PER_PLAYER, PICKUP_MIN, PICKUP_MAX));
    for (let i = 0; i < nPick; i++) pickups.push({ k: 'bow', ...freeSpot(PICKUP_R), on: true, back: 0 });
    // a zona fecha por completo exatamente no fim do round
    const sc = match.curDur / PHASE_TOTAL;
    zone = { x: MAP / 2, y: MAP / 2, r: MAP * 0.75, phase: 0, sc, t: PHASES[0].wait * sc, shrinking: false, dps: 1 };
    pickZoneTarget(PHASES[0].r);
    state = 'countdown';
    countdownEnd = Date.now() + COUNTDOWN_MS;
    roundEnd = countdownEnd + match.curDur * 1000;
    io.to(ch).emit('map', mapInfo);
    io.to(ch).emit('roster', roster());
  }

  function updateZone() {
    const ph = PHASES[zone.phase];
    if (!ph) return;
    zone.t -= DT;
    if (!zone.shrinking) {
      if (zone.t <= 0) {
        zone.shrinking = true;
        zone.t = ph.shrink * zone.sc;
        zone.fx = zone.x; zone.fy = zone.y; zone.fr = zone.r;
      }
    } else {
      const k = 1 - Math.max(0, zone.t) / (ph.shrink * zone.sc);
      zone.x = lerp(zone.fx, zone.tx, k);
      zone.y = lerp(zone.fy, zone.ty, k);
      zone.r = lerp(zone.fr, zone.tr, k);
      if (zone.t <= 0) {
        zone.shrinking = false;
        zone.dps = ph.dps;
        zone.phase++;
        const next = PHASES[zone.phase];
        if (next) { pickZoneTarget(next.r); zone.t = next.wait * zone.sc; }
      }
    }
  }

  function aliveCount() {
    let n = 0;
    for (const p of players.values()) if (p.inMatch && p.alive) n++;
    return n;
  }

  function pushFeed(e) {
    feed.push(e);
    if (feed.length > 5) feed.shift();
  }

  // cause: 'zona' | 'lava' | 'arrow' (quando não há um matador na sala)
  function kill(victim, killer, cause = 'zona') {
    if (!victim.alive) return;
    victim.place = aliveCount();
    victim.alive = false;
    victim.hp = 0;
    if (killer && killer !== victim) killer.kills++;
    const C = { lava: ['Lava', '#ff7b1c', 'the lava'], arrow: ['Arrow', '#c8a165', 'an arrow'] }[cause] || ['Zone', '#b36bff', 'the zone'];
    pushFeed({ k: killer ? killer.name : C[0], kc: killer ? killer.color : C[1], v: victim.name, vc: victim.color });
    io.to(victim.id).emit('dead', { by: killer ? killer.name : C[2], place: victim.place });
  }

  // ---------------- Pontuação: soma dos abates de todos os rounds ----------------
  function credit(p) { // soma o round atual de p no total da partida
    let t = match.totals.get(p.n);
    if (!t) { t = { n: p.n, name: p.name, color: p.color, kills: 0, places: 0, played: 0 }; match.totals.set(p.n, t); }
    t.kills += p.kills; t.places += p.alive ? 1 : p.place || 1; t.played++;
    t.name = p.name; t.color = p.color;
  }
  // mais abates na soma; empate: colocação no último desempate; depois, melhor colocação média
  const tbOf = (t) => (t.tb === undefined ? 99 : t.tb);
  function totalsRanking() {
    return [...match.totals.values()].sort((a, b) => b.kills - a.kills || tbOf(a) - tbOf(b) || a.places / a.played - b.places / b.played);
  }
  // jogadores (ainda conectados) empatados em 1º lugar
  function leaders() {
    const r = totalsRanking();
    if (!r.length) return [];
    const top = r[0];
    const online = new Set([...players.values()].map((p) => p.n));
    return r.filter((t) => t.kills === top.kills && tbOf(t) === tbOf(top) && online.has(t.n));
  }
  const pub = (t) => ({ n: t.n, name: t.name, color: t.color, kills: t.kills });

  function endRound(survivor) {
    if (survivor) survivor.place = 1;
    const inRound = [...players.values()].filter((p) => p.inMatch);
    const roundRank = inRound.slice().sort((a, b) => b.kills - a.kills).slice(0, 5).map((p) => ({ n: p.n, name: p.name, color: p.color, kills: p.kills }));
    const wasTie = !!match.tie;
    for (const p of inRound) {
      credit(p);
      if (wasTie) match.totals.get(p.n).tb = p.alive ? 1 : p.place || 1; // colocação no desempate
      p.kills = 0;
    }
    let tied = null;
    if (match.round >= match.rounds) {
      // fim dos rounds: empate no 1º lugar vai para um round de desempate só entre os empatados
      tied = leaders();
      if (tied.length < 2 || match.tieRounds >= MAX_TIEBREAKS) return finishMatch(roundRank);
      match.tie = new Set(tied.map((t) => t.n));
      match.tieRounds++;
    }
    state = 'intermission';
    nextRoundAt = Date.now() + INTERMISSION_MS;
    io.to(ch).emit('round-end', { round: match.round, rounds: match.rounds, wasTie, survivor: survivor ? survivor.name : null, roundRank, totals: totalsRanking().slice(0, 10).map(pub), tie: tied ? tied.map(pub) : null });
  }

  function finishMatch(roundRank) {
    state = 'ended';
    const all = match ? totalsRanking() : [];
    const w = all[0];
    io.to(ch).emit('ended', { winner: w ? w.name : null, wn: w ? w.n : null, wk: w ? w.kills : 0, rounds: match ? Math.min(match.round, match.rounds) : 0, tiebreaks: match ? match.tieRounds : 0, roundRank: roundRank || [], ranking: all.slice(0, 10).map(pub) });
  }

  // algum obstáculo entre os dois pontos? (a espada não atravessa parede)
  function blocked(x1, y1, x2, y2) {
    for (let i = 1; i <= 4; i++) {
      const x = x1 + ((x2 - x1) * i) / 5, y = y1 + ((y2 - y1) * i) / 5;
      for (const o of obstacles) if (pointInRect(x, y, o)) return true;
    }
    return false;
  }

  let gameTime = 0;     // segundos de partida (relógio da simulação)
  let clashes = [];     // choques de espada desde o último envio (para o efeito visual)
  let arrows = [];      // flechas no ar {x, y, vx, vy, a, left (distância restante), owner}
  let pickups = [];     // power-ups no chão {k, x, y, on, back (gameTime em que reaparece)}

  // o ponto (x, y) está no arco do golpe de p? (alcance + arco à frente; pad = raio do alvo)
  function inArc(p, x, y, pad) {
    const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
    if (d > SWORD_RANGE + pad) return false;
    let diff = Math.abs(Math.atan2(dy, dx) - p.angle);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    return d <= pad || diff <= (SWORD_ARC * Math.PI) / 180 + Math.atan2(pad, d);
  }
  // q está na área do golpe de p? (sem obstáculo no meio)
  function inReach(p, q) {
    return inArc(p, q.x, q.y, P_R) && !blocked(p.x, p.y, q.x, q.y);
  }
  const swinging = (q) => gameTime - q.swingAt <= SWING_ACTIVE;
  function shove(q, from, speed) {
    const dx = q.x - from.x, dy = q.y - from.y, d = Math.hypot(dx, dy) || 1;
    q.kvx = (dx / d) * speed; q.kvy = (dy / d) * speed;
  }

  // botão apertado: começa o golpe (o acerto vem HIT_DELAY depois)
  function startSwing(p) {
    p.swings = (p.swings + 1) & 255;
    p.swingAt = gameTime;
    p.hitPending = true;
    p.clashed = new Set();
  }

  // momento do acerto: choque de espadas ou dano
  function resolveSwing(p) {
    for (const q of players.values()) {
      if (q === p || !q.inMatch || !q.alive || p.clashed.has(q.n)) continue;
      if (!inReach(p, q)) continue;
      if (swinging(q) && inReach(q, p)) {
        // espadas se cruzaram: ninguém se machuca, os dois são jogados para trás
        p.clashed.add(q.n); q.clashed.add(p.n);
        shove(p, q, CLASH_PUSH); shove(q, p, CLASH_PUSH);
        p.cd = Math.max(p.cd, CLASH_STUN); q.cd = Math.max(q.cd, CLASH_STUN);
        clashes.push([Math.round((p.x + q.x) / 2), Math.round((p.y + q.y) / 2)]);
        continue;
      }
      q.hp -= SWORD_DMG;
      shove(q, p, KNOCKBACK);
      if (q.hp <= 0) kill(q, p);
    }
  }

  function fireArrow(p) {
    p.arrows--;
    p.shots = (p.shots + 1) & 255;
    const cs = Math.cos(p.angle), sn = Math.sin(p.angle), off = P_R + 6;
    arrows.push({ x: p.x + cs * off, y: p.y + sn * off, vx: cs * ARROW_SPEED, vy: sn * ARROW_SPEED, a: p.angle, left: ARROW_RANGE, owner: p });
  }

  // flechas em sub-passos: parede para a flecha; espada no meio do golpe rebate; jogador atingido cai
  function updateArrows() {
    const step = DT / ARROW_SUBSTEPS, len = ARROW_SPEED * step;
    const out = [];
    next: for (const b of arrows) {
      for (let i = 0; i < ARROW_SUBSTEPS; i++) {
        b.x += b.vx * step; b.y += b.vy * step; b.left -= len;
        if (b.left <= 0 || b.x < 0 || b.y < 0 || b.x > MAP || b.y > MAP) continue next;
        for (const o of obstacles) if (pointInRect(b.x, b.y, o)) continue next;
        for (const q of players.values()) {
          if (q === b.owner || !q.inMatch || !q.alive) continue;
          // defesa: a espada de q está no ar e a flecha entrou no arco do golpe
          if (swinging(q) && inArc(q, b.x, b.y, 4)) {
            clashes.push([Math.round(b.x), Math.round(b.y)]);
            continue next;
          }
          if (Math.hypot(q.x - b.x, q.y - b.y) < P_R + 3) {
            const killer = players.has(b.owner.id) ? b.owner : null;
            q.hp -= ARROW_DMG;
            q.kvx = (b.vx / ARROW_SPEED) * KNOCKBACK; q.kvy = (b.vy / ARROW_SPEED) * KNOCKBACK;
            if (q.hp <= 0) kill(q, killer, 'arrow');
            continue next;
          }
        }
      }
      out.push(b);
    }
    arrows = out;
  }

  // efeito de cada power-up; devolve false se o jogador não pode pegar agora
  function grab(p, k) {
    switch (k) {
      case 'bow':
        if (p.arrows > 0) return false;
        p.arrows = BOW_ARROWS;
        return true;
    }
    return false;
  }
  function updatePickups() {
    for (const c of pickups) {
      if (!c.on) {
        if (gameTime >= c.back) Object.assign(c, freeSpot(PICKUP_R), { on: true });
        continue;
      }
      for (const p of players.values()) {
        if (!p.inMatch || !p.alive) continue;
        if (Math.hypot(p.x - c.x, p.y - c.y) < P_R + PICKUP_R && grab(p, c.k)) {
          c.on = false; c.back = gameTime + PICKUP_RESPAWN;
          break;
        }
      }
    }
  }

  // ---------------- Loop principal ----------------
  function tick() {
    const now = Date.now();
    tickCount++;

    if (state === 'countdown' && now >= countdownEnd) state = 'playing';
    if (state === 'intermission' && now >= nextRoundAt) startRound();

    if (state === 'playing') {
      gameTime += DT;
      updateZone();

      for (const p of players.values()) {
        if (!p.inMatch || !p.alive) continue;
        const inp = p.input;
        let mx = inp.mx, my = inp.my;
        const m = Math.hypot(mx, my);
        if (m > 1) { mx /= m; my /= m; }
        let spd = SPEED, onLava = false;
        for (const a of areas) {
          if (a.k === 'water' && inCircle(p.x, p.y, a, -6)) spd = SPEED * WATER_SLOW;
          else if (a.k === 'lava' && inCircle(p.x, p.y, a, -8)) onLava = true;
        }
        p.x = clamp(p.x + (mx * spd + p.kvx) * DT, P_R, MAP - P_R);
        p.y = clamp(p.y + (my * spd + p.kvy) * DT, P_R, MAP - P_R);
        p.kvx *= 0.8; p.kvy *= 0.8; // empurrão perde força rapidamente
        for (const o of obstacles) pushOut(p, o);
        if (onLava) {
          p.hp -= LAVA_DPS * DT;
          if (p.hp <= 0) { kill(p, null, 'lava'); continue; }
        }

        // o personagem fica virado para onde andou por último; o golpe vai nessa direção
        if (m > 0.2) p.angle = Math.atan2(my, mx);

        p.cd -= DT;
        if (inp.atk !== p.atkSeen) { p.atkSeen = inp.atk; p.want = gameTime; } // novo toque no botão
        if (p.want >= 0 && gameTime - p.want > ATTACK_BUFFER) p.want = -1;
        if (p.want >= 0 && p.cd <= 0 && !p.hitPending) {
          p.want = -1;
          if (p.arrows > 0) { p.cd = BOW_CD; fireArrow(p); } // com arco: atira
          else { p.cd = SWING_CD; startSwing(p); }
        }

        // dano da zona
        if (!p.alive) continue;
        if (Math.hypot(p.x - zone.x, p.y - zone.y) > zone.r) {
          p.hp -= zone.dps * DT;
          if (p.hp <= 0) kill(p, null);
        }
      }

      // golpes que chegam ao momento do acerto
      for (const p of players.values()) {
        if (p.inMatch && p.alive && p.hitPending && gameTime - p.swingAt >= HIT_DELAY) {
          p.hitPending = false;
          resolveSwing(p);
        }
      }
      updateArrows();
      updatePickups();

      const alive = [...players.values()].filter((p) => p.inMatch && p.alive);
      if (alive.length <= 1) endRound(alive[0]);
      else if (now >= roundEnd) endRound(null); // acabou o tempo
    }

    if (tickCount % SEND_EVERY === 0) broadcast(now);
  }

  function broadcast(now) {
    const snap = {
      st: state,
      cd: state === 'countdown' ? Math.ceil((countdownEnd - now) / 1000) : 0,
      rd: match ? [match.round, match.rounds, match.tie && (state === 'playing' || state === 'countdown') ? 1 : 0] : null,                  // round atual / total / desempate?
      tl: state === 'playing' ? Math.max(0, Math.ceil((roundEnd - now) / 1000)) : state === 'countdown' && match ? match.curDur : 0, // tempo restante
      im: state === 'intermission' ? Math.ceil((nextRoundAt - now) / 1000) : 0,           // próximo round em…
      al: aliveCount(),
      p: [],
      f: feed,
      c: clashes,
      b: state !== 'playing' ? [] : arrows.map((b) => [Math.round(b.x), Math.round(b.y), r1(b.a)]),
      w: state !== 'playing' && state !== 'countdown' ? [] : pickups.filter((c) => c.on).map((c) => [Math.round(c.x), Math.round(c.y), c.k]),
      z: zone ? [Math.round(zone.x), Math.round(zone.y), Math.round(zone.r), Math.round(zone.tx), Math.round(zone.ty), Math.round(zone.tr), Math.ceil(zone.t), zone.shrinking ? 1 : 0, zone.phase < PHASES.length ? 1 : 0] : null,
    };
    for (const p of players.values()) {
      if (!p.inMatch) continue;
      const t = match && match.totals.get(p.n);
      const total = (t ? t.kills : 0) + (state === 'playing' || state === 'countdown' ? p.kills : 0);
      snap.p.push([p.n, Math.round(p.x), Math.round(p.y), r1(p.angle), Math.ceil(p.hp), p.alive ? 1 : 0, p.kills, p.swings, total, p.arrows, p.shots]);
    }
    io.to(ch).volatile.emit('s', snap);
    clashes = [];
  }

  genMap(mapChoice); // mapa de prévia para o lobby

  // ---------------- Conexões desta sessão ----------------
  function addHost(sock) {
    if (hostId && hostId !== sock.id) { // a sessão foi aberta em outra aba: a antiga deixa de controlar
      const old = io.sockets.sockets.get(hostId);
      if (old) { old.data.room = null; old.leave(ch); old.emit('host-replaced'); }
    }
    hostId = sock.id;
    sock.data.room = api;
    sock.join(ch);
    sock.emit('host-ok', { code, token });
    sock.emit('roster', roster());
    if (mapInfo) sock.emit('map', mapInfo);
  }

  // join: { name, look, room }
  function addPlayer(sock, data) {
    if (players.has(sock.id)) return;
    if (players.size >= MAX_PLAYERS) return sock.emit('full');
    const rawName = typeof data === 'string' ? data : data && data.name;
    const base = String(rawName || '').replace(/[<>]/g, '').trim().slice(0, 14) || 'Player';
    const name = uniqueName(base);
    const n = nextN++;
    players.set(sock.id, {
      id: sock.id, n, name, color: colorFor(n), look: cleanLook(data && data.look),
      x: -9999, y: -9999, angle: 0, hp: 0, kills: 0, swings: 0, arrows: 0, shots: 0, cd: 0, place: 0,
      alive: false, inMatch: false,
      input: { mx: 0, my: 0, atk: 0 }, atkSeen: 0, want: -1, kvx: 0, kvy: 0, swingAt: -9, hitPending: false, clashed: new Set(),
    });
    sock.data.room = api;
    sock.join(ch);
    sock.emit('welcome', { n, MAP, name, room: code });
    if (mapInfo) sock.emit('map', mapInfo);
    io.to(ch).emit('roster', roster());
  }

  const on = {
    // troca de visual: liberada fora da partida (no lobby, no fim ou esperando a próxima)
    look(sock, l) {
      const p = players.get(sock.id);
      if (!p) return;
      if (p.inMatch && (state === 'playing' || state === 'countdown')) return;
      p.look = cleanLook(l);
      io.to(ch).emit('roster', roster());
    },
    'pick-map'(sock, choice) {
      if (!isHost(sock) || busy()) return;
      mapChoice = THEMES.includes(choice) ? choice : 'aleatorio';
      genMap(mapChoice);
      if (state === 'ended') { // trocar o mapa depois de uma partida volta para o lobby
        state = 'lobby';
        zone = null; feed = []; match = null;
        for (const p of players.values()) p.inMatch = false;
        io.to(ch).emit('roster', roster());
      }
      io.to(ch).emit('map', mapInfo);
    },
    i(sock, a) {
      const p = players.get(sock.id);
      if (!p || !Array.isArray(a)) return;
      p.input.mx = clamp(+a[0] || 0, -1, 1);
      p.input.my = clamp(+a[1] || 0, -1, 1);
      p.input.atk = (+a[2] || 0) & 255; // contador de toques no botão de golpe
    },
    start(sock, cfg) {
      if (isHost(sock)) startMatch(cfg);
    },
    // encerrar a partida antes da hora (conta o round em andamento)
    stop(sock) {
      if (!isHost(sock) || !busy() || !match) return;
      if (state === 'playing' || state === 'countdown') {
        for (const p of players.values()) if (p.inMatch) credit(p), (p.kills = 0);
      }
      finishMatch();
    },
    lobby(sock) {
      if (!isHost(sock) || busy()) return;
      state = 'lobby';
      for (const p of players.values()) p.inMatch = false;
      io.to(ch).emit('roster', roster());
    },
  };

  function leave(sock) {
    if (isHost(sock)) { hostId = null; hostLeftAt = Date.now(); return; }
    const p = players.get(sock.id);
    if (!p) return;
    if (p.alive && state === 'playing') pushFeed({ k: '—', kc: '#aaa', v: p.name + ' left', vc: p.color });
    if (match && p.inMatch && (state === 'playing' || state === 'countdown')) credit(p); // não perde os abates do round
    players.delete(sock.id);
    io.to(ch).emit('roster', roster());
  }

  // sessão abandonada: o host saiu há muito tempo (ou saiu e não sobrou ninguém)
  const expired = (now) => !hostId && (now - hostLeftAt > HOST_GONE_MS || (players.size === 0 && now - hostLeftAt > EMPTY_ROOM_MS));
  function close() {
    io.to(ch).emit('room-closed');
    for (const id of players.keys()) { const s = io.sockets.sockets.get(id); if (s) s.data.room = null; }
    io.in(ch).socketsLeave(ch);
  }

  const api = { code, token, tick, addHost, addPlayer, on, leave, expired, close };
  return api;
}

const rooms = new Map(); // código -> sessão
function newCode() {
  let c;
  do c = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  while (rooms.has(c));
  return c;
}

setInterval(() => {
  const now = Date.now();
  for (const [c, r] of rooms) {
    if (r.expired(now)) { r.close(); rooms.delete(c); } else r.tick();
  }
}, 1000 / TICK_HZ);

// ---------------- Conexões ----------------
io.on('connection', (sock) => {
  // host: { code, token } de uma sessão anterior (recarregar a página retoma a mesma sessão)
  sock.on('host', (d) => {
    if (sock.data.room) return;
    let room = d && rooms.get(normCode(d.code));
    if (!room || !d.token || room.token !== d.token) {
      if (rooms.size >= MAX_ROOMS) return sock.emit('server-full');
      room = createRoom(newCode());
      rooms.set(room.code, room);
    }
    room.addHost(sock);
  });

  sock.on('join', (data) => {
    if (sock.data.room) return;
    const room = rooms.get(normCode(data && data.room));
    if (!room) return sock.emit('no-room');
    room.addPlayer(sock, data);
  });

  for (const ev of ['look', 'pick-map', 'i', 'start', 'stop', 'lobby']) {
    sock.on(ev, (a) => { const r = sock.data.room; if (r) r.on[ev](sock, a); });
  }
  sock.on('disconnect', () => { const r = sock.data.room; if (r) r.leave(sock); });
});

server.listen(PORT, () => {
  console.log(`Battle Royale running on port ${PORT}`);
  console.log(`Host (screen): http://localhost:${PORT}/`);
  console.log(`Players join via the QR code shown on each host screen (${PUBLIC_URL || `http://${lanIP()}:${PORT}`}/play?room=CODE)`);
});
