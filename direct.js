// Rooms for page.js without any login or game server: phones talk straight to each other (WebRTC, by PeerJS). A free public service only
// introduces them. Offers the same few calls as claude.ai's `room`. Whoever enters a room first holds it under a name anyone can find
// and passes everyone's words on; when they go, the others settle on the next.
// shortcut: whoever is in the lobby could copy another's friend code, as nothing is signed; sign what people say if strangers ever abuse it.
// shortcut: one phone passes on the words of everyone in the lobby; give the lobby a server of its own at some fifty players at once.
globalThis.direct = async (options = {}) => {
const HERE = 'hollowmere-1-', DEAD = 8000, nap = ms => new Promise(r => setTimeout(r, ms))
const chance = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join(''), me = chance(16), key = chance(20)   // key: told only to whoever holds a room, so that a new line can take the place of a broken one at once
let by = chance(20); try { by = localStorage.getItem('me-here') ?? by; localStorage.setItem('me-here', by) } catch {}
const all = new Set(), calls = new Map()   // every line to the introducer, and who is being called

/// Takes a name with the introducer. Fails when someone has it.
const named = id => new Promise((ok, no) => {
  const p = new Peer(id, options), late = setTimeout(() => fail(Error('no answer')), 12000), fail = e => { clearTimeout(late); all.delete(p); p.destroy(); no(e) }; all.add(p)
  p.on('open', () => { clearTimeout(late); ok(p) })
  p.on('error', e => { if (e.type === 'peer-unavailable') { for (const [id, f] of calls) if (e.message.endsWith(id)) f(e) } else if (!p.id || !p.open && e.type === 'unavailable-id') fail(e) })
  p.on('disconnected', () => setTimeout(() => { if (!p.destroyed && p.disconnected) p.reconnect() }, 1500))   // a phone that slept
})
let mine = await named(HERE + me)
const again = () => mine.on('close', async () => { for (;;) try { mine = await named(HERE + chance(16)); return again() } catch { await nap(3000) } }); again()
const reach = id => new Promise((ok, no) => {
  const c = mine.connect(id, {reliable: true, serialization: 'json'}), end = f => x => { clearTimeout(late); calls.delete(id); f(x) }, late = setTimeout(() => fail(Error('no answer')), 12000)
  const fail = e => { e.blocked = !!c?.peerConnection?.remoteDescription; c?.close(); end(no)(e) }   // blocked: they answered, and still no line came about
  if (!c) return end(no)(Error('no line')); calls.set(id, fail); c.on('open', () => end(ok)(c)); c.on('error', fail)
})
/// One phone's line to another: tells when it has gone silent, and says only the newest of each thing when the line is slow. Beside it runs a quick way for
/// a fight's thumbs, on which nothing waits for what was lost. It is agreed by its number, as PeerJS would take an announced one for its own, and
/// used only towards those who have said that they have one, so older pages never notice.
function wire(c, hear, gone, dash, met) {
  let heard = Date.now(), over = false; const late = new Map(), raw = m => { try { c.send(m) } catch {} }, full = () => c.dataChannel?.bufferedAmount > 16000
  const end = () => { if (over) return; over = true; clearInterval(beat); clearInterval(rest); c.close(); gone() }
  let q; try { q = c.peerConnection.createDataChannel('quick', {negotiated: true, id: 9, ordered: false, maxRetransmits: 0}); q.binaryType = 'arraybuffer'; q.onmessage = e => { heard = Date.now(); if (l.peer && e.data instanceof ArrayBuffer) dash(l, new Uint8Array(e.data)) } } catch {}
  const here = () => raw({t: 'here', me, key, quick: !!q})
  const beat = setInterval(() => { if (Date.now() - heard > DEAD) end(); else if (!full()) here() }, 1000)
  const rest = setInterval(() => { for (const [k, m] of late) { if (full()) return; late.delete(k); raw(m) } }, 40)
  c.on('data', m => { heard = Date.now(); if (over || !m || typeof m !== 'object') return; if (m.t !== 'here') hear(m); else if (!l.peer && typeof m.me === 'string') { Object.assign(l, {peer: m.me, key: m.key, fast: m.quick}); met?.(l) } }); c.on('close', end); c.on('error', end)
  const l = {peer: null, quick: b => { if (!l.fast || q?.readyState !== 'open' || q.bufferedAmount > 2000) return; try { q.send(b) } catch {} }, send: m => { if (over) return; if (late.size || full()) { const k = m.room + ' ' + m.peer; late.delete(k); late.set(k, m) } else raw(m) }, end}
  here(); return l
}
/// What the holder of a room does for the others: remembers what each last said, and tells everyone else. `is`: whether a line is the one that speaks for someone there.
function relay() {
  const rooms = new Map(), short = (s, n) => typeof s === 'string' && s.length > 0 && s.length <= n
  return send => {
    let who = null; const own = new Set(), tell = (room, m) => { for (const s of rooms.get(room)?.keys() ?? []) if (s !== send) s(m) }
    const leave = room => { const r = rooms.get(room); if (!r?.delete(send)) return; own.delete(room); tell(room, {t: 'gone', room, ...who}); if (!r.size) rooms.delete(room) }
    return {is: (room, peer) => rooms.get(room)?.get(send)?.peer === peer, gone() { for (const r of [...own]) leave(r) }, hear(m) {
      if (!short(m.room, 48) || !short(m.peer, 20) || !short(m.by, 40)) return
      who ??= {peer: m.peer, by: m.by}; if (m.t === 'leave') return leave(m.room)
      if (m.t !== 'is' || !m.p || typeof m.p !== 'object' || !Number.isFinite(m.n) || own.size > 12 || JSON.stringify(m.p).length > 15000) return
      const r = rooms.get(m.room) ?? rooms.set(m.room, new Map()).get(m.room), said = {t: 'is', room: m.room, ...who, p: m.p, n: m.n}
      if (!r.has(send)) { if ([...r.values()].some(o => o.peer === who.peer)) return; own.add(m.room); for (const o of r.values()) send(o) }
      r.set(send, said); tell(m.room, said)
    }}
  }
}
const groups = new Map()
/// A room and the small ones inside it (`name-…`), which share its lines.
function group(name) {
  const rooms = new Map(), lines = new Set(), quicks = new Set(), dash = (l, b) => { for (const f of quicks) f(l.peer, b) }; let out = null, stop = null, over = false, ending
  const hear = m => rooms.get(m.room)?.heard(m), hello = () => { for (const r of rooms.values()) r.say() }
  const lost = () => { if (!stop) return; stop = out = null; g.held = false; for (const r of rooms.values()) r.alone(); if (!over) nap(200 + Math.random() * 1300).then(enter) }
  async function enter() {
    while (!over) {
      try {
        if (name === 'lobby' && document.hidden) throw {type: 'unavailable-id'}   // a phone put away answers nobody, so it must not hold the name
        const p = await named(HERE + name); if (over) { p.destroy(); return }
        const port = relay(), self = port(hear); out = self.hear
        g.held = true; stop = () => { all.delete(p); for (const l of lines) l.end(); p.destroy() }
        p.on('connection', c => c.on('open', () => { const to = port(m => l.send(m)), l = wire(c, to.hear, () => { lines.delete(l); to.gone() }, (l, b) => to.is(name, l.peer) && dash(l, b), n => { for (const o of lines) if (o !== n && o.peer === n.peer && o.key === n.key) o.end() }); lines.add(l) }))
        p.on('close', lost); p.on('error', e => { if (e.type === 'unavailable-id') stop?.() }); return hello()   // someone took over while this phone slept
      } catch (e) { if (e.type !== 'unavailable-id') { await nap(2000); continue } }
      try {
        const c = await reach(HERE + name); if (over) return c.close()
        const l = wire(c, hear, () => { lines.delete(l); lost() }, dash); lines.add(l); out = l.send; stop = l.end; g.blocked = false
        nap(DEAD + 2000).then(() => out === l.send && hello())   // after a change of network the holder may still have our old line, and hears the new one only once that is dead
        return hello()
      } catch (e) { g.blocked = e.blocked; await nap(document.hidden ? 5000 : 300 + Math.random() * 1200) }
    }
  }
  const g = {name, rooms, enter, quicks, quick(peer, b) { for (const l of lines) if (l.peer === peer) l.quick(b) }, send: m => out?.(m), up: () => !!out, letGo() { if (g.held) stop?.() }, keep() { clearTimeout(ending) }, rest() { if (rooms.size) return; ending = setTimeout(() => { over = true; groups.delete(name); stop?.() }, 1000) }}   // the last words go out first
  groups.set(name, g); return g
}
function room(g, name) {
  const people = new Map(), newest = new Map(), on = new Set(), self = p => ({peer: me, by, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: Object.freeze(p)})
  let snap, due = false, wait = 0, n = 0; people.set(me, self({}))
  const changed = () => { snap = Object.freeze([...people.values()]); if (due) return; due = true; queueMicrotask(() => { due = false; for (const f of [...on]) f({peers: snap}) }) }; changed()
  const r = {name, peers: () => snap, connected: () => true, onPeers: f => { on.add(f); queueMicrotask(() => on.has(f) && f({peers: snap})); return () => on.delete(f) },
    async presence(patch) { const p = {...people.get(me).presence, ...patch}; for (const k in p) if (p[k] === null) delete p[k]; people.set(me, self(p)); changed(); if (document.hidden) r.say(); else wait ||= setTimeout(r.say, 30) },
    quick: g.quick, onQuick: f => { g.quicks.add(f); return () => g.quicks.delete(f) },   // bytes straight to one of the others, when there is a line to them: may be lost, or come out of turn
    async leave() { if (!g.rooms.delete(name)) return; clearTimeout(wait); on.clear(); g.send({t: 'leave', room: name, peer: me, by}); g.rest() },
    say() { clearTimeout(wait); wait = 0; g.send({t: 'is', room: name, peer: me, by, p: people.get(me).presence, n: ++n}) },
    alone() { for (const k of people.keys()) if (k !== me) people.delete(k); newest.clear(); changed() },
    heard(m) { if (m.peer === me || typeof m.by !== 'string') return; if (m.t === 'gone') { people.delete(m.peer); newest.delete(m.peer) } else { if (m.n <= newest.get(m.peer)) return; newest.set(m.peer, m.n); people.set(m.peer, {peer: m.peer, by: m.by, isMe: false, sameTab: false, kind: 'viewer', guest: true, presence: m.p ?? {}}) } changed() }}
  g.keep(); g.rooms.set(name, r); if (g.up()) r.say(); return r
}
async function join(name) {
  for (const g of groups.values()) if (g.rooms.has(name)) return g.rooms.get(name)
  const had = [...groups.values()].find(g => g.name === name || g.name !== 'lobby' && name.startsWith(g.name + '-')); if (had) return room(had, name)
  const g = group(name), r = room(g, name); g.enter()
  for (let i = 0; !g.up(); i++) { if (i > 200) { r.leave(); throw Object.assign(Error('no line'), {blocked: g.blocked}) } await nap(100) }
  return r
}
addEventListener('pagehide', () => { for (const p of all) p.destroy() }); addEventListener('pageshow', e => { if (e.persisted) location.reload() })
const g = group('lobby'), lobby = room(g, 'lobby'); g.enter()   // may take a while; a friend's own room does not wait for it
document.addEventListener('visibilitychange', () => { if (document.hidden) g.letGo() })
return Object.assign(lobby, {join, most: 14000, up: g.up, blocked: () => !!g.blocked})   // most: PeerJS ends a line that is given 16300 bytes at once
}
