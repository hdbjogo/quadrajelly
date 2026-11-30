// Física de gelatina e regras do jogo (sem desenho). Unidade = 1 bloco; y cresce para baixo.
// Cada peça é um corpo mole: uma malha de pontos (meio bloco de espaçamento) que tenta voltar ao
// formato original ("shape matching"), com gravidade, atrito e colisão ponto-contra-contorno.
(function (root) {
  "use strict";

  const COLS = 10, ROWS = 18, DT = 1 / 120;
  const SHAPES = {
    I: [[0, 0], [1, 0], [2, 0], [3, 0]],
    O: [[0, 0], [1, 0], [0, 1], [1, 1]],
    T: [[0, 0], [1, 0], [2, 0], [1, 1]],
    S: [[1, 0], [2, 0], [0, 1], [1, 1]],
    Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
    J: [[0, 0], [0, 1], [1, 1], [2, 1]],
    L: [[2, 0], [0, 1], [1, 1], [2, 1]],
  };
  const KINDS = Object.keys(SHAPES);

  const P = {
    gravity: 26,        // blocos/s²
    damping: 0.996,
    stiffness: 0.16,    // quão rápido a gelatina volta ao formato (por passo)
    activeStiffness: 0.3,
    iterations: 3,
    friction: 0.05,     // bem baixo: a gelatina escorrega muito
    floorFriction: 0.05,
    maxStep: 0.3,       // velocidade máxima por passo (evita atravessar)
    fall: 1.7,          // queda da peça controlada (blocos/s), sobe com o nível
    drop: 15,
    fullRow: 0.93,      // fração da faixa coberta para a linha estourar
    // depois de pousar, a peça se esforça cada vez mais para se endireitar e encaixar no grid
    alignDelay: 1.1,    // s parada antes de começar (antes disso ela escorrega livre)
    alignRamp: 2.0,     // s para o esforço crescer uma unidade
    alignMaxEffort: 1.8,// esforço máximo (entalada, ela continua tentando com mais força)
    alignRot: 0.006,    // empurrão de giro por unidade de esforço (≈ 25°/s quando nada atrapalha)
    alignPos: 0.004,    // empurrão lateral por unidade de esforço (≈ 0,3 bloco/s)
    firmStiffness: 0.24, // fica um pouco mais firme conforme se acomoda
    settledDamping: 0.985, // peça já pousada é mais viscosa (mas ainda desliza bastante), sem tranco
    restSpeed: 0.012,
    settledWeight: 2.5,   // peça assentada é mais "pesada": cede menos a encostões
    pushMax: 7,         // empurrão máximo de uma queda forte nas peças atingidas (blocos/s)
    pushMinSpeed: 3,    // abaixo desta velocidade de queda não empurra
    landKeep: 0.6,      // fração do embalo lateral que sobra depois da pancada
    bounce: 0.42,       // quique: a peça sobe com esta fração da velocidade com que bateu
    landNormal: 0.6,    // contato só conta como pouso se empurrar a peça para cima (encostão de lado: ela desliza)
    slipMargin: 0.4,    // peça que cai pega só na quina de outra (até isto de sobreposição): é empurrada de lado, para dentro do vão
    gapBounce: 0.1,     // pousou espremida entre peças: quica só esta fração (desliza para dentro do vão)
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  let nextId = 1;

  // volta de meio em meio bloco ao redor de uma casa, no sentido horário da tela
  const RING = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];

  function makeBody(kind, cells, src) {
    const keyIdx = new Map(), local = [];
    const add = (hx, hy) => {
      const k = (hx + 64) * 256 + (hy + 64);
      let i = keyIdx.get(k);
      if (i === undefined) { i = local.length / 2; keyIdx.set(k, i); local.push(hx / 2, hy / 2); }
      return i;
    };
    const cellPts = cells.map(([cx, cy]) => {
      const ids = [];
      for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) ids.push(add(2 * cx + i, 2 * cy + j));
      return ids; // ids[4] = centro da casa
    });
    // contorno: arestas das casas que não são compartilhadas
    const edges = new Map();
    for (const [cx, cy] of cells) for (let e = 0; e < 8; e++) {
      const a = add(2 * cx + RING[e][0], 2 * cy + RING[e][1]);
      const b = add(2 * cx + RING[(e + 1) % 8][0], 2 * cy + RING[(e + 1) % 8][1]);
      const rev = b * 65536 + a;
      if (edges.has(rev)) edges.delete(rev); else edges.set(a * 65536 + b, [a, b]);
    }
    const nextOf = new Map();
    for (const [a, b] of edges.values()) nextOf.set(a, b);
    const start = nextOf.keys().next().value;
    const boundary = [start];
    for (let v = nextOf.get(start); v !== start && boundary.length <= nextOf.size; v = nextOf.get(v)) boundary.push(v);

    const n = local.length / 2;
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += local[2 * i]; my += local[2 * i + 1]; }
    mx /= n; my /= n;
    const rest = new Float64Array(2 * n);
    for (let i = 0; i < n; i++) { rest[2 * i] = local[2 * i] - mx; rest[2 * i + 1] = local[2 * i + 1] - my; }
    const pos = new Float64Array(2 * n), prev = new Float64Array(2 * n);
    if (src) {
      for (const [k, i] of keyIdx) {
        const j = src.keyIdx.get(k);
        pos[2 * i] = src.pos[2 * j]; pos[2 * i + 1] = src.pos[2 * j + 1];
        prev[2 * i] = src.prev[2 * j]; prev[2 * i + 1] = src.prev[2 * j + 1];
      }
    }
    let area = 0;
    for (let k = 0; k < boundary.length; k++) {
      const a = boundary[k], b = boundary[(k + 1) % boundary.length];
      area += rest[2 * a] * rest[2 * b + 1] - rest[2 * b] * rest[2 * a + 1];
    }
    return {
      id: nextId++, kind, cells, cellPts, keyIdx, rest, n, pos, prev,
      boundary: Int32Array.from(boundary), restArea: Math.abs(area) / 2,
      angle: src ? src.angle : 0, ctrlAngle: 0, cx: 0, cy: 0, aabb: [0, 0, 0, 0],
      landedAt: src ? src.landedAt : -1,
    };
  }

  function place(b, x, y, angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    for (let i = 0; i < b.n; i++) {
      const qx = b.rest[2 * i], qy = b.rest[2 * i + 1];
      b.pos[2 * i] = b.prev[2 * i] = x + c * qx - s * qy;
      b.pos[2 * i + 1] = b.prev[2 * i + 1] = y + s * qx + c * qy;
    }
    b.angle = b.ctrlAngle = angle; b.cx = x; b.cy = y;
    updateAabb(b);
  }

  function updateAabb(b) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const p = b.pos;
    for (let i = 0; i < b.n; i++) {
      const x = p[2 * i], y = p[2 * i + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    b.aabb[0] = x0; b.aabb[1] = y0; b.aabb[2] = x1; b.aabb[3] = y1;
  }

  // puxa cada ponto para o formato original, girado e posicionado como o corpo está agora
  function shapeMatch(b, k, forcedAngle, effort = 0) {
    const p = b.pos, q = b.rest, n = b.n;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += p[2 * i]; cy += p[2 * i + 1]; }
    cx /= n; cy /= n;
    let a = forcedAngle;
    if (a === undefined) {
      let sc = 0, ss = 0;
      for (let i = 0; i < n; i++) {
        const px = p[2 * i] - cx, py = p[2 * i + 1] - cy, qx = q[2 * i], qy = q[2 * i + 1];
        sc += qx * px + qy * py; ss += qx * py - qy * px;
      }
      a = Math.atan2(ss, sc);
    }
    b.angle = a; b.cx = cx; b.cy = cy;
    let gx = cx;
    if (effort > 0) {
      // encaixe: o formato-alvo fica só um pouquinho à frente (girado para o múltiplo de 90° e deslizado
      // para a coluna certa). Empurrão pequeno = movimento lento; o esforço cresce se ela estiver entalada.
      const snap = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
      const capR = P.alignRot * effort, capP = P.alignPos * effort;
      const cs = Math.cos(snap), sn = Math.sin(snap), ref = b.cellPts[0][4];
      const rx = cx + cs * q[2 * ref] - sn * q[2 * ref + 1];
      a += clamp(snap - a, -capR, capR);
      gx += clamp(Math.round(rx - 0.5) + 0.5 - rx, -capP, capP);
    }
    const c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i < n; i++) {
      const qx = q[2 * i], qy = q[2 * i + 1];
      p[2 * i] += (gx + c * qx - s * qy - p[2 * i]) * k;
      p[2 * i + 1] += (cy + s * qx + c * qy - p[2 * i + 1]) * k;
    }
  }

  function pointInBody(b, x, y) {
    const p = b.pos, poly = b.boundary, m = poly.length;
    let inside = false;
    for (let k = 0, l = m - 1; k < m; l = k++) {
      const xi = p[2 * poly[k]], yi = p[2 * poly[k] + 1], xj = p[2 * poly[l]], yj = p[2 * poly[l] + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function bodyArea(b) {
    const p = b.pos, poly = b.boundary, m = poly.length;
    let a = 0;
    for (let k = 0; k < m; k++) {
      const i = poly[k], j = poly[(k + 1) % m];
      a += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1];
    }
    return Math.abs(a) / 2;
  }

  class Game {
    constructor(rng = Math.random) {
      this.rng = rng;
      this.bodies = [];
      this.active = null;
      this.time = 0;
      this.score = 0; this.lines = 0; this.level = 1;
      this.bag = [];
      this.next = this.draw();
      this.spawnAt = 0.4;
      this.over = false;
      this.events = [];
      this.rowFull = new Array(ROWS).fill(0);
      this.checkAt = 0;
      this.targetX = COLS / 2; this.targetAngle = 0; this.dropping = false;
      this.touch = false;
      // modo VS: linhas de lixo esperando para subir (pending) e total já mandado ao adversário (sent)
      this.pending = 0; this.sent = 0;
    }

    // modo VS: o adversário mandou n linhas de lixo; sobem por baixo antes da próxima peça aparecer
    receiveGarbage(n) {
      if (this.over || !(n > 0)) return;
      this.pending = Math.min(20, this.pending + n);
      this.events.push({ type: "incoming", n });
    }

    // empurra tudo n blocos para cima e põe n linhas de lixo cinza embaixo, com um buraco na mesma coluna
    raise(n) {
      for (const b of this.bodies) {
        for (let i = 0; i < b.n; i++) { b.pos[2 * i + 1] -= n; b.prev[2 * i + 1] -= n; }
        b.cy -= n; if (b.lastCy !== undefined) b.lastCy -= n;
        updateAabb(b);
      }
      const hole = Math.floor(Math.random() * COLS);  // sorteio à parte: não mexe na sequência de peças (igual para os dois)
      for (let r = 0; r < n; r++) {
        for (const [x0, x1] of [[0, hole], [hole + 1, COLS]]) {
          if (x1 <= x0) continue;
          const cells = [];
          for (let x = x0; x < x1; x++) cells.push([x, 0]);
          const g = makeBody("G", cells);
          place(g, (x0 + x1) / 2, ROWS - 0.5 - r, 0);
          g.landedAt = this.time - 5; g.contactAt = this.time; g.garbage = true;
          this.bodies.unshift(g);
        }
      }
      this.rowFull.fill(0);
      this.events.push({ type: "raise", n, hole });
    }

    draw() {
      if (!this.bag.length) {
        this.bag = KINDS.slice();
        for (let i = this.bag.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]]; }
      }
      return this.bag.pop();
    }

    fallSpeed() { return P.fall + (this.level - 1) * 0.3; }

    spawn() {
      if (this.pending > 0) {
        const n = Math.min(4, this.pending);
        this.pending -= n;
        this.raise(n);
      }
      const kind = this.next;
      this.next = this.draw();
      const b = makeBody(kind, SHAPES[kind]);
      let minY = Infinity, minX = Infinity, maxX = -Infinity;
      for (let i = 0; i < b.n; i++) {
        minY = Math.min(minY, b.rest[2 * i + 1]);
        minX = Math.min(minX, b.rest[2 * i]); maxX = Math.max(maxX, b.rest[2 * i]);
      }
      place(b, Math.floor((COLS - (maxX - minX)) / 2) - minX, -minY + 0.05, 0);
      this.targetX = b.cx; this.targetAngle = 0; this.dropping = false;
      // sem espaço para a peça nova: fim de jogo
      for (const o of this.bodies) {
        if (o.aabb[1] > b.aabb[3] || o.aabb[3] < b.aabb[1] || o.aabb[0] > b.aabb[2] || o.aabb[2] < b.aabb[0]) continue;
        for (const i of b.boundary) if (pointInBody(o, b.pos[2 * i], b.pos[2 * i + 1])) { this.gameOver(); return; }
      }
      this.bodies.push(b);
      this.active = b;
      this.events.push({ type: "spawn", kind });
    }

    clampTarget() {
      const b = this.active;
      if (!b) return;
      const c = Math.cos(this.targetAngle), s = Math.sin(this.targetAngle);
      let mn = Infinity, mx = -Infinity;
      for (let i = 0; i < b.n; i++) {
        const x = c * b.rest[2 * i] - s * b.rest[2 * i + 1];
        if (x < mn) mn = x; if (x > mx) mx = x;
      }
      // a borda esquerda da peça sempre numa coluna inteira do grid
      const left = clamp(Math.round(this.targetX + mn), 0, Math.round(COLS - (mx - mn)));
      this.targetX = left - mn;
    }
    move(dir) { if (this.active) { this.targetX += dir; this.clampTarget(); } }
    setTargetX(x) { if (this.active) { this.targetX = x; this.clampTarget(); } }
    rotate() {
      if (!this.active) return;
      this.targetAngle += Math.PI / 2;
      this.clampTarget();
      this.events.push({ type: "rotate" });
    }
    drop() { if (this.active) this.dropping = true; }

    land() {
      const b = this.active;
      this.active = null;
      b.landedAt = this.time;
      // queda forte empurra um pouco as peças atingidas (para o lado/baixo, nunca para cima)
      const speed = this.dropping ? P.drop : this.fallSpeed();
      // quica: a peça inteira sobe com parte da velocidade da pancada (a gelatina absorve o resto)
      // veio deslizando encostada dos lados (num vão): quase não quica. Só as quinas tocando ao pousar não conta
      const squeezed = (b.sideT || 0) >= 0.04;
      const up = speed * P.bounce * (squeezed ? P.gapBounce : 1) * DT;
      for (let i = 0; i < b.n; i++) {
        b.prev[2 * i] = b.pos[2 * i] - (b.pos[2 * i] - b.prev[2 * i]) * P.landKeep;
        b.prev[2 * i + 1] = b.pos[2 * i + 1] + up;
      }
      const k = clamp((speed - P.pushMinSpeed) / (P.drop - P.pushMinSpeed), 0, 1);
      if (k > 0) {
        for (const o of this.hit) {
          let dx = o.cx - b.cx, dy = Math.max(0, o.cy - b.cy);
          const d = Math.hypot(dx, dy) || 1;
          dx /= d; dy /= d;
          const vx = dx * P.pushMax * k * DT, vy = dy * P.pushMax * k * DT;
          for (let i = 0; i < o.n; i++) { o.prev[2 * i] -= vx; o.prev[2 * i + 1] -= vy; }
          o.landedAt = this.time; o.settle = 0; o.still = 0; o.speed = 0;  // acorda (sem freio por um instante)
          this.events.push({ type: "push", id: o.id });
        }
      }
      this.events.push({ type: "land", id: b.id, speed, x: b.cx, y: b.aabb[3] });
      this.dropping = false;
      this.spawnAt = this.time + 0.45;
    }

    gameOver() {
      if (this.over) return;
      this.over = true;
      this.active = null;
      this.events.push({ type: "over" });
    }

    walls(b) {
      const p = b.pos, q = b.prev, act = b === this.active;
      for (let i = 0; i < b.n; i++) {
        const xi = 2 * i, yi = xi + 1;
        if (p[xi] < 0) { p[xi] = 0; q[yi] = p[yi] - (p[yi] - q[yi]) * (1 - P.friction); }
        else if (p[xi] > COLS) { p[xi] = COLS; q[yi] = p[yi] - (p[yi] - q[yi]) * (1 - P.friction); }
        if (p[yi] > ROWS) {
          p[yi] = ROWS;
          q[xi] = p[xi] - (p[xi] - q[xi]) * (1 - P.floorFriction);
          if (act) this.touch = true;
        }
      }
    }

    invMass(b) {
      if (b === this.active || b.landedAt < 0) return 1;
      const resting = this.time - b.landedAt > 0.5 && (b.speed || 0) < P.restSpeed * 2;
      return resting ? 1 / P.settledWeight : 1;
    }

    // pontos do contorno de A que entraram em B saem pela aresta mais próxima de B (os dois cedem)
    collide(A, B) {
      const pa = A.pos, qa = A.prev, pb = B.pos, poly = B.boundary, m = poly.length;
      const x0 = B.aabb[0], y0 = B.aabb[1], x1 = B.aabb[2], y1 = B.aabb[3];
      const act = A === this.active || B === this.active;
      const ma = this.invMass(A), mb = this.invMass(B), wa = ma / (ma + mb), wb = mb / (ma + mb);
      for (let t = 0; t < A.boundary.length; t++) {
        const ia = A.boundary[t];
        const x = pa[2 * ia], y = pa[2 * ia + 1];
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        if (!pointInBody(B, x, y)) continue;
        let best = Infinity, bk = 0, bt = 0, cxp = 0, cyp = 0;
        for (let k = 0; k < m; k++) {
          const a = poly[k], c = poly[(k + 1) % m];
          const ax = pb[2 * a], ay = pb[2 * a + 1], ex = pb[2 * c] - ax, ey = pb[2 * c + 1] - ay;
          const len2 = ex * ex + ey * ey || 1e-9;
          const u = clamp(((x - ax) * ex + (y - ay) * ey) / len2, 0, 1);
          const px = ax + ex * u, py = ay + ey * u, d = (px - x) * (px - x) + (py - y) * (py - y);
          if (d < best) { best = d; bk = k; bt = u; cxp = px; cyp = py; }
        }
        let dx = cxp - x, dy = cyp - y;
        if (act && Math.abs(dy) > Math.abs(dx)) {
          // quinas arredondadas: se der para sair de lado com pouco, sai de lado (escorrega para o vão em vez de pousar na quina)
          let hd = Infinity, hk = 0, hu = 0;
          for (let k = 0; k < m; k++) {
            const a = poly[k], c = poly[(k + 1) % m];
            const ax = pb[2 * a], ay = pb[2 * a + 1], ex = pb[2 * c] - ax, ey = pb[2 * c + 1] - ay;
            if (Math.abs(ey) < 2 * Math.abs(ex) || (y - ay) * (y - ay - ey) > 0) continue;
            const u = (y - ay) / ey, d = ax + ex * u - x;
            if (Math.abs(d) < Math.abs(hd)) { hd = d; hk = k; hu = u; }
          }
          if (Math.abs(hd) < P.slipMargin) { dx = hd; dy = 0; bk = hk; bt = hu; }
        }
        pa[2 * ia] += dx * wa; pa[2 * ia + 1] += dy * wa;
        const e0 = poly[bk], e1 = poly[(bk + 1) % m];
        const s = wb / ((1 - bt) * (1 - bt) + bt * bt);
        pb[2 * e0] -= dx * (1 - bt) * s; pb[2 * e0 + 1] -= dy * (1 - bt) * s;
        pb[2 * e1] -= dx * bt * s; pb[2 * e1 + 1] -= dy * bt * s;
        const dl = Math.sqrt(dx * dx + dy * dy) || 1e-9, nx = dx / dl, ny = dy / dl;
        let vx = pa[2 * ia] - qa[2 * ia], vy = pa[2 * ia + 1] - qa[2 * ia + 1];
        const vn = vx * nx + vy * ny;
        vx = (vx - vn * nx) * (1 - P.friction) + vn * nx;
        vy = (vy - vn * ny) * (1 - P.friction) + vn * ny;
        qa[2 * ia] = pa[2 * ia] - vx; qa[2 * ia + 1] = pa[2 * ia + 1] - vy;
        if (act) {
          // só pousa quando o contato a apoia por baixo; encostando de lado, continua descendo e desliza
          const up = A === this.active ? -ny : ny;
          if (up > P.landNormal) { this.touch = true; this.hit.add(A === this.active ? B : A); }
          else this.active.sideAt = this.time;
        }
        A.contactAt = B.contactAt = this.time;
      }
    }

    step() {
      const dt = DT;
      this.time += dt;
      if (this.over) return;
      if (!this.active && this.time >= this.spawnAt) { this.spawn(); if (this.over) return; }
      const g = P.gravity * dt * dt, ms = P.maxStep;
      for (const b of this.bodies) {
        const p = b.pos, q = b.prev;
        if (b === this.active) {
          b.ctrlAngle += clamp(this.targetAngle - b.ctrlAngle, -11 * dt, 11 * dt);
          const dvx = clamp((this.targetX - b.cx) * 14, -9, 9) * dt;
          const dvy = (this.dropping ? P.drop : this.fallSpeed()) * dt;
          for (let i = 0; i < b.n; i++) {
            let vx = p[2 * i] - q[2 * i], vy = p[2 * i + 1] - q[2 * i + 1];
            vx += (dvx - vx) * 0.3; vy += (dvy - vy) * 0.3;
            q[2 * i] = p[2 * i]; q[2 * i + 1] = p[2 * i + 1];
            p[2 * i] += vx; p[2 * i + 1] += vy;
          }
        } else {
          // assim que pousa, vai ficando viscosa aos poucos (não freia o impacto, só o que vem depois)
          const settled = b.landedAt >= 0 ? clamp((this.time - b.landedAt - 0.25) / 0.6, 0, 1) : 0;
          const damp = P.damping + (P.settledDamping - P.damping) * settled;
          for (let i = 0; i < b.n; i++) {
            // a viscosidade freia giros e deslizes, mas nunca a descida: o que pode cair, cai
            const vx = clamp((p[2 * i] - q[2 * i]) * damp, -ms, ms);
            const dy = p[2 * i + 1] - q[2 * i + 1];
            const vy = clamp(dy * (dy > 0 ? P.damping : damp) + g, -ms, ms);
            q[2 * i] = p[2 * i]; q[2 * i + 1] = p[2 * i + 1];
            p[2 * i] += vx; p[2 * i + 1] += vy;
          }
        }
      }
      this.touch = false;
      this.hit = new Set();
      const bs = this.bodies, nb = bs.length;
      for (let it = 0; it < P.iterations; it++) {
        for (const b of bs) {
          if (b === this.active) shapeMatch(b, P.activeStiffness, b.ctrlAngle);
          else {
            const e = b.settle || 0;
            shapeMatch(b, P.stiffness + (P.firmStiffness - P.stiffness) * Math.min(1, e), undefined, e);
          }
          this.walls(b);
          updateAabb(b);
        }
        for (let i = 0; i < nb; i++) {
          const A = bs[i];
          for (let j = i + 1; j < nb; j++) {
            const B = bs[j];
            if (A.aabb[0] > B.aabb[2] || A.aabb[2] < B.aabb[0] || A.aabb[1] > B.aabb[3] || A.aabb[3] < B.aabb[1]) continue;
            this.collide(A, B);
            this.collide(B, A);
          }
        }
      }
      if (this.active) {
        // espremida de lado sem conseguir descer (vão estreito demais): pousa assim mesmo
        const a = this.active, want = (this.dropping ? P.drop : this.fallSpeed()) * dt;
        const squeezed = a.sideAt === this.time;
        a.sideT = squeezed ? (a.sideT || 0) + dt : this.time - (a.sideAt ?? -1) > 0.1 ? 0 : a.sideT;
        a.stuck = squeezed && a.lastCy !== undefined && a.cy - a.lastCy < want * 0.25 ? (a.stuck || 0) + dt : 0;
        a.lastCy = a.cy;
        if (this.touch || a.stuck > 0.25) this.land();
      }
      // encaixe gradual: peça pousada e parada vai girando/deslizando devagar até ficar reta e na coluna certa
      for (const b of bs) {
        if (b === this.active || b.landedAt < 0) continue;
        const v = b.lastCx === undefined ? 0 : Math.hypot(b.cx - b.lastCx, b.cy - b.lastCy);
        b.lastCx = b.cx; b.lastCy = b.cy;
        b.speed = (b.speed || 0) * 0.92 + v * 0.08;   // velocidade suavizada (evita liga-desliga)
        // começou a se mexer (desentalou, caiu, levou um empurrão): o esforço relaxa rápido, sem arranco
        if (b.speed > P.restSpeed) { b.settle = Math.max(0, (b.settle || 0) - dt * 6); if (b.speed > P.restSpeed * 2.5) b.still = 0; continue; }
        b.still = (b.still || 0) + dt;
        // só se ajeita quem está encostando em outra peça; sozinha, fica onde parou (mesmo torta)
        if (b.contactAt === undefined || this.time - b.contactAt > 0.3) { b.settle = Math.max(0, (b.settle || 0) - dt * 2); continue; }
        if (b.still < P.alignDelay) continue;
        b.settle = Math.min(P.alignMaxEffort, (b.settle || 0) + dt / P.alignRamp);
      }
      if (this.time >= this.checkAt) { this.checkAt = this.time + 0.2; this.checkRows(); this.checkTop(); }
    }

    coverage(r) {
      const y = r + 0.5, cand = this.bodies.filter((b) => b !== this.active && b.aabb[1] <= y && b.aabb[3] >= y);
      if (!cand.length) return 0;
      let hit = 0;
      const S = 50;
      for (let s = 0; s < S; s++) {
        const x = ((s + 0.5) / S) * COLS;
        for (const b of cand) if (x >= b.aabb[0] && x <= b.aabb[2] && pointInBody(b, x, y)) { hit++; break; }
      }
      return hit / S;
    }

    checkRows() {
      const rows = [];
      for (let r = 0; r < ROWS; r++) {
        this.rowFull[r] = this.coverage(r) >= P.fullRow ? this.rowFull[r] + 1 : 0;
        if (this.rowFull[r] >= 2) rows.push(r);
      }
      if (rows.length) this.clearRows(rows);
    }

    clearRows(rows) {
      const cleared = [], keep = [];
      const hitRow = (y) => rows.some((r) => y >= r - 0.08 && y <= r + 1.08);
      for (const b of this.bodies) {
        if (b === this.active) { keep.push(b); continue; }
        const gone = new Set();
        b.cellPts.forEach((ids, ci) => {
          const x = b.pos[2 * ids[4]], y = b.pos[2 * ids[4] + 1];
          if (hitRow(y)) { gone.add(ci); cleared.push({ x, y, kind: b.kind }); }
        });
        if (!gone.size) { keep.push(b); continue; }
        // o que sobrou da peça vira uma ou mais peças novas (partes ligadas pelos lados)
        const left = b.cells.map((c, i) => i).filter((i) => !gone.has(i));
        const seen = new Set();
        for (const i0 of left) {
          if (seen.has(i0)) continue;
          const group = [i0];
          seen.add(i0);
          for (let g = 0; g < group.length; g++) {
            const [ax, ay] = b.cells[group[g]];
            for (const j of left) {
              if (seen.has(j)) continue;
              const [bx, by] = b.cells[j];
              if (Math.abs(ax - bx) + Math.abs(ay - by) === 1) { seen.add(j); group.push(j); }
            }
          }
          const nbody = makeBody(b.kind, group.map((i) => b.cells[i]), b);
          shapeMatch(nbody, 0);
          updateAabb(nbody);
          keep.push(nbody);
        }
      }
      this.bodies = keep;
      // tudo acima das linhas que sumiram "acorda": sem freio nem encaixe até cair e parar de novo
      const top = Math.max(...rows) + 1.1;
      for (const b of keep) {
        if (b === this.active || b.aabb[1] > top) continue;
        b.landedAt = this.time; b.settle = 0; b.still = 0; b.speed = 0;
      }
      const n = rows.length;
      const pts = ([0, 100, 300, 500, 800][Math.min(n, 4)] + Math.max(0, n - 4) * 400) * this.level;
      this.score += pts;
      this.lines += n;
      const lv = 1 + Math.floor(this.lines / 8);
      const up = lv > this.level;
      this.level = lv;
      this.rowFull.fill(0);
      // modo VS: 2 linhas mandam 1 de lixo, 3 mandam 2, 4 ou mais mandam todas; primeiro cancelam o lixo que está vindo
      let attack = n < 2 ? 0 : n < 4 ? n - 1 : n;
      const cancel = Math.min(this.pending, attack);
      this.pending -= cancel; attack -= cancel;
      this.sent += attack;
      this.events.push({ type: "clear", rows, cells: cleared, points: pts, levelUp: up, attack, cancel });
    }

    checkTop() {
      for (const b of this.bodies) {
        if (b === this.active || b.landedAt < 0 || this.time - b.landedAt < 1.2) continue;
        if (b.aabb[1] < 0.35) { this.gameOver(); return; }
      }
    }
  }

  const api = { COLS, ROWS, DT, SHAPES, KINDS, P, Game, makeBody, place, pointInBody, bodyArea, updateAabb, shapeMatch };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.JellyCore = api;
})(this);
