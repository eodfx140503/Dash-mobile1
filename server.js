'use strict';
// Dash Mobile 온라인 서버: 외부 패키지 없이 동작하는 방 중계 서버입니다.
// 게임 계산은 방장 브라우저가 하고, 이 서버는 방 안의 메시지만 전달합니다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, 'index.html');
const MAX_PEERS = 10;
const MAX_ROOMS = 500;
const MAX_MSG = 64 * 1024;
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const rooms = new Map(); // 방 이름 -> { peers: Map(id -> Client), hostId }

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
    return;
  }
  if (url === '/' || url === '/index.html') {
    fs.readFile(INDEX, (err, buf) => {
      if (err) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('index.html 파일을 찾을 수 없어요.');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(buf);
    });
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
});

server.on('upgrade', (req, socket) => {
  const up = String(req.headers.upgrade || '').toLowerCase();
  const key = req.headers['sec-websocket-key'];
  if (!String(req.url || '').startsWith('/ws') || up !== 'websocket' || !key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
      accept + '\r\n\r\n'
  );
  socket.setNoDelay(true);
  new Client(socket);
});

function frame(op, payload) {
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | op, len]);
  else if (len < 65536) head = Buffer.from([0x80 | op, 126, len >> 8, len & 255]);
  else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | op;
    head[1] = 127;
    head.writeUInt32BE(0, 2);
    head.writeUInt32BE(len, 6);
  }
  return Buffer.concat([head, payload]);
}

const badKey = k => k === '__proto__' || k === 'constructor' || k === 'prototype';
const LIGHT = new Set(['mv', 'fi']);
let idN = 0;

class Client {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.frag = null;
    this.fragOp = 0;
    this.room = null;
    this.roomName = '';
    this.id = '';
    this.presence = {};
    this.alive = true;
    socket.on('data', d => this.onData(d));
    socket.on('close', () => this.cleanup());
    socket.on('error', () => this.cleanup());
  }
  send(obj, skipBusy) {
    if (this.socket.destroyed) return;
    if (skipBusy && this.socket.writableLength > 262144) return;
    try { this.socket.write(frame(1, Buffer.from(JSON.stringify(obj)))); } catch (e) { /* ignore */ }
  }
  close() {
    try { this.socket.end(frame(8, Buffer.alloc(0))); } catch (e) { /* ignore */ }
    setTimeout(() => { try { this.socket.destroy(); } catch (e) { /* ignore */ } }, 500);
  }
  onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    if (this.buf.length > MAX_MSG * 2) { this.socket.destroy(); return; }
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = !!(b[0] & 128), op = b[0] & 15, masked = !!(b[1] & 128);
      let len = b[1] & 127, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) {
        if (b.length < 10) return;
        if (b.readUInt32BE(2) !== 0) { this.socket.destroy(); return; }
        len = b.readUInt32BE(6); off = 10;
      }
      if (len > MAX_MSG) { this.socket.destroy(); return; }
      const need = off + (masked ? 4 : 0) + len;
      if (b.length < need) return;
      let payload = Buffer.from(b.subarray(off + (masked ? 4 : 0), need));
      if (masked) {
        const mask = b.subarray(off, off + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = b.subarray(need);
      if (op === 8) { this.close(); return; }
      if (op === 9) { try { this.socket.write(frame(10, payload)); } catch (e) { /* ignore */ } continue; }
      if (op === 10) { this.alive = true; continue; }
      if (op === 1 || op === 2) {
        if (fin) this.onText(payload.toString('utf8'));
        else { this.frag = [payload]; this.fragOp = op; }
      } else if (op === 0 && this.frag) {
        this.frag.push(payload);
        if (fin) { const all = Buffer.concat(this.frag); this.frag = null; this.onText(all.toString('utf8')); }
      }
    }
  }
  others() {
    return this.room ? [...this.room.peers.values()].filter(c => c !== this) : [];
  }
  onText(text) {
    let m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') return this.join(m);
    if (!this.room) return;
    if (m.t === 'pr') return this.onPresence(m.p);
    if (m.t === 'ev') {
      const topic = typeof m.topic === 'string' ? m.topic.slice(0, 16) : '';
      if (!topic) return;
      const msg = { t: 'ev', peer: this.id, topic, data: m.data };
      for (const c of this.others()) c.send(msg, topic === 'st');
    }
  }
  join(m) {
    if (this.room) return;
    const name = String(m.room || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
    if (!name) { this.send({ t: 'err', c: 'room' }); this.close(); return; }
    let r = rooms.get(name);
    if (!r) {
      if (rooms.size >= MAX_ROOMS) { this.send({ t: 'err', c: 'busy' }); this.close(); return; }
      r = { peers: new Map(), hostId: null };
      rooms.set(name, r);
    }
    if (r.peers.size >= MAX_PEERS) { this.send({ t: 'err', c: 'full' }); this.close(); return; }
    this.id = 'p' + (++idN).toString(36);
    this.room = r;
    this.roomName = name;
    const list = [...r.peers.values()].map(c => ({ peer: c.id, presence: c.presence }));
    r.peers.set(this.id, this);
    this.send({ t: 'hello', peer: this.id, list });
    for (const c of this.others()) c.send({ t: 'join', peer: this.id });
  }
  onPresence(p) {
    if (!p || typeof p !== 'object') return;
    const keys = Object.keys(p).filter(k => !badKey(k)).slice(0, 8);
    const clean = {};
    for (const k of keys) {
      const v = p[k];
      if (v === null) { delete this.presence[k]; clean[k] = null; continue; }
      if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || Array.isArray(v)) {
        if (JSON.stringify(v).length < 300) { this.presence[k] = v; clean[k] = v; }
      }
    }
    if (!Object.keys(clean).length) return;
    if (clean.host === 1) this.room.hostId = this.id;
    const msg = { t: 'pr', peer: this.id, p: clean };
    if (Object.keys(clean).every(k => LIGHT.has(k))) {
      const h = this.room.hostId && this.room.peers.get(this.room.hostId);
      if (h && h !== this) h.send(msg, true);
    } else {
      for (const c of this.others()) c.send(msg);
    }
  }
  cleanup() {
    const r = this.room;
    if (!r) return;
    this.room = null;
    r.peers.delete(this.id);
    if (r.hostId === this.id) r.hostId = null;
    for (const c of r.peers.values()) c.send({ t: 'left', peer: this.id });
    if (!r.peers.size && rooms.get(this.roomName) === r) rooms.delete(this.roomName);
  }
}

// 끊긴 연결을 정리하고, 무료 서버가 잠들지 않도록 주기적으로 핑을 보냅니다.
const clients = new Set();
const _init = Client.prototype.onData;
Client.prototype.onData = function (d) { clients.add(this); return _init.call(this, d); };
setInterval(() => {
  for (const c of clients) {
    if (c.socket.destroyed) { clients.delete(c); continue; }
    if (!c.alive) { c.socket.destroy(); clients.delete(c); continue; }
    c.alive = false;
    try { c.socket.write(frame(9, Buffer.alloc(0))); } catch (e) { /* ignore */ }
  }
}, 25000).unref();

server.listen(PORT, () => console.log('Dash Mobile 서버가 ' + PORT + ' 포트에서 실행 중입니다.'));
