// QuadraJelly: desenho, controles, sons e menus. A física e as regras estão em jelly-core.js.
(() => {
  "use strict";
  const J = window.JellyCore, { COLS, ROWS, DT } = J;
  const $ = (s) => document.querySelector(s);

  // cores das gemas
  const COLOR = { I: "#2f8cff", O: "#ffd41f", T: "#b55cff", S: "#25d56e", Z: "#ff3a55", J: "#ff6fb5", L: "#ff9020", G: "#8f8aa8" }; // G = lixo do modo VS
  const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mix = (h1, h2, t) => { const a = hexRgb(h1), b = hexRgb(h2); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t))})`; };
  const rgba = (h, a) => `rgba(${hexRgb(h)},${a})`;

  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const fmt = (n) => Math.round(n).toLocaleString("pt-BR");

  // ---------- canvas e tamanho ----------
  const canvas = $("#board"), ctx = canvas.getContext("2d");
  const nextCanvas = $("#next"), nctx = nextCanvas.getContext("2d");
  const rivalCanvas = $("#rivalCanvas"), rctx = rivalCanvas.getContext("2d");
  let W = 0, H = 0, U = 0, dpr = 1;

  const appEl = $(".app");
  function fit() {
    const cs = getComputedStyle(appEl);
    const padH = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const gap = parseFloat(cs.rowGap) || 10;
    const others = [".top", ".stats", ".pad"].reduce((s, q) => s + $(q).offsetHeight, 0) + gap * 3;
    const vh = window.visualViewport ? Math.min(innerHeight, visualViewport.height) : innerHeight;
    // no modo VS o tabuleiro divide a largura com a miniatura do adversário (34% da largura + 14px de espaço)
    const k = vs ? 1.34 : 1, extra = vs ? 14 : 0;
    const w = Math.floor(Math.max(140, Math.min((innerWidth - padH - extra) / k, (vh - padV - others) / 1.8, 440)));
    appEl.style.setProperty("--w", `${w}px`);
    appEl.style.setProperty("--rw", `${Math.round(w * k + extra)}px`);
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
    const rr = rivalCanvas.getBoundingClientRect();
    if (rr.width) { rivalCanvas.width = Math.round(rr.width * dpr); rivalCanvas.height = Math.round(rr.height * dpr); }
    drawNext();
  }

  // ---------- aparência ----------
  // peças "lisas" (cor fosca, relevo suave) ou "gelatina" (brilho e carinha); fundo "ceu" ou "noite"
  const look = Object.assign({ pieces: "liso", bg: "noite" }, load("quadra-look", {}));
  if (!["liso", "gelatina"].includes(look.pieces)) look.pieces = "liso";
  if (!["ceu", "noite"].includes(look.bg)) look.bg = "noite";
  if (![30, 60, 120].includes(look.fps)) look.fps = 60;

  // ---------- estado ----------
  let game = null, vs = null, paused = true, best = load("jelly-best", 0), recordBeaten = false, shownScore = 0;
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
    // modo VS: lixo a caminho (faixa vermelha na borda esquerda, uma unidade por linha)
    if (game.pending > 0) {
      const pulse = .6 + .4 * Math.sin(now / 120), h = Math.min(ROWS, game.pending) * U;
      ctx.fillStyle = `rgba(255,70,100,${.75 * pulse})`;
      ctx.fillRect(0, H - h, U * .26, h);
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
    // modo VS: contagem antes da primeira peça
    if (vs && !game.over && game.time < VS_START + .7) {
      const left = VS_START - game.time, txt = left > 0 ? String(Math.ceil(left)) : "Já!";
      const p = left > 0 ? 1 - (left % 1) : (game.time - VS_START) / .7;
      ctx.globalAlpha = left > 0 ? 1 : 1 - p;
      ctx.font = `900 ${U * (2.6 - p * .6)}px system-ui, -apple-system, sans-serif`;
      ctx.lineWidth = U * .3; ctx.strokeStyle = "rgba(10,6,30,.9)";
      ctx.strokeText(txt, W / 2, H * .4);
      ctx.fillStyle = left > 0 ? "#ffffff" : "#ffd41f"; ctx.fillText(txt, W / 2, H * .4);
      ctx.globalAlpha = 1;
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
        if (vs && e.attack > 0) texts.push({ text: `Mandou ${e.attack}!`, x: COLS / 2, y: avgY + 1.3, color: "#ff7eb6", t0: performance.now(), dur: 1300 });
        else if (vs && e.cancel > 0) texts.push({ text: `Bloqueou ${e.cancel}`, x: COLS / 2, y: avgY + 1.3, color: "#9fd0ff", t0: performance.now(), dur: 1300 });
        if (e.levelUp) setTimeout(() => { showBanner(`Nível ${game.level}!`, "#ff7eb6"); sfx.level(); }, 700);
        shakeUntil = performance.now() + 120 + n * 60;
      } else if (e.type === "incoming") {
        sfx.warn(); buzz(30);
        texts.push({ text: e.n > 1 ? `${e.n} de lixo!` : "Lixo!", x: COLS / 2, y: ROWS - 2, color: "#ff5a6e", t0: performance.now(), dur: 1100 });
      } else if (e.type === "raise") {
        sfx.squish(.8); buzz(40);
        shakeUntil = performance.now() + 200;
      } else if (e.type === "over") endGame();
    }
    game.events.length = 0;
    if (game.score > best) { best = game.score; recordBeaten = true; store("jelly-best", best); }
  }

  // ---------- laço ----------
  // Limite de quadros (30/60/120 por segundo): o navegador chama frame() na taxa da tela
  // e só desenhamos quando chega a hora do próximo quadro. 120 só passa de 60 em telas de 120 Hz.
  // A física roda em passos fixos (DT), então o jogo anda na mesma velocidade em qualquer opção.
  let last = performance.now(), acc = 0, due = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const step = 1000 / look.fps;
    if (now < due - 1) return;
    due += step;
    if (due <= now) due = now + step;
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
      if (vs) { vsTick(now); drawRival(now, dt); }
    }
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
    if (e.target && e.target.tagName === "INPUT") return;
    if (e.key === "Escape" || e.key === "p") {
      if (!$("#menu").hidden) { if (game && !game.over) closeMenu(); }
      else if (!paused) openMenu();
      return;
    }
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
      warn() { tone(330, .12, { type: "square", vol: .06 }); tone(250, .16, { type: "square", vol: .06, at: .12 }); },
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
    for (const el of document.querySelectorAll("#optFps button")) el.setAttribute("aria-pressed", String(+el.dataset.v === look.fps));
    drawNext();
  }
  for (const [sel, key] of [["#optPieces", "pieces"], ["#optBg", "bg"]]) {
    for (const el of document.querySelectorAll(`${sel} button`)) {
      el.addEventListener("click", () => { look[key] = el.dataset.v; store("quadra-look", look); applyLook(); sfx.tick(); });
    }
  }
  for (const el of document.querySelectorAll("#optFps button")) {
    el.addEventListener("click", () => { look.fps = +el.dataset.v; store("quadra-look", look); applyLook(); sfx.tick(); });
  }

  function updateMenu() {
    const inMatch = vsPlaying();
    $("#btnResume").hidden = !game || game.over;
    $("#btnNew").hidden = inMatch;
    $("#btnVs").hidden = inMatch;
    $("#btnGiveUp").hidden = !inMatch;
    $("#btnNew").textContent = game && !game.over ? "Novo jogo" : "Jogar";
    $("#btnNew").className = game && !game.over ? "ghost" : "primary";
    $("#recBest").textContent = fmt(best);
    $("#btnSound").textContent = sfx.on ? "🔊 Som ligado" : "🔇 Som desligado";
  }
  function openMenu() { updateMenu(); $("#menu").hidden = false; if (!vsPlaying()) paused = true; touch = null; }
  function closeMenu() { $("#menu").hidden = true; paused = false; last = performance.now(); }
  function newGame(rng) {
    $("#menu").hidden = true; $("#over").hidden = true;
    game = new J.Game(rng);
    particles = []; texts = []; banner = null; moods.clear();
    shownScore = 0; recordBeaten = false;
    paused = false; last = performance.now(); acc = 0;
    drawNext();
  }
  function endGame() {
    const g = game;
    if (vs) vsEnd();
    else sfx.over();
    buzz(80);
    $("#overScore").textContent = fmt(g.score);
    $("#overRecord").textContent = recordBeaten && g.score > 0 ? "🏆 Novo recorde!" : `Recorde: ${fmt(best)}`;
    const v = vs;
    $("#over h2").textContent = !v ? "Fim de jogo!" : v.result === "win" ? "Você venceu! 🏆" : "Você perdeu";
    $("#over .sub").textContent = !v ? "Sua pontuação" : v.why || `contra ${v.rival.name}`;
    $("#btnRematch").hidden = !v; $("#btnAgain").hidden = !!v;
    $("#btnOverMenu").textContent = v ? "Sair do VS" : "Menu";
    setTimeout(() => { if (game === g) { $("#menu").hidden = true; $("#over").hidden = false; paused = true; } }, 900);
  }
  $("#btnMenu").addEventListener("click", () => { sfx.unlock(); openMenu(); });
  $("#btnResume").addEventListener("click", () => { sfx.unlock(); closeMenu(); });
  $("#btnNew").addEventListener("click", () => { sfx.unlock(); newGame(); });
  $("#btnAgain").addEventListener("click", () => { sfx.unlock(); newGame(); });
  $("#btnOverMenu").addEventListener("click", () => { $("#over").hidden = true; if (vs) vsLeave(); openMenu(); });
  $("#btnSound").addEventListener("click", () => { sfx.toggle(); updateMenu(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && game && !game.over && !paused && !vsPlaying()) openMenu(); });

  // ---------- modo VS (dois aparelhos na mesma Wi-Fi) ----------
  // Cada aparelho descobre o endereço público da rede (igual para todos na mesma Wi-Fi) e entra numa sala com esse
  // nome num servidor público de mensagens (net.js). Na sala: "hi" (estou aqui), "inv" (desafio), "acc"/"no"
  // (resposta), "cancel"; na partida, "st" 10× por segundo com as peças, os pontos e o total de lixo mandado.
  const VS_START = 3;            // s de contagem antes da primeira peça
  const VS_GONE = 12000;         // ms sem notícias do adversário = ele saiu
  const N = window.QJNet;
  const randId = () => Math.random().toString(36).slice(2, 10);
  const myId = load("qj-id", null) || randId();
  store("qj-id", myId);
  const cleanName = (v) => String(v || "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
  let myName = cleanName(load("qj-name", "")) || `Jogador ${100 + Math.floor(Math.random() * 900)}`;
  store("qj-name", myName);
  const players = new Map();     // id → { name, busy, seen }
  let lobbyOpen = false, myIp = null, joining = null;
  let roomSel = "";              // "" = fora de sala; "wifi" = mesma rede; ou o número de sala digitado
  let invite = null;             // desafio que eu mandei: { to, name, seed, at, timer }
  let incoming = null;           // desafio que recebi e estou mostrando: { id, name, seed }
  const answered = new Set();    // sementes de desafios já respondidos (o desafio é repetido até ter resposta)
  const vsPlaying = () => !!(vs && !vs.result);

  const net = N.create({ id: myId, onMessage: onNet, onStatus: () => lobbyStatus() });
  setInterval(() => {
    if (!net.room) return;
    net.send(null, { t: "hi", name: myName, busy: vsPlaying() });
    const now = Date.now();
    let changed = false;
    for (const [id, p] of players) if (now - p.seen > 7000) { players.delete(id); changed = true; }
    if (changed) renderPlayers();
  }, 2000);
  addEventListener("pagehide", () => net.leave());

  // gerador de números com semente: os dois aparelhos recebem a mesma sequência de peças
  function seeded(a) {
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // a sala é um resumo (SHA-256) do número digitado; só pela Wi-Fi, se a pessoa pedir, o endereço da rede é consultado
  async function joinRoom() {
    const sel = roomSel;
    players.clear(); renderPlayers();
    let key = null;
    if (sel === "wifi") {
      lobbyStatus("Procurando a sua rede…");
      myIp = myIp || await N.publicIp();
      if (myIp) key = await N.roomKey("ip:" + myIp);
    } else key = await N.roomKey("code:" + sel);
    if (sel !== roomSel) return;                   // trocou de sala enquanto procurava
    if (!key) { roomSel = ""; renderPlayers(); lobbyStatus("Não consegui reconhecer a rede. Use um número de sala."); return; }
    net.join(key);
    lobbyStatus();
    net.send(null, { t: "hi", name: myName, busy: vsPlaying() });
  }
  function ensureNet() {
    if (!roomSel || net.room || joining) return;
    joining = joinRoom().finally(() => { joining = null; if (roomSel && !net.room) ensureNet(); });
  }
  function switchRoom(sel) {
    roomSel = sel;
    net.leave();
    players.clear();
    ensureNet();
  }

  function lobbyStatus(text) {
    const el = $("#lobbyStatus");
    if (text) { el.textContent = text; return; }
    if (!roomSel) el.textContent = "Combine um número com o outro jogador: os dois digitam o mesmo e tocam em Entrar.";
    else if (!net.room) return;
    else if (!net.online) el.textContent = navigator.onLine === false ? "Sem internet: o modo VS precisa de internet." : "Conectando…";
    else el.textContent = roomSel === "wifi" ? "Procurando jogadores na mesma Wi-Fi…" : `Você está na sala ${roomSel}`;
  }

  function renderPlayers() {
    const box = $("#players");
    box.textContent = "";
    box.hidden = !roomSel;
    if (!players.size) {
      const d = document.createElement("div");
      d.className = "searching";
      d.textContent = roomSel === "wifi" ? "Abra o QuadraJelly em outro aparelho na mesma Wi-Fi e toque em Modo VS"
        : `Esperando o outro jogador entrar na sala ${roomSel}…`;
      box.append(d);
      return;
    }
    for (const [id, p] of players) {
      const row = document.createElement("div"), name = document.createElement("span"), btn = document.createElement("button");
      row.className = "player"; name.textContent = p.name;
      btn.className = "primary"; btn.textContent = p.busy ? "jogando…" : "Desafiar"; btn.disabled = p.busy;
      btn.addEventListener("click", () => { sfx.unlock(); sendInvite(id, p.name); });
      row.append(name, btn);
      box.append(row);
    }
  }

  function dialog(title, sub, buttons) {
    $("#dlgTitle").textContent = title; $("#dlgSub").textContent = sub;
    const box = $("#dlgBtns");
    box.textContent = "";
    for (const [label, cls, fn] of buttons) {
      const b = document.createElement("button");
      b.className = cls; b.textContent = label;
      b.addEventListener("click", () => { sfx.unlock(); $("#dlg").hidden = true; if (fn) fn(); });
      box.append(b);
    }
    $("#dlg").hidden = false;
  }
  const closeDialog = () => { $("#dlg").hidden = true; };

  function sendInvite(id, name) {
    cancelInvite();
    const seed = (Math.random() * 4294967296) >>> 0;
    const send = () => net.send(id, { t: "inv", name: myName, seed });
    invite = { to: id, name, seed, at: Date.now(), timer: setInterval(() => {
      if (Date.now() - invite.at > 25000) { cancelInvite(); dialog("Sem resposta", `${name} não respondeu ao desafio.`, [["OK", "primary"]]); }
      else send();
    }, 2500) };
    send();
    dialog("Desafio enviado", `Esperando ${name} aceitar…`, [["Cancelar", "ghost", () => cancelInvite(true)]]);
  }
  function cancelInvite(tell) {
    if (!invite) return;
    clearInterval(invite.timer);
    if (tell) net.send(invite.to, { t: "cancel", seed: invite.seed });
    invite = null;
  }

  function onNet(m) {
    const now = Date.now();
    const known = players.get(m.id);
    if (m.t === "hi") {
      const name = cleanName(m.name) || "Jogador";
      if (!known && players.size >= 20) return;   // ninguém lota a lista com jogadores falsos
      players.set(m.id, { name, busy: !!m.busy, seen: now });
      if (!known) { net.send(null, { t: "hi", name: myName, busy: vsPlaying() }); if (lobbyOpen) sfx.tick(); }
      if (!known || known.name !== name || known.busy !== !!m.busy) renderPlayers();
      if (vs && vs.rival.id === m.id) vs.rival.name = name;
    } else if (m.t === "bye") {
      players.delete(m.id); renderPlayers();
      if (vsPlaying() && vs.rival.id === m.id) rivalLeft();
    } else if (m.t === "inv" && typeof m.seed === "number") {
      if (answered.has(m.seed) || (incoming && incoming.seed === m.seed)) return;
      if (vsPlaying()) { answered.add(m.seed); net.send(m.id, { t: "no", seed: m.seed, busy: true }); return; }
      const name = cleanName(m.name) || "Jogador";
      if (invite && invite.to === m.id) {
        // os dois se desafiaram ao mesmo tempo: vale o desafio de quem tem o id menor
        if (m.id < myId) { cancelInvite(); accept({ id: m.id, name, seed: m.seed }); }
        return;
      }
      cancelInvite(true);
      incoming = { id: m.id, name, seed: m.seed };
      sfx.level(); buzz(40);
      dialog(`${name} te desafiou!`, "Partida VS: as mesmas peças para os dois; quem fizer linhas manda lixo para o outro.", [
        ["Aceitar", "primary", () => accept(incoming)],
        ["Recusar", "ghost", () => { answered.add(incoming.seed); net.send(incoming.id, { t: "no", seed: incoming.seed }); incoming = null; }],
      ]);
    } else if (m.t === "cancel") {
      if (incoming && incoming.id === m.id && incoming.seed === m.seed) { incoming = null; closeDialog(); }
    } else if (m.t === "acc" || (m.t === "st" && invite && invite.to === m.id && m.m === invite.seed)) {
      // aceitou (ou já está jogando a partida que eu propus, se a resposta se perdeu)
      if (invite && invite.to === m.id && (m.seed === invite.seed || m.m === invite.seed)) {
        const r = { id: m.id, name: invite.name, seed: invite.seed };
        cancelInvite();
        startMatch(r);
      }
    } else if (m.t === "no") {
      if (invite && invite.to === m.id && m.seed === invite.seed) {
        const name = invite.name;
        cancelInvite();
        dialog(m.busy ? `${name} está jogando` : `${name} recusou`, m.busy ? "Tente de novo quando a partida acabar." : "Fica para a próxima!", [["OK", "primary"]]);
      }
    } else if (m.t === "st" && vs && vs.rival.id === m.id && m.m === vs.seed) {
      rivalState(m);
    }
  }

  function accept(r) {
    incoming = null;
    answered.add(r.seed);
    net.send(r.id, { t: "acc", seed: r.seed, name: myName });
    setTimeout(() => net.send(r.id, { t: "acc", seed: r.seed, name: myName }), 400);
    startMatch(r);
  }

  function startMatch(r) {
    closeDialog();
    lobbyOpen = false;
    for (const id of ["#lobby", "#menu", "#over"]) $(id).hidden = true;
    vs = { rival: { id: r.id, name: r.name }, seed: r.seed, lastRx: Date.now(), sendAt: 0, result: null, why: "",
           bodies: new Map(), score: 0, lines: 0, pending: 0, over: false, atkSeen: 0 };
    document.body.classList.add("vs");
    $("#rival").hidden = false;
    $("#rivalName").textContent = r.name;
    fit();
    resize();
    newGame(seeded(r.seed));
    game.spawnAt = VS_START;
  }

  // corpo → [id, tipo, casas, x, y, ângulo] (posição e giro arredondados; a miniatura desenha a peça sem amassar)
  const packBody = (b) => [b.id, b.kind, b.cells.map(([x, y]) => `${x}${y}`).join(""), Math.round(b.cx * 100), Math.round(b.cy * 100), Math.round(b.angle * 1000)];
  function sendState(force) {
    const now = performance.now();
    if (!force && now < vs.sendAt) return;
    vs.sendAt = now + (vs.result ? 1000 : 100);
    net.send(vs.rival.id, { t: "st", m: vs.seed, b: game.bodies.map(packBody), s: game.score, l: game.lines, a: game.sent, p: game.pending, o: game.over ? 1 : 0 });
  }

  function vsTick() {
    sendState(false);
    if (vsPlaying() && Date.now() - vs.lastRx > VS_GONE) rivalLeft();
  }

  function rivalState(m) {
    vs.lastRx = Date.now();
    const num = (v, d = 0) => (typeof v === "number" && isFinite(v) ? v : d);
    vs.score = num(m.s); vs.lines = num(m.l); vs.pending = num(m.p); vs.over = !!m.o;
    $("#rivalScore").textContent = fmt(vs.score);
    $("#rivalLines").textContent = String(vs.lines);
    // lixo: o adversário manda o total acumulado, então mensagem perdida não perde lixo
    const a = Math.min(num(m.a), vs.atkSeen + 20);
    if (a > vs.atkSeen && !game.over) game.receiveGarbage(a - vs.atkSeen);
    vs.atkSeen = Math.max(vs.atkSeen, a);
    if (Array.isArray(m.b)) {
      const keep = new Set();
      for (const e of m.b.slice(0, 120)) {
        if (!Array.isArray(e) || !Object.hasOwn(COLOR, e[1]) || typeof e[2] !== "string" || !/^(\d\d){1,12}$/.test(e[2])) continue;
        const key = e[0] + e[1] + e[2];
        keep.add(e[0]);
        let r = vs.bodies.get(e[0]);
        const x = num(e[3]) / 100, y = num(e[4]) / 100, a = num(e[5]) / 1000;
        if (!r || r.key !== key) {
          const cells = e[2].match(/\d\d/g).map((c) => [+c[0], +c[1]]);
          r = { key, b: J.makeBody(e[1], cells), x, y, a };
          vs.bodies.set(e[0], r);
        }
        r.tx = x; r.ty = y; r.ta = a;
      }
      for (const id of vs.bodies.keys()) if (!keep.has(id)) vs.bodies.delete(id);
    }
    if (vs.over && vsPlaying()) finishVs("win", `${vs.rival.name} chegou no topo`);
  }

  function drawRival(now, dt) {
    const w = rivalCanvas.width, h = rivalCanvas.height;
    if (!w) return;
    const u = w / COLS, k = Math.min(1, dt * 14);
    rctx.setTransform(1, 0, 0, 1, 0, 0);
    rctx.clearRect(0, 0, w, h);
    if (look.bg === "ceu") { rctx.fillStyle = "rgba(255,255,255,.35)"; rctx.fillRect(0, 0, w, h); }
    for (const r of vs.bodies.values()) {
      let da = r.ta - r.a;
      da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;   // gira pelo caminho mais curto
      r.x += (r.tx - r.x) * k; r.y += (r.ty - r.y) * k; r.a += da * k;
      J.place(r.b, r.x, r.y, r.a);
      drawBody(rctx, r.b, u, now, false);
    }
    if (vs.pending > 0) {
      rctx.fillStyle = "rgba(255,70,100,.8)";
      rctx.fillRect(0, h - Math.min(ROWS, vs.pending) * u, u * .3, Math.min(ROWS, vs.pending) * u);
    }
    if (vs.over || (vs.result && !vs.over)) {
      rctx.fillStyle = "rgba(8,6,22,.55)"; rctx.fillRect(0, 0, w, h);
      rctx.font = `800 ${u * 1.6}px system-ui, -apple-system, sans-serif`;
      rctx.textAlign = "center"; rctx.textBaseline = "middle"; rctx.fillStyle = "#ffffff";
      rctx.fillText(vs.over ? "Fora!" : vs.result === "win" ? "Saiu" : "Venceu", w / 2, h * .4);
    }
  }

  function rivalLeft() { if (vsPlaying()) finishVs("win", `${vs.rival.name} saiu da partida`); }

  // a partida acabou por algo de fora do meu jogo (o adversário perdeu ou saiu, ou eu desisti)
  function finishVs(result, why) {
    vs.result = result; vs.why = why;
    game.gameOver();
    game.events.length = 0;
    endGame();
  }

  // fim da partida (chamado pelo endGame): quem chegou no topo primeiro perde
  function vsEnd() {
    if (!vs.result) { vs.result = "lose"; vs.why = `${vs.rival.name} venceu`; }
    sendState(true);
    if (vs.result === "win") sfx.level(); else sfx.over();
  }

  function vsLeave() {
    vs = null;
    document.body.classList.remove("vs");
    $("#rival").hidden = true;
    fit(); resize();
    game = new J.Game(); game.over = true;   // volta ao fundo parado do menu
    if (!lobbyOpen) { roomSel = ""; net.leave(); players.clear(); }
  }

  function openLobby() {
    lobbyOpen = true;
    $("#menu").hidden = true;
    $("#vsName").value = myName;
    $("#vsCode").value = roomSel && roomSel !== "wifi" ? roomSel : load("qj-room", "");
    renderPlayers();
    lobbyStatus();
    $("#lobby").hidden = false;
    ensureNet();
  }
  function closeLobby() {
    lobbyOpen = false;
    cancelInvite(true);
    $("#lobby").hidden = true;
    if (!vs) { roomSel = ""; net.leave(); players.clear(); }
    openMenu();
  }
  $("#btnVs").addEventListener("click", () => { sfx.unlock(); openLobby(); });
  $("#btnLobbyBack").addEventListener("click", () => closeLobby());
  $("#vsName").addEventListener("input", (e) => {
    const v = cleanName(e.target.value);
    if (v) { myName = v; store("qj-name", myName); }
  });
  $("#vsName").addEventListener("change", () => { $("#vsName").value = myName; net.send(null, { t: "hi", name: myName, busy: vsPlaying() }); });
  $("#vsName").addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); });
  const enterCode = () => {
    const c = $("#vsCode").value.replace(/\D/g, "").slice(0, 8);
    $("#vsCode").value = c;
    if (c.length < 3) { lobbyStatus("Use um número com pelo menos 3 dígitos (quanto maior, mais difícil de um estranho adivinhar)."); return; }
    store("qj-room", c);
    if (c !== roomSel || !net.room) switchRoom(c);
  };
  $("#btnWifi").addEventListener("click", () => { sfx.unlock(); if (roomSel !== "wifi" || !net.room) switchRoom("wifi"); });
  $("#btnCode").addEventListener("click", () => { sfx.unlock(); enterCode(); $("#vsCode").blur(); });
  $("#vsCode").addEventListener("keydown", (e) => { if (e.key === "Enter") { enterCode(); e.target.blur(); } });
  $("#btnGiveUp").addEventListener("click", () => {
    if (!vsPlaying()) return;
    $("#menu").hidden = true;
    finishVs("lose", "Você desistiu");
  });
  $("#btnRematch").addEventListener("click", () => {
    sfx.unlock();
    if (!vs) return;
    if (!players.has(vs.rival.id)) { dialog(`${vs.rival.name} saiu`, "Não dá para pedir revanche agora.", [["OK", "primary"]]); return; }
    sendInvite(vs.rival.id, vs.rival.name);
  });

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
