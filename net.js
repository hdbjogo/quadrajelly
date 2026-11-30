// Rede do modo VS: um cliente MQTT mínimo (MQTT 3.1.1 sobre WebSocket) ligado a vários servidores públicos
// ao mesmo tempo. Cada mensagem vai por todos que estiverem conectados e chega uma vez só (descarta repetidas),
// assim basta um servidor funcionando nos dois aparelhos. Roda também no Node (para testes).
(function (root) {
  "use strict";

  const BROKERS = [
    "wss://broker.emqx.io:8084/mqtt",
    "wss://broker.hivemq.com:8884/mqtt",
    "wss://test.mosquitto.org:8081/mqtt",
  ];
  const BASE = "quadrajelly/v1/";
  const enc = new TextEncoder(), dec = new TextDecoder();

  // ---------- pacotes MQTT ----------
  const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  function packet(type, body) {
    const len = [];
    let n = body.length;
    do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; len.push(d); } while (n > 0);
    return Uint8Array.from([type, ...len, ...body]);
  }

  class Conn {
    constructor(url, opts) {
      this.url = url; this.o = opts; this.ws = null; this.ready = false; this.stopped = false;
      this.buf = new Uint8Array(0); this.wait = 1000; this.pid = 1; this.timer = null; this.ping = null;
      this.open();
    }
    open() {
      if (this.stopped) return;
      let ws;
      try { ws = new WebSocket(this.url, ["mqtt"]); } catch { this.retry(); return; }
      this.ws = ws; ws.binaryType = "arraybuffer";
      const giveUp = setTimeout(() => { try { ws.close(); } catch {} }, 8000);
      ws.onopen = () => {
        const { id, will } = this.o, flags = 0x02 | (will ? 0x04 : 0);
        const body = [0, 4, 77, 81, 84, 84, 4, flags, 0, 30, ...str(id)];
        if (will) body.push(...str(will.topic), ...str(will.payload));
        this.send(packet(0x10, body));
      };
      ws.onmessage = (e) => {
        clearTimeout(giveUp);
        const d = new Uint8Array(e.data), b = new Uint8Array(this.buf.length + d.length);
        b.set(this.buf); b.set(d, this.buf.length); this.buf = b;
        this.parse();
      };
      ws.onclose = ws.onerror = () => {
        clearTimeout(giveUp);
        if (this.ws !== ws) return;
        this.ws = null; this.buf = new Uint8Array(0);
        clearInterval(this.ping);
        if (this.ready) { this.ready = false; this.o.onState(); }
        this.retry();
      };
    }
    retry() {
      if (this.stopped) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.open(), this.wait);
      this.wait = Math.min(15000, this.wait * 2);
    }
    send(bytes) { try { if (this.ws && this.ws.readyState === 1) { this.ws.send(bytes); return true; } } catch {} return false; }
    parse() {
      for (;;) {
        const b = this.buf;
        if (b.length < 2) return;
        let len = 0, mul = 1, i = 1, d;
        do { if (i >= b.length) return; d = b[i++]; len += (d & 127) * mul; mul *= 128; } while (d & 128 && i < 5);
        if (b.length < i + len) return;
        const type = b[0] >> 4, body = b.subarray(i, i + len);
        this.buf = b.slice(i + len);
        if (type === 2) { // CONNACK
          if (body[1] !== 0) { try { this.ws.close(); } catch {} return; }
          this.wait = 1000;
          const subs = [];
          for (const t of this.o.topics) subs.push(...str(t), 0);
          const p = this.pid++ & 0xffff || 1;
          this.send(packet(0x82, [p >> 8, p & 255, ...subs]));
          clearInterval(this.ping);
          this.ping = setInterval(() => this.send(Uint8Array.of(0xc0, 0)), 20000);
        } else if (type === 9) { // SUBACK
          if (!this.ready) { this.ready = true; this.o.onState(); }
        } else if (type === 3) { // PUBLISH
          const tl = (body[0] << 8) | body[1], qos = (b[0] >> 1) & 3;
          const topic = dec.decode(body.subarray(2, 2 + tl));
          this.o.onPublish(topic, body.subarray(2 + tl + (qos ? 2 : 0)));
        }
      }
    }
    publish(topic, payload) { return this.ready && this.send(packet(0x30, [...str(topic), ...enc.encode(payload)])); }
    close(lastWords) {
      this.stopped = true; clearTimeout(this.timer); clearInterval(this.ping);
      if (lastWords) this.publish(lastWords.topic, lastWords.payload);
      this.send(Uint8Array.of(0xe0, 0));
      try { this.ws && this.ws.close(); } catch {}
      this.ws = null; this.ready = false;
    }
  }

  // ---------- sala ----------
  // create({ id, onMessage(msg, direct), onStatus(online) }); join(chave da sala); send(paraId | null, objeto)
  function create({ id, onMessage, onStatus, brokers = BROKERS }) {
    let conns = [], room = null, seq = 1, online = false;
    const seen = new Map();
    const topicAll = () => BASE + room + "/all", topicMe = () => BASE + room + "/u/" + id;
    const bye = () => ({ topic: topicAll(), payload: JSON.stringify({ t: "bye", id }) });
    function state() {
      const on = conns.some((c) => c.ready);
      if (on !== online) { online = on; onStatus && onStatus(on); }
    }
    function onPublish(topic, bytes) {
      let m;
      try { m = JSON.parse(dec.decode(bytes)); } catch { return; }
      if (!m || typeof m !== "object" || typeof m.id !== "string" || m.id === id) return;
      const key = m.id + ":" + m.q;
      if (m.q !== undefined) {
        if (seen.has(key)) return;
        seen.set(key, 1);
        if (seen.size > 600) for (const k of [...seen.keys()].slice(0, 300)) seen.delete(k);
      }
      try { onMessage(m, topic.endsWith("/u/" + id)); } catch (e) { if (typeof console !== "undefined") console.error(e); }
    }
    return {
      get online() { return online; },
      get room() { return room; },
      join(key) {
        if (key === room && conns.length) return;
        this.leave();
        room = key;
        conns = brokers.map((url) => new Conn(url, {
          id: "qj-" + id + "-" + Math.random().toString(36).slice(2, 6), topics: [topicAll(), topicMe()], will: bye(),
          onPublish, onState: state,
        }));
      },
      send(to, obj) {
        if (!room) return false;
        const payload = JSON.stringify(Object.assign({ id, q: seq++ }, obj));
        const topic = to ? BASE + room + "/u/" + to : topicAll();
        let ok = false;
        for (const c of conns) ok = c.publish(topic, payload) || ok;
        return ok;
      },
      leave() {
        if (room) for (const c of conns) c.close(bye());
        conns = []; room = null; state();
      },
    };
  }

  // chave da sala: resumo (SHA-256) do endereço público da rede ou do código digitado
  async function roomKey(text) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode("quadrajelly|" + text)));
    return [...h.slice(0, 10)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  // endereço IPv4 público desta rede (todo mundo na mesma Wi-Fi vê o mesmo): pergunta a servidores STUN e,
  // se não der, a um serviço que devolve o IP
  async function publicIp() {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (typeof RTCPeerConnection !== "undefined") {
      try {
        const pc = new RTCPeerConnection({ iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }] });
        pc.createDataChannel("ip");
        const found = new Promise((res) => {
          pc.onicecandidate = (e) => {
            if (!e.candidate) { res(null); return; }
            const m = / ((\d{1,3}\.){3}\d{1,3}) \d+ typ srflx/.exec(e.candidate.candidate);
            if (m) res(m[1]);
          };
        });
        await pc.setLocalDescription(await pc.createOffer());
        const ip = await Promise.race([found, sleep(3500).then(() => null)]);
        pc.close();
        if (ip) return ip;
      } catch {}
    }
    try {
      const r = await Promise.race([fetch("https://api.ipify.org?format=json", { cache: "no-store" }), sleep(5000).then(() => null)]);
      if (r && r.ok) { const j = await r.json(); if (/^(\d{1,3}\.){3}\d{1,3}$/.test(j.ip)) return j.ip; }
    } catch {}
    return null;
  }

  const api = { create, roomKey, publicIp, BROKERS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.QJNet = api;
})(this);
