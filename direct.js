// Rooms for page.js without any login or game server. Offers the same few calls as claude.ai's `room`. Words go two ways, and the newest wins:
//   by post  through free public message servers, which any phone can reach. They carry the list of who is here, and everything for those
//            who have no straight line, as often between two phones on mobile data.
//   direct   phones talk straight to each other (WebRTC, by PeerJS), which is quicker. Whoever enters a room first holds it under a name
//            anyone can find and passes everyone's words on; when they go, the others settle on the next.
// shortcut: whoever reads the public servers could copy another's friend code, as nothing is signed; sign what people say if strangers ever abuse it.
// shortcut: everyone in the lobby hears everyone, and the public servers promise nothing; get a server of its own at some hundred players at once.
globalThis.direct = async (options = {}) => {
const HERE = 'hollowmere-1-', DEAD = 8000, BEAT = 3000, AWAY = 10000, nap = ms => new Promise(r => setTimeout(r, ms))
const {posts = ['wss://mqtt.eclipseprojects.io/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt']} = options
const chance = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join(''), me = chance(16)
let by = chance(20); try { by = localStorage.getItem('me-here') ?? by; localStorage.setItem('me-here', by) } catch {}
const all = new Set(), calls = new Map()   // every line to the introducer, and who is being called
const short = (s, n) => typeof s === 'string' && s.length > 0 && s.length <= n
let closed = false, said = 0   // counts all we ever say, so that a room entered again goes on where it was

/// A line to one public message server, kept up for as long as the page lives. Speaks as much MQTT 3.1.1 as this needs: nothing is stored or confirmed.
function post(url) {
  const text = s => { const b = new TextEncoder().encode(s); return [b.length >> 8, b.length & 255, ...b] }, topic = name => HERE + name + '/'
  let ws, up = false, tries = 0, heard = 0, got = new Uint8Array(0)
  const raw = (kind, body) => { const size = []; let n = body.length; do { size.push(n & 127 | (n > 127 ? 128 : 0)); n >>= 7 } while (n); ws.send(Uint8Array.from([kind, ...size, ...body])) }
  const take = (kind, b) => {
    if (kind === 2) { if (b[1]) return ws.close(); up = true; tries = 0; for (const r of open.values()) { line.enter(r.name); r.tell(true) } }
    if (kind !== 3) return
    const n = 2 + (b[0] << 8 | b[1]); let m; try { m = JSON.parse(new TextDecoder().decode(b.subarray(n))) } catch { return }
    if (!m || !short(m.room, 48) || !short(m.peer, 20) || !short(m.by, 40) || !Number.isFinite(m.n) || m.t !== 'gone' && (m.t !== 'is' || !m.p || typeof m.p !== 'object' || b.length > 6000)) return
    open.get(m.room)?.heard(m, line)
  }
  function dial() {
    if (closed) return
    const w = ws = new WebSocket(url, 'mqtt'); w.binaryType = 'arraybuffer'; got = new Uint8Array(0); heard = Date.now()
    const beat = setInterval(() => { if (Date.now() - heard > 25000) { w.onclose(); w.close() } else if (up) raw(0xC0, []) }, 10000)
    w.onopen = () => raw(0x10, [...text('MQTT'), 4, 2, 0, 30, ...text(me)])
    w.onclose = () => { w.onclose = w.onmessage = null; clearInterval(beat); up = false; setTimeout(dial, Math.min(30000, 1000 * 2 ** tries++)) }
    w.onmessage = e => {
      heard = Date.now(); const b = new Uint8Array(got.length + e.data.byteLength); b.set(got); b.set(new Uint8Array(e.data), got.length); got = b
      for (;;) {   // words may come in pieces, or several at once
        let n = 0, i = 1; do { if (i >= got.length) return; n |= (got[i] & 127) << 7 * (i - 1) } while (got[i++] & 128 && i < 5)
        if (n > 1e5) return w.close(); if (got.length < i + n) return
        const kind = got[0] >> 4, body = got.subarray(i, i + n); got = got.subarray(i + n); take(kind, body)
      }
    }
  }
  const line = {up: () => up, full: () => ws.bufferedAmount > 16000, close: () => ws.close(),
    enter: name => up && raw(0x82, [0, 1, ...text(topic(name) + '+'), 0]), leave: name => up && raw(0xA2, [0, 1, ...text(topic(name) + '+')]),
    say: m => up && raw(0x30, [...text(topic(m.room) + me), ...new TextEncoder().encode(JSON.stringify(m))])}
  dial(); return line
}
const open = new Map(), mail = posts.map(post), posted = () => mail.some(l => l.up())   // every room we are in, by name

/// Takes a name with the introducer. Fails when someone has it.
const named = id => new Promise((ok, no) => {
  const p = new Peer(id, options), late = setTimeout(() => fail(Error('no answer')), 12000), fail = e => { clearTimeout(late); all.delete(p); p.destroy(); no(e) }; all.add(p)
  p.on('open', () => { clearTimeout(late); ok(p) })
  p.on('error', e => { if (e.type === 'peer-unavailable') { for (const [id, f] of calls) if (e.message.endsWith(id)) f(e) } else if (!p.id || !p.open && e.type === 'unavailable-id') fail(e) })
  p.on('disconnected', () => setTimeout(() => { if (!p.destroyed && p.disconnected) p.reconnect() }, 1500))   // a phone that slept
})
let mine = null
const again = async () => { mine = null; for (let n = 1; !closed; n++) try { mine = await named(HERE + chance(16)); return closed ? mine.destroy() : mine.on('close', again) } catch { await nap(Math.min(30000, 3000 * n)) } }; again()
for (let i = 0; !mine && !posted(); i++) { if (i > 150) { closed = true; mail.forEach(l => l.close()); for (const p of all) p.destroy(); throw Error('no line') } await nap(100) }
const reach = id => new Promise((ok, no) => {
  const c = mine.connect(id, {reliable: true, serialization: 'json'}), end = f => x => { clearTimeout(late); calls.delete(id); f(x) }, late = setTimeout(() => { c?.close(); end(no)(Error('no answer')) }, 12000)
  if (!c) return end(no)(Error('no line')); calls.set(id, end(no)); c.on('open', () => end(ok)(c)); c.on('error', end(no))
})
/// One phone's line to another: tells when it has gone silent, and says only the newest of each thing when the line is slow.
function wire(c, hear, gone) {
  let heard = Date.now(), over = false; const late = new Map(), raw = m => { try { c.send(m) } catch {} }, full = () => c.dataChannel?.bufferedAmount > 16000
  const end = () => { if (over) return; over = true; clearInterval(beat); clearInterval(rest); c.close(); gone() }
  const beat = setInterval(() => { if (Date.now() - heard > DEAD) end(); else if (!full()) raw({t: 'here'}) }, 1000)
  const rest = setInterval(() => { for (const [k, m] of late) { if (full()) return; late.delete(k); raw(m) } }, 40)
  c.on('data', m => { heard = Date.now(); if (!over && m && typeof m === 'object' && m.t !== 'here') hear(m) }); c.on('close', end); c.on('error', end)
  return {send: m => { if (over) return; if (late.size || full()) { const k = m.room + ' ' + m.peer; late.delete(k); late.set(k, m) } else raw(m) }, end}
}
/// What the holder of a room does for the others: remembers what each last said, and tells everyone else.
function relay() {
  const rooms = new Map()
  return send => {
    let who = null; const own = new Set(), tell = (room, m) => { for (const s of rooms.get(room)?.keys() ?? []) if (s !== send) s(m) }
    const leave = room => { const r = rooms.get(room); if (!r?.delete(send)) return; own.delete(room); tell(room, {t: 'gone', room, ...who}); if (!r.size) rooms.delete(room) }
    return {gone() { for (const r of [...own]) leave(r) }, hear(m) {
      if (!short(m.room, 48) || !short(m.peer, 20) || !short(m.by, 40)) return
      who ??= {peer: m.peer, by: m.by}; if (m.t === 'leave') return leave(m.room)
      if (m.t !== 'is' || !m.p || typeof m.p !== 'object' || !Number.isFinite(m.n) || own.size > 12 || JSON.stringify(m.p).length > 5000) return
      const r = rooms.get(m.room) ?? rooms.set(m.room, new Map()).get(m.room), said = {t: 'is', room: m.room, ...who, p: m.p, n: m.n}
      if (!r.has(send)) { if ([...r.values()].some(o => o.peer === who.peer)) return; own.add(m.room); for (const o of r.values()) send(o) }
      r.set(send, said); tell(m.room, said)
    }}
  }
}
const groups = new Map()
/// A room and the small ones inside it (`name-…`), which share its lines.
function group(name) {
  const rooms = new Map(); let out = null, stop = null, over = false, ending
  const hear = m => rooms.get(m.room)?.heard(m), hello = () => { for (const r of rooms.values()) r.say() }
  const lost = () => { if (!stop) return; stop = out = null; for (const r of rooms.values()) r.alone(); if (!over) nap(200 + Math.random() * 1300).then(enter) }
  async function enter() {
    for (let n = 0; !over;) {
      if (!mine) { await nap(300); continue }
      try {
        const p = await named(HERE + name); if (over) { p.destroy(); return }
        const port = relay(), lines = new Set(), self = port(hear); out = self.hear
        stop = () => { all.delete(p); for (const l of lines) l.end(); p.destroy() }
        p.on('connection', c => c.on('open', () => { const to = port(m => l.send(m)), l = wire(c, to.hear, () => { lines.delete(l); to.gone() }); lines.add(l) }))
        p.on('close', lost); p.on('error', e => { if (e.type === 'unavailable-id') stop?.() }); return hello()   // someone took over while this phone slept
      } catch (e) { if (e.type !== 'unavailable-id') { await nap(2000); continue } }
      try {
        const c = await reach(HERE + name); if (over) return c.close()
        const l = wire(c, hear, lost); out = l.send; stop = l.end; return hello()
      } catch { await nap(posted() ? Math.min(30000, 1000 * 2 ** n++) : 300 + Math.random() * 1200) }   // no hurry while the post brings it all
    }
  }
  const g = {name, rooms, enter, send: m => out?.(m), up: () => !!out, keep() { clearTimeout(ending) }, rest() { if (rooms.size) return; ending = setTimeout(() => { over = true; groups.delete(name); stop?.() }, 1000) }}   // the last words go out first
  groups.set(name, g); return g
}
function room(g, name) {
  const people = new Map(), newest = new Map(), seen = new Map(), via = new Map(), needy = new Set(), on = new Set(), self = p => ({peer: me, by, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: Object.freeze(p)})
  let snap, due = false, wait = 0, last, sent = 0, posting = 0, answer = 0; people.set(me, self({}))
  const changed = () => { snap = Object.freeze([...people.values()]); if (due) return; due = true; queueMicrotask(() => { due = false; for (const f of [...on]) f({peers: snap}) }) }; changed()
  const drop = k => { people.delete(k); via.delete(k); needy.delete(k) }
  const words = () => last = {t: 'is', room: name, peer: me, by, p: people.get(me).presence, n: ++said}
  /// Posts the newest, some twelve times a second at most, by the server that was quickest to bring each of the others' words.
  const send = () => {
    posting = 0; const to = new Set([...via.values()].filter(l => l.up())); if (!to.size || name === 'lobby') for (const l of mail) if (l.up()) to.add(l)
    if ([...to].some(l => l.full())) return posting = setTimeout(send, 80); sent = Date.now(); for (const l of to) l.say({...last, x: +!g.up()})
  }
  const beat = setInterval(() => { const n = people.size; for (const [k, t] of seen) if (Date.now() - t > AWAY) { seen.delete(k); drop(k) } if (people.size !== n) changed(); r.tell() }, BEAT)
  const r = {name, peers: () => snap, connected: () => true, onPeers: f => { on.add(f); queueMicrotask(() => on.has(f) && f({peers: snap})); return () => on.delete(f) },
    async presence(patch) { const p = {...people.get(me).presence, ...patch}; for (const k in p) if (p[k] === null) delete p[k]; people.set(me, self(p)); changed(); wait ||= setTimeout(r.say, 30) },
    async leave() { if (!g.rooms.delete(name)) return; for (const t of [wait, posting, answer]) clearTimeout(t); clearInterval(beat); on.clear(); g.send({t: 'leave', room: name, peer: me, by}); r.bye(); open.delete(name); for (const l of mail) l.leave(name); g.rest() },
    bye() { for (const l of mail) l.say({t: 'gone', room: name, peer: me, by, n: ++said}) },
    say() { clearTimeout(wait); wait = 0; g.send(words()); if (name === 'lobby' || !g.up() || needy.size) posting ||= setTimeout(send, Math.max(0, sent + 80 - Date.now())) },
    /// Says it on every line there is. `hi` asks the others to do the same.
    tell(hi) { g.send(words()); for (const l of mail) l.say({...last, x: +!g.up(), ...(hi && {hi: 1})}) },
    alone() { if (!posted()) for (const k of people.keys()) if (k !== me) drop(k); changed(); r.tell(true) },
    heard(m, by) {   // `by`: the server it came through, if by post
      const k = m.peer; if (k === me) return
      if (by && m.hi) answer ||= setTimeout(() => { answer = 0; r.tell() }, name === 'lobby' ? Math.random() * 500 : 20)
      if (m.t === 'gone') { if (!by || m.n > newest.get(k)) { if (by) newest.set(k, m.n); drop(k); changed() } return }
      if (people.has(k)) seen.set(k, Date.now())
      if (m.n <= newest.get(k) || !people.has(k) && people.size > 300) return
      if (by) { via.set(k, by); if (!m.x) needy.delete(k); else if (!needy.has(k)) { needy.add(k); r.say() } }
      seen.set(k, Date.now()); newest.set(k, m.n); people.set(k, {peer: k, by: m.by, isMe: false, sameTab: false, kind: 'viewer', guest: true, presence: m.p ?? {}}); changed()
    }}
  g.keep(); g.rooms.set(name, r); open.set(name, r); for (const l of mail) l.enter(name); r.tell(true); return r
}
async function join(name) {
  for (const g of groups.values()) if (g.rooms.has(name)) return g.rooms.get(name)
  const had = [...groups.values()].find(g => g.name === name || g.name !== 'lobby' && name.startsWith(g.name + '-')); if (had) return room(had, name)
  const g = group(name), r = room(g, name); g.enter()
  for (let i = 0; !g.up() && !posted(); i++) { if (i > 200) { r.leave(); throw Error('no line') } await nap(100) }
  return r
}
addEventListener('pagehide', () => { for (const r of open.values()) r.bye(); for (const p of all) p.destroy() }); addEventListener('pageshow', e => { if (e.persisted) location.reload() })
const g = group('lobby'), lobby = room(g, 'lobby'); g.enter()   // may take a while; a friend's own room does not wait for it
return Object.assign(lobby, {join})
}
