(() => {
  const socket = io({ transports: ['websocket', 'polling'] });
  BR.attach(socket);
  const $ = (id) => document.getElementById(id);
  let isHost = false, ended = null, roundInfo = null;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));


  // ---------- seleção de mapa ----------
  const MAPS = [['aleatorio', '🎲', 'Random'], ...Object.entries(BR.THEMES).map(([id, t]) => [id, t.icon, t.name])];
  $('maps').innerHTML = MAPS.map(([id, icon, name]) => `<button data-m="${id}">${icon} ${name}</button>`).join('');
  $('maps').addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (b && isHost) socket.emit('pick-map', b.dataset.m);
  });
  function markMap() {
    for (const b of $('maps').children) b.classList.toggle('on', b.dataset.m === BR.world.choice);
  }

  // ---------- sessão ----------
  // Cada tela de host cria a própria sessão. O código e o token ficam na aba (sessionStorage),
  // então recarregar a página retoma a mesma sessão; outra aba/PC cria uma sessão nova.
  let session = null;
  try { session = JSON.parse(sessionStorage.getItem('br-session')); } catch (e) {}

  // Só existe quando esta aba foi aberta pelo handoff da votação do gamepoolhub
  // (window.open(gameUrl + '?hubOrigin=...')). Serve para avisar o hub da URL de entrada
  // da sessão criada, assim quem votou é redirecionado direto, sem escanear outro QR Code.
  // Numa visita normal, direto no jogo, não existe.
  const hubOrigin = new URLSearchParams(location.search).get('hubOrigin');
  let hubNotified = false;
  function notifyHub(code, joinUrl) {
    if (!hubOrigin || hubNotified || !window.opener) return;
    hubNotified = true;
    try { window.opener.postMessage({ type: 'GAMEPOOLHUB_ROOM_CREATED', roomCode: code, joinUrl }, hubOrigin); } catch (e) {}
  }

  socket.on('connect', () => socket.emit('host', session || {}));
  socket.on('host-ok', (d) => {
    isHost = true;
    const changed = !session || session.code !== d.code;
    session = d;
    try { sessionStorage.setItem('br-session', JSON.stringify(d)); } catch (e) {}
    if (changed || !$('qrimg').getAttribute('src')) {
      const q = `?room=${encodeURIComponent(d.code)}`;
      $('qrimg').src = `/qr.svg${q}`;
      $('code').textContent = `Session ${d.code}`;
      fetch(`/join-url${q}`).then((r) => r.json())
        .then((j) => { $('url').textContent = j.url; notifyHub(d.code, j.url); })
        .catch(() => notifyHub(d.code, `${location.origin}/play${q}`));
    }
  });
  socket.on('host-replaced', () => { isHost = false; $('status').textContent = 'This session was opened in another tab'; });
  socket.on('server-full', () => { $('status').textContent = 'Server is full. Try again in a few minutes.'; });
  socket.on('map', () => { ended = null; markMap(); });

  // ---------- sons ----------
  // O telão mostra o mapa inteiro: todos os golpes tocam (com limite por segundo) e o pan segue a posição x.
  SFX.bindButton($('snd'));
  let swingSlot = 0;
  BR.world.onSfx = (type, x) => {
    const pan = (x / BR.world.MAP - 0.5) * 1.4, now = performance.now();
    if (type === 'tick') SFX.tick(x);
    else if (type === 'go') SFX.go();
    else if (type === 'clash') SFX.clash(0.9, pan);
    else if (type === 'death') SFX.death(0.85, pan);
    else if (type === 'bow') SFX.bow(0.5, pan);
    else if (type === 'pickup') return;
    else if (now - swingSlot > 70) { swingSlot = now; SFX.swing(0.45, pan); }
  };
  const list = (title, rows) => `<b>${title}</b><ol>` + rows.map((r) => `<li>${esc(r.name)} — ${r.kills} kill(s)</li>`).join('') + '</ol>';
  socket.on('round-end', (d) => {
    roundInfo = d;
    $('rank').innerHTML = list(d.tie ? `Tie! Tiebreaker: ${d.tie.map((t) => esc(t.name)).join(' × ')}` : `Standings after round ${d.round}/${d.rounds} (total)`, d.totals);
  });
  socket.on('ended', (d) => {
    ended = d;
    if (d.winner) SFX.victory(1);
    $('rank').innerHTML = list(`🏆 ${esc(d.winner || 'Nobody')} won with ${d.wk} kill(s) — total over ${d.rounds} round(s)${d.tiebreaks ? ' + tiebreaker' : ''}`, d.ranking);
  });
  socket.on('roster', (r) => {
    $('count').textContent = r.length;
    $('list').innerHTML = r.map((p) =>
      `<span class="chip ${p.inMatch ? '' : 'wait'}" style="background:${p.color}"><img src="${BR.avatar(p.look)}" alt="">${esc(p.name)}</span>`).join('');
  });

  $('start').onclick = () => socket.emit('start', { rounds: +$('rounds').value, dur: +$('dur').value });
  $('stop').onclick = () => socket.emit('stop');
  const fmt = (t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  // painel central com título, subtítulo e ranking
  function board(ctx, w, h, title, sub, rows) {
    const list = (rows || []).slice(0, 8), bh = 120 + list.length * 30, y = h / 2 - bh / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.75)'; ctx.fillRect(0, y, w, bh);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 44px system-ui, sans-serif'; ctx.fillText(title, w / 2, y + 52, w - 20);
    ctx.fillStyle = '#ddd'; ctx.font = '18px system-ui, sans-serif'; ctx.fillText(sub, w / 2, y + 84, w - 20);
    ctx.font = 'bold 20px system-ui, sans-serif';
    list.forEach((r, i) => { ctx.fillStyle = r.color || '#fff'; ctx.fillText(`${i + 1}. ${r.name} — ${r.kills}`, w / 2, y + 120 + i * 30); });
  }

  // botões e textos do painel (usados nas duas telas)
  function updatePanel(s) {
    if (!s) return;
    const W = BR.world;
    const n = W.roster.size;
    const busy = s.st === 'countdown' || s.st === 'playing' || s.st === 'intermission';
    $('start').disabled = !isHost || n < 2 || busy;
    $('rounds').disabled = $('dur').disabled = !isHost || busy;
    $('stop').style.display = isHost && busy ? 'block' : 'none';
    for (const b of $('maps').children) b.disabled = !isHost || busy;
    $('start').textContent = s.st === 'ended' ? 'New match' : 'Start match';
    $('status').textContent =
      s.st === 'lobby' ? (n < 2 ? 'Scan the QR code to join (min. 2)' : 'Ready to start!') :
      s.st === 'countdown' ? `Starting in ${s.cd}…` :
      s.st === 'playing' ? `In game — ${s.al} alive` :
      s.st === 'intermission' ? `Break — next round in ${s.im}s` : 'Match over';
    if (s.rd && s.rd[2] && s.st === 'playing') $('status').textContent = `Tiebreaker — ${s.al} alive`;
  }

  const cv = $('cv'), ctx = cv.getContext('2d');
  function frame() {
    requestAnimationFrame(frame);
    const DPR = Math.min(devicePixelRatio || 1, 2);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * DPR) || cv.height !== Math.round(h * DPR)) { cv.width = Math.round(w * DPR); cv.height = Math.round(h * DPR); }
    BR.smooth();
    const W = BR.world, s = W.snap;
    // fora da partida (sala de espera / fim): sem mapa, QR Code e jogadores em tela cheia
    const lobbyView = !s || s.st === 'lobby' || s.st === 'ended';
    if (document.body.classList.contains('lobby') !== lobbyView) document.body.classList.toggle('lobby', lobbyView);
    if (lobbyView) { updatePanel(s); return; }
    const sc = (Math.min(w, h) / (W.MAP + 100)) * DPR;
    BR.draw(ctx, cv.width, cv.height, W.MAP / 2, W.MAP / 2, sc, { dpr: DPR });

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const theme = BR.THEMES[W.theme];
    if (s) {
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(10, 10, 250, s.rd ? 104 : 80);
      let y = 33;
      if (s.rd) {
        ctx.fillStyle = s.st === 'playing' && s.tl <= 10 ? '#ff6b6b' : '#f1c40f';
        ctx.font = 'bold 20px system-ui, sans-serif';
        ctx.fillText(`${s.rd[2] ? '⚔️ TIEBREAKER' : `Round ${s.rd[0]}/${s.rd[1]}`}  ⏱ ${fmt(s.tl)}`, 20, y);
        y += 24;
      }
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText(`Alive: ${s.al}`, 20, y);
      ctx.font = '15px system-ui, sans-serif';
      ctx.fillText(BR.zoneText(), 20, y + 22);
      if (theme) ctx.fillText(`Map: ${theme.icon} ${theme.name}`, 20, y + 45);
      BR.drawFeed(ctx, s.f, w - 10, 10, 24, 'bold 15px system-ui, sans-serif');
      // placar ao vivo: soma de abates de todos os rounds (+ abates neste round)
      if (s.st === 'playing' || s.st === 'countdown') {
        const top = s.p.slice().sort((a, b) => b.tot - a.tot || b.kills - a.kills).slice(0, 8);
        const y0 = s.rd ? 124 : 100;
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(0,0,0,.55)';
        ctx.fillRect(10, y0, 250, 50 + top.length * 24);
        ctx.fillStyle = '#f1c40f';
        ctx.font = 'bold 16px system-ui, sans-serif';
        ctx.fillText('⚔️ Kills (total · round)', 20, y0 + 22);
        ctx.font = 'bold 15px system-ui, sans-serif';
        top.forEach((p, i) => {
          const info = W.roster.get(p.n) || { name: '?', color: '#fff' };
          const ly = y0 + 46 + i * 24;
          ctx.fillStyle = p.alive ? info.color : '#888';
          ctx.fillText(`${i + 1}. ${info.name}${p.alive ? '' : ' ✝'}`, 20, ly);
          ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.fillText(`${p.tot} · +${p.kills}`, 250, ly); ctx.textAlign = 'left';
        });
      }
      if (s.st === 'countdown') {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, h / 2 - 70, w, 140);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 56px system-ui, sans-serif';
        ctx.fillText(String(s.cd), w / 2, h / 2 + 5);
        if (s.rd) { ctx.font = 'bold 22px system-ui, sans-serif'; ctx.fillText(`${s.rd[2] ? '⚔️ Tiebreaker round' : `Round ${s.rd[0]} of ${s.rd[1]}`} · ${fmt(s.tl)}`, w / 2, h / 2 + 45); }
      } else if (s.st === 'intermission' && roundInfo) {
        if (roundInfo.tie) board(ctx, w, h, roundInfo.wasTie ? 'Tied again!' : `Tie for 1st place with ${roundInfo.tie[0].kills} kill${roundInfo.tie[0].kills === 1 ? '' : 's'}!`,
          `Tiebreaker round: ${roundInfo.tie.map((t) => t.name).join(' × ')} · starts in ${s.im}s`, roundInfo.totals);
        else board(ctx, w, h, `End of round ${roundInfo.round}/${roundInfo.rounds}`, `Total kills so far · next round in ${s.im}s`, roundInfo.totals);
      } else if (s.st === 'ended' && ended) {
        board(ctx, w, h, `🏆 ${ended.winner || 'Nobody'} — ${ended.wk} kills`, `Winner by total kills over ${ended.rounds} round(s)${ended.tiebreaks ? ` + ${ended.tiebreaks} tiebreaker(s)` : ''}`, ended.ranking);
      }
      updatePanel(s);
    }
  }
  requestAnimationFrame(frame);
})();
