// node check.js: two phones that can never reach each other directly still meet in the lobby and a room, and notice who leaves.
const vm = require('vm'), fs = require('fs'), assert = require('assert'), nap = ms => new Promise(r => setTimeout(r, ms))
const lines = new Set()   // a message server small enough to read: every filter ends in '+'
class WebSocket {
  constructor() { this.bufferedAmount = 0; this.topics = new Set(); lines.add(this); setTimeout(() => this.onopen()) }
  close() { lines.delete(this); setTimeout(() => this.onclose?.()) }
  give(b) { for (const part of [b.slice(0, 3), b.slice(3)]) setTimeout(() => this.onmessage?.({data: Uint8Array.from(part).buffer})) }   // in pieces, as networks do
  send(b) {
    let i = 1, n = 0; do n |= (b[i] & 127) << 7 * (i - 1); while (b[i++] & 128); assert.equal(b.length, i + n)
    const kind = b[0] >> 4, body = b.subarray(i), text = at => String.fromCharCode(...body.subarray(at + 2, at + 2 + (body[at] << 8 | body[at + 1])))
    if (kind === 1) this.give([0x20, 2, 0, 0]); if (kind === 8) this.topics.add(text(2).slice(0, -1)); if (kind === 10) this.topics.delete(text(2).slice(0, -1))
    if (kind === 3) for (const l of lines) if ([...l.topics].some(t => text(0).startsWith(t))) l.give([...b])
  }
}
class Peer { on(what, f) { if (what === 'error') setTimeout(() => f({type: 'network'})) } destroy() {} }   // the introducer is out of reach
const phone = () => { const c = vm.createContext({WebSocket, Peer, crypto, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, addEventListener() {}, console}); vm.runInContext(fs.readFileSync(__dirname + '/direct.js', 'utf8'), c); return c.direct() }
const others = r => r.peers().filter(p => !p.isMe).map(p => p.presence)
;(async () => {
  const [a, b] = await Promise.all([phone(), phone()]); a.presence({n: 'Ann'}); b.presence({n: 'Bo'}); await nap(900)
  assert.equal(others(a)[0]?.n, 'Bo'); assert.equal(others(b)[0]?.n, 'Ann')
  const [ra, rb] = [await a.join('hm-x'), await b.join('hm-x')]; const long = 'é'.repeat(1500); ra.presence({long}); await nap(300)
  assert.equal(others(rb)[0]?.long, long)
  await rb.leave(); await nap(200); assert.equal(others(ra).length, 0); assert.equal(others(a).length, 1)
  const back = await b.join('hm-x'); await nap(200); assert.equal(others(ra).length, 1); assert.equal(others(back).length, 1)
  console.log('ok'); process.exit()
})().catch(e => { console.error(e); process.exit(1) })
