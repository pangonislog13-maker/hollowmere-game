// Rooms and their fights, for whoever hosts them: Server/server.mjs in each region, or a player's own page (page.js).
// The host never runs the game. It decides in which order everyone's thumbs count, sixty times a second, and tells everyone.
//   region  first part of a room's code         own    makes the code of someone's own server from who they are
//   check   turns a pass into {c: code, n: name}, or null         chunk  how many frames of an old fight go in one message
globalThis.fights = ({region, own, check, say = () => {}, chunk = 200}) => {
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'   // none that look alike
const random = () => crypto.getRandomValues(new Uint32Array(1))[0], code = n => Array.from({length: n}, () => LETTERS[random() & 31]).join('')
const send = (ws, m) => ws?.readyState === 1 && ws.send(JSON.stringify(m))
/// Names are shown to other people: no control or invisible characters, sixteen letters at most.
const tidy = (s, most = 16, none = 'Wanderer') => [...String(s ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\p{M}{3,}/gu, '').replace(/\s+/g, ' ').trim()].slice(0, most).join('').trim() || none
const PAD = 8, KEYS = 6, HELD = 0b10000001000011, AWAY = 1 << 13, SEATS = 4   // as in Pad, Online.swift
const LONGEST = 20 * 60 * 60   // shortcut: a fight can be rejoined for its first twenty minutes, send a snapshot instead of the whole log when longer ones matter
const rooms = new Map()   // shortcut: rooms live in this one process, split a region's rooms by code when one machine is not enough
const nobody = new Uint8Array(PAD), view = a => new DataView(a.buffer, a.byteOffset, a.byteLength), keysOf = a => view(a).getUint16(KEYS, true), setKeys = (a, k) => (view(a).setUint16(KEYS, k, true), a)

const hostOf = r => r.players.find(p => p.ws && p.code === r.owner) ?? r.players.find(p => p.ws)   // someone keeps it going while the owner is out
const roster = r => r.players.map(p => ({code: p.code, name: p.name, hero: p.hero, xp: p.save.split(',')[0] | 0, here: !!p.ws}))
const news = r => r.players.forEach(p => send(p.ws, {t: 'room', room: r.code, name: r.name, open: r.open, versus: r.versus, size: r.size, owner: r.owner, land: r.land, host: hostOf(r)?.code, fighting: !!r.fight, players: roster(r)}))
const heroOf = m => ({hero: Number.isInteger(m.hero) && m.hero >= 0 && m.hero < 16 ? m.hero : 0, save: /^[\d,]{1,80}(\|\d{1,3}\|[\d,]{0,20})?$/.test(m.save) ? String(m.save) : '0'})

function go(r, p) {
  const f = r.fight, seat = f.party.findIndex(s => s.code === p.code)
  send(p.ws, {t: 'go', versus: f.versus, land: f.land, seed: f.seed, seat, names: f.party.map(s => s.name), party: f.party.map(s => [s.hero, s.save])})
}
function start(r) {
  const party = r.players.filter(p => p.ws).slice(0, r.size); if (r.versus && party.length < 2) return
  r.fight = {land: r.land, versus: r.versus, seed: random() % (2 ** 31 - 1) + 1, frame: 0, next: 0, waiting: Date.now() + 25e3, log: [], stamps: new Map(), over: new Set(), checks: 0, odd: 0,
    party: party.map(p => ({code: p.code, name: p.name, hero: p.hero, save: p.save, prev: nobody, had: new Map(), late: null, margin: 99, shown: 3, quiet: 0, ready: false, redone: false}))}
  party.forEach(p => go(r, p)); news(r); say('fight', r.code, party.length)
}
/// Presses and turns that came too late still count, in the next frame.
function merge(a, b) {
  const o = a.slice(), clamp = x => Math.max(-32000, Math.min(32000, x))
  for (const i of [2, 4]) view(o).setInt16(i, clamp(view(a).getInt16(i, true) + view(b).getInt16(i, true)), true)
  return setKeys(o, keysOf(a) | keysOf(b) & ~HELD)
}
function held(a) { const o = new Uint8Array(PAD); o.set(a.subarray(0, 2)); return setKeys(o, keysOf(a) & HELD) }
function hear(r, s, data) {
  const f = r.fight, kind = data[0], n = data.length >= 5 ? view(data).getUint32(1, true) : 0
  if (kind === 1 && data.length === 5 + PAD) {
    const pad = new Uint8Array(data.subarray(5)); setKeys(pad, keysOf(pad) & ~AWAY)   // only the server says who is away
    s.quiet = 0; s.margin = Math.min(s.margin, n - f.frame)
    if (n <= f.frame) s.late = s.late ? merge(s.late, pad) : pad; else if (n < f.frame + 240) s.had.set(n, pad)
  } else if (kind === 3 && data.length === 9 && n <= f.frame && n > f.frame - 1200) {   // does everyone see the same fight?
    const all = f.stamps.get(n) ?? new Map(); f.stamps.set(n, all); all.set(s.code, view(data).getUint32(5, true)); if (f.stamps.size > 12) f.stamps.delete(f.stamps.keys().next().value)
    const first = f.party.map(q => all.get(q.code)).filter(x => x !== undefined), votes = x => first.filter(y => y === x).length, right = [...first].sort((a, b) => votes(b) - votes(a))[0]
    if (all.size === f.party.length) { f.checks++; if (first.some(x => x !== right)) f.odd++ }
    for (const q of f.party) if (all.has(q.code) && all.get(q.code) !== right && !q.redone) { say('told apart', r.code, 'frame', n); q.redone = true; const p = r.players.find(p => p.code === q.code); if (p) rejoin(r, p) }
  }
}
const join = all => { const o = new Uint8Array(all.reduce((n, a) => n + a.length, 0)); let i = 0; for (const a of all) { o.set(a, i); i += a.length } return o }
const packet = (f, from, frames, early) => { const b = new Uint8Array(7); b[0] = 2; view(b).setUint32(1, from, true); b[5] = frames.length; view(b).setInt8(6, Math.max(-100, Math.min(100, early))); return join([b, ...frames]) }
function rejoin(r, p) {
  const f = r.fight, s = f.party.find(s => s.code === p.code)
  if (f.frame > LONGEST) return send(p.ws, {t: 'no', why: 'That fight has gone on too long to come back to. You can join the next.'})
  go(r, p); s.margin = 99; s.shown = 3
  for (let i = 0; i < f.log.length; i += chunk) p.ws?.send(packet(f, i + 1, f.log.slice(i, i + chunk), 3))
}
function step(r) {
  const f = r.fight; f.frame++
  const pads = f.party.map(s => {
    let pad = s.had.get(f.frame) ?? held(s.prev); s.had.delete(f.frame); if (s.late) { pad = merge(pad, s.late); s.late = null }
    if (++s.quiet > 180) pad = setKeys(new Uint8Array(PAD), AWAY)   // three silent seconds: lies down until they are back
    return s.prev = pad
  }), frame = join(pads)
  f.log.push(frame); if (f.frame > LONGEST) f.log[f.frame - LONGEST - 1] = null   // whoever falls behind is given what they missed, however long it has gone on
  f.party.forEach((s, i) => {
    if (f.frame % 30 === 0) { s.shown = s.margin === 99 ? 3 : s.margin; s.margin = 99 }
    const p = r.players.find(p => p.code === s.code); if (p?.ws?.readyState === 1) { if (p.ws.bufferedAmount > (1 << 20) + Math.min(f.frame, LONGEST) * frame.length) p.ws.terminate(); else p.ws.send(packet(f, f.frame, [frame], s.shown)) }
  })
  if (f.party.some(s => s.quiet === 181 || s.quiet === 3600)) settle(r)
}
function end(r, waves) { r.waves = waves; say('over', r.code, 'held', waves, 'checks', r.fight.checks, 'odd', r.fight.odd); r.fight = null; r.players = r.players.filter(p => p.ws); r.players.forEach(p => send(p.ws, {t: 'end', waves})); news(r) }
/// More than half of those still here must say it is over. A page out of sight says nothing at all and does not count; nobody left for a minute ends it too.
function settle(r) {
  const f = r.fight; if (!f) return; const on = s => r.players.find(p => p.code === s.code)
  if (!f.party.some(s => on(s) && (on(s).ws || s.quiet < 3600))) return end(r, f.waves ?? 0)
  const here = f.party.filter(s => on(s)?.ws && (s.quiet <= 180 || f.over.has(s.code))); if (here.length && here.filter(s => f.over.has(s.code)).length * 2 > here.length) end(r, f.waves)
}

const turn = () => {
  const now = performance.now()
  for (const [c, r] of rooms) {
    const f = r.fight
    if (!r.players.some(p => p.ws)) { r.empty ??= now; if (now - r.empty > 60e3) rooms.delete(c); if (f) f.next = 0; continue }   // nobody left: the fight stands still for a minute
    r.empty = undefined
    if (!f) continue
    if (!f.next) { if (f.frame || Date.now() > f.waiting || f.party.every(s => s.ready || !r.players.some(p => p.code === s.code && p.ws))) f.next = now; else continue }
    for (let n = 0; r.fight === f && f.next <= now && n < 30; n++) { step(r); f.next += 1000 / 60 }
    if (now - f.next > 500) f.next = now   // the machine slept
  }
}, clock = setInterval(turn, 4); clock.unref?.()

/// Someone's line to the rooms: `hear` takes each message, as an object or as bytes, `gone` when the line has broken.
function play(ws) {
  let r, p; const late = setTimeout(() => p || ws.close(1008, 'say who'), 10e3)
  return {hear(m, data) {
    if (!m) { const s = r?.fight?.party.find(s => s.code === p.code); if (s) hear(r, s, data); return }
    if (m.t === 'join') {
      if (p) return
      const who = check(m.pass); if (!who) return send(ws, {t: 'no', why: 'Your pass has run out. Try again.'})
      const rules = String(m.rules).slice(0, 20)
      if (m.make && typeof m.make === 'object') {   // their own server: starts it, or goes in if it runs already
        const c = own(who.c), up = rooms.get(c), wish = {name: tidy(m.make.name, 24, tidy(who.n) + '’s server'), open: m.make.open === true, versus: m.make.versus === true, size: [2, 3, 4].includes(m.make.size) ? m.make.size : SEATS}
        if (up && up.owner === who.c && up.rules === rules) r = Object.assign(up, wish)
        else {
          if (rooms.size >= 500) return send(ws, {t: 'no', why: 'This region is full. Try another.'})
          let free = c; while (rooms.has(free)) free = region + '-' + code(5)
          rooms.set(free, r = {code: free, rules, ...wish, owner: who.c, out: new Set(), land: 0, players: [], fight: null})
        }
      } else {
        r = rooms.get(String(m.room).toUpperCase())
        if (!r) return send(ws, {t: 'no', why: 'That server is not running now.'})
        if (r.rules !== rules) { r = null; return send(ws, {t: 'no', why: 'That server plays another version of the game. Everyone needs the same one.'}) }
        if (r.out.has(who.c)) { r = null; return send(ws, {t: 'no', why: 'The owner has removed you from that server.'}) }
      }
      p = r.players.find(q => q.code === who.c)
      if (p) { const old = p.ws; p.ws = null; if (old) { send(old, {t: 'moved'}); old.close(4001) } }
      else {
        if (r.players.length >= r.size) { r.players = r.players.filter(q => q.ws || r.fight?.party.some(s => s.code === q.code)) }
        if (r.players.length >= r.size) { r = null; return send(ws, {t: 'no', why: 'That server is full.'}) }
        p = {code: who.c}; r.players.push(p)
      }
      clearTimeout(late); Object.assign(p, {ws, name: tidy(who.n), ...heroOf(m)}); news(r)
      if (r.fight?.party.some(s => s.code === p.code)) rejoin(r, p); else if (m.back) send(ws, {t: 'end', waves: r.waves ?? 0, missed: true})   // it ended while they were out
      return
    }
    if (!p) return
    const host = hostOf(r) === p, f = r.fight, s = f?.party.find(s => s.code === p.code)
    switch (m.t) {
      case 'hero': Object.assign(p, heroOf(m)); if (!f) news(r); break
      case 'land': if (host && !f && [0, 1, 2].includes(m.land)) { r.land = m.land; news(r) } break
      case 'mode': if (host && !f) { r.versus = m.versus === true; news(r) } break
      case 'open': if (p.code === r.owner) { r.open = m.open === true; news(r) } break
      case 'out': {   // the owner sends someone away, until the server stops
        const q = p.code === r.owner && m.code !== p.code && r.players.find(q => q.code === m.code); if (!q) break
        r.out.add(q.code); r.players = r.players.filter(x => x !== q); send(q.ws, {t: 'no', why: 'The owner has removed you from that server.'}); q.ws?.close(); q.ws = null; news(r); settle(r); break
      }
      case 'start': if (host && !f) start(r); break
      case 'leave': if (s) say('left', r.code, 'checks', f.checks, 'odd', f.odd); p.ws = null; r.players = r.players.filter(q => q !== p); if (r.players.length) { news(r); settle(r) } else rooms.delete(r.code); ws.close(); break
      case 'ready': if (s) s.ready = true; break
      case 'over': if (s && f.frame > 60) { f.over.add(p.code); f.waves = Math.max(0, m.waves | 0); settle(r) } break
    }
  }, gone() {
    clearTimeout(late); if (!p || p.ws !== ws) return
    p.ws = null; if (!r.fight) r.players = r.players.filter(q => q !== p)   // from a fight they may come back
    news(r); settle(r)
  }}
}
return {rooms, play, turn, tidy, code, send, close: () => clearInterval(clock)}
}
