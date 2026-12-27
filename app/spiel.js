// Pausenspiel „Platz abziehen“: mit dem Schleppnetz den ganzen Sandplatz glatt ziehen.
// Wird von app.js in einem Blatt geöffnet und hält von selbst an, sobald das Blatt zu ist.
(() => {
const DIR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const key = (x, y) => y * 20 + x;
// Zufall mit Startwert: Platz 7 sieht auf jedem Handy gleich aus
const random = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// Alle Felder, über die man von (x, y) in Richtung d rutscht, bis etwas im Weg steht
function slide(m, x, y, d) { const c = []; while (m[y + d[1]]?.[x + d[0]]) { x += d[0]; y += d[1]; c.push([x, y]); } return c; }
// Welche Felder sind erreichbar, und kommt man von jedem Haltepunkt zurück zum Start (= keine Sackgasse)?
function explore(m, sx, sy) {
  const start = key(sx, sy), next = new Map([[start, []]]), todo = [[sx, sy]], seen = new Set([start]);
  while (todo.length) {
    const [x, y] = todo.shift();
    for (const d of DIR) {
      const c = slide(m, x, y, d); if (!c.length) continue;
      c.forEach((p) => seen.add(key(...p)));
      const e = c.at(-1); next.get(key(x, y)).push(key(...e));
      if (!next.has(key(...e))) { next.set(key(...e), []); todo.push(e); }
    }
  }
  const home = new Set([start]);
  for (let more = true; more;) { more = false; for (const [k, v] of next) if (!home.has(k) && v.some((e) => home.has(e))) { home.add(k); more = true; } }
  return { cells: seen.size, stops: next.size, noTrap: home.size === next.size };
}
// Platz n bauen: einen zufälligen Weg fahren und dabei den Sand freilegen. Der Weg ist zugleich eine Lösung (goal Züge).
function build(n) {
  const C = Math.min(8, 5 + Math.floor(n / 2)), R = Math.min(11, 6 + Math.floor(n / 2) + (n > 3 ? 1 : 0)), moves = Math.min(26, 6 + n * 2);
  const inside = (x, y) => x >= 0 && y >= 0 && x < C && y < R, rnd = random(n * 7919);
  for (let attempt = 0; ; attempt++) {
    const m = Array.from({ length: R }, () => Array(C).fill(0)), wall = new Set(), way = [];
    const sx = Math.floor(rnd() * C), sy = R - 1; let x = sx, y = sy, last = -1; m[y][x] = 1;
    for (let i = 0; i < moves * 3 && way.length < moves; i++) {
      const di = Math.floor(rnd() * 4), d = DIR[di]; if (last >= 0 && (di >> 1) === (last >> 1)) continue;
      const cut = [], len = 1 + Math.floor(rnd() * (R - 1)); let a = x + d[0], b = y + d[1];
      // erst die gewünschte Länge, dann weiter bis zum nächsten Hindernis
      while (inside(a, b) && !wall.has(key(a, b)) && (cut.length < len || m[b][a])) { cut.push([a, b]); a += d[0]; b += d[1]; }
      if (!cut.length) continue;
      if (inside(a, b)) wall.add(key(a, b));
      cut.forEach(([p, q]) => { m[q][p] = 1; }); [x, y] = cut.at(-1); way.push(di); last = di;
    }
    const cells = m.flat().filter(Boolean).length; if (cells < C * R * .5 || cells > C * R * .86) continue;
    const e = explore(m, sx, sy); if (e.cells !== cells || !e.noTrap || e.stops < Math.min(6 + n * 1.5, 18) - Math.floor(attempt / 400)) continue;
    // Keine großen leeren Ecken: höchstens so viele 3x3-Blöcke Hecke, wie Versuche schon gescheitert sind
    let blocks = 0;
    for (let q = 0; q < R - 2; q++) for (let p = 0; p < C - 2; p++) if (![0, 1, 2].some((i) => m[q + i][p] || m[q + i][p + 1] || m[q + i][p + 2])) blocks++;
    if (blocks > Math.floor(attempt / 400)) continue;
    return { m, C, R, sx, sy, cells, goal: way.length, way };
  }
}

const HTML = `<div class="sp-top"><h3 class="sheet-title">Platz abziehen</h3>
    <button class="sp-ib" data-sp="snd"></button>
    <button class="sp-ib" data-sp="again" aria-label="Platz neu beginnen"><svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg></button></div>
  <div class="sp-hud"><div><span class="sp-lv"></span><b class="sp-pc"></b></div><div><span class="sp-goal"></span><b class="sp-mv"></b></div><div><span>Sterne</span><b class="sp-st"></b></div></div>
  <div class="sp-hint">Wisch, um das Netz über den Sand zu ziehen.</div>
  <div class="sp-stage"><canvas role="img" aria-label="Sandplatz. Steuern durch Wischen oder mit den Pfeiltasten."></canvas><div class="sp-msg" role="status"></div></div>`;

function open(root, store) {
  root.innerHTML = HTML;
  const $ = (s) => root.querySelector(s), cv = $('canvas'), g = cv.getContext('2d'), stage = $('.sp-stage');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saved = store.get('tci-spiel', null) || {}; let lv = Math.max(1, saved.lv | 0), stars = Math.max(0, saved.stars | 0), sound = !!saved.sound;
  const save = () => store.set('tci-spiel', { lv, stars, sound });
  let W = 0, H = 0, dpr = 1, L, x, y, fx, fy, dir, path, queued, moves, done, wonT = 0, sand = [];
  const text = (s, t) => { const e = $(s); if (e.textContent !== t) e.textContent = t; };

  let ac;
  function tone(f, d, type, v, to) {
    if (!sound) return;
    try {
      ac ??= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
      const o = ac.createOscillator(), a = ac.createGain(), t = ac.currentTime; o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
      a.gain.setValueAtTime(v, t); a.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(a).connect(ac.destination); o.start(t); o.stop(t + d);
    } catch {}
  }
  function paintSound() {
    const b = $('[data-sp=snd]'); b.setAttribute('aria-label', sound ? 'Ton ausschalten' : 'Ton einschalten');
    b.innerHTML = `<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/>${sound ? '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>' : '<path d="m17 9 5 6M22 9l-5 6"/>'}</svg>`;
  }

  function load() {
    if (L?.n !== lv) L = { ...build(lv), n: lv };
    x = fx = L.sx; y = fy = L.sy; dir = [0, -1]; path = []; queued = null; moves = 0; wonT = 0; done = new Map([[key(x, y), 0]]); hud();
  }
  function hud() {
    text('.sp-lv', `Platz ${lv}`); text('.sp-pc', `${Math.floor(done.size / L.cells * 100)} % glatt`);
    text('.sp-goal', `Züge (Ziel ${L.goal})`); text('.sp-mv', String(moves)); text('.sp-st', `★ ${stars}`);
  }
  function go(d) {
    if (wonT) return;
    if (path.length) { queued = d; return; }
    const c = slide(L.m, x, y, d); if (!c.length) return;
    moves++; dir = d; path = c; hud(); $('.sp-hint').classList.add('off'); tone(180, .12, 'sawtooth', .04, 320);
  }
  function arrived() {
    navigator.vibrate?.(6);
    if (done.size < L.cells) { if (queued) { const d = queued; queued = null; go(d); } return; }
    const n = moves <= L.goal ? 3 : moves <= L.goal + 4 ? 2 : 1;
    stars += n; wonT = 1.7; hud(); lv++; save(); // sofort merken, auch wenn man jetzt schließt
    [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, .14, 'triangle', .16), i * 80));
    if (!calm) for (let i = 0; i < 70; i++) sand.push({ x: W / 2, y: H * .45, vx: Math.random() * 440 - 220, vy: -40 - Math.random() * 280, l: 1.1, m: 1.1, c: ['255,196,107', '255,255,255', '95,180,230'][i % 3], r: 2 + Math.random() * 2.5 });
    const msg = $('.sp-msg'); msg.innerHTML = `<b>${'★'.repeat(n)}${'☆'.repeat(3 - n)}</b><span>Platz ${lv - 1} ist glatt, ${moves} Züge</span>`; msg.classList.remove('go'); void msg.offsetWidth; msg.classList.add('go');
  }
  const geo = () => { const s = Math.min((W - 24) / L.C, (H - 24) / L.R); return { s, ox: (W - s * L.C) / 2, oy: (H - s * L.R) / 2 }; };
  function update(dt) {
    if (wonT) { wonT -= dt; if (wonT <= 0) load(); return; }
    if (!path.length) return;
    let st = dt * 21;
    while (st > 0 && path.length) {
      const [tx, ty] = path[0], dx = tx - fx, dy = ty - fy, l = Math.abs(dx) + Math.abs(dy);
      if (l <= st) { st -= l; fx = x = tx; fy = y = ty; path.shift(); done.set(key(tx, ty), dir[0] ? 1 : 0); }
      else { fx += Math.sign(dx) * st; fy += Math.sign(dy) * st; st = 0; }
    }
    const G = geo();
    if (!calm && Math.random() < .5) sand.push({ x: G.ox + (fx + .5 - dir[0] * .4) * G.s + Math.random() * 16 - 8, y: G.oy + (fy + .5 - dir[1] * .4) * G.s + Math.random() * 16 - 8, vx: Math.random() * 50 - 25, vy: -10 - Math.random() * 40, l: .35, m: .35, c: '240,175,130', r: 1.5 + Math.random() * 1.5 });
    hud(); if (!path.length) arrived();
  }

  // Hecke, Bank oder Ballkorb auf einem Feld ohne Sand
  function deco(t, a, b, s) {
    g.save(); g.translate(a, b);
    if (t === 1) { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(-s * .3, -s * .1, s * .64, s * .34); g.fillStyle = '#f4f7f9'; for (let i = 0; i < 3; i++) g.fillRect(-s * .32, -s * .2 + i * s * .13, s * .64, s * .1); }
    else if (t === 3) { g.fillStyle = '#17374a'; box(-s * .26, -s * .26, s * .52, s * .08); g.fillStyle = '#d9e53a'; for (const [p, q] of [[-.12, -.12], [.1, -.13], [0, .02], [-.13, .12], [.12, .12]]) dot(p * s, q * s, s * .09); }
    else { g.fillStyle = 'rgba(0,0,0,.18)'; dot(s * .05, s * .07, s * .36); for (const [p, q, r, c] of [[-.1, .06, .27, '#1d5a35'], [.12, -.02, .25, '#24693f'], [-.02, -.12, .22, '#358a55']]) { g.fillStyle = c; dot(p * s, q * s, r * s); } }
    g.restore();
  }
  const dot = (a, b, r) => { g.beginPath(); g.arc(a, b, r, 0, 7); g.fill(); };
  const oval = (a, b, p, q, w = 0) => { g.beginPath(); g.ellipse(a, b, p, q, w, 0, 7); g.fill(); };
  const box = (a, b, s, r) => { g.beginPath(); if (g.roundRect) g.roundRect(a, b, s, s, r); else g.rect(a, b, s, s); g.fill(); };
  function draw(dt) {
    const { s, ox, oy } = geo(), has = (a, b) => L.m[b]?.[a]; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    let r = random(5); for (let i = 0; i < 260; i++) { g.fillStyle = r() > .5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.07)'; g.fillRect(r() * W, r() * H, 3, 7); }
    g.fillStyle = '#f3e3d6'; for (let b = 0; b < L.R; b++) for (let a = 0; a < L.C; a++) if (has(a, b)) box(ox + a * s - 4, oy + b * s - 4, s + 8, 7);
    for (let b = 0; b < L.R; b++) for (let a = 0; a < L.C; a++) {
      const px = ox + a * s, py = oy + b * s, v = done.get(key(a, b));
      if (!has(a, b)) { deco((a * 7 + b * 13 + L.n * 5) % 6, px + s / 2, py + s / 2, s); continue; }
      g.fillStyle = v == null ? '#b55833' : '#e08a5c'; g.fillRect(px - .5, py - .5, s + 1, s + 1);
      if (v == null) { r = random(key(a, b) + L.n * 999); for (let i = 0; i < 7; i++) { g.fillStyle = i % 2 ? 'rgba(70,22,6,.33)' : 'rgba(255,205,165,.22)'; oval(px + s * (.12 + r() * .76), py + s * (.12 + r() * .76), s * .075, s * .045, r() * 3); } }
      else { g.fillStyle = 'rgba(255,225,195,.32)'; for (let i = 0; i < 5; i++) v ? g.fillRect(px - .5, py + s * (i + .25) / 5, s + 1, s * .07) : g.fillRect(px + s * (i + .25) / 5, py - .5, s * .07, s + 1); }
    }
    // Spieler mit Schleppnetz, von oben
    g.save(); g.translate(ox + (fx + .5) * s, oy + (fy + .5) * s); g.rotate(Math.atan2(dir[1], dir[0]));
    g.fillStyle = 'rgba(50,15,5,.28)'; g.fillRect(-s * .44, -s * .4, s * .3, s * .88); g.fillStyle = '#3c4a38'; g.fillRect(-s * .46, -s * .43, s * .26, s * .86);
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1; g.beginPath(); for (let i = 1; i < 9; i++) { g.moveTo(-s * .46, -s * .43 + i * s * .0955); g.lineTo(-s * .2, -s * .43 + i * s * .0955); } g.moveTo(-s * .33, -s * .43); g.lineTo(-s * .33, s * .43); g.stroke();
    g.fillStyle = '#8a5a30'; g.fillRect(-s * .22, -s * .45, s * .07, s * .9); g.strokeStyle = '#f3e3d6'; g.lineWidth = 2; g.beginPath(); g.moveTo(-s * .18, -s * .36); g.lineTo(s * .12, 0); g.lineTo(-s * .18, s * .36); g.stroke();
    g.fillStyle = '#0a6aa0'; oval(s * .17, 0, s * .13, s * .25); g.fillStyle = '#fff'; dot(s * .2, 0, s * .145); oval(s * .32, 0, s * .09, s * .11); g.fillStyle = '#ffc46b'; dot(s * .2, 0, s * .035); g.restore();
    sand = sand.filter((p) => { p.l -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 460 * dt; return p.l > 0; });
    for (const p of sand) { g.fillStyle = `rgba(${p.c},${p.l / p.m})`; g.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); }
  }

  let from = null;
  stage.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY]; try { stage.setPointerCapture(e.pointerId); } catch {} });
  stage.addEventListener('pointermove', (e) => {
    if (!from) return; const dx = e.clientX - from[0], dy = e.clientY - from[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    from = null; go(Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)]);
  });
  for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, () => { from = null; });
  // Wischen im Spiel soll das Blatt nicht zuziehen
  root.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sp]')?.dataset.sp;
    if (b === 'again' && !wonT) load();
    if (b === 'snd') { sound = !sound; save(); paintSound(); tone(330, .1, 'triangle', .2, 200); }
  });
  const onKey = (e) => { const i = { ArrowRight: 0, ArrowLeft: 1, ArrowDown: 2, ArrowUp: 3 }[e.key]; if (i == null) return; e.preventDefault(); go(DIR[i]); };
  document.addEventListener('keydown', onKey);
  const size = () => { W = stage.clientWidth; H = stage.clientHeight; dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr; };
  const ro = new ResizeObserver(size); ro.observe(stage);

  $('.sp-hint').hidden = lv > 1; // Anleitung nur beim ersten Platz
  paintSound(); load(); size();
  let last = performance.now();
  requestAnimationFrame(function loop(t) {
    if (!root.isConnected) { document.removeEventListener('keydown', onKey); ro.disconnect(); ac?.close().catch(() => {}); return; }
    const dt = Math.max(0, Math.min(.034, (t - last) / 1000)); last = t;
    update(dt); if (W > 40 && H > 40) draw(dt);
    requestAnimationFrame(loop);
  });
}
if (typeof module !== 'undefined') module.exports = { build, slide, explore, DIR };
else window.TCISpiel = { open };
})();
