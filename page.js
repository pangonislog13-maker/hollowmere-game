// Playing together on a page that no game server stands behind, such as an artifact on claude.ai. Whoever makes a server hosts it in
// their own page with fights.js, and the page's `room` carries the words. It looks like the servers' two lines, the hub and a room, to index.html.
// A room carries only what each page currently says of itself (`presence`): the newest wins and anything may be skipped, so the
// last half second of the fight is said again each time, and everything that must arrive is repeated until the other side has it.
// Where the room also has a quick way (`quick`, see direct.js) the thumbs and frames go by it one by one, each time with all that the other has not
// confirmed yet, and presence says them only where the quick way does not work.
// A line that has broken for a moment is only probed: WebRTC lets little through until something is confirmed, and doubles its pause each
// time that nothing is, so whoever keeps filling it hears nothing for as long again after it is whole.
// Whatever others say is only data: any page may claim anything.
globalThis.together = async (room, name) => {
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', TAIL = 60, THUMBS = 30, KEPT = 90, GONE = 3000, QUICK = 3000, FITS = 1100   // most bytes that go in one packet everywhere
for (let n = 0; !room.peers().some(p => p.sameTab && p.peer) || !room.connected(); n++) { if (n > 100) throw Error('no room'); await new Promise(r => setTimeout(r, 100)) }
const self = () => room.peers().find(p => p.sameTab), me = self().peer
/// A short code for someone, the same on every page and every visit.
const spell = (text, n) => { let s = ''; for (let i = 0; i < n; i++) { let h = 2166136261 ^ i * 40503; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); s += LETTERS[(h ^ h >>> 13) & 31] } return s }
const codeOf = p => spell(p.by ?? p.peer, 8), mine = codeOf(self()), own = who => 'PAGE-' + spell('server ' + who, 5)
const pack = b => btoa(String.fromCharCode(...b)), unpack = s => { try { return Uint8Array.from(atob(s), c => c.charCodeAt(0)) } catch { return new Uint8Array(0) } }
const quiet = p => p.catch(() => {}), broken = heard => Date.now() - heard > 200, view = b => new DataView(b.buffer, b.byteOffset, b.byteLength)
const text = (s, n) => (typeof s === 'string' ? s : '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').slice(0, n), whole = x => Number.isInteger(x) ? x : 0
const people = () => room.peers().filter(p => p.kind === 'viewer' && p.peer !== me && p.presence.v === 1)

// Leaving takes a second or so, for the last words; whoever comes back meanwhile must not be thrown out by it.
const uses = new Map(), enter = name => { uses.set(name, (uses.get(name) ?? 0) + 1); return room.join(name).catch(e => { exit(name); throw e }) }
const exit = (name, r) => { const n = uses.get(name) - 1; uses.set(name, n); if (!n && r) quiet(r.leave()) }
const fresh = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => LETTERS[b & 31]).join('').toLowerCase()

/// What index.html takes for a WebSocket.
class Line {
  readyState = 0
  constructor(hear) { this.hear = hear; setTimeout(() => { if (this.readyState) return; this.readyState = 1; this.onopen?.() }) }
  send(data) { if (this.readyState === 1) this.hear(data) }
  say(data) { if (this.readyState < 2) this.onmessage?.({data: typeof data === 'string' ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)}) }
  close(code = 1000) { if (this.readyState > 1) return; this.readyState = 3; this.ended?.(); setTimeout(() => this.onclose?.({code})) }
}

/// Carries words both ways through a room of two, in order and none lost. `gone` when the other has been away for three seconds.
function channel(r, other, got, gone) {
  let out = [], n = 0, seen = 0, left = 0, beat = 0
  const flush = () => { const q = []; let size = 0; for (const m of out) { size += JSON.stringify(m).length * 1.1; if (q.length && size > (room.most ?? 3400)) break; q.push(m) } beat++; quiet(r.presence({q, a: seen, b: beat})) }
  const look = () => {
    const p = r.peers().find(p => p.peer === other)
    if (!p) { left ||= Date.now(); return }
    left = 0; const {q, a} = p.presence, before = out.length + seen
    if (Number.isInteger(a)) { if (a < n - out.length) { stop(); return gone() } out = out.filter(m => m[0] > a) }   // they gave us up and began anew, so nothing would ever fit again
    const news = []; if (Array.isArray(q)) for (const m of q.slice(0, 200)) if (Array.isArray(m) && m[0] === seen + 1 && typeof m[1] === 'string') { seen++; news.push(m[1]) }
    if (news.length || out.length + seen !== before) flush()
    for (const m of news) got(m)
  }
  const off = r.onPeers(look), watch = setInterval(() => { if (left && Date.now() - left > GONE) { stop(); gone() } else if (out.length) flush() }, 500), stop = () => { if (stopped) return; stopped = true; off(); clearInterval(watch); exit(r.name, r) }; let stopped = false
  flush(); left = Date.now()
  return {send: t => { out.push([++n, t]); flush() }, stop}
}
const bytesOf = (t, words, bytes) => { if (t[0] === '*') bytes(unpack(t.slice(1))); else { let m; try { m = JSON.parse(t) } catch { return } if (m && typeof m.t === 'string') words(m, t) } }
const written = data => typeof data === 'string' ? data : '*' + pack(data)

// ---------- Hosting ----------
let host = null   // our server: {code, r, guests, tail}
async function open(line) {
  const code = own(mine), rules = fights({region: 'PAGE', own, check: who => who, chunk: TAIL, say: (...a) => console.debug(...a)}), r = await enter('hm-' + code.toLowerCase())
  const h = host = {code, rules, r, guests: new Map(), tail: [], from: 0, seed: 0}
  const seedNow = () => rules.rooms.get(code)?.fight?.seed ?? 0
  /// Every frame passes here once for each player; one of each is kept for everyone.
  const frame = b => {
    if (seedNow() !== h.seed) { h.seed = seedNow(); h.tail = []; h.from = 0; for (const g of h.guests.values()) g.heard = g.sent = g.has = 0 }
    const n = view(b).getUint32(1, true); if (n !== h.from + h.tail.length) { if (n < h.from + h.tail.length) return; h.tail = []; h.from = n }
    h.tail.push(b.slice(7)); if (h.tail.length > TAIL) { h.tail.shift(); h.from++ }
  }
  const player = rules.play({readyState: 1, bufferedAmount: 0, send: d => { if (typeof d !== 'string' && d[5] === 1) frame(d); line.say(d) }, close: c => line.close(c), terminate() { line.close() }})
  h.player = player
  const admit = async p => {
    const g = {visit: p.presence.in, heard: 0, early: 3, sent: 0, has: 0, near: 0, both: 0, who: {c: codeOf(p), n: ''}}; h.guests.set(p.peer, g)
    let pair; try { pair = await enter(`${r.name}-${g.visit}`) } catch { h.guests.delete(p.peer); return }
    if (host !== h || h.guests.get(p.peer) !== g) return exit(pair.name, pair)
    const forget = () => { if (h.guests.get(p.peer) === g) h.guests.delete(p.peer) }
    const ws = {readyState: 1, bufferedAmount: 0, terminate() { ws.close() }, close() { if (ws.readyState > 1) return; ws.readyState = 3; setTimeout(() => { g.wire.stop(); forget() }, 1500) },
      send(d) { if (typeof d === 'string') g.wire.send(d); else if (d[5] === 1 && !g.back) { g.early = view(d).getInt8(6); frame(d); dash(p.peer, g) } else { if (typeof d !== 'string') { g.sent = view(d).getUint32(1, true) + d[5] - 1; g.at = Date.now() + 60000 } g.wire.send(written(d)) } }}   // on its way, so look() must not send it again
    g.play = rules.play(ws)
    g.wire = channel(pair, p.peer, t => {
      const now = Math.floor(Date.now() / 1000); if (now !== g.now) { g.now = now; g.said = 0 } if (g.said++ > 40) return   // whatever they say may go out to everyone, on a way that never drops a word
      bytesOf(t, m => g.play.hear(m.t === 'join' ? {...m, make: undefined, room: code, pass: {c: g.who.c, n: text(m.name, 16)}} : m), b => g.play.hear(null, b))
    }, g.end = () => { ws.readyState = 3; g.play.gone(); g.wire.stop(); forget() })
  }
  /// What a guest did, frame by frame from `n`, with some of it said before.
  const thumbs = (g, n, b) => { for (let j = 0; j + 8 <= b.length; j += 8) { const f = n + j / 8; if (f <= g.heard) continue; g.heard = f; const m = new Uint8Array(13); m[0] = 1; view(m).setUint32(1, f, true); m.set(b.subarray(j, j + 8), 5); g.play.hear(null, m) } }
  /// Straight to a guest who is heard that way: all they have not confirmed, as far as it fits. Four bytes that say which fight, then a message of fights.js.
  const dash = (peer, g) => {
    const {frame, log} = rules.rooms.get(code).fight, size = h.tail[0].length, dark = broken(g.near), fit = Math.floor(FITS / size); if (Date.now() - g.near > QUICK || dark && frame % 6) return
    const from = dark || frame % 2 ? g.has : Math.max(g.has, log.length - fit), part = log.slice(from, from + (dark ? 1 : fit)); if (!part[0]) return   // on a long line more is under way than fits, so the newest take turns with the oldest
    const m = new Uint8Array(11 + part.length * size); view(m).setUint32(0, h.seed, true); m[4] = 2; view(m).setUint32(5, from + 1, true); m[9] = part.length; view(m).setInt8(10, g.early); part.forEach((x, y) => m.set(x, 11 + y * size)); r.quick(peer, m)
  }
  /// From a guest: which fight, the newest frame they have, whether they hear us this way, then their thumbs from a frame on.
  const offQuick = r.onQuick?.((peer, m) => {
    const g = h.guests.get(peer); if (!g?.play || m.length < 13 || m.length > FITS || view(m).getUint32(0, true) !== h.seed || !h.seed) return
    g.near = Date.now(); if (m[8]) g.both = g.near; g.has = Math.min(view(m).getUint32(4, true), h.from + h.tail.length - 1); thumbs(g, view(m).getUint32(9, true), m.subarray(13))
  })
  const look = () => {
    for (const p of r.peers()) {
      if (p.peer === me || p.kind !== 'viewer' || codeOf(p) === mine) continue   // nobody comes in as the owner, who sits right here
      const g = h.guests.get(p.peer), {g: seed, n, i} = p.presence, k = Math.max(whole(p.presence.k), g?.has ?? 0)
      const visit = p.presence.in
      if (g && visit !== g.visit && g.end) g.end()   // they left and came back
      if (!h.guests.has(p.peer)) { if (typeof visit === 'string' && /^[a-z0-9]{10}$/.test(visit) && h.guests.size < 8) admit(p); continue }
      if (!seed || seed !== h.seed || !Number.isInteger(n) || typeof i !== 'string' || !g.play) continue
      thumbs(g, n, unpack(i.slice(0, 400)))
      // Fell further behind than everyone is told: gets the missing part of the fight for themselves.
      const log = rules.rooms.get(code)?.fight?.log
      if (log && Number.isInteger(k) && k >= 0 && k < h.from - 1 && (g.sent <= k || Date.now() - g.at > 4000)) {
        const part = log.slice(k, k + TAIL); if (!part[0]) continue
        const m = new Uint8Array(7 + part.length * part[0].length); m[0] = 2; view(m).setUint32(1, k + 1, true); m[5] = part.length; m[6] = 3; part.forEach((x, y) => m.set(x, 7 + y * x.length)); g.sent = k + part.length; g.at = Date.now(); g.wire.send(written(m))
      }
    }
  }
  const off = r.onPeers(look); let told = 0
  const tell = () => {
    const last = h.from + h.tail.length; if (!h.tail.length || last === told || [...h.guests.values()].every(g => Date.now() - g.both < QUICK)) return; told = last
    const all = new Uint8Array(h.tail.length * h.tail[0].length); h.tail.forEach((f, i) => all.set(f, i * f.length))
    quiet(r.presence({g: h.seed, n: h.from, c: h.tail.length, d: pack(all), e: Object.fromEntries([...h.guests].map(([k, g]) => [k, g.early]))}))
  }, beat = setInterval(tell, 40)
  // Browsers hold back the timers of a tab out of sight to one a second, but not a Worker's.
  let pulse; try { pulse = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 16)']))); pulse.onmessage = () => { if (document.hidden) { rules.turn(); tell() } } } catch {}
  quiet(r.presence({host: 1, g: null, n: null, c: null, d: null, e: null, in: null, i: null, k: null}))
  h.stop = () => { if (host !== h) return; host = null; off(); offQuick?.(); clearInterval(beat); pulse?.terminate(); rules.close(); for (const g of h.guests.values()) g.wire?.send(JSON.stringify({t: 'no', why: 'The owner has closed that server.'})); setTimeout(() => { for (const g of h.guests.values()) g.wire?.stop(); if (!host) quiet(r.presence({host: null})); exit(r.name, r) }, 1500) }
  return h
}

// ---------- A room, for index.html ----------
function play() {
  let words = null, r, wire, off, offQuick, owner, near = 0, dim = 0, spoke = 0, g = 0, thumbs = [], first = 0, heard = 0, told = -1, gone = false, at = ''
  const join = all => { const b = new Uint8Array(all.length * 8); all.forEach((t, i) => b.set(t, i * 8)); return b }
  /// Our newest thumbs straight to the host, and what we have of the fight. In a break and right after it all of them, or what was pressed in it would be lost.
  const dash = () => { const now = Date.now(), some = now - dim < 500 ? thumbs : thumbs.slice(-THUMBS), m = new Uint8Array(13 + some.length * 8), v = view(m); v.setUint32(0, g, true); v.setUint32(4, heard, true); m[8] = now - near < QUICK; v.setUint32(9, first + thumbs.length - some.length, true); m.set(join(some), 13); r.quick(owner.peer, m); spoke = now }
  const line = new Line(data => {
    if (typeof data !== 'string') {
      if (words) return words(null, data)
      if (data[0] !== 1) return wire?.send(written(data))
      const n = view(data).getUint32(1, true); if (n !== first + thumbs.length) { thumbs = []; first = n }
      thumbs.push(data.slice(5)); if (thumbs.length > KEPT) { thumbs.shift(); first++ }
      const quick = Date.now() - near < QUICK, dark = quick && broken(near), some = thumbs.slice(-THUMBS); if (dark) dim = Date.now()
      if (r.quick && !(dark && n % 6)) dash()
      if (!quick) quiet(r.presence({g, n: n + 1 - some.length, i: pack(join(some)), k: heard})); return
    }
    const m = JSON.parse(data)
    if (m.t === 'join') return come(m).catch(e => { line.say(JSON.stringify({t: 'no', why: e.blocked ? 'No direct line to that server came about. One of the two networks lets none through. Another Wi-Fi or mobile data may work.' : 'The page did not let you in. Try again.'})); line.close() })
    if (m.t === 'leave' && words) { host?.stop(); return line.close() }
    if (words) words(m); else wire?.send(data)
  })
  line.ended = () => { off?.(); offQuick?.(); if (words) host?.stop(); setTimeout(() => { gone = true; wire?.stop(); if (r && !words) exit(r.name, r) }, 1000) }   // the last words still have to arrive
  async function come(m) {
    const wish = m.make && {...m, room: undefined, pass: {c: mine, n: name()}}
    if (wish) { host?.stop(); await new Promise(r => setTimeout(r, 50)); const h = await open(line); words = (a, b) => h.player.hear(a, b); return words(wish) }
    at = String(m.room); const until = Date.now() + (m.wait ? 120000 : 0)   // by an invitation, or back into a fight: the owner may just be in another app
    for (;;) try { const to = await enter('hm-' + at.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 12)); if (gone) return exit(to.name, to); r = to; break } catch (e) { if (Date.now() > until || line.readyState !== 1 || e.blocked && !m.back) throw e }
    for (let n = 0; (n < 40 || Date.now() < until) && line.readyState === 1 && !(owner = r.peers().find(p => p.presence.host === 1 && p.kind === 'viewer' && own(codeOf(p)) === at)); n++) await new Promise(r => setTimeout(r, 100))   // only the one a code belongs to can host it
    if (line.readyState !== 1) return
    if (!owner) { line.say(JSON.stringify({t: 'no', why: 'That server is not running now.'})); return line.close() }
    const visit = fresh(), pair = await enter(`${r.name}-${visit}`); if (gone) return exit(pair.name, pair)
    if (whole(m.seen) > 0) { g = m.seed; heard = m.seen }   // back into a fight that this page still holds; `go` says when it does not
    wire = channel(pair, owner.peer, t => bytesOf(t, (w, raw) => { if (w.t === 'go') { g = w.seed; heard = 0; told = -1; thumbs = []; first = 0; quiet(r.presence({g, n: 0, i: '', k: 0})) } line.say(raw) }, b => { got(b); line.say(b) }), () => line.close(1006))
    const got = b => { if (b[0] === 2 && b.length > 6) { const n = view(b).getUint32(1, true), last = n + b[5] - 1; if (n <= heard + 1 && last > heard) heard = last } }
    /// Settled frames, some of which came before.
    const settled = (n, c, all, early) => {
      const skip = Math.max(0, heard + 1 - n), size = all.length / c; if (skip >= c || n > heard + 1 || size % 8) return
      const b = new Uint8Array(7 + (c - skip) * size); b[0] = 2; view(b).setUint32(1, n + skip, true); b[5] = c - skip; view(b).setInt8(6, early); b.set(all.subarray(skip * size), 7); got(b); line.say(b)
    }
    offQuick = r.onQuick?.((peer, m) => { if (peer !== owner.peer || !g || m.length < 11 || view(m).getUint32(0, true) !== g || m[4] !== 2 || !m[9]) return; if (broken(near)) dim = Date.now(); near = Date.now(); settled(view(m).getUint32(5, true), m[9], m.subarray(11), view(m).getInt8(10)); if (Date.now() - spoke > 50) dash() })   // a game that waits has no thumbs to send, and the host must still hear
    off = r.onPeers(() => {
      const p = r.peers().find(p => p.peer === owner.peer)?.presence; if (!p || p.g !== g || !g || typeof p.d !== 'string' || !Number.isInteger(p.n) || !(whole(p.c) > 0 && p.c <= TAIL)) return
      if (p.n > heard + 1) { if (told !== heard) quiet(r.presence({k: told = heard})); return }
      settled(p.n, p.c, unpack(p.d.slice(0, 4000)), Math.max(-100, Math.min(100, whole(p.e?.[me]))))
    })
    quiet(r.presence({in: visit, g: null, i: null, k: null, host: null})); wire.send(JSON.stringify({...m, pass: undefined, name: name()}))
  }
  return line
}

// ---------- Friends, for index.html ----------
// Everyone's page says which of those present its player has as friends; two who say it of each other are friends. Each keeps their own list.
const KEEP = 'friends-here', store = () => { try { return JSON.parse(localStorage.getItem(KEEP)) ?? {} } catch { return {} } }
function hub() {
  let mates = store(), at = null, turned = new Set(), rang = new Map(), call = null, last = '', shown = ''
  const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify(mates)) } catch {} }
  const line = new Line(data => {
    const m = JSON.parse(data), code = String(m.code ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '')
    if (m.t === 'hello' || m.t === 'name') { say({t: 'you', code: mine, name: name()}); shown = '' }
    if (m.t === 'ask' || m.t === 'yes') { if (code === mine) return say({t: 'no', why: 'That is your own code.'}); if (code.length !== 8) return say({t: 'no', why: 'A friend’s code has eight letters and numbers.'}); mates[code] ??= {name: spellName(code), yes: false}; turned.delete(code); keep() }
    if (m.t === 'drop') { if (mates[code]) { delete mates[code]; keep() } turned.add(code) }
    if (m.t === 'at') at = m.room
    if (m.t === 'pass') return say({t: 'pass', pass: 'here'})
    if (m.t === 'call' && at) call = {to: code, room: at, n: Date.now()}
    look()
  })
  const say = m => line.say(JSON.stringify(m)), who = code => people().filter(p => codeOf(p) === code), spellName = code => text(who(code)[0]?.presence.n, 16) || code.slice(0, 4) + ' ' + code.slice(4)
  function look() {
    if (line.readyState !== 1) return
    const friends = [], asked = [], asks = []
    for (const [code, f] of Object.entries(mates)) {
      const here = who(code), back = here.some(p => Array.isArray(p.presence.fr) && p.presence.fr.includes(mine))
      if (here.length && (back !== f.yes || f.name !== spellName(code))) { f.yes = back; f.name = spellName(code); keep() }
      const p = here.find(p => p.presence.at) ?? here[0]
      if (f.yes) friends.push({code, name: f.name, online: !!p, ...(typeof p?.presence.at === 'string' ? {room: text(p.presence.at, 12)} : {})}); else asked.push({code, name: f.name})
      const c = p?.presence.call; if (f.yes && c && c.to === mine && whole(c.n) > (rang.get(code) ?? started)) { rang.set(code, c.n); say({t: 'call', name: f.name, room: text(c.room, 12)}) }
    }
    for (const p of people()) { const code = codeOf(p); if (code !== mine && !mates[code] && !turned.has(code) && !asks.some(a => a.code === code) && Array.isArray(p.presence.fr) && p.presence.fr.includes(mine)) asks.push({code, name: text(p.presence.n, 16) || 'Someone'}) }
    const list = JSON.stringify({t: 'friends', friends, asks, asked}); if (list !== shown) { shown = list; line.say(list) }
    const s = host?.rules.rooms.get(host.code), all = {v: 1, n: name(), at, call, fr: people().map(codeOf).filter((c, i, a) => mates[c] && a.indexOf(c) === i).slice(0, 60),
      s: s?.open ? {room: s.code, name: s.name, here: s.players.filter(p => p.ws).length, size: s.size, fighting: !!s.fight, versus: s.versus, rules: s.rules} : null}
    const now = JSON.stringify(all); if (now !== last) { last = now; quiet(room.presence(all)) }
  }
  const started = Date.now() - 5000, off = room.onPeers(look), beat = setInterval(look, 700)
  line.ended = () => { off(); clearInterval(beat); last = '' }
  return line
}
/// The servers on this page that anyone may join.
const list = () => people().filter(p => p.presence.s && p.presence.s.room === own(codeOf(p))).map(p => { const s = p.presence.s; return {room: s.room, name: text(s.name, 24), here: whole(s.here), size: whole(s.size), fighting: !!s.fighting, versus: !!s.versus, rules: text(s.rules, 20)} })
return {hub, play, list, up: () => room.up?.() ?? true, blocked: () => room.blocked?.() ?? false}
}
