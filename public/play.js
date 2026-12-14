(() => {
  const socket = io({ transports: ['websocket', 'polling'] });
  BR.attach(socket);

  const $ = (id) => document.getElementById(id);
  const cv = $('cv');
  const ctx = cv.getContext('2d');
  const joinEl = $('join'), nameEl = $('name'), msgEl = $('msg'), goEl = $('go'), editEl = $('edit');
  let W = 0, H = 0, DPR = 1;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
  }
  addEventListener('resize', resize);
  resize();

  // ---------- Personalização do boneco ----------
  const LOOK = BR.LOOK;
  let look;
  try { look = JSON.parse(localStorage.getItem('br-look')); } catch (e) {}
  look = look ? BR.normLook(look) : BR.normLook(BR.randomLook());
  const saveLook = () => { try { localStorage.setItem('br-look', JSON.stringify(look)); } catch (e) {} };

  const TABS = [
    { k: 'hat', icon: '🎩', color: 'hatC' },
    { k: 'hair', icon: '💇', color: 'hairC' },
    { k: 'skin', icon: '✋' },
    { k: 'shirt', icon: '👕', color: 'shirtC' },
    { k: 'pants', icon: '👖', color: 'pantsC' },
    { k: 'shoes', icon: '👟' },
    { k: 'acc', icon: '🕶️' },
    { k: 'back', icon: '🎒', facing: 1 },
  ];
  let tab = 0;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function renderTabs() {
    $('tabs').innerHTML = TABS.map((t, i) => `<button class="tab ${i === tab ? 'on' : ''}" data-t="${i}" title="${LOOK[t.k].label}">${t.icon}</button>`).join('');
  }
  function renderPanel() {
    const t = TABS[tab], def = LOOK[t.k];
    $('tabname').textContent = def.label;
    let html = '';
    if (def.items) {
      html += '<div class="items">' + def.items.map((name, i) => {
        const img = BR.avatar({ ...look, [t.k]: i }, t.facing || 0);
        return `<button class="item ${look[t.k] === i ? 'on' : ''}" data-i="${i}"><img src="${img}" alt=""><span>${esc(name)}</span></button>`;
      }).join('') + '</div>';
    }
    const ck = t.color || (def.colors ? t.k : null);
    if (ck) {
      html += '<div class="sw">' + LOOK[ck].colors.map((c, i) =>
        `<button class="swc ${look[ck] === i ? 'on' : ''}" data-c="${i}" style="background:${c}"></button>`).join('') + '</div>';
    }
    $('opts').innerHTML = html;
  }
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    tab = +b.dataset.t;
    pvFacing = TABS[tab].facing === 1 ? 2 : 0;
    pvManual = performance.now();
    renderTabs(); renderPanel();
  });
  $('opts').addEventListener('click', (e) => {
    const t = TABS[tab];
    const it = e.target.closest('[data-i]'), sw = e.target.closest('[data-c]');
    if (it) look[t.k] = +it.dataset.i;
    else if (sw) look[t.color || t.k] = +sw.dataset.c;
    else return;
    saveLook();
    renderPanel();
  });
  $('rand').onclick = () => { look = BR.normLook(BR.randomLook()); saveLook(); renderPanel(); };

  // prévia animada: gira sozinha, ou fica na direção escolhida por alguns segundos
  const pv = $('pv'), pctx = pv.getContext('2d');
  const FACES = [Math.PI / 2, 0, -Math.PI / 2, Math.PI]; // frente, direita, costas, esquerda
  let pvFacing = 0, pvManual = 0;
  $('rot').onclick = () => { pvFacing = (pvFacing + 1) % 4; pvManual = performance.now(); };
  function drawPreview(now) {
    if (now - pvManual > 4000 && Math.floor(now / 1600) !== Math.floor((now - 17) / 1600)) pvFacing = (pvFacing + 1) % 4;
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.imageSmoothingEnabled = false;
    pctx.fillStyle = '#2c4a2e'; pctx.fillRect(0, 0, pv.width, pv.height);
    pctx.fillStyle = '#244026';
    for (let i = 0; i < 12; i++) pctx.fillRect((i * 7) % 26, (i * 11) % 28, 1, 1);
    pctx.fillStyle = 'rgba(0,0,0,.3)'; pctx.fillRect(7, 23, 12, 2); pctx.fillRect(8, 22, 10, 4);
    const frame = 1 + (Math.floor(now / 180) % 2);
    BR.drawChar(pctx, 13, 17, FACES[pvFacing], look, JSON.stringify(look), frame, 1);
  }

  renderTabs(); renderPanel();

  // ---------- Entrar / editar ----------
  let myN = null, myName = '', deadInfo = null, endInfo = null, roundInfo = null, editing = false;
  try { nameEl.value = localStorage.getItem('br-name') || ''; } catch (e) {}
  // sessão: vem do QR Code (?room=CODE); sem ela, o jogador digita o código mostrado no telão
  const roomEl = $('room');
  const normRoom = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  let room = normRoom(new URLSearchParams(location.search).get('room'));
  if (room) { roomEl.value = room; roomEl.classList.add('hidden'); }
  // volta para a tela de entrada (sessão não existe mais, etc.)
  function backToJoin(text) {
    myN = null; BR.world.me = null; editing = false;
    joinEl.classList.remove('edit');
    goEl.textContent = 'JOIN';
    roomEl.classList.remove('hidden');
    joinEl.style.display = 'flex';
    msgEl.textContent = text;
  }

  function openEditor() {
    editing = true;
    joinEl.classList.add('edit');
    goEl.textContent = 'SAVE';
    joinEl.style.display = 'flex';
    renderPanel();
  }
  editEl.onclick = openEditor;

  goEl.onclick = () => {
    if (editing) {
      socket.emit('look', look);
      editing = false;
      joinEl.style.display = 'none';
      return;
    }
    room = normRoom(roomEl.value);
    if (!room) { msgEl.textContent = 'Enter the session code shown on the host screen.'; roomEl.classList.remove('hidden'); return; }
    myName = nameEl.value.trim().slice(0, 14) || 'Player';
    try { localStorage.setItem('br-name', myName); } catch (e) {}
    msgEl.textContent = '';
    socket.emit('join', { name: myName, look, room });
    // tela cheia + paisagem (ignorado onde não houver suporte, ex.: iPhone)
    const el = document.documentElement;
    const fs = el.requestFullscreen || el.webkitRequestFullscreen;
    if (fs) Promise.resolve(fs.call(el)).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {});
  };
  socket.on('welcome', (d) => {
    myN = d.n; BR.world.me = d.n; if (d.name) myName = d.name; joinEl.style.display = 'none';
    if (d.room && new URLSearchParams(location.search).get('room') !== d.room) history.replaceState(null, '', `/play?room=${d.room}`);
  });
  socket.on('no-room', () => backToJoin('Session not found. Scan the QR code on the host screen again.'));
  socket.on('room-closed', () => backToJoin('This session has ended. Scan the QR code of a new session.'));
  socket.on('full', () => { msgEl.textContent = 'Room is full. Wait for the next match.'; });
  socket.on('connect', () => { if (myName && myN !== null) socket.emit('join', { name: myName, look, room }); }); // reconexão
  socket.on('map', () => { deadInfo = null; endInfo = null; });
  socket.on('round-end', (d) => { roundInfo = d; });
  socket.on('dead', (d) => { deadInfo = d; navigator.vibrate && navigator.vibrate(300); });
  socket.on('ended', (d) => {
    endInfo = d;
    if (d.winner) SFX.victory(d.wn === myN ? 1 : 0.6); // todos ouvem a fanfarra; o campeão mais alto
  });

  // ---------- sons ----------
  // Golpes e choques de outros jogadores soam mais baixo quanto mais longe da câmera (e no lado certo).
  SFX.bindButton($('snd'));
  SFX.setMusicVolume(0.35); // no celular a música fica mais baixa que no telão
  const ear = { x: 0, y: 0 };
  BR.world.onSfx = (type, x, y, n) => {
    if (type === 'tick') return SFX.tick(x);
    if (type === 'go') return SFX.go();
    if ((type === 'swing' || type === 'bow') && n === myN) return; // o próprio golpe/tiro já tocou na hora do toque
    if (type === 'pickup') return SFX.pickup();
    if (type === 'death' && n === myN) return SFX.death(1, 0); // a sua morte sempre toca alto e no centro
    const dx = x - ear.x, dy = y - ear.y, vol = Math.max(0, 1 - Math.hypot(dx, dy) / 650);
    const pan = Math.max(-1, Math.min(1, dx / 400));
    if (type === 'clash') SFX.clash(Math.min(1, vol * 1.2), pan);
    else if (type === 'death') SFX.death(Math.min(1, vol * 1.1), pan);
    else if (type === 'bow') SFX.bow(vol * 0.8, pan);
    else SFX.swing(vol * 0.7, pan);
  };

  // ---------- Controles: joystick de movimento (esquerda) + botão de golpe (direita) ----------
  // O personagem fica virado para onde anda; o golpe sai para esse lado.
  const STICK_R = 60;
  const stick = { id: null };
  let atk = 0, atkFx = 0; // atk: contador de toques no botão (cada toque = um golpe)
  const BTN_R = 50;
  const btnPos = () => ({ x: W - 95, y: H - 105 });

  let lastLocalSwing = 0;
  function attack() {
    if (myN === null) return;
    atk = (atk + 1) & 255;
    const now = performance.now();
    atkFx = now;
    sendInput(true); // envia na hora, sem esperar o próximo ciclo
    // anima o golpe (ou o tiro de arco) na hora, sem esperar o servidor, se a arma já estiver pronta
    const w = BR.world, s = w.snap, cfg = w.cfg || {};
    const mine = s && s.st === 'playing' ? s.p.find((p) => p.n === myN && p.alive) : null;
    const bow = mine && mine.ar > 0;
    const cd = (bow ? cfg.BOW_CD || 0.55 : cfg.SWING_CD || 0.22) * 1000;
    if (mine && now - lastLocalSwing >= cd) {
      lastLocalSwing = now;
      const f = w.fx.get(myN) || {};
      if (bow) { f.shot = now; f.localShot = now; SFX.bow(1, 0); }
      else { f.swing = now; f.local = now; SFX.swing(1, 0); }
      w.fx.set(myN, f);
    }
  }

  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (e.pointerType === 'mouse') { attack(); return; } // no PC: clique golpeia
    if (e.clientX >= W / 2) { attack(); return; }       // qualquer toque no lado direito golpeia
    if (stick.id !== null) return;
    stick.id = e.pointerId; stick.ox = stick.x = e.clientX; stick.oy = stick.y = e.clientY;
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
  });
  cv.addEventListener('pointermove', (e) => { if (stick.id === e.pointerId) { stick.x = e.clientX; stick.y = e.clientY; } });
  const release = (e) => { if (stick.id === e.pointerId) stick.id = null; };
  cv.addEventListener('pointerup', release);
  cv.addEventListener('pointercancel', release);
  addEventListener('contextmenu', (e) => e.preventDefault());

  function stickVec() {
    if (stick.id === null) return [0, 0];
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy, d = Math.hypot(dx, dy);
    if (d < 4) return [0, 0];
    const m = Math.min(d, STICK_R) / STICK_R;
    return [dx / d * m, dy / d * m];
  }

  // Teclado para testar no PC: WASD/setas movem; Espaço, J ou clique golpeiam
  const keys = new Set();
  addEventListener('keydown', (e) => {
    if (e.target === nameEl) return;
    const k = e.key.toLowerCase();
    if ((k === ' ' || k === 'j' || k === 'k') && !e.repeat) { e.preventDefault(); attack(); return; }
    keys.add(k);
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

  // ---------- Envio de comandos (20 Hz) ----------
  let last = '', lastSent = 0;
  const curIn = { mx: 0, my: 0 }; // último comando, usado na predição local
  function sendInput(force) {
    if (myN === null) return;
    let [mx, my] = stickVec();
    const kx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    const ky = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    if (kx || ky) { mx = kx; my = ky; }
    Object.assign(curIn, { mx, my });
    const arr = [Math.round(mx * 100) / 100, Math.round(my * 100) / 100, atk];
    const key = arr.join(',');
    const now = Date.now();
    if (force || key !== last || now - lastSent > 300) { socket.emit('i', arr); last = key; lastSent = now; }
  }
  setInterval(() => sendInput(false), 50);

  // ---------- Desenho ----------
  let editShown = false;
  function frame(now) {
    requestAnimationFrame(frame);
    if (joinEl.style.display !== 'none') { drawPreview(now); }
    BR.smooth();
    predict(now);
    const w = BR.world, s = w.snap;
    const me = myN !== null ? BR.player(myN) : null;

    // câmera: eu, ou (morto) quem ainda está vivo
    let cam = me && me.alive ? me : null, watching = null;
    if (!cam && s) {
      const alive = s.p.filter((p) => p.alive).sort((a, b) => b.kills - a.kills)[0];
      if (alive) { cam = BR.player(alive.n); watching = w.roster.get(alive.n); }
    }
    const cx = cam ? cam.x : w.MAP / 2, cy = cam ? cam.y : w.MAP / 2;
    ear.x = cx; ear.y = cy;
    const sc = (Math.min(W, H) / 500) * DPR; // câmera mais próxima: mapa e bonecos maiores
    BR.draw(ctx, cv.width, cv.height, cx, cy, sc, { me: myN, dpr: DPR });

    // HUD em pixels CSS
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (myN === null) return;
    const inMatch = !!(s && s.p.some((p) => p.n === myN));
    const canEdit = !(inMatch && s && (s.st === 'playing' || s.st === 'countdown' || s.st === 'intermission'));
    if (editing && !canEdit) goEl.onclick(); // a partida começou: fecha o editor
    if (canEdit !== editShown) { editShown = canEdit; editEl.style.display = canEdit ? 'block' : 'none'; }
    drawSticks(me && me.alive ? me.ar : 0);
    if (!s) return;

    ctx.textAlign = 'left';
    ctx.font = 'bold 15px system-ui, sans-serif';

    const fmt = (t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    const rd = s.rd; // [round, total de rounds]
    const myRow = s.p.find((p) => p.n === myN);
    if (me) {
      // vida, abates (round e total) e posição no ranking geral
      const bw = Math.min(300, W * 0.45);
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(W / 2 - bw / 2 - 4, H - 38, bw + 8, 30);
      ctx.fillStyle = me.hp > 50 ? '#2ecc71' : me.hp > 25 ? '#f39c12' : '#e74c3c';
      ctx.fillRect(W / 2 - bw / 2, H - 34, bw * Math.max(0, me.hp) / 100, 22);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      const rank = 1 + s.p.filter((p) => p.tot > me.tot).length;
      ctx.fillText(`${me.ar > 0 ? `🏹 ${me.ar}   ` : ''}⚔️ ${me.kills} this round   Σ ${me.tot} total   🏅 #${rank}`, W / 2, H - 17);
    }

    // topo: round, tempo, vivos, zona
    const theme = BR.THEMES[w.theme];
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.fillRect(W / 2 - 140, 6, 280, 46);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px system-ui, sans-serif';
    const head = rd ? `${rd[2] ? '⚔️ TIEBREAKER' : `Round ${rd[0]}/${rd[1]}`}  ·  ⏱ ${fmt(s.tl)}  ·  Alive: ${s.al}` : `Alive: ${s.al}  ·  ${theme ? theme.icon + ' ' + theme.name : ''}`;
    ctx.fillStyle = s.st === 'playing' && s.tl <= 10 ? '#ff6b6b' : '#fff';
    ctx.fillText(head, W / 2, 25);
    ctx.fillStyle = '#fff';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(rd && theme ? `${theme.icon} ${theme.name} · ${BR.zoneText()}` : BR.zoneText(), W / 2, 44);

    BR.drawFeed(ctx, s.f, W - 8, 8, 20, '13px system-ui, sans-serif');

    drawMinimap(me);

    // telas de estado
    const mapLine = theme ? `Map: ${theme.icon} ${theme.name} — ${theme.tip}` : '';
    const roundTxt = rd ? (rd[2] ? '⚔️ Tiebreaker round!' : `Round ${rd[0]} of ${rd[1]}`) : '';
    const lastRound = rd && rd[0] >= rd[1];
    if (s.st === 'intermission' && roundInfo) {
      const pos = roundInfo.totals.findIndex((r) => r.n === myN);
      const mine = myRow ? myRow.tot : 0;
      if (roundInfo.tie) {
        const names = roundInfo.tie.map((t) => t.name).join(' × ');
        const inTie = roundInfo.tie.some((t) => t.n === myN);
        board(roundInfo.wasTie ? 'Tied again!' : `Tie for 1st place with ${roundInfo.tie[0].kills} kill${roundInfo.tie[0].kills === 1 ? '' : 's'}!`,
          `${inTie ? 'You are in the tiebreaker! ' : ''}Tiebreaker: ${names} · starts in ${s.im}s`, roundInfo.totals);
      } else {
        board(`End of round ${roundInfo.round}/${roundInfo.rounds}`,
          `You: ${mine} kill${mine === 1 ? '' : 's'} total${pos >= 0 ? ` (#${pos + 1})` : ''} · next round in ${s.im}s`,
          roundInfo.totals);
      }
    } else if (s.st === 'ended' && endInfo) {
      const won = endInfo.wn != null && endInfo.wn === myN;
      const pos = endInfo.ranking.findIndex((r) => r.n === myN);
      const mine = pos >= 0 ? endInfo.ranking[pos].kills : myRow ? myRow.tot : 0;
      board(won ? `🏆 VICTORY! ${endInfo.wk} kills total` : `🏆 ${endInfo.winner || 'Nobody'} won with ${endInfo.wk} kills`,
        `${endInfo.tiebreaks ? 'Decided by tiebreaker · ' : ''}You: ${mine} kill${mine === 1 ? '' : 's'}${pos >= 0 ? ` · #${pos + 1}` : ''} · waiting for the host`, endInfo.ranking);
    } else if (s.st === 'lobby' || (!inMatch && s.st !== 'ended')) {
      const tieOn = rd && rd[2];
      banner(s.st === 'lobby' ? 'Waiting for the host to start…' : tieOn ? '⚔️ Tiebreaker in progress' : 'Match in progress',
        s.st === 'lobby' ? `${w.roster.size} player(s) in the room · ${mapLine}` : tieOn ? 'Watching the fight for 1st place' : 'You join next round', tieOn);
    } else if (s.st === 'countdown') {
      banner(String(s.cd), `${roundTxt}${roundTxt ? ' · ' : ''}${mapLine || 'Get ready!'}`);
    } else if (deadInfo && s.st === 'playing') {
      banner(`Eliminated by ${deadInfo.by}`, `${rd && rd[2] ? 'Tiebreaker' : lastRound ? 'Last round' : 'Back next round'} — watching${watching ? ' ' + watching.name : ''}…`, true);
    }
  }

  // painel com título, subtítulo e o ranking (soma de abates)
  function board(title, sub, rows) {
    const list = (rows || []).slice(0, 5);
    const h = 86 + list.length * 22, y = Math.max(56, H / 2 - h / 2);
    ctx.fillStyle = 'rgba(0,0,0,.72)';
    ctx.fillRect(0, y, W, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(title, W / 2, y + 34, W - 20);
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillStyle = '#ddd';
    ctx.fillText(sub, W / 2, y + 58, W - 20);
    ctx.font = 'bold 15px system-ui, sans-serif';
    list.forEach((r, i) => {
      ctx.fillStyle = r.n === myN ? '#f1c40f' : r.color || '#fff';
      ctx.fillText(`${i + 1}. ${r.name} — ${r.kills} kill${r.kills === 1 ? '' : 's'}`, W / 2, y + 84 + i * 22);
    });
  }

  // ---------- Predição local ----------
  // O próprio boneco anda na hora (sem esperar o servidor) e é puxado aos poucos para a posição oficial.
  let pred = null, lastT = 0;
  function pushOut(p, o, R) {
    const nx = Math.max(o.x, Math.min(p.x, o.x + o.w)), ny = Math.max(o.y, Math.min(p.y, o.y + o.h));
    const dx = p.x - nx, dy = p.y - ny, d2 = dx * dx + dy * dy;
    if (d2 >= R * R) return;
    if (d2 === 0) {
      const l = p.x - o.x, r = o.x + o.w - p.x, t = p.y - o.y, b = o.y + o.h - p.y, m = Math.min(l, r, t, b);
      if (m === l) p.x = o.x - R; else if (m === r) p.x = o.x + o.w + R; else if (m === t) p.y = o.y - R; else p.y = o.y + o.h + R;
      return;
    }
    const d = Math.sqrt(d2);
    p.x = nx + (dx / d) * R; p.y = ny + (dy / d) * R;
  }
  function predict(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const w = BR.world, s = w.snap, cfg = w.cfg;
    const srv = s && myN !== null && s.st === 'playing' ? s.p.find((p) => p.n === myN && p.alive) : null;
    if (!srv || !cfg) { pred = null; return; }
    if (!pred) pred = { x: srv.x, y: srv.y };
    let { mx, my } = curIn;
    const m = Math.hypot(mx, my);
    if (m > 1) { mx /= m; my /= m; }
    const R = cfg.P_R;
    const wet = w.areas.some((a) => a.k === 'water' && Math.hypot(pred.x - a.x, pred.y - a.y) < a.r - 6);
    const spd = cfg.SPEED * (wet ? cfg.WATER_SLOW : 1);
    pred.x = Math.max(R, Math.min(w.MAP - R, pred.x + mx * spd * dt));
    pred.y = Math.max(R, Math.min(w.MAP - R, pred.y + my * spd * dt));
    for (const o of w.obstacles) pushOut(pred, o, R);
    // correção suave em direção ao servidor (que é quem manda)
    const ex = srv.x - pred.x, ey = srv.y - pred.y, e = Math.hypot(ex, ey);
    if (e > 200) { pred.x = srv.x; pred.y = srv.y; }
    else if (e > 16) { const k = Math.min(1, dt * 6); pred.x += ex * k; pred.y += ey * k; }
    const d = w.disp.get(myN);
    if (d) {
      d.x = pred.x; d.y = pred.y;
      if (m > 0.2) d.a = Math.atan2(my, mx);
      if (m > 0.1) d.mv = now;
    }
  }

  function banner(title, sub, small) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    const y = small ? H * 0.22 : H / 2 - 50;
    ctx.fillRect(0, y, W, 90);
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${small ? 24 : 34}px system-ui, sans-serif`;
    ctx.fillText(title, W / 2, y + 42);
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillStyle = '#ddd';
    ctx.fillText(sub, W / 2, y + 70, W - 20);
  }

  function drawSticks(arrows) {
    // joystick de movimento
    let ox, oy, x, y;
    if (stick.id === null) { ox = x = 90; oy = y = H - 100; ctx.globalAlpha = 0.25; }
    else {
      ox = stick.ox; oy = stick.oy;
      const dx = stick.x - ox, dy = stick.y - oy, d = Math.hypot(dx, dy), m = Math.min(d, STICK_R);
      x = ox + (d ? dx / d * m : 0); y = oy + (d ? dy / d * m : 0);
      ctx.globalAlpha = 0.5;
    }
    ctx.beginPath(); ctx.arc(ox, oy, STICK_R, 0, Math.PI * 2);
    ctx.fillStyle = '#000'; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    // botão de golpe
    const b = btnPos(), pressed = performance.now() - atkFx < 150;
    ctx.globalAlpha = pressed ? 0.85 : 0.45;
    ctx.beginPath(); ctx.arc(b.x, b.y, pressed ? BTN_R - 4 : BTN_R, 0, Math.PI * 2);
    ctx.fillStyle = pressed ? '#f1c40f' : arrows > 0 ? '#2e86c1' : '#c0392b'; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.font = '34px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(arrows > 0 ? '🏹' : '⚔️', b.x, b.y + 2);
    if (arrows > 0) { // flechas restantes
      ctx.beginPath(); ctx.arc(b.x + BTN_R * 0.7, b.y - BTN_R * 0.7, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#f1c40f'; ctx.fill();
      ctx.fillStyle = '#000'; ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillText(String(arrows), b.x + BTN_R * 0.7, b.y - BTN_R * 0.7 + 1);
    }
    ctx.textBaseline = 'alphabetic';
  }

  function drawMinimap(me) {
    const w = BR.world, s = w.snap, size = Math.min(110, Math.min(W, H) * 0.28), x0 = 8, y0 = 8, k = size / w.MAP;
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(x0, y0, size, size);
    if (w.mapCv) {
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = 0.85;
      ctx.drawImage(w.mapCv, x0, y0, size, size);
      ctx.globalAlpha = 1;
    }
    if (s.z) {
      const [zx, zy, zr, tx, ty, tr, , , more] = s.z;
      ctx.strokeStyle = '#b36bff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x0 + zx * k, y0 + zy * k, zr * k, 0, Math.PI * 2); ctx.stroke();
      if (more) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x0 + tx * k, y0 + ty * k, tr * k, 0, Math.PI * 2); ctx.stroke(); }
    }
    if (me && me.alive) {
      const info = w.roster.get(myN);
      ctx.fillStyle = info ? info.color : '#fff';
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x0 + me.x * k, y0 + me.y * k, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.strokeRect(x0, y0, size, size);
  }

  requestAnimationFrame(frame);
})();
