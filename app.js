// QuadraJelly: desenho, controles, sons e menus. A física e as regras estão em jelly-core.js.
(() => {
  "use strict";
  const J = window.JellyCore, { COLS, ROWS, DT } = J;
  const $ = (s) => document.querySelector(s);

  // cores das gemas
  const COLOR = { I: "#2f8cff", O: "#ffd41f", T: "#b55cff", S: "#25d56e", Z: "#ff3a55", J: "#ff6fb5", L: "#ff9020" };
  const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mix = (h1, h2, t) => { const a = hexRgb(h1), b = hexRgb(h2); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t))})`; };
  const rgba = (h, a) => `rgba(${hexRgb(h)},${a})`;

  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const fmt = (n) => Math.round(n).toLocaleString("pt-BR");

  // ---------- canvas e tamanho ----------
  const canvas = $("#board"), ctx = canvas.getContext("2d");
  const nextCanvas = $("#next"), nctx = nextCanvas.getContext("2d");
  let W = 0, H = 0, U = 0, dpr = 1;

  const appEl = $(".app");
  function fit() {
    const cs = getComputedStyle(appEl);
    const padH = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const gap = parseFloat(cs.rowGap) || 10;
    const others = [".top", ".stats", ".pad"].reduce((s, q) => s + $(q).offsetHeight, 0) + gap * 3;
    const vh = window.visualViewport ? Math.min(innerHeight, visualViewport.height) : innerHeight;
    const w = Math.floor(Math.max(140, Math.min(innerWidth - padH, (vh - padV - others) / 1.8, 440)));
    appEl.style.setProperty("--w", `${w}px`);
  }
  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.round(r.width * dpr); H = Math.round(r.height * dpr);
    canvas.width = W; canvas.height = H;
    U = W / COLS;
    const n = nextCanvas.getBoundingClientRect();
    nextCanvas.width = Math.round(n.width * dpr); nextCanvas.height = Math.round(n.height * dpr);
    drawNext();
  }

  // ---------- aparência ----------
  // peças "lisas" (cor fosca, relevo suave) ou "gelatina" (brilho e carinha); fundo "ceu" ou "noite"
  const look = Object.assign({ pieces: "liso", bg: "noite" }, load("quadra-look", {}));
  if (!["liso", "gelatina"].includes(look.pieces)) look.pieces = "liso";
  if (!["ceu", "noite"].includes(look.bg)) look.bg = "noite";

  // ---------- estado ----------
  let game = null, paused = true, best = load("jelly-best", 0), recordBeaten = false, shownScore = 0;
  let particles = [], texts = [], banner = null, shakeUntil = 0;
  const moods = new Map(); // id do corpo → { mood, until }
  const setMood = (id, mood, ms) => moods.set(id, { mood, until: performance.now() + ms });

  // ---------- desenho ----------
  function bodyPath(c, b, u) {
    const p = b.pos, B = b.boundary, n = B.length;
    const mx = (i, j) => ((p[2 * B[i]] + p[2 * B[j]]) / 2) * u, my = (i, j) => ((p[2 * B[i] + 1] + p[2 * B[j] + 1]) / 2) * u;
    c.beginPath();
    c.moveTo(mx(n - 1, 0), my(n - 1, 0));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      c.quadraticCurveTo(p[2 * B[i]] * u, p[2 * B[i] + 1] * u, mx(i, j), my(i, j));
    }
    c.closePath();
  }

  // peça lisa: cor sólida e fosca, sombra suave embaixo e relevo nas bordas (luz de cima)
  function drawMatte(c, b, u) {
    const col = COLOR[b.kind];
    c.save();
    c.shadowColor = "rgba(20,30,60,.28)"; c.shadowBlur = u * .35; c.shadowOffsetY = u * .12;
    bodyPath(c, b, u);
    c.fillStyle = col;
    c.fill();
    c.restore();
    c.save();
    bodyPath(c, b, u);
    c.clip();
    const [, y0, , y1] = b.aabb;
    const g = c.createLinearGradient(0, y0 * u, 0, y1 * u);
    g.addColorStop(0, "rgba(255,255,255,.16)"); g.addColorStop(.5, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(0,0,0,.10)");
    c.fillStyle = g;
    c.fill();
    c.lineWidth = u * .16;
    c.translate(u * .03, u * .05);
    bodyPath(c, b, u);
    c.strokeStyle = "rgba(0,0,0,.16)";
    c.stroke();
    c.translate(-u * .06, -u * .1);
    bodyPath(c, b, u);
    c.strokeStyle = "rgba(255,255,255,.28)";
    c.stroke();
    c.restore();
    bodyPath(c, b, u);
    c.lineWidth = u * .035;
    c.strokeStyle = mix(col, "#000000", .22);
    c.lineJoin = "round";
    c.stroke();
  }

  function drawBody(c, b, u, now, withFace = true) {
    if (look.pieces === "liso") { drawMatte(c, b, u); return; }
    const col = COLOR[b.kind];
    const [x0, y0, x1, y1] = b.aabb;
    // corpo translúcido com degradê
    bodyPath(c, b, u);
    const g = c.createLinearGradient(x0 * u, y0 * u, x1 * u * .3 + x0 * u * .7, y1 * u);
    g.addColorStop(0, mix(col, "#ffffff", .35));
    g.addColorStop(.45, col);
    g.addColorStop(1, mix(col, "#000000", .28));
    c.fillStyle = g;
    c.globalAlpha = .96;
    c.fill();
    c.globalAlpha = 1;
    // brilho interno na borda
    c.save();
    c.clip();
    c.lineWidth = u * .24;
    c.strokeStyle = "rgba(255,255,255,.18)";
    c.stroke();
    // reflexo molhado em cada bloco (gira junto com a peça)
    const ca = Math.cos(b.angle), sa = Math.sin(b.angle);
    for (const ids of b.cellPts) {
      const cx = b.pos[2 * ids[4]] * u, cy = b.pos[2 * ids[4] + 1] * u;
      const ox = -.2, oy = -.24;
      c.save();
      c.translate(cx + (ca * ox - sa * oy) * u, cy + (sa * ox + ca * oy) * u);
      c.rotate(b.angle - .5);
      c.fillStyle = "rgba(255,255,255,.55)";
      c.beginPath(); c.ellipse(0, 0, u * .17, u * .075, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = "rgba(255,255,255,.7)";
      c.beginPath(); c.arc(u * .2, u * .05, u * .035, 0, Math.PI * 2); c.fill();
      c.restore();
    }
    c.restore();
    // contorno
    bodyPath(c, b, u);
    c.lineWidth = u * .055;
    c.strokeStyle = mix(col, "#000000", .4);
    c.lineJoin = "round";
    c.stroke();
    if (withFace) drawFace(c, b, u, now);
  }

  // carinha no bloco mais perto do centro da peça
  function drawFace(c, b, u, now) {
    let best = 0, bd = Infinity;
    b.cellPts.forEach((ids, i) => {
      const d = (b.pos[2 * ids[4]] - b.cx) ** 2 + (b.pos[2 * ids[4] + 1] - b.cy) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    const ids = b.cellPts[best];
    const fx = b.pos[2 * ids[4]] * u, fy = b.pos[2 * ids[4] + 1] * u;
    const s = u * .74;
    let mood = null;
    const m = moods.get(b.id);
    if (m && now < m.until) mood = m.mood;
    if (!mood && game && J.bodyArea(b) / b.restArea < .86) mood = "oops";
    if (!mood && game && b !== game.active && Math.abs(b.pos[2 * ids[4] + 1] - b.prev[2 * ids[4] + 1]) > .045) mood = "wow";
    const blink = !mood && ((now / 1000 + b.id * .37) % (3.1 + (b.id % 5) * .55)) < .13;
    // olham para a peça que está caindo; a que cai olha para baixo
    let lx = Math.sin(now / 1700 + b.id) * .5, ly = Math.cos(now / 2300 + b.id * 2) * .3;
    if (game && game.active === b) { lx = 0; ly = 1; }
    else if (game && game.active) {
      const dx = game.active.cx - b.cx, dy = game.active.cy - b.cy, d = Math.hypot(dx, dy) || 1;
      lx = dx / d; ly = dy / d;
    }
    const ink = "rgba(35,10,30,.88)";
    c.save();
    c.translate(fx, fy);
    c.rotate(b.angle);
    const rl = lx * Math.cos(-b.angle) - ly * Math.sin(-b.angle), rt = lx * Math.sin(-b.angle) + ly * Math.cos(-b.angle);
    lx = rl; ly = rt;
    c.lineCap = "round"; c.lineJoin = "round";
    const eyeX = .3 * s, eyeY = -.05 * s;
    c.fillStyle = "rgba(255,140,185,.45)";
    for (const k of [-1, 1]) { c.beginPath(); c.ellipse(k * (eyeX + .12 * s), .14 * s, .11 * s, .065 * s, 0, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = ink; c.strokeStyle = ink; c.lineWidth = .08 * s;
    for (const k of [-1, 1]) {
      const x = k * eyeX;
      c.beginPath();
      if (mood === "happy") { c.arc(x, eyeY + .06 * s, .1 * s, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); }
      else if (mood === "oops") {
        const q = .08 * s;
        c.moveTo(x - k * q, eyeY - q); c.lineTo(x + k * q * .6, eyeY); c.lineTo(x - k * q, eyeY + q); c.stroke();
      } else if (blink) {
        c.moveTo(x - .09 * s, eyeY); c.quadraticCurveTo(x, eyeY + .05 * s, x + .09 * s, eyeY); c.stroke();
      } else {
        const big = mood === "wow" ? 1.25 : 1, px = x + lx * .035 * s, py = eyeY + ly * .035 * s;
        c.ellipse(px, py, .09 * s * big, .125 * s * big, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = "rgba(255,255,255,.95)";
        c.beginPath(); c.arc(px - .03 * s, py - .045 * s, .036 * s * big, 0, Math.PI * 2); c.fill();
        c.fillStyle = ink;
      }
    }
    c.beginPath();
    if (mood === "happy") {
      c.arc(0, .13 * s, .12 * s, 0, Math.PI); c.closePath(); c.fill();
      c.fillStyle = "rgba(255,120,150,.95)";
      c.beginPath(); c.ellipse(0, .2 * s, .06 * s, .032 * s, 0, 0, Math.PI * 2); c.fill();
    } else if (mood === "wow") {
      c.ellipse(0, .2 * s, .05 * s, .065 * s, 0, 0, Math.PI * 2); c.fill();
    } else if (mood === "oops") {
      c.moveTo(-.08 * s, .22 * s); c.quadraticCurveTo(-.02 * s, .15 * s, .02 * s, .2 * s);
      c.quadraticCurveTo(.05 * s, .25 * s, .09 * s, .18 * s); c.lineWidth = .065 * s; c.stroke();
    } else {
      c.arc(0, .1 * s, .085 * s, Math.PI * .2, Math.PI * .8); c.lineWidth = .07 * s; c.stroke();
    }
    c.restore();
  }

  function drawBoardBg(now) {
    if (look.bg === "ceu") {
      // céu claro com horizonte e chão
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, "#4d7cc2"); sky.addColorStop(.45, "#9db9dc"); sky.addColorStop(.62, "#dfe6ef");
      sky.addColorStop(.63, "#e9ecf1"); sky.addColorStop(1, "#dcdfe5");
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#3b3f4d"; ctx.fillRect(0, H - U * .09, W, U * .09);
    } else {
      ctx.fillStyle = "rgba(255,255,255,.035)";
      for (let x = 1; x < COLS; x++) ctx.fillRect(x * U - dpr * .5, 0, dpr, H);
      for (let y = 1; y < ROWS; y++) ctx.fillRect(0, y * U - dpr * .5, W, dpr);
    }
    // perigo: pilha perto do topo
    let top = ROWS;
    for (const b of game.bodies) if (b !== game.active && b.landedAt >= 0) top = Math.min(top, b.aabb[1]);
    if (top < 4) {
      const k = (4 - top) / 4, pulse = .5 + .5 * Math.sin(now / 160);
      const g = ctx.createLinearGradient(0, 0, 0, 3 * U);
      g.addColorStop(0, `rgba(255,70,100,${.35 * k * (.6 + .4 * pulse)})`); g.addColorStop(1, "rgba(255,70,100,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, 3 * U);
    }
    // guia: faixa até o chão embaixo da peça que cai
    const a = game.active;
    if (a) {
      const g = ctx.createLinearGradient(0, a.aabb[3] * U, 0, H);
      g.addColorStop(0, rgba(COLOR[a.kind], .16)); g.addColorStop(1, rgba(COLOR[a.kind], .03));
      ctx.fillStyle = g;
      ctx.fillRect(a.aabb[0] * U, a.aabb[3] * U, (a.aabb[2] - a.aabb[0]) * U, H - a.aabb[3] * U);
    }
  }

  function drawNext() {
    if (!game || !nextCanvas.width) return;
    const w = nextCanvas.width, h = nextCanvas.height;
    nctx.clearRect(0, 0, w, h);
    const b = J.makeBody(game.next, J.SHAPES[game.next]);
    const u = Math.min(w / 5, h / 3);
    J.place(b, w / 2 / u, h / 2 / u, 0);
    drawBody(nctx, b, u, 0, false);
  }

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 5;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, life: 0, max: .5 + Math.random() * .4,
                       color, size: .08 + Math.random() * .1 });
    }
  }
  function drawParticles(dt) {
    ctx.save();
    particles = particles.filter((q) => (q.life += dt) < q.max);
    for (const q of particles) {
      q.vy += 14 * dt; q.x += q.vx * dt; q.y += q.vy * dt;
      const k = 1 - q.life / q.max;
      ctx.globalAlpha = k;
      ctx.fillStyle = q.color;
      ctx.beginPath(); ctx.arc(q.x * U, q.y * U, q.size * U * (.5 + k), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function drawTexts(now) {
    texts = texts.filter((t) => now < t.t0 + t.dur);
    ctx.save();
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    for (const t of texts) {
      const p = (now - t.t0) / t.dur;
      ctx.globalAlpha = p < .6 ? 1 : 1 - (p - .6) / .4;
      ctx.font = `800 ${U * .7}px system-ui, -apple-system, sans-serif`;
      const x = t.x * U, y = (t.y - p * 1.2) * U;
      ctx.lineWidth = U * .14; ctx.strokeStyle = "rgba(10,6,30,.85)"; ctx.strokeText(t.text, x, y);
      ctx.fillStyle = t.color; ctx.fillText(t.text, x, y);
    }
    if (banner) {
      const p = (now - banner.t0) / banner.dur;
      if (p >= 1) banner = null;
      else {
        const sc = p < .15 ? .6 + (p / .15) * .5 : p < .25 ? 1.1 - ((p - .15) / .1) * .1 : 1;
        ctx.globalAlpha = p > .75 ? 1 - (p - .75) / .25 : 1;
        let size = U * 1.15;
        ctx.font = `900 ${size}px system-ui, -apple-system, sans-serif`;
        const w = ctx.measureText(banner.text).width;
        if (w > W * .9) size *= (W * .9) / w;
        ctx.font = `900 ${size * sc}px system-ui, -apple-system, sans-serif`;
        ctx.lineWidth = U * .22; ctx.strokeStyle = "rgba(10,6,30,.9)";
        ctx.strokeText(banner.text, W / 2, H * .35);
        ctx.fillStyle = banner.color; ctx.fillText(banner.text, W / 2, H * .35);
      }
    }
    ctx.restore();
  }
  const showBanner = (text, color = "#ffffff") => { banner = { text, color, t0: performance.now(), dur: 1300 }; };

  // ---------- eventos do jogo → sons, efeitos, carinhas ----------
  const CLEAR_TEXT = ["", "Linha!", "Dupla!", "Tripla!", "GELATINA!"];
  function handleEvents() {
    for (const e of game.events) {
      if (e.type === "land") {
        sfx.squish(Math.min(1, e.speed / 15));
        setMood(e.id, "wow", 600);
        buzz(e.speed > 5 ? 18 : 8);
        if (e.speed > 5) shakeUntil = performance.now() + 140;
      } else if (e.type === "rotate") sfx.rotate();
      else if (e.type === "push") { setMood(e.id, "oops", 900); sfx.squish(.35); }
      else if (e.type === "spawn") drawNext();
      else if (e.type === "clear") {
        const n = e.rows.length;
        sfx.clear(n);
        buzz(25 + n * 10);
        for (const c of e.cells) burst(c.x, c.y, COLOR[c.kind], 6);
        const avgY = e.rows.reduce((s, r) => s + r, 0) / n + .5;
        texts.push({ text: `+${fmt(e.points)}`, x: COLS / 2, y: avgY, color: "#ffffff", t0: performance.now(), dur: 1000 });
        showBanner(n < CLEAR_TEXT.length ? CLEAR_TEXT[n] : `${n} linhas!`, n >= 4 ? "#ffd41f" : "#ffffff");
        for (const b of game.bodies) setMood(b.id, "happy", 1300);
        if (e.levelUp) setTimeout(() => { showBanner(`Nível ${game.level}!`, "#ff7eb6"); sfx.level(); }, 700);
        shakeUntil = performance.now() + 120 + n * 60;
      } else if (e.type === "over") endGame();
    }
    game.events.length = 0;
    if (game.score > best) { best = game.score; recordBeaten = true; store("jelly-best", best); }
  }

  // ---------- laço ----------
  let last = performance.now(), acc = 0;
  function frame(now) {
    const dt = Math.min(.1, (now - last) / 1000);
    last = now;
    if (game && !paused && !game.over) {
      acc += dt;
      let steps = 0;
      while (acc >= DT && steps < 10) { game.step(); acc -= DT; steps++; }
      if (steps === 10) acc = 0;
      handleEvents();
    }
    if (W && game) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (now < shakeUntil) ctx.translate((Math.random() - .5) * U * .12, (Math.random() - .5) * U * .12);
      drawBoardBg(now);
      for (const b of game.bodies) drawBody(ctx, b, U, now);
      drawParticles(dt);
      drawTexts(now);
      updateHud(dt);
    }
    requestAnimationFrame(frame);
  }

  const hud = {};
  const setText = (id, v) => { if (hud[id] !== v) { hud[id] = v; $(id).textContent = v; } };
  function updateHud(dt) {
    shownScore += (game.score - shownScore) * Math.min(1, dt * 8);
    if (Math.abs(game.score - shownScore) < 1) shownScore = game.score;
    setText("#score", fmt(shownScore));
    setText("#level", String(game.level));
    setText("#lines", String(game.lines));
    setText("#best", fmt(best));
  }

  // ---------- controles ----------
  const canPlay = () => game && !paused && !game.over;
  let touch = null;
  const toUnits = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * COLS, ((e.clientY - r.top) / r.height) * ROWS]; };
  canvas.addEventListener("pointerdown", (e) => {
    sfx.unlock();
    if (!canPlay()) return;
    const [x, y] = toUnits(e);
    touch = { x, y, t: performance.now(), tx: game.targetX, moved: false, id: game.active && game.active.id };
    try { canvas.setPointerCapture(e.pointerId); } catch {}
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!touch || !canPlay()) return;
    const [x, y] = toUnits(e), dx = x - touch.x, dy = y - touch.y;
    if (!game.active || game.active.id !== touch.id) return;
    if (Math.abs(dx) > .3) touch.moved = true;
    if (touch.moved) game.setTargetX(touch.tx + dx);
    if (dy > 1.6 && dy > Math.abs(dx) * 1.4 && !touch.dropped) { touch.dropped = touch.moved = true; game.drop(); sfx.whoosh(); }
  });
  const endTouch = (e) => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (e.type === "pointercancel" || !canPlay()) return;
    if (!t.moved && performance.now() - t.t < 350) game.rotate();
  };
  canvas.addEventListener("pointerup", endTouch);
  canvas.addEventListener("pointercancel", endTouch);
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  // botões (esquerda/direita repetem enquanto segura)
  function holdButton(el, fn, repeat) {
    let timer = null;
    const stop = () => { clearTimeout(timer); clearInterval(timer); timer = null; el.classList.remove("on"); };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      sfx.unlock();
      if (!canPlay()) return;
      el.classList.add("on");
      fn();
      if (repeat) timer = setTimeout(() => { timer = setInterval(() => canPlay() && fn(), 110); }, 260);
    });
    for (const ev of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(ev, stop);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  holdButton($("#btnLeft"), () => { game.move(-1); sfx.tick(); }, true);
  holdButton($("#btnRight"), () => { game.move(1); sfx.tick(); }, true);
  holdButton($("#btnRotate"), () => game.rotate(), false);
  holdButton($("#btnDrop"), () => { if (game.active && !game.dropping) { game.drop(); sfx.whoosh(); } }, false);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "p") { if (!paused) openMenu(); else if (game && !game.over) closeMenu(); return; }
    if (!canPlay()) return;
    if (e.key === "ArrowLeft") { game.move(-1); sfx.tick(); }
    else if (e.key === "ArrowRight") { game.move(1); sfx.tick(); }
    else if (e.key === "ArrowUp" || e.key === "x") game.rotate();
    else if (e.key === "ArrowDown" || e.key === " ") { if (game.active && !game.dropping) { game.drop(); sfx.whoosh(); } }
    else return;
    e.preventDefault();
  });
  document.addEventListener("pointerup", () => sfx.unlock(), { passive: true });
  document.addEventListener("touchend", () => sfx.unlock(), { passive: true });
  function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch {} }

  // ---------- sons sintetizados ----------
  const sfx = (() => {
    let ac = null, master = null, on = load("jelly-sound", true), noiseBuf = null;
    function unlock() {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        master = ac.createGain(); master.gain.value = .55; master.connect(ac.destination);
        noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state === "suspended") ac.resume();
    }
    function tone(f, d, { type = "sine", vol = .3, at = 0, to = null } = {}) {
      if (!on || !ac) return;
      const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + d);
      o.connect(g).connect(master); o.start(t); o.stop(t + d + .03);
    }
    function noise(d, { vol = .2, at = 0, f0 = 1200, f1 = 200 } = {}) {
      if (!on || !ac) return;
      const t = ac.currentTime + at, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = noiseBuf; f.type = "lowpass";
      f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + d);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
      s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + d + .03);
    }
    const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
    return {
      unlock,
      get on() { return on; },
      toggle() { on = !on; store("jelly-sound", on); if (on) { unlock(); tone(660, .12, { vol: .15 }); } },
      tick() { tone(700, .035, { type: "triangle", vol: .05 }); },
      rotate() { tone(420, .12, { type: "triangle", vol: .12, to: 760 }); },
      whoosh() { noise(.18, { vol: .12, f0: 3000, f1: 300 }); },
      squish(k) { // "plof" de gelatina
        tone(220 + 80 * k, .22, { vol: .18 + .25 * k, to: 70 });
        tone(140, .3, { type: "triangle", vol: .08 + .08 * k, to: 60, at: .02 });
        noise(.12, { vol: .05 + .12 * k, f0: 900, f1: 120 });
      },
      clear(n) {
        for (let i = 0; i < 3 + n * 2; i++) tone(NOTES[Math.min(i, NOTES.length - 1)], .25, { type: "triangle", vol: .1, at: i * .05 });
        tone(180, .35, { vol: .25, to: 60 });
      },
      level() { [0, 2, 4, 7].forEach((i, k) => tone(NOTES[Math.min(i, 7)], .3, { vol: .15, at: k * .09 })); },
      over() { [4, 3, 2, 0].forEach((i, k) => tone(NOTES[i] / 2, .4, { type: "triangle", vol: .14, at: k * .15 })); },
    };
  })();

  // ---------- menus ----------
  function applyLook() {
    const root = document.documentElement;
    if (look.bg === "ceu") root.dataset.theme = "ceu"; else delete root.dataset.theme;
    document.querySelector('meta[name="theme-color"]').setAttribute("content", look.bg === "ceu" ? "#5f8bc9" : "#140f30");
    for (const el of document.querySelectorAll("#optPieces button")) el.setAttribute("aria-pressed", String(el.dataset.v === look.pieces));
    for (const el of document.querySelectorAll("#optBg button")) el.setAttribute("aria-pressed", String(el.dataset.v === look.bg));
    drawNext();
  }
  for (const [sel, key] of [["#optPieces", "pieces"], ["#optBg", "bg"]]) {
    for (const el of document.querySelectorAll(`${sel} button`)) {
      el.addEventListener("click", () => { look[key] = el.dataset.v; store("quadra-look", look); applyLook(); sfx.tick(); });
    }
  }

  function updateMenu() {
    $("#btnResume").hidden = !game || game.over;
    $("#btnNew").textContent = game && !game.over ? "Novo jogo" : "Jogar";
    $("#btnNew").className = game && !game.over ? "ghost" : "primary";
    $("#recBest").textContent = fmt(best);
    $("#btnSound").textContent = sfx.on ? "🔊 Som ligado" : "🔇 Som desligado";
  }
  function openMenu() { updateMenu(); $("#menu").hidden = false; paused = true; touch = null; }
  function closeMenu() { $("#menu").hidden = true; paused = false; last = performance.now(); }
  function newGame() {
    $("#menu").hidden = true; $("#over").hidden = true;
    game = new J.Game();
    particles = []; texts = []; banner = null; moods.clear();
    shownScore = 0; recordBeaten = false;
    paused = false; last = performance.now(); acc = 0;
    drawNext();
  }
  function endGame() {
    sfx.over(); buzz(80);
    $("#overScore").textContent = fmt(game.score);
    $("#overRecord").textContent = recordBeaten && game.score > 0 ? "🏆 Novo recorde!" : `Recorde: ${fmt(best)}`;
    setTimeout(() => { $("#over").hidden = false; paused = true; }, 900);
  }
  $("#btnMenu").addEventListener("click", () => { sfx.unlock(); openMenu(); });
  $("#btnResume").addEventListener("click", () => { sfx.unlock(); closeMenu(); });
  $("#btnNew").addEventListener("click", () => { sfx.unlock(); newGame(); });
  $("#btnAgain").addEventListener("click", () => { sfx.unlock(); newGame(); });
  $("#btnOverMenu").addEventListener("click", () => { $("#over").hidden = true; openMenu(); });
  $("#btnSound").addEventListener("click", () => { sfx.toggle(); updateMenu(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && game && !game.over && !paused) openMenu(); });

  // fundo do menu inicial: um jogo de demonstração parado
  game = new J.Game();
  game.over = true;
  applyLook();
  addEventListener("resize", fit);
  addEventListener("orientationchange", () => setTimeout(fit, 300));
  if (window.visualViewport) visualViewport.addEventListener("resize", fit);
  fit();
  new ResizeObserver(resize).observe(canvas);
  resize();
  updateMenu();
  requestAnimationFrame(frame);
})();
