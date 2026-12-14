/* Código compartilhado entre a tela do host e a do jogador:
 * estado recebido, bonecos em pixel art, mapas temáticos e desenho do mundo. */
window.BR = (() => {
  // ======================================================================
  // Utilidades
  // ======================================================================
  const PX = 3; // 1 pixel da arte = 3 unidades do mundo

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hsh(x, y, s = 0) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 982451653)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const rgb = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const c255 = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (r, g, b) => '#' + ((1 << 24) | (c255(r) << 16) | (c255(g) << 8) | c255(b)).toString(16).slice(1);
  function shade(c, f) {
    const [r, g, b] = rgb(c);
    return f < 0 ? toHex(r * (1 + f), g * (1 + f), b * (1 + f)) : toHex(r + (255 - r) * f, g + (255 - g) * f, b + (255 - b) * f);
  }
  function makeNoise(rand, cell, size) {
    const g = Math.ceil(size / cell) + 3, v = new Float32Array(g * g);
    for (let i = 0; i < v.length; i++) v[i] = rand();
    return (x, y) => {
      const fx = Math.max(0, x) / cell, fy = Math.max(0, y) / cell, ix = fx | 0, iy = fy | 0;
      let tx = fx - ix, ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const i = iy * g + ix, a = v[i], b = v[i + 1], c = v[i + g], d = v[i + g + 1];
      return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    };
  }
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  // contorno escuro automático em volta de tudo que foi desenhado (estilo pixel art)
  function outline(cv, col = [22, 18, 28]) {
    const c = cv.getContext('2d'), W = cv.width, H = cv.height;
    const d = c.getImageData(0, 0, W, H), a = d.data, out = new Uint8ClampedArray(a);
    const op = (x, y) => x >= 0 && y >= 0 && x < W && y < H && a[(y * W + x) * 4 + 3] > 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (a[i + 3] > 0) continue;
      if (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1)) { out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2]; out[i + 3] = 255; }
    }
    c.putImageData(new ImageData(out, W, H), 0, 0);
    return cv;
  }

  // ======================================================================
  // Opções de personalização
  // ======================================================================
  const PALETTE = ['#e74c3c', '#e67e22', '#f1c40f', '#7ed957', '#27ae60', '#16a085', '#3ec1d3', '#2e86de',
    '#273c75', '#8e44ad', '#e84393', '#f5f6fa', '#95a5a6', '#2d3436', '#8b5a2b', '#d9c19a'];
  const SKINS = ['#ffdbc1', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a21'];
  const HAIR_C = ['#1e1a1a', '#4a2c17', '#7b4a24', '#d8b25c', '#c4562a', '#d9d9d9', '#3e6fd8', '#e86fae', '#3fae5a'];
  const LOOK = {
    skin: { label: 'Skin', colors: SKINS },
    hair: { label: 'Hair', items: ['Bald', 'Short', 'Long', 'Mohawk', 'Afro', 'Ponytail', 'Bangs'], color: 'hairC' },
    hairC: { colors: HAIR_C },
    hat: { label: 'Hat', items: ['None', 'Bandana', 'Cap', 'Cowboy', 'Beanie', 'Helmet', 'Crown', 'Top hat', 'Headphones', 'Viking'], color: 'hatC' },
    hatC: { colors: PALETTE },
    shirt: { label: 'Shirt', items: ['T-shirt', 'Tank top', 'Jacket', 'Striped', 'Hoodie'], color: 'shirtC' },
    shirtC: { colors: PALETTE },
    pants: { label: 'Pants', items: ['Pants', 'Shorts', 'Camo', 'Skirt'], color: 'pantsC' },
    pantsC: { colors: PALETTE },
    shoes: { label: 'Shoes', items: ['White sneakers', 'Black sneakers', 'Boots', 'Red sneakers', 'Flip-flops'] },
    acc: { label: 'Face', items: ['None', 'Sunglasses', 'Glasses', 'Ninja mask', 'Eye patch', 'Mustache', 'Scarf', 'War paint'] },
    back: { label: 'Back', items: ['None', 'Backpack', 'Cape'] },
  };
  const LOOK_KEYS = Object.keys(LOOK);
  const optCount = (k) => (LOOK[k].items || LOOK[k].colors).length;
  function normLook(l) {
    const o = {};
    for (const k of LOOK_KEYS) { const n = optCount(k); o[k] = (((Math.floor(+(l && l[k])) || 0) % n) + n) % n; }
    return o;
  }
  function randomLook() {
    const o = {};
    for (const k of LOOK_KEYS) o[k] = Math.floor(Math.random() * optCount(k));
    if (Math.random() < 0.35) o.hat = 0;
    if (Math.random() < 0.5) o.acc = 0;
    if (Math.random() < 0.5) o.back = 0;
    return o;
  }

  // ======================================================================
  // Boneco em pixel art (16x25). facing: 0 = frente, 1 = costas, 2 = lado (direita)
  // frame: 0 parado, 1/2 passos
  // ======================================================================
  const SW = 16, SH = 25, ANCHOR_Y = 16;
  const SWING_MS = 170; // duração da animação do golpe
  function buildSprite(look, facing, frame) {
    const L = normLook(look);
    const cv = canvas(SW, SH), c = cv.getContext('2d');
    c.translate(0, 1);
    const P = (col, x, y, w = 1, h = 1) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
    const down = facing === 0, up = facing === 1, side = facing === 2;
    const S = SKINS[L.skin], SD = shade(S, -0.18);
    const H = HAIR_C[L.hairC], HD = shade(H, -0.3), HL = shade(H, 0.28);
    const T = PALETTE[L.shirtC], TD = shade(T, -0.28);
    const Lc = PALETTE[L.pantsC], LD = shade(Lc, -0.3), LL = shade(Lc, 0.22);
    const A = PALETTE[L.hatC], AD = shade(A, -0.3), AL = shade(A, 0.3);
    const EYE = '#1b1b24';
    const CAPE = '#b3262e', CAPED = '#7d1a20', BAG = '#7a5b3a', BAGD = '#5e4329';

    // ---- itens de costas (atrás do corpo) ----
    function backBehind() {
      if (L.back === 2) {
        if (down) { P(CAPED, 3, 13, 1, 7); P(CAPED, 12, 13, 1, 7); }
        if (side) { P(CAPE, 2, 13, 3, 7); P(CAPED, 2, 13, 1, 7); P(CAPED, 2, 19, 3, 1); }
      }
      if (L.back === 1 && side) { P(BAG, 2, 13, 3, 5); P(BAGD, 2, 13, 3, 1); P('#c9a35a', 3, 15); }
    }
    function backOver() {
      if (up && L.back === 1) { P(BAG, 5, 13, 6, 5); P(BAGD, 5, 13, 6, 2); P('#c9a35a', 7, 15, 2, 1); P(BAGD, 5, 17, 6, 1); }
      if (up && L.back === 2) { P(CAPE, 3, 13, 10, 8); P(CAPED, 3, 13, 10, 1); P(CAPED, 3, 20, 10, 1); P(CAPED, 7, 14, 1, 6); }
      if (down && L.back === 1) { P('#4a3626', 5, 13, 1, 3); P('#4a3626', 10, 13, 1, 3); }
      if (down && L.back === 2) { P(CAPE, 4, 13); P(CAPE, 11, 13); }
    }

    // ---- pernas e calçados ----
    const shoes = [['#f2f2f2', '#9a9a9a'], ['#2a2a2e', '#0f0f12'], ['#6b4226', '#3f2615'], ['#d63c3c', '#8e2020'], [S, '#555']][L.shoes];
    const pantsPix = (x, y) => (L.pants === 2 ? (hsh(x, y, 5) < 0.3 ? LD : hsh(x, y, 9) < 0.25 ? LL : Lc) : Lc);
    const legCol = (x, y, yl) => {
      if (L.shoes === 2 && y === yl) return shoes[0];          // bota sobe um pouco
      if (L.pants === 1 && y === yl) return S;                 // bermuda
      if (L.pants === 3 && y >= 19) return S;                  // saia
      return pantsPix(x, y);
    };
    function shoe(x, y, w) {
      P(shoes[0], x, y, w, 1); P(shoes[1], x, y + 1, w, 1);
      if (L.shoes === 4) P('#2f7bd6', x + 1, y, 1, 1);
    }
    function leg(x, w, lift) {
      const yl = 20 - lift;
      for (let y = 18; y <= yl; y++) for (let i = 0; i < w; i++) P(legCol(x + i, y, yl), x + i, y);
      shoe(x, yl + 1, w);
    }
    function legs() {
      if (!side) {
        leg(5, 3, frame === 1 ? 1 : 0);
        leg(8, 3, frame === 2 ? 1 : 0);
        if (L.pants !== 3) P(LD, 7, 18, 2, 1);
        else { P(Lc, 4, 18, 8, 1); P(Lc, 4, 19, 8, 1); P(LD, 4, 19, 8, 1); }
      } else if (frame === 1) {
        const rows = [[6, 18], [5, 19], [4, 20]], rows2 = [[8, 18], [9, 19], [10, 20]];
        for (const [x, y] of rows) { P(legCol(x, y, 20), x, y); P(legCol(x + 1, y, 20), x + 1, y); }
        for (const [x, y] of rows2) { P(legCol(x, y, 20), x, y); P(legCol(x + 1, y, 20), x + 1, y); }
        shoe(3, 21, 3); shoe(10, 21, 3);
        if (L.pants === 3) { P(Lc, 5, 18, 6, 1); P(LD, 4, 19, 8, 1); }
      } else {
        leg(6, 4, 0);
        P(shoes[0], 10, 21); P(shoes[1], 10, 22);
        if (L.pants === 3) { P(Lc, 5, 18, 6, 1); P(LD, 4, 19, 8, 1); }
      }
    }

    // ---- tronco e braços ----
    function torso() {
      const st = L.shirt;
      const stripe = L.shirtC === 11 ? '#2d3436' : '#f5f6fa';
      const body = (y) => (st === 3 && (y === 14 || y === 16) ? stripe : T);
      const sleeve = (y) => (st === 1 ? S : st === 0 || st === 3 ? (y <= 14 ? T : S) : T);
      if (!side) {
        for (let y = 13; y <= 17; y++) P(body(y), 4, y, 8, 1);
        P(TD, 4, 17, 8, 1);
        P(TD, up ? 4 : 11, 13, 1, 4);
        for (let y = 13; y <= 16; y++) { P(sleeve(y), 3, y); P(sleeve(y), 12, y); }
        P(S, 3, 17); P(S, 12, 17);
        if (down) {
          if (st === 0 || st === 3) P(S, 7, 13, 2, 1);
          if (st === 1) { P(S, 4, 13); P(S, 11, 13); P(S, 6, 13, 4, 1); }
          if (st === 2) { P('#eeeeee', 7, 13, 2, 4); P(TD, 6, 13, 1, 5); P(TD, 9, 13, 1, 5); }
          if (st === 4) { P(TD, 6, 13, 4, 1); P('#f5f6fa', 6, 14); P('#f5f6fa', 9, 14); P(TD, 5, 16, 6, 1); }
        } else {
          if (st === 4) P(TD, 5, 13, 6, 2);
          if (st === 1) { P(S, 4, 13); P(S, 11, 13); }
        }
      } else {
        for (let y = 13; y <= 17; y++) P(body(y), 5, y, 6, 1);
        P(TD, 5, 17, 6, 1);
        if (st === 4) P(TD, 5, 13, 2, 2);
        const ax = frame === 1 ? 8 : 7;
        for (let y = 13; y <= 16; y++) { const s = sleeve(y); P(s === T ? TD : s, ax, y, 2, 1); }
        P(S, ax, 17, 2, 1);
      }
    }

    // ---- cabeça ----
    function head() {
      P(S, 4, 7, 8, 5); P(S, 5, 6, 6, 1); P(SD, 5, 12, 6, 1);
      if (!side) {
        P(S, 3, 9, 1, 2); P(S, 12, 9, 1, 2);
        if (down) { P(EYE, 6, 9, 1, 2); P(EYE, 9, 9, 1, 2); P(SD, 7, 11, 2, 1); }
      } else {
        P(S, 12, 10); P(EYE, 10, 9, 1, 2); P(SD, 6, 9, 1, 2);
      }
    }

    // ---- cabelo ----
    function hair() {
      const s = L.hair;
      if (s === 0) return;
      if (s === 4) { // black power
        if (down) { P(H, 4, 3, 8, 1); P(H, 3, 4, 10, 1); P(H, 2, 5, 12, 3); P(H, 2, 8, 2, 3); P(H, 12, 8, 2, 3); P(HD, 4, 7, 8, 1); }
        else if (up) { P(H, 4, 3, 8, 1); P(H, 3, 4, 10, 1); P(H, 2, 5, 12, 6); P(H, 3, 11, 10, 1); }
        else { P(H, 4, 3, 7, 1); P(H, 3, 4, 9, 1); P(H, 2, 5, 10, 3); P(H, 2, 8, 5, 3); P(H, 3, 11, 3, 1); }
        P(HL, 5, 4, 3, 1);
        return;
      }
      if (s !== 3) { // base: topo da cabeça
        P(H, 5, 5, 6, 1); P(H, 4, 6, 8, 2);
        if (down) { P(H, 4, 8); P(H, 11, 8); }
        else if (up) { P(H, 4, 8, 8, 3); P(H, 5, 11, 6, 1); }
        else { P(H, 4, 8, 3, 3); P(H, 5, 11, 2, 1); }
        P(HL, 6, 5, 2, 1);
      }
      if (s === 2) { // longo
        if (down) { P(H, 3, 7, 2, 8); P(H, 11, 7, 2, 8); P(HD, 3, 14, 2, 1); P(HD, 11, 14, 2, 1); }
        else if (up) { P(H, 3, 7, 10, 8); P(HD, 3, 14, 10, 1); }
        else { P(H, 3, 7, 4, 8); P(HD, 3, 14, 4, 1); }
      }
      if (s === 3) { // moicano
        if (side) { P(H, 4, 4, 6, 1); P(H, 3, 5, 7, 2); P(HL, 5, 4, 2, 1); }
        else { P(H, 7, 3, 2, 4); P(HL, 7, 3, 1, 1); if (up) P(H, 7, 7, 2, 4); }
      }
      if (s === 5) { // rabo de cavalo
        if (up) { P('#e74c3c', 7, 11, 2, 1); P(H, 7, 12, 2, 3); P(HD, 7, 15, 2, 1); }
        else if (side) { P(H, 2, 8, 2, 4); P(HD, 2, 12, 1, 1); P('#e74c3c', 3, 8); }
      }
      if (s === 6) { // franja
        if (down) { P(H, 4, 8, 5, 1); P(H, 4, 9, 2, 1); }
        else if (side) P(H, 7, 8, 5, 1);
      }
    }

    // ---- acessórios de rosto ----
    function acc() {
      const a = L.acc;
      if (a === 1) {
        if (down) { P('#111', 5, 9, 6, 1); P('#111', 5, 10, 2, 1); P('#111', 9, 10, 2, 1); P('#5a6a8a', 5, 9); P('#5a6a8a', 9, 9); }
        else if (side) { P('#111', 8, 9, 4, 1); P('#111', 10, 10, 2, 1); }
      } else if (a === 2) {
        if (down) { P('#2b2b2b', 5, 9, 6, 1); P('#bfe3ff', 6, 9); P('#bfe3ff', 9, 9); }
        else if (side) { P('#2b2b2b', 8, 9, 4, 1); P('#bfe3ff', 10, 9); }
      } else if (a === 3) {
        const M = '#26262b';
        if (down) { P(M, 4, 10, 8, 2); P(M, 5, 12, 6, 1); }
        else if (side) { P(M, 7, 10, 5, 2); P(M, 7, 12, 4, 1); }
        else { P(M, 7, 10, 2, 1); P(M, 7, 11, 1, 2); }
      } else if (a === 4) {
        if (down) { P('#111', 4, 8, 8, 1); P('#111', 9, 9, 2, 2); }
        else if (side) { P('#111', 6, 8, 5, 1); P('#111', 10, 9, 1, 2); }
        else P('#111', 4, 8, 8, 1);
      } else if (a === 5) {
        if (down) P(H, 6, 11, 4, 1);
        else if (side) P(H, 10, 11, 2, 1);
      } else if (a === 6) {
        const C = '#e74c3c', CD = '#a83226';
        if (down) { P(C, 4, 13, 8, 1); P(CD, 9, 14, 2, 2); }
        else if (up) { P(C, 4, 13, 8, 1); P(CD, 5, 14, 2, 3); }
        else { P(C, 5, 13, 6, 1); P(CD, 4, 14, 2, 2); }
      } else if (a === 7) {
        const R = '#d63031';
        if (down) { P(R, 5, 10); P(R, 5, 11); P(R, 10, 10); P(R, 10, 11); P('#f5f6fa', 7, 8, 2, 1); }
        else if (side) { P(R, 9, 10, 1, 2); P(R, 11, 10, 1, 2); }
      }
    }

    // ---- chapéus ----
    function hat() {
      switch (L.hat) {
        case 1: // bandana
          P(A, 4, 7, 8, 2);
          if (down) { P(AL, 5, 7); P(AL, 8, 8); P(AL, 10, 7); }
          if (up) { P(AD, 7, 9, 2, 1); P(A, 6, 10, 1, 2); P(A, 9, 10, 1, 2); }
          if (side) { P(AD, 3, 8); P(A, 2, 9, 1, 2); P(A, 3, 9, 1, 1); }
          break;
        case 2: // boné
          P(A, 5, 4, 6, 1); P(A, 4, 5, 8, 3); P(AL, 7, 4, 2, 1);
          if (down) P(AD, 3, 8, 10, 1);
          else if (up) { P(A, 4, 8, 8, 1); P(AD, 6, 8, 4, 1); }
          else P(AD, 9, 8, 5, 1);
          break;
        case 3: // cowboy
          P(A, 5, 3, 6, 4); c.clearRect(7, 3, 2, 1); P(AD, 5, 6, 6, 1); P(AL, 6, 4, 1, 2);
          P(A, 1, 7, 14, 1); if (!side) P(AD, 2, 8, 12, 1);
          break;
        case 4: // gorro
          P(A, 5, 4, 6, 1); P(A, 4, 5, 8, 4); P(AD, 4, 7, 8, 2);
          for (let x = 4; x < 12; x += 2) P(A, x, 8);
          P('#f5f6fa', 7, 2, 2, 2);
          break;
        case 5: // capacete
          P(A, 5, 4, 6, 1); P(A, 4, 5, 8, 1); P(A, 3, 6, 10, 3); P(AD, 3, 8, 10, 1); P(AL, 5, 5, 2, 1);
          if (down) { P('#3a3a2a', 4, 9, 1, 3); P('#3a3a2a', 11, 9, 1, 3); }
          else if (side) P('#3a3a2a', 7, 9, 1, 3);
          break;
        case 6: { // coroa (a cor do chapéu vira a cor da joia)
          const G = '#f5c542', GD = '#b8860b';
          P(G, 4, 5, 8, 2); P(GD, 4, 6, 8, 1);
          P(G, 4, 3, 1, 2); P(G, 7, 3, 2, 2); P(G, 11, 3, 1, 2); P(G, 5, 4); P(G, 10, 4);
          P(A, 7, 5, 2, 1);
          break;
        }
        case 7: // cartola
          P(A, 5, 0, 6, 7); P(AL, 6, 0, 1, 5); P(L.hatC === 0 ? '#f5f6fa' : '#c0392b', 5, 5, 6, 1); P(A, 3, 7, 10, 1);
          break;
        case 8: // fones
          P(A, 5, 5, 6, 1); P(A, 4, 6, 1, 2); P(A, 11, 6, 1, 2);
          if (!side) { P(AD, 2, 8, 2, 3); P(AD, 12, 8, 2, 3); } else P(AD, 6, 8, 2, 3);
          break;
        case 9: { // viking
          const M = '#9aa3ad', MD = '#6b737c', HN = '#efe6cf';
          P(M, 5, 4, 6, 1); P(M, 4, 5, 8, 3); P(MD, 4, 7, 8, 1); P(A, 7, 4, 2, 4);
          if (!side) { P(HN, 2, 4, 2, 2); P(HN, 1, 2, 1, 3); P(HN, 12, 4, 2, 2); P(HN, 14, 2, 1, 3); }
          else { P(HN, 8, 3, 2, 2); P(HN, 9, 1, 1, 2); }
          break;
        }
      }
    }

    if (down) { backBehind(); legs(); torso(); backOver(); head(); hair(); acc(); hat(); }
    else if (up) { legs(); torso(); head(); hair(); hat(); backOver(); acc(); }
    else { backBehind(); legs(); torso(); head(); hair(); acc(); hat(); }
    return outline(cv);
  }

  function whiten(src) {
    const cv = canvas(src.width, src.height), c = cv.getContext('2d');
    c.drawImage(src, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = '#fff';
    c.fillRect(0, 0, cv.width, cv.height);
    return cv;
  }

  const sprCache = new Map();
  function sprite(look, lkey, facing, frame, white) {
    if (facing === 2 && frame === 2) frame = 0;
    const key = `${lkey}|${facing}|${frame}${white ? '|w' : ''}`;
    let s = sprCache.get(key);
    if (!s) {
      if (sprCache.size > 3000) sprCache.clear();
      s = white ? whiten(sprite(look, lkey, facing, frame)) : buildSprite(look, facing, frame);
      sprCache.set(key, s);
    }
    return s;
  }
  const avCache = new Map();
  function avatar(look, facing = 0) {
    const lkey = JSON.stringify(normLook(look)) + facing;
    let u = avCache.get(lkey);
    if (!u) {
      if (avCache.size > 500) avCache.clear();
      u = buildSprite(look, facing, 0).toDataURL();
      avCache.set(lkey, u);
    }
    return u;
  }

  // ---- pequenos sprites fixos ----
  function pixSprite(w, h, fn) { const cv = canvas(w + 2, h + 2), c = cv.getContext('2d'); c.translate(1, 1); fn((col, x, y, ww = 1, hh = 1) => { c.fillStyle = col; c.fillRect(x, y, ww, hh); }); return outline(cv); }
  let SWORD, TOMB, BOW, ARROW;
  function initSprites() {
    // arco de pé, aberto para a direita (corda à esquerda), e flecha deitada para a direita
    BOW = pixSprite(5, 15, (P) => {
      P('#8a5a2b', 0, 0, 2, 1); P('#8a5a2b', 1, 1, 2, 1); P('#a06a35', 2, 2, 1, 3); P('#a06a35', 3, 5, 1, 5); P('#a06a35', 2, 10, 1, 3);
      P('#8a5a2b', 1, 13, 2, 1); P('#8a5a2b', 0, 14, 2, 1); P('#5a3a1b', 3, 6, 1, 3); P('#e8e0cc', 0, 1, 1, 13);
    });
    ARROW = pixSprite(14, 3, (P) => { P('#e74c3c', 0, 0, 3, 1); P('#e74c3c', 0, 2, 3, 1); P('#8a5a2b', 1, 1, 10, 1); P('#cfd6de', 11, 0, 2, 3); P('#eef3f8', 13, 1); });
    // espada deitada para a direita: cabo, guarda, lâmina
    SWORD = pixSprite(15, 3, (P) => { P('#6b4a2f', 0, 1, 3, 1); P('#f1c40f', 0, 1); P('#d4a017', 3, 0, 1, 3); P('#eef3f8', 4, 0, 10, 1); P('#9aa6b2', 4, 1, 10, 1); P('#eef3f8', 14, 0, 1, 1); });
    TOMB = pixSprite(8, 10, (P) => { P('#9aa0a8', 1, 0, 6, 1); P('#9aa0a8', 0, 1, 8, 8); P('#6f757d', 0, 8, 8, 1); P('#b9bec6', 1, 1, 2, 6); P('#4b5058', 3, 2, 2, 5); P('#4b5058', 2, 3, 4, 1); P('#3a5a2a', 0, 9, 8, 1); });
  }
  initSprites();

  /** Desenha um boneco. U = unidades do mundo por pixel da arte. */
  function drawChar(ctx, x, y, a, look, lkey, frame, U, o = {}) {
    const cs = Math.cos(a), sn = Math.sin(a);
    const facing = Math.abs(cs) > Math.abs(sn) * 1.1 ? 2 : sn > 0 ? 0 : 1;
    const spr = sprite(look, lkey, facing, frame, o.white);
    // espada: em repouso fica levantada; no golpe varre um arco de ~140° na direção da mira
    const sg = cs < 0 ? -1 : 1, py = y + 1.5 * U;
    const t = o.swing; // 0..1 durante o golpe
    const ease = t === undefined ? 0 : 1 - (1 - t) * (1 - t);
    const sa = t === undefined ? a - 0.9 * sg : a + (-1.2 + 2.4 * ease) * sg;
    const sword = () => {
      if (o.bow) return bow();
      ctx.save();
      ctx.translate(x, py);
      ctx.rotate(sa);
      if (sg < 0) ctx.scale(1, -1);
      ctx.drawImage(SWORD, 2 * U, -2.5 * U, 17 * U, 5 * U);
      ctx.restore();
    };
    // arco: na mão, apontado para a mira, com um recuo curto depois de atirar
    const bow = () => {
      const r = o.shot === undefined ? 0 : 1 - o.shot;
      ctx.save();
      ctx.translate(x, py);
      ctx.rotate(a);
      ctx.drawImage(BOW, (7 - 2 * r) * U, -8.5 * U, 7 * U, 17 * U);
      if (r < 0.4) ctx.drawImage(ARROW, (1 - 2 * r) * U, -2.5 * U, 16 * U, 5 * U); // flecha pronta na corda
      ctx.restore();
    };
    if (facing === 1 && !o.noGun) sword();
    ctx.save();
    if (facing === 2 && cs < 0) { ctx.translate(x, 0); ctx.scale(-1, 1); ctx.translate(-x, 0); }
    ctx.drawImage(spr, x - (SW / 2) * U, y - ANCHOR_Y * U, SW * U, SH * U);
    ctx.restore();
    if (facing !== 1 && !o.noGun) sword();
    if (t !== undefined && !o.bow) { // rastro do corte
      const a0 = a - 1.2 * sg;
      ctx.lineCap = 'round';
      for (const [r, w, al] of [[16 * U, 3.5 * U, 0.55], [13 * U, 2 * U, 0.35]]) {
        ctx.beginPath();
        ctx.arc(x, py, r, a0, sa, sg < 0);
        ctx.strokeStyle = `rgba(255,255,255,${al * (1 - t)})`;
        ctx.lineWidth = w;
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }
  }

  // ======================================================================
  // Mapas temáticos
  // ======================================================================
  const THEMES = {
    floresta: { name: 'Forest', icon: '🌲', tip: 'Lakes slow you down', out: '#16261a',
      ground: ['#3f7a3a', '#47843f', '#376d33'], speck: '#5a9a4a', patch: '#6b5a3a', patchT: 0.74, shore: '#b8a26a' },
    deserto: { name: 'Desert', icon: '🏜️', tip: 'Use rocks and cacti as cover', out: '#3a2a16',
      ground: ['#dbb978', '#d4b06f', '#e2c286'], speck: '#c49c5a', patch: '#cba468', patchT: 0.66, shore: '#8fa04a' },
    neve: { name: 'Snow', icon: '❄️', tip: 'Hide among the pine trees', out: '#28323e',
      ground: ['#e9eff6', '#e1e9f2', '#f3f7fb'], speck: '#c9d6e3', patch: '#d5e1ec', patchT: 0.66, shore: '#ffffff' },
    cidade: { name: 'City', icon: '🏙️', tip: 'Use the alleys for ambushes', out: '#1b1c20',
      ground: ['#45474e', '#41434a', '#4a4c53'], speck: '#55575e', patch: '#3b3d43', patchT: 0.72, shore: '#9a9aa2' },
    vulcao: { name: 'Volcano', icon: '🌋', tip: 'Careful: lava hurts!', out: '#140c0a',
      ground: ['#3b302c', '#352a27', '#43372f'], speck: '#2a201d', patch: '#5a2a1a', patchT: 0.76, shore: '#1c1412' },
  };

  // decoração do chão (não colide), por tema. Coordenadas em pixels da arte.
  const DECOR = {
    floresta(P, x, y, r) {
      const t = r();
      if (t < 0.45) { P('#2c5e2a', x, y); P('#2c5e2a', x - 1, y - 1); P('#2c5e2a', x + 1, y - 1); P('#5a9a4a', x, y - 2); }
      else if (t < 0.72) { const c = ['#f5f6fa', '#f1c40f', '#e84393', '#e74c3c', '#a29bfe'][Math.floor(r() * 5)]; P(c, x, y); P(c, x - 1, y); P(c, x + 1, y); P(c, x, y - 1); P(c, x, y + 1); P('#f9e79f', x, y); }
      else if (t < 0.85) { P('#8a8e96', x, y, 2, 1); P('#6b6f77', x, y + 1, 2, 1); }
      else if (t < 0.9) { P('#d63031', x, y, 3, 1); P('#f5f6fa', x + 1, y); P('#e8dcc8', x + 1, y + 1); }
      else { P('#336b30', x, y, 4, 1); P('#336b30', x + 2, y + 1, 3, 1); }
    },
    deserto(P, x, y, r) {
      const t = r();
      if (t < 0.5) { P('#c9a265', x, y, 4, 1); P('#c9a265', x + 4, y + 1, 3, 1); P('#e8cf97', x, y - 1, 3, 1); }
      else if (t < 0.75) { P('#9b8a72', x, y, 2, 1); P('#7a6a55', x, y + 1, 2, 1); }
      else if (t < 0.85) { P('#efe7d2', x, y, 4, 1); P('#efe7d2', x - 1, y - 1); P('#efe7d2', x - 1, y + 1); P('#efe7d2', x + 4, y - 1); P('#efe7d2', x + 4, y + 1); }
      else { P('#a8864a', x, y); P('#a8864a', x - 1, y - 1); P('#a8864a', x + 1, y - 1); P('#a8864a', x - 2, y - 2); P('#a8864a', x + 2, y - 2); }
    },
    neve(P, x, y, r) {
      const t = r();
      if (t < 0.4) P('#ffffff', x, y);
      else if (t < 0.65) { P('#ffffff', x, y, 5, 1); P('#cfdbe8', x, y + 1, 5, 1); }
      else if (t < 0.85) { P('#6b4a2f', x, y); P('#6b4a2f', x + 1, y + 1); P('#6b4a2f', x + 2, y + 1); P('#6b4a2f', x + 3, y + 2); }
      else { P('#8a94a0', x, y, 2, 1); P('#d0d8e2', x, y + 1, 2, 1); }
    },
    cidade(P, x, y, r) {
      const t = r();
      if (t < 0.4) { let cx = x, cy = y; for (let i = 0; i < 5; i++) { P('#2f3136', cx, cy); cx += r() < 0.5 ? 1 : 0; cy += r() < 0.5 ? 1 : -1; } }
      else if (t < 0.65) { P('#2a2b30', x, y, 3, 2); P('#2a2b30', x + 1, y + 2, 2, 1); }
      else if (t < 0.8) P('#d0d0d0', x, y);
      else P('#5b5d64', x, y, 2, 2);
    },
    vulcao(P, x, y, r) {
      const t = r();
      if (t < 0.3) P(r() < 0.5 ? '#ff7b1c' : '#ffb347', x, y);
      else if (t < 0.6) { P('#2a201d', x, y, 3, 2); P('#2a201d', x + 1, y + 2, 2, 1); }
      else if (t < 0.85) { let cx = x, cy = y; for (let i = 0; i < 6; i++) { P('#6b2a12', cx, cy); cx += 1; cy += r() < 0.5 ? 1 : -1; } }
      else { P('#e8e0cc', x, y, 2, 2); P('#2a201d', x, y + 1); }
    },
  };

  // preenche uma forma "superelipse" (p alto = quase retângulo) pixel a pixel
  function blob(c, X, Y, W, H, pw, fn, wob = 0) {
    for (let iy = 0; iy < H; iy++) for (let ix = 0; ix < W; ix++) {
      const u = ((ix + 0.5) / W) * 2 - 1, v = ((iy + 0.5) / H) * 2 - 1;
      const d = Math.pow(Math.abs(u), pw) + Math.pow(Math.abs(v), pw);
      if (d > 1 - (wob && d > 0.6 ? wob * hsh(X + ix, Y + iy, 7) : 0)) continue;
      const col = fn(u, v, d, hsh(X + ix, Y + iy, 3), ix, iy);
      if (col) { c.fillStyle = col; c.fillRect(X + ix, Y + iy, 1, 1); }
    }
  }
  const SHADOW = () => 'rgba(0,0,0,0.28)';

  const OBST = {
    tree(c, X, Y, W, H, r) {
      const base = ['#2f6b2e', '#3a7a2c', '#2a6238'][Math.floor(r() * 3)], dark = shade(base, -0.35), light = shade(base, 0.3);
      blob(c, X + 2, Y + 3, W, H, 2.4, SHADOW, 0.25);
      blob(c, X, Y, W, H, 2.4, (u, v, d, h) => (d > 0.78 ? dark : u + v < -0.45 && h > 0.35 ? light : h > 0.9 ? dark : h < 0.04 ? '#c0392b' : base), 0.25);
    },
    pine(c, X, Y, W, H) {
      blob(c, X + 2, Y + 3, W, H, 1.4, SHADOW, 0.2);
      blob(c, X, Y, W, H, 1.4, (u, v, d, h) => (u + v < -0.25 && h > 0.3 ? '#f4f8fb' : Math.floor(d * 5) % 2 ? '#1f5a48' : d > 0.85 ? '#143d31' : '#2c7a5f'), 0.2);
    },
    rock(c, X, Y, W, H, r, theme) {
      const moss = theme === 'floresta';
      blob(c, X + 2, Y + 2, W, H, 3.5, SHADOW);
      blob(c, X, Y, W, H, 3.5, (u, v, d, h) => (d > 0.86 || u + v > 0.7 ? '#5b5f67' : u + v < -0.6 ? '#a9adb5' : moss && v < -0.3 && h > 0.6 ? '#5f8a3a' : h > 0.97 ? '#4a4e55' : '#8a8e96'));
    },
    mesa(c, X, Y, W, H) {
      blob(c, X + 3, Y + 3, W, H, 3, SHADOW, 0.1);
      blob(c, X, Y, W, H, 3, (u, v, d, h) => (d > 0.85 || u + v > 0.75 ? '#7a4a28' : u + v < -0.6 ? '#d39b67' : Math.floor((v + 1) * 6) % 2 ? '#a86f42' : '#b8804f'), 0.1);
    },
    cactus(c, X, Y, W, H) {
      blob(c, X + 2, Y + 2, W, H, 2.2, SHADOW);
      blob(c, X, Y, W, H, 2.2, (u, v, d, h, ix) => (d > 0.8 && h > 0.75 ? '#f4ead0' : Math.abs(u) < 0.2 ? '#5fb350' : ix % 3 === 0 ? '#2f6e2c' : '#3f8f3a'));
      c.fillStyle = '#e84393'; c.fillRect(X + (W >> 1), Y, 1, 1);
    },
    crate(c, X, Y, W, H) {
      c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(X + 2, Y + 2, W, H);
      blob(c, X, Y, W, H, 20, (u, v, d, h, ix, iy) => (ix === 0 || iy === 0 || ix === W - 1 || iy === H - 1 ? '#4a2f17' : Math.abs(ix - (iy * W) / H) < 1 ? '#c08a52' : iy % 4 === 0 ? '#7d5530' : '#a0703f'));
    },
    wall(c, X, Y, W, H) {
      c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(X + 2, Y + 2, W, H);
      blob(c, X, Y, W, H, 20, (u, v, d, h, ix, iy) => (iy === 0 ? '#b3aa9d' : iy % 4 === 0 || (ix + (Math.floor(iy / 4) % 2) * 3) % 6 === 0 ? '#6a6259' : h > 0.9 ? '#5f8a3a' : '#8d8478'));
    },
    iceblock(c, X, Y, W, H) {
      c.fillStyle = 'rgba(30,60,90,0.25)'; c.fillRect(X + 2, Y + 2, W, H);
      blob(c, X, Y, W, H, 8, (u, v, d) => (d > 0.85 ? '#6fb3d6' : Math.abs(u + v + 0.2) < 0.09 ? '#ffffff' : u + v < -0.5 ? '#e3f6ff' : '#9fd4ee'));
    },
    basalt(c, X, Y, W, H) {
      blob(c, X + 2, Y + 2, W, H, 3, SHADOW, 0.15);
      blob(c, X, Y, W, H, 3, (u, v, d, h) => (d > 0.86 || u + v > 0.75 ? '#231c1a' : h > 0.95 ? '#ff7b1c' : h > 0.92 ? '#c2410c' : u + v < -0.5 ? '#7a6a62' : '#55473f'), 0.15);
    },
    building(c, X, Y, W, H, r) {
      const v = Math.floor(r() * 3);
      const [b, d, l] = [['#a5432f', '#7f3022', '#c0583f'], ['#6f7380', '#555966', '#8a8e9a'], ['#3f5f8a', '#2e4668', '#5a7aa8']][v];
      const P = (col, x, y, w, h) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
      P('rgba(0,0,0,0.35)', X + 3, Y + 3, W, H);
      P('#2a2a30', X, Y, W, H); P(l, X + 1, Y + 1, W - 2, H - 2); P(b, X + 2, Y + 2, W - 4, H - 4);
      if (v === 0) {
        for (let y = Y + 4; y < Y + H - 2; y += 3) P(d, X + 2, y, W - 4, 1);
        if (W > H) P(l, X + 2, Y + (H >> 1), W - 4, 1); else P(l, X + (W >> 1), Y + 2, 1, H - 4);
      } else if (v === 1) {
        for (let x = X + 8; x < X + W - 2; x += 8) P(d, x, Y + 2, 1, H - 4);
        const n = 1 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
          const ax = X + 3 + Math.floor(r() * Math.max(1, W - 10)), ay = Y + 3 + Math.floor(r() * Math.max(1, H - 10));
          P('#2a2a30', ax - 1, ay - 1, 7, 6); P('#b9bec8', ax, ay, 5, 4); P('#2a2a30', ax + 1, ay + 1, 3, 2);
        }
      } else {
        for (let y = Y + 4; y < Y + H - 4; y += 5) P(d, X + 4, y, W - 8, 3);
        P('#9fd4ee', X + (W >> 1) - 2, Y + (H >> 1) - 2, 4, 4);
      }
    },
    car(c, X, Y, W, H, r) {
      const col = ['#d63031', '#0984e3', '#fdcb6e', '#e5e5e5', '#2d3436', '#00b894', '#6c5ce7'][Math.floor(r() * 7)];
      const D = shade(col, -0.35), Lh = shade(col, 0.25), vert = H > W;
      const len = vert ? H : W, wid = vert ? W : H;
      // Q: (a = deslocamento lateral, b = ao longo do carro)
      const Q = (cl, a, b, la, lb) => { c.fillStyle = cl; if (vert) c.fillRect(X + a, Y + b, la, lb); else c.fillRect(X + b, Y + a, lb, la); };
      Q('rgba(0,0,0,0.3)', 2, 2, wid, len);
      Q('#111', 0, 3, wid, 4); Q('#111', 0, len - 7, wid, 4);
      Q(D, 1, 0, wid - 2, len); Q(col, 2, 1, wid - 4, len - 2);
      Q('#1e2a3a', 2, Math.round(len * 0.25), wid - 4, 3); Q('#1e2a3a', 2, Math.round(len * 0.68), wid - 4, 2);
      Q(Lh, 3, Math.round(len * 0.25) + 3, wid - 6, Math.round(len * 0.68) - Math.round(len * 0.25) - 3);
      Q('#fff6a0', 1, 0, 1, 1); Q('#fff6a0', wid - 2, 0, 1, 1); Q('#e74c3c', 1, len - 1, 1, 1); Q('#e74c3c', wid - 2, len - 1, 1, 1);
    },
  };

  function buildMap(m) {
    const T = THEMES[m.theme] || THEMES.floresta;
    const w = Math.ceil(m.MAP / PX);
    const cv = canvas(w, w), c = cv.getContext('2d');
    const rand = mulberry32(m.seed || 1);
    const nA = makeNoise(rand, 9, w), nB = makeNoise(rand, 45, w), nW = makeNoise(rand, 6, w);
    const g = T.ground.map(rgb), sp = rgb(T.speck), pa = rgb(T.patch);
    const img = c.createImageData(w, w), D = img.data;
    const set = (x, y, col) => { const i = (y * w + x) * 4; D[i] = col[0]; D[i + 1] = col[1]; D[i + 2] = col[2]; D[i + 3] = 255; };

    // chão
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const h = hsh(x, y, 1);
      const n = nA(x, y) + (h - 0.5) * 0.08;
      let col = n < 0.38 ? g[2] : n < 0.62 ? g[0] : g[1];
      if (nB(x, y) + (h - 0.5) * 0.04 > T.patchT) col = pa;
      if (h < 0.04) col = sp;
      set(x, y, col);
    }

    // áreas (água, lava, gelo, calçada, faixas…)
    const C = {
      deep: rgb('#26628f'), mid: rgb('#3478b0'), shallow: rgb('#56a0ce'), foam: rgb('#c8e6ff'), shore: rgb(T.shore),
      lavaCore: rgb('#ffb02a'), lava: rgb('#ff6e14'), lavaEdge: rgb('#c83c0a'), crust: rgb('#46201a'),
      ice: rgb('#a8d8f0'), iceEdge: rgb('#dcf2ff'), iceCrack: rgb('#7fbfdf'),
      walk: rgb('#8b8b92'), walkLine: rgb('#78787f'), curb: rgb('#b0b0b6'),
      plaza: rgb('#bcae94'), plaza2: rgb('#ad9f86'), lane: rgb('#e8d35a'),
      grass: rgb('#47843f'), grass2: rgb('#3f7a3a'),
    };
    for (const a of m.areas || []) {
      if (a.r !== undefined) {
        const cx = a.x / PX, cy = a.y / PX, R = a.r / PX;
        const x0 = Math.max(0, Math.floor(cx - R - 4)), x1 = Math.min(w - 1, Math.ceil(cx + R + 4));
        const y0 = Math.max(0, Math.floor(cy - R - 4)), y1 = Math.min(w - 1, Math.ceil(cy + R + 4));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          const Re = R + (nW(x, y) - 0.5) * 6;
          const h = hsh(x, y, 2);
          let col = null;
          if (a.k === 'water') {
            col = d < Re * 0.55 ? C.deep : d < Re - 3 ? C.mid : d < Re ? C.shallow : d < Re + 2 ? C.shore : null;
            if (col && d < Re - 1 && h < 0.012) col = C.foam;
          } else if (a.k === 'lava') {
            col = d < Re * 0.45 ? C.lavaCore : d < Re - 3 ? C.lava : d < Re ? C.lavaEdge : d < Re + 2 ? C.crust : null;
            if (col && d < Re - 3 && h < 0.03) col = C.lavaEdge;
          } else if (a.k === 'ice') {
            col = d < Re - 2 ? (h < 0.01 || Math.abs(Math.sin((x + y) * 0.35) * Math.cos((x - y) * 0.2)) < 0.025 ? C.iceCrack : C.ice) : d < Re ? C.iceEdge : null;
          }
          if (col) set(x, y, col);
        }
      } else {
        const X = Math.round(a.x / PX), Y = Math.round(a.y / PX), W = Math.round(a.w / PX), H = Math.round(a.h / PX);
        for (let y = Math.max(0, Y); y < Math.min(w, Y + H); y++) for (let x = Math.max(0, X); x < Math.min(w, X + W); x++) {
          const ix = x - X, iy = y - Y;
          let col = null;
          if (a.k === 'sidewalk') col = ix === 0 || iy === 0 || ix === W - 1 || iy === H - 1 ? C.curb : ix % 8 === 0 || iy % 8 === 0 ? C.walkLine : C.walk;
          else if (a.k === 'plaza') col = (Math.floor(ix / 5) + Math.floor(iy / 5)) % 2 ? C.plaza : C.plaza2;
          else if (a.k === 'grass') col = hsh(x, y, 4) < 0.5 ? C.grass : C.grass2;
          else if (a.k === 'lane') { const t = W > H ? ix : iy; if (Math.floor(t / 6) % 2 === 0) col = C.lane; }
          if (col) set(x, y, col);
        }
      }
    }
    c.putImageData(img, 0, 0);

    // decoração
    const P = (col, x, y, ww = 1, hh = 1) => { c.fillStyle = col; c.fillRect(x, y, ww, hh); };
    const blocked = (x, y) => (m.areas || []).some((a) => (a.r !== undefined ? Math.hypot(x * PX - a.x, y * PX - a.y) < a.r + 12 : a.k !== 'lane' && x * PX >= a.x && x * PX <= a.x + a.w && y * PX >= a.y && y * PX <= a.y + a.h));
    const dec = DECOR[m.theme] || DECOR.floresta;
    const nDec = Math.round((w * w) / 1100);
    for (let i = 0; i < nDec; i++) {
      const x = 2 + Math.floor(rand() * (w - 6)), y = 2 + Math.floor(rand() * (w - 6));
      if (!blocked(x, y)) dec(P, x, y, rand);
    }
    // obstáculos
    for (const o of m.obstacles) {
      const f = OBST[o.k] || OBST.rock;
      f(c, Math.round(o.x / PX), Math.round(o.y / PX), Math.max(2, Math.round(o.w / PX)), Math.max(2, Math.round(o.h / PX)), rand, m.theme);
    }
    // borda do mapa
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.fillRect(0, 0, w, 2); c.fillRect(0, w - 2, w, 2); c.fillRect(0, 0, 2, w); c.fillRect(w - 2, 0, 2, w);
    return cv;
  }

  // ======================================================================
  // Estado recebido do servidor
  // ======================================================================
  const world = {
    MAP: 3000,
    theme: 'floresta',
    choice: 'aleatorio',
    mapCv: null,
    obstacles: [],
    areas: [],
    roster: new Map(), // n -> {name, color, look, lk}
    snap: null,
    snapAt: 0,
    disp: new Map(),   // n -> posição suavizada {x, y, a, mv}
    fx: new Map(),     // n -> {swing, hit} momentos do último golpe / dano
    sparks: [],        // choques de espada {x, y, t}
    arrows: [],        // flechas do último pacote [x, y, ângulo]
    pickups: [],       // power-ups no chão [x, y, tipo]
    onSfx: null,       // (tipo, x, y, n) — cada tela decide como tocar o som ('swing' | 'bow' | 'clash' | 'death' | 'tick' | 'go'; em tick, x = segundos restantes)
  };

  function attach(socket) {
    socket.on('map', (m) => {
      Object.assign(world, { MAP: m.MAP, theme: m.theme || 'floresta', choice: m.choice || 'aleatorio', obstacles: m.obstacles, areas: m.areas || [], cfg: m.cfg || null });
      world.mapCv = buildMap(m);
      world.disp.clear();
    });
    socket.on('roster', (r) => {
      world.roster = new Map(r.map((x) => { const look = normLook(x.look); return [x.n, { ...x, look, lk: JSON.stringify(look) }]; }));
    });
    socket.on('s', (s) => {
      const prev = world.snap, now = performance.now();
      const snap = {
        st: s.st, cd: s.cd, al: s.al, f: s.f, z: s.z, rd: s.rd, tl: s.tl || 0, im: s.im || 0,
        p: s.p.map((a) => ({ n: a[0], x: a[1], y: a[2], a: a[3], hp: a[4], alive: !!a[5], kills: a[6], sw: a[7], tot: a[8] || 0, ar: a[9] || 0, sh: a[10] || 0 })),
      };
      if (prev && prev.st === 'playing') {
        const old = new Map(prev.p.map((p) => [p.n, p]));
        for (const p of snap.p) {
          const o = old.get(p.n);
          if (!o) continue;
          const f = world.fx.get(p.n) || {};
          // o próprio golpe já foi animado na hora do toque (swingLocal); ignora o eco do servidor
          if (p.sw !== o.sw && !(p.n === world.me && f.local && now - f.local < 350)) {
            f.swing = now;
            if (world.onSfx) world.onSfx('swing', p.x, p.y, p.n);
          }
          // flecha disparada (a própria já foi animada no toque)
          if (p.sh !== o.sh && !(p.n === world.me && f.localShot && now - f.localShot < 350)) {
            f.shot = now;
            if (world.onSfx) world.onSfx('bow', p.x, p.y, p.n);
          }
          if (p.ar > o.ar && p.n === world.me && world.onSfx) world.onSfx('pickup', p.x, p.y, p.n);
          if (p.hp < o.hp) f.hit = now;
          if (o.alive && !p.alive && world.onSfx) world.onSfx('death', o.x, o.y, p.n);
          world.fx.set(p.n, f);
        }
      }
      // contagem regressiva: um bipe a cada segundo e o "vai!" quando o round começa
      if (world.onSfx) {
        if (snap.st === 'countdown' && snap.cd > 0 && (!prev || prev.st !== 'countdown' || prev.cd !== snap.cd)) world.onSfx('tick', snap.cd);
        else if (snap.st === 'playing' && prev && prev.st === 'countdown') world.onSfx('go');
      }
      for (const [x, y] of s.c || []) {
        world.sparks.push({ x, y, t: now });
        if (world.onSfx) world.onSfx('clash', x, y);
      }
      world.arrows = s.b || [];
      world.pickups = s.w || [];
      world.snap = snap;
      world.snapAt = now;
    });
  }

  // Suaviza posições entre pacotes (15 Hz -> 60 fps)
  function smooth() {
    const s = world.snap;
    if (!s) return;
    const seen = new Set(), now = performance.now();
    for (const p of s.p) {
      seen.add(p.n);
      const d = world.disp.get(p.n);
      if (!d || Math.hypot(d.x - p.x, d.y - p.y) > 300) world.disp.set(p.n, { x: p.x, y: p.y, a: p.a, mv: 0 });
      else {
        const dx = p.x - d.x, dy = p.y - d.y;
        if (Math.hypot(dx, dy) > 1.5) d.mv = now;
        d.x += dx * 0.3; d.y += dy * 0.3; d.a = p.a;
      }
    }
    for (const n of world.disp.keys()) if (!seen.has(n)) world.disp.delete(n);
  }

  function player(n) {
    if (!world.snap) return null;
    const p = world.snap.p.find((q) => q.n === n);
    if (!p) return null;
    const d = world.disp.get(n) || p;
    return { ...p, x: d.x, y: d.y };
  }

  const DEF_INFO = { name: '?', color: '#fff', look: normLook({}), lk: '{}' };
  function charScale(k) { return Math.max(1.5, 2.2 / (PX * k)); } // bonecos ~25% maiores
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }

  /**
   * Desenha o mundo. W/H em pixels do canvas; (cx, cy) centro da câmera em coordenadas do mundo;
   * sc = pixels do canvas por unidade do mundo. opts: { me, dpr }
   */
  function draw(ctx, W, H, cx, cy, sc, opts = {}) {
    const { MAP, snap, roster, disp } = world;
    const T = THEMES[world.theme] || THEMES.floresta;
    const k = sc / (opts.dpr || 1); // px CSS por unidade do mundo
    const cs = charScale(k), U = PX * cs;
    const now = performance.now();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = T.out;
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(sc, 0, 0, sc, W / 2 - cx * sc, H / 2 - cy * sc);

    if (world.mapCv) {
      ctx.imageSmoothingEnabled = sc * PX < 1.5;
      ctx.drawImage(world.mapCv, 0, 0, MAP, MAP);
    }
    ctx.imageSmoothingEnabled = false;
    if (!snap) return;

    // power-ups no chão (pulsando de leve)
    for (const [x, y, kind] of world.pickups) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 250 + x);
      ctx.beginPath();
      ctx.arc(x, y, (9 + 2 * pulse) * U * 0.9, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,230,120,${0.18 + 0.17 * pulse})`; ctx.fill();
      ctx.lineWidth = U * 0.5; ctx.strokeStyle = `rgba(255,240,170,${0.5 + 0.4 * pulse})`; ctx.stroke();
      if (kind === 'bow') {
        ctx.save();
        ctx.translate(x, y - pulse * U);
        ctx.rotate(-Math.PI / 4);
        ctx.drawImage(BOW, -3.5 * U, -8.5 * U, 7 * U, 17 * U);
        ctx.drawImage(ARROW, -7 * U, -2.5 * U, 16 * U, 5 * U);
        ctx.restore();
      }
    }

    // túmulos de quem já caiu
    for (const p of snap.p) {
      if (p.alive || !(snap.st === 'playing' || snap.st === 'ended')) continue;
      const d = disp.get(p.n) || p;
      ctx.drawImage(TOMB, d.x - 5 * U, d.y - 6 * U, 10 * U, 12 * U);
    }

    // jogadores (ordenados por y para sobrepor corretamente)
    const list = [];
    for (const p of snap.p) if (p.alive) list.push({ p, d: disp.get(p.n) || p, info: roster.get(p.n) || DEF_INFO });
    list.sort((a, b) => a.d.y - b.d.y);

    // direção do golpe do próprio jogador (onde a espada vai acertar)
    const meD = list.find((e) => e.p.n === opts.me);
    if (meD && meD.p.ar > 0) { // com arco: linha da trajetória da flecha
      const L = 230, ca = Math.cos(meD.d.a), sa = Math.sin(meD.d.a);
      ctx.setLineDash([8 / k, 8 / k]);
      ctx.beginPath();
      ctx.moveTo(meD.d.x + ca * 60, meD.d.y + sa * 60);
      ctx.lineTo(meD.d.x + ca * L, meD.d.y + sa * L);
      ctx.lineWidth = 3 / k; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.stroke();
      ctx.setLineDash([]);
    } else if (meD) {
      const R = (world.cfg && world.cfg.SWORD_RANGE) || 64, A = (((world.cfg && world.cfg.SWORD_ARC) || 60) * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(meD.d.x, meD.d.y);
      ctx.arc(meD.d.x, meD.d.y, R + 10, meD.d.a - A, meD.d.a + A);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
      ctx.lineWidth = 1.5 / k; ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.stroke();
    }

    for (const { p, d, info } of list) {
      const isMe = opts.me === p.n;
      // anel na cor do jogador (identificação)
      ctx.beginPath();
      ctx.ellipse(d.x, d.y + 7.5 * U, 6.5 * U, 2.6 * U, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fill();
      ctx.globalAlpha = 0.45; ctx.fillStyle = info.color; ctx.fill(); ctx.globalAlpha = 1;
      ctx.lineWidth = U * 0.9;
      ctx.strokeStyle = info.color;
      ctx.stroke();
      if (isMe) {
        ctx.beginPath();
        ctx.ellipse(d.x, d.y + 7.5 * U, 8 * U, 3.4 * U, 0, 0, Math.PI * 2);
        ctx.lineWidth = U * 0.6; ctx.strokeStyle = '#fff'; ctx.stroke();
      }
      const f = world.fx.get(p.n) || {};
      const moving = d.mv && now - d.mv < 150;
      const frame = moving ? 1 + (Math.floor(now / 140 + p.n * 0.37) % 2) : 0;
      drawChar(ctx, d.x, d.y, d.a, info.look, info.lk, frame, U, {
        swing: f.swing && now - f.swing < SWING_MS ? (now - f.swing) / SWING_MS : undefined,
        bow: p.ar > 0 || (f.shot && now - f.shot < 250), // a última flecha ainda mostra o arco no disparo
        shot: f.shot && now - f.shot < 250 ? (now - f.shot) / 250 : undefined,
        white: f.hit && now - f.hit < 90,
      });
    }

    // flechas no ar (andam entre um pacote e outro na direção do voo)
    const aSpd = (world.cfg && world.cfg.ARROW_SPEED) || 750, adt = Math.min(0.12, (now - world.snapAt) / 1000);
    for (const [x, y, a] of world.arrows) {
      const ca = Math.cos(a), sa = Math.sin(a);
      ctx.save();
      ctx.translate(x + ca * aSpd * adt, y + sa * aSpd * adt);
      ctx.rotate(a);
      ctx.drawImage(ARROW, -12 * U, -2.5 * U, 16 * U, 5 * U);
      ctx.restore();
    }

    // nomes e vida
    const fs = 11 / k;
    ctx.font = `bold ${fs}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const { p, d, info } of list) {
      const isMe = opts.me === p.n;
      const top = d.y - 15.5 * U;
      const bw = 30 / k, bh = 3.5 / k;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(d.x - bw / 2 - 1 / k, top - bh - 1 / k, bw + 2 / k, bh + 2 / k);
      ctx.fillStyle = p.hp > 50 ? '#2ecc71' : p.hp > 25 ? '#f39c12' : '#e74c3c';
      ctx.fillRect(d.x - bw / 2, top - bh, (bw * Math.max(0, p.hp)) / 100, bh);
      const tw = ctx.measureText(info.name).width + 8 / k, th = fs + 4 / k;
      const ty = top - bh - 3 / k - th;
      roundRect(ctx, d.x - tw / 2, ty, tw, th, 4 / k);
      ctx.fillStyle = info.color;
      ctx.fill();
      ctx.lineWidth = (isMe ? 2 : 1) / k;
      ctx.strokeStyle = isMe ? '#fff' : 'rgba(0,0,0,0.7)';
      ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.fillText(info.name, d.x, ty + th / 2 + 0.5 / k);
      if (isMe) {
        const ay = ty - 4 / k - Math.abs(Math.sin(now / 250)) * 3 / k;
        ctx.beginPath(); ctx.moveTo(d.x - 5 / k, ay - 6 / k); ctx.lineTo(d.x + 5 / k, ay - 6 / k); ctx.lineTo(d.x, ay); ctx.closePath();
        ctx.fillStyle = '#fff'; ctx.fill();
      }
    }
    ctx.textBaseline = 'alphabetic';

    // faíscas dos choques de espada
    world.sparks = world.sparks.filter((sp) => now - sp.t < 450);
    for (const sp of world.sparks) {
      const t = (now - sp.t) / 450, r0 = 4 * U + t * 14 * U;
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = '#fff6c8';
      ctx.beginPath(); ctx.arc(sp.x, sp.y, (1 - t) * 7 * U, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 10; i++) {
        const an = i * 0.628 + sp.x * 0.01;
        ctx.fillStyle = i % 2 ? '#ffd23f' : '#ffffff';
        ctx.fillRect(sp.x + Math.cos(an) * r0 - U, sp.y + Math.sin(an) * r0 - U, 2 * U, 2 * U);
      }
      ctx.font = `bold ${(13 + 6 * (1 - t)) / k}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3 / k;
      ctx.strokeText('CLANG!', sp.x, sp.y - 10 * U - t * 6 * U);
      ctx.fillText('CLANG!', sp.x, sp.y - 10 * U - t * 6 * U);
      ctx.globalAlpha = 1;
    }

    // zona: escurece tudo fora do círculo
    if (snap.z) {
      const [zx, zy, zr, tx, ty, tr, , , more] = snap.z;
      ctx.beginPath();
      ctx.rect(-MAP, -MAP, MAP * 3, MAP * 3);
      ctx.arc(zx, zy, Math.max(zr, 0.1), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(110, 20, 180, 0.33)';
      ctx.fill('evenodd');
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#b36bff';
      ctx.beginPath();
      ctx.arc(zx, zy, Math.max(zr, 0.1), 0, Math.PI * 2);
      ctx.stroke();
      if (more) {
        ctx.setLineDash([24, 18]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(tr, 0.1), 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  // feed de abates com nomes coloridos (coordenadas em px CSS, alinhado à direita)
  function drawFeed(ctx, feed, right, top, lineH, font) {
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    feed.forEach((f, i) => {
      const a = f.k, mid = ' ➜ ', b = f.v;
      const wa = ctx.measureText(a).width, wm = ctx.measureText(mid).width, wb = ctx.measureText(b).width;
      const tw = wa + wm + wb, x = right - tw - 6, y = top + i * (lineH + 3);
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(x - 6, y, tw + 12, lineH);
      const cy = y + lineH / 2;
      ctx.fillStyle = f.kc || '#fff'; ctx.fillText(a, x, cy);
      ctx.fillStyle = '#ddd'; ctx.fillText(mid, x + wa, cy);
      ctx.fillStyle = f.vc || '#fff'; ctx.fillText(b, x + wa + wm, cy);
    });
    ctx.textBaseline = 'alphabetic';
  }

  function zoneText() {
    const z = world.snap && world.snap.z;
    if (!z) return '';
    if (!z[8]) return 'Final zone';
    return z[7] ? `Zone closing: ${z[6]}s` : `Zone closes in ${z[6]}s`;
  }

  return { world, attach, smooth, player, draw, drawFeed, zoneText, drawChar, avatar, normLook, randomLook, LOOK, THEMES, PX };
})();
