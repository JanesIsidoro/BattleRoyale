(() => {
  const socket = io({ transports: ['websocket', 'polling'] });
  BR.attach(socket);
  const key = new URLSearchParams(location.search).get('key') || '';
  const $ = (id) => document.getElementById(id);
  let isHost = false, ended = null, roundInfo = null;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  fetch('/join-url').then((r) => r.json()).then((d) => { $('url').textContent = d.url; }).catch(() => {});

  // ---------- seleção de mapa ----------
  const MAPS = [['aleatorio', '🎲', 'Aleatório'], ...Object.entries(BR.THEMES).map(([id, t]) => [id, t.icon, t.name])];
  $('maps').innerHTML = MAPS.map(([id, icon, name]) => `<button data-m="${id}">${icon} ${name}</button>`).join('');
  $('maps').addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (b && isHost) socket.emit('pick-map', b.dataset.m);
  });
  function markMap() {
    for (const b of $('maps').children) b.classList.toggle('on', b.dataset.m === BR.world.choice);
  }

  socket.on('connect', () => socket.emit('host', key));
  socket.on('host-ok', () => { isHost = true; });
  socket.on('host-denied', () => { isHost = false; $('status').textContent = 'Modo espectador (chave inválida)'; });
  socket.on('map', () => { ended = null; markMap(); });
  const list = (title, rows) => `<b>${title}</b><ol>` + rows.map((r) => `<li>${esc(r.name)} — ${r.kills} abate(s)</li>`).join('') + '</ol>';
  socket.on('round-end', (d) => {
    roundInfo = d;
    $('rank').innerHTML = list(d.tie ? `Empate! Desempate: ${d.tie.map((t) => esc(t.name)).join(' × ')}` : `Placar após o round ${d.round}/${d.rounds} (soma)`, d.totals);
  });
  socket.on('ended', (d) => {
    ended = d;
    $('rank').innerHTML = list(`🏆 ${esc(d.winner || 'Ninguém')} venceu com ${d.wk} abate(s) — soma de ${d.rounds} round(s)${d.tiebreaks ? ' + desempate' : ''}`, d.ranking);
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
    $('start').textContent = s.st === 'ended' ? 'Nova partida' : 'Iniciar partida';
    $('status').textContent =
      s.st === 'lobby' ? (n < 2 ? 'Escaneie o QR Code para entrar (mín. 2)' : 'Pronto para começar!') :
      s.st === 'countdown' ? `Começando em ${s.cd}…` :
      s.st === 'playing' ? `Em jogo — ${s.al} vivos` :
      s.st === 'intermission' ? `Intervalo — próximo round em ${s.im}s` : 'Partida encerrada';
    if (s.rd && s.rd[2] && s.st === 'playing') $('status').textContent = `Desempate — ${s.al} vivos`;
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
        ctx.fillText(`${s.rd[2] ? '⚔️ DESEMPATE' : `Round ${s.rd[0]}/${s.rd[1]}`}  ⏱ ${fmt(s.tl)}`, 20, y);
        y += 24;
      }
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText(`Vivos: ${s.al}`, 20, y);
      ctx.font = '15px system-ui, sans-serif';
      ctx.fillText(BR.zoneText(), 20, y + 22);
      if (theme) ctx.fillText(`Mapa: ${theme.icon} ${theme.name}`, 20, y + 45);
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
        ctx.fillText('⚔️ Abates (total · round)', 20, y0 + 22);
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
        if (s.rd) { ctx.font = 'bold 22px system-ui, sans-serif'; ctx.fillText(`${s.rd[2] ? '⚔️ Round de desempate' : `Round ${s.rd[0]} de ${s.rd[1]}`} · ${fmt(s.tl)}`, w / 2, h / 2 + 45); }
      } else if (s.st === 'intermission' && roundInfo) {
        if (roundInfo.tie) board(ctx, w, h, roundInfo.wasTie ? 'Empate de novo!' : `Empate no 1º lugar com ${roundInfo.tie[0].kills} abate${roundInfo.tie[0].kills === 1 ? '' : 's'}!`,
          `Round de desempate: ${roundInfo.tie.map((t) => t.name).join(' × ')} · começa em ${s.im}s`, roundInfo.totals);
        else board(ctx, w, h, `Fim do round ${roundInfo.round}/${roundInfo.rounds}`, `Soma de abates até agora · próximo round em ${s.im}s`, roundInfo.totals);
      } else if (s.st === 'ended' && ended) {
        board(ctx, w, h, `🏆 ${ended.winner || 'Ninguém'} — ${ended.wk} abates`, `Vencedor pela soma de abates em ${ended.rounds} round(s)${ended.tiebreaks ? ` + ${ended.tiebreaks} desempate(s)` : ''}`, ended.ranking);
      }
      updatePanel(s);
    }
  }
  requestAnimationFrame(frame);
})();
