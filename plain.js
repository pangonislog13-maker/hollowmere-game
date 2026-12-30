// The PlayStation 5's own 3D engine, as its browser has no WebGL to rely on: plain JavaScript that works out every dot itself, on several cores at once.
// Everything is triangles, sorted by the browser's own code. Fighters move all the time and are drawn anew, with as many corners as one can see.
// What stands on the land has all its triangles, hundreds of thousands: each tree or tent is drawn once, kept as a picture, and put down again until the eye has moved enough to tell.
// All that and the squares of the ground are painted from far to near.
(function () {   // as in index.html
const FAR = 120, FOGS = 10, TONES = 4, NEAR = 0.12

/// A direction as one of 256: a square of 16 by 16 folded over the ball.
const way = (x, y, z) => { const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let a = x / l, b = z / l; if (y < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)]; return Math.round((a + 1) * 7.5) * 16 + Math.round((b + 1) * 7.5) }
const WAYS = new Float32Array(768); for (let i = 0; i < 256; i++) { let a = (i >> 4) / 7.5 - 1, b = (i & 15) / 7.5 - 1; const y = 1 - Math.abs(a) - Math.abs(b); if (y < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)]; const l = Math.hypot(a, y, b); WAYS.set([a / l, y / l, b / l], i * 3) }
/// A mesh with no more corners than one can see: those in the same cube of `cell` metres become one, and triangles that lose their area go. Then per triangle its colour and which way it looks.
function lean({p, n, c, i: idx}, cell, id) {
  const cubes = new Map(), sum = [], many = [], to = new Uint32Array(p.length / 3), seen = new Set(), f = [], col = [], dir = [], lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]
  for (let v = 0, j = 0; v < to.length; v++, j += 3) { const k = (Math.round(p[j] / cell) + 4096) * 67108864 + (Math.round(p[j + 1] / cell) + 4096) * 8192 + Math.round(p[j + 2] / cell) + 4096; let e = cubes.get(k); if (e === undefined) { cubes.set(k, e = many.length); many.push(0); sum.push(0, 0, 0) } to[v] = e; many[e]++; for (let m = 0; m < 3; m++) sum[e * 3 + m] += p[j + m] }
  for (let e = 0; e < many.length; e++) for (let m = 0; m < 3; m++) { const v = sum[e * 3 + m] /= many[e]; if (v < lo[m]) lo[m] = v; if (v > hi[m]) hi[m] = v }
  for (let k = 0; k < idx.length; k += 3) {
    const v = [idx[k], idx[k + 1], idx[k + 2]], [a, b, e] = v.map(i => to[i]); if (a === b || b === e || a === e) continue
    const first = Math.min(a, b, e), key = first === a ? a + ',' + b + ',' + e : first === b ? b + ',' + e + ',' + a : e + ',' + a + ',' + b; if (seen.has(key)) continue; seen.add(key)
    f.push(a, b, e); col.push(id([0, 1, 2].map(m => (c[v[0] * 3 + m] + c[v[1] * 3 + m] + c[v[2] * 3 + m]) / 3))); dir.push(way(...[0, 1, 2].map(m => n[v[0] * 3 + m] + n[v[1] * 3 + m] + n[v[2] * 3 + m])))
  }
  const mid = lo.map((v, m) => (v + hi[m]) / 2); let reach = 1e-4; for (let j = 0; j < sum.length; j += 3) reach = Math.max(reach, Math.hypot(sum[j] - mid[0], sum[j + 1] - mid[1], sum[j + 2] - mid[2]))
  return {mid, r: reach, p: Int16Array.from(sum, (v, j) => Math.round((v - mid[j % 3]) / reach * 32767)), f: Uint16Array.from(f), c: Uint8Array.from(col, e => e.i ?? e), n: Uint8Array.from(dir), cols: col}
}
/// The same for a mesh made while playing, such as a bought weapon, with colours of its own.
function sketch(g) { const colors = [], known = new Map(), s = lean({p: g.attributes.position.array, n: g.attributes.normal.array, c: g.attributes.color.array, i: g.index.array}, 0.014, c => { const q = c.map(v => Math.round(Math.sqrt(Math.max(0, v)) * 12)), k = q.join(); let i = known.get(k); if (i === undefined) if (colors.length < 255) { known.set(k, i = colors.length); colors.push(q.map(v => (v / 12) ** 2)) } else i = 0; return i }); delete s.cols; return Object.assign(s, {colors}) }

/// The bright part of a light that fades out: each triangle up to where it is a third as strong as the light's strongest point.
function core({attributes: {position: {array: from}, color: {array: c}}, index: {array: tri}}) {
  const p = [...from], idx = [], light = i => c[i * 3] + c[i * 3 + 1] + c[i * 3 + 2]; let at = 0; for (let i = 1; i < c.length / 3; i++) if (light(i) > light(at)) at = i
  const half = light(at) / 3, edge = (a, b) => { const t = (half - light(a)) / (light(b) - light(a)); for (let m = 0; m < 3; m++) p.push(from[a * 3 + m] + (from[b * 3 + m] - from[a * 3 + m]) * t); return p.length / 3 - 1 }
  for (let k = 0; k < tri.length; k += 3) { const q = []; for (let e = 0; e < 3; e++) { const a = tri[k + e], b = tri[k + (e + 1) % 3]; if (light(a) >= half) q.push(a); if (light(a) >= half !== light(b) >= half) q.push(edge(a, b)) } for (let e = 2; e < q.length; e++) idx.push(q[0], q[e - 1], q[e]) }
  return {p: Float32Array.from(p), idx: Uint32Array.from(idx), tone: dye([0, 1, 2].map(m => c[at * 3 + m] * 0.6))}
}
const enc = v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)))
/// A colour as one dot of the picture.
const dye = c => (0xff000000 | enc(c[2]) << 16 | enc(c[1]) << 8 | enc(c[0])) >>> 0
const SOLID = 0, DARK = 1, VEIL = 2, ADD = 3, PALE = 4, LIGHTS = 16   // how a shape goes over what is there
const CALM = new Int16Array(2048), LINE = Uint8Array.from({length: 64}, (_, i) => i), DROP = Float32Array.from({length: 17}, (_, i) => { const t = i / 16; return t < 0.7 ? 0.62 * (t / 0.7) ** 1.5 : 0.62 * Math.sqrt(Math.max(0, 1 - ((t - 0.7) / 0.3) ** 2)) })

/// What lives on the land without the rules knowing of it: a list of scripts. Each is asked for every picture and shows what it wants to at `s.time`, the seconds of the game, which stand still in a pause.
/// Every core asks them for itself, so all must come from the time, the place and fixed numbers, never from chance or from what the last picture showed.
/// There to use: the slice `s` with its eye, sky, land, mood, lit fires, and `card`, which puts a flat shape among the rest. To add one, write it into the list. A moth round each fire would be
///   s => { for (const [x, y, z] of s.fires) s.card(x + Math.sin(s.time * 3), y + 1, z + Math.cos(s.time * 2), 0xff304050, SOLID, 0.05, [-1, 1, 0, 0, 1, 1]) }
const part = (i, k) => (i * k + k) % 1, wrap = (v, size) => (v / size - Math.floor(v / size) - 0.5) * size
/// Of the three countries, each also as an arena: how hard the wind blows, how many birds there are and how wide they circle, and how thick smoke is.
const MOODS = [[0.8, 9, 24, 1], [1.5, 4, 34, 1], [1, 12, 15, 1.7]]
const SCRIPTS = [
  // Pollen, leaves, marsh lights, snow or embers, whichever the rules say this place has, in a box that goes with the eye: `motes` in Grain.swift, with fewer.
  s => {
    if (!s.air) return; const [size, fall, c] = s.air, t = s.time, [ex, ey, ez] = s.eye, [fx, fz] = s.ahead
    for (let i = 0; i < 130; i++) {
      const a = part(i, 0.8191725), b = part(i, 0.6710436), e = part(i, 0.5497005), x = wrap(a * 22 + t * 0.5 * s.mood[0] + 0.5 * Math.sin(t * 0.7 + b * 40) - ex, 22), z = wrap(e * 22 + t * 0.18 + 0.5 * Math.cos(t * 0.6 + e * 40) - ez, 22); if (x * fx + z * fz < 1.5) continue
      const turn = t * 1.7 + a * 60, p = Math.cos(turn), q = Math.sin(turn); s.card(ex + x, ey + wrap(b * 11 - t * fall * (0.7 + 0.6 * a) + 0.25 * Math.sin(t * 0.9 + a * 50) - ey, 11), ez + z, c, SOLID, size * (0.6 + 0.8 * e), [p, q, -q * 0.5, p * 0.5, -p, -q, q * 0.5, -p * 0.5])
    }
  },
  // Birds, circling over three places.
  s => {
    const [, n, wide] = s.mood, t = s.time, c = dye(s.sky.map(v => v * 0.12 + 0.01))
    for (let i = 0; i < n; i++) {
      const a = i % 3 * 2.1 + 1, turn = t * (0.16 + part(i, 0.618) * 0.05) * 24 / wide + i * 1.7, r = wide * (0.7 + part(i, 0.755) * 0.5), up = Math.sin(t * 7 + i * 2) * Math.min(1, Math.max(0, Math.sin(t * 0.5 + i) * 3)) * 0.35 + 0.12, w = Math.max(0.25, Math.abs(s.V[0] * Math.sin(turn) - s.V[8] * Math.cos(turn)))
      s.card(Math.cos(a) * 65 + Math.cos(turn) * r, 24 + i % 4 * 2 + Math.sin(t * 0.3 + i) * 2, Math.sin(a) * 65 + Math.sin(turn) * r, c, SOLID, 0.9, [0, 0.1, w, up, w * 0.45, up * 0.3 - 0.08, 0, -0.1, -w * 0.45, up * 0.3 - 0.08, -w, up], [0, 1, 2, 3, 0, 3, 4, 5])
    }
  },
  // Smoke of fires and chimneys, thinner the higher it is.
  s => {
    const t = s.time, blow = s.mood[0], c = s.sky.map(v => v * 0.5 / s.mood[3] + 0.04)
    for (const [x, y, z, k] of [...s.fires.map(([x, y, z]) => [x, y + 1.6, z, 1]), ...s.land.marks.filter(m => m[3] === 1)]) for (let i = 0; i < 12; i++) {
      const age = (t * 0.11 + i / 12) % 1, n = Math.floor(t * 0.11 + i / 12) * 12 + i, up = age * 7
      s.puff(x + up * 0.3 * blow + Math.sin(n * 2.4 + age * 3) * age * 0.5, y + up, z + up * 0.12 * blow + Math.cos(n * 1.7 + age * 3) * age * 0.5, (0.34 + age * 0.6) * s.mood[3] ** 0.5, dye(c.map((v, m) => v + (s.sky[m] - v) * (0.25 + age * 0.55))), age, n)
    }
  },
  // The flags of tents: three pieces, each behind the one before it.
  s => {
    for (const [x, y, z, kind] of s.land.marks) if (kind === 2) {
      const p = [], side = s.V[0] * 0.92 + s.V[8] * 0.39, high = i => Math.sin(s.time * 6 - i * 1.7) * 0.03 * i - 0.02 * i / s.mood[0]; for (let i = 0; i < 4; i++) p.push(side * i * 0.22 + (i && s.V[8] * Math.sin(s.time * 5 - i * 1.5) * 0.04), high(i)); for (let i = 3; i >= 0; i--) p.push(p[i * 2], high(i) - 0.3 * (1 - i * 0.3))
      s.card(x, y, z, dye([0.35, 0.036, 0.018]), SOLID, 1, p, [0, 1, 6, 7, 1, 2, 5, 6, 2, 3, 4, 5])
    }
  }
]

/// Draws an upright slice of the picture, dot by dot. A convex shape has one run of dots on each line, and filling a run is a single call into the browser's own code: that is what makes this fast without a compiler.
class Slice {
  constructor() { this.x = new Float64Array(4096); this.y = new Float64Array(4096); this.keys = new Float64Array(16384); this.z = new Float64Array(4096); this.turn = new Uint16Array(256); this.grow(8192); this.nv = this.many = 0; this.items = []; this.bend = new Int16Array(2048); this.shapes = []; this.key = '' }
  grow(n) { this.order = new Float64Array(n); this.corners = new Uint16Array(n * 3); this.dye = new Uint32Array(n) }
  /// What is told once: the shapes of all fighters, a land, or one more shape.
  hear(m) { if (m.bodies) readBodies(m.bodies, this.shapes); else if (m.land) { this.land = readLand(m.land); this.mood = MOODS[(m.no ?? 0) % 3]; this.back = null } else this.shapes[m.id] = m.shape }
  /// Dots a to b of the picture, over what is there.
  mix(a, b, c, how) {
    const px = this.px
    if (how === DARK) for (; a < b; a++) { const p = px[a]; px[a] = p - (p >>> 2 & 0x3f3f3f) - (p >>> 3 & 0x1f1f1f) }
    else if (how === PALE) for (; a < b; a++) { const p = px[a], q = ~p; px[a] = p + (q >>> 2 & 0x3f3f3f) + (q >>> 3 & 0x1f1f1f) }
    else for (; a < b; a++) { const p = px[a], s = (p & 0x7f7f7f) + (c & 0x7f7f7f) ^ (p ^ c) & 0x808080, over = (p & c | (p | c) & ~s) & 0x808080; px[a] = 0xff000000 | s | (over >>> 7) * 255 }   // three sums at once, each held at 255
  }
  /// A convex shape: the corners f[from] to f[to - 1], in order. Both its sides are followed down from the top. `more`: lines added at the foot, where the next shape might leave a crack.
  poly(f, from, to, c, how, more) {
    const X = this.x, Y = this.y, w = this.w, h = this.h, px = this.px; let top = from, low = Y[f[from]], high = low
    for (let k = from + 1; k < to; k++) { const y = Y[f[k]]; if (y < low) { low = y; top = k } else if (y > high) high = y }
    if (high < 0 || low >= h) return
    let r = Math.ceil(low - 0.5), end = Math.ceil(high - 0.5) + more; const exact = how > VEIL
    if (r >= end) {   // between two lines: still seen, as one run
      if (exact || (r = low + high >> 1) >= h) return; let a = w, b = -1; for (let k = from; k < to; k++) { const x = X[f[k]]; if (x < a) a = x; if (x > b) b = x }
      if (b >= 0 && a < w) px.fill(c, r * w + (a < 0 ? 0 : a | 0), r * w + (b >= w ? w : (b | 0) + 1)); return
    }
    if (r < 0) r = 0; if (end > h) end = h
    let i = top, j = top, xi = 0, xj = 0, di = 0, dj = 0, ni = r, nj = r   // ni, nj: the lines on which the two sides turn their next corners
    for (let at = r * w; r < end; r++, at += w) {
      while (r >= ni) { const o = f[i], y0 = Y[o]; if (y0 >= high) { ni = 1e9; di = 0; xi = X[o]; break } i = i === from ? to - 1 : i - 1; const e = f[i], y = Y[e]; ni = Math.ceil(y - 0.5); if (ni > r) { di = (X[e] - X[o]) / (y - y0); xi = X[o] + di * (r + 0.5 - y0) } }
      while (r >= nj) { const o = f[j], y0 = Y[o]; if (y0 >= high) { nj = 1e9; dj = 0; xj = X[o]; break } j = j === to - 1 ? from : j + 1; const e = f[j], y = Y[e]; nj = Math.ceil(y - 0.5); if (nj > r) { dj = (X[e] - X[o]) / (y - y0); xj = X[o] + dj * (r + 0.5 - y0) } }
      let a = xi, b = xj; if (a > b) { a = xj; b = xi } xi += di; xj += dj
      if (b < 0 || a >= w) continue
      if (exact) { a = a < 0 ? 0 : Math.ceil(a - 0.5); b = b > w ? w : Math.ceil(b - 0.5); if (a < b) this.mix(at + a, at + b, c, how) }
      else if (how !== VEIL || !(r & 3)) px.fill(c, at + (a < 0 ? 0 : a | 0), at + (b >= w ? w : (b | 0) + 1))   // a veil is every fourth line
    }
  }
  /// The lines of an ellipse: calls `run` with the first and last dot of each and its line.
  disc(x, y, rx, ry, run) {
    const w = this.w; for (let r = Math.max(0, Math.ceil(y - ry - 0.5)), end = Math.min(this.h, y + ry - 0.5); r < end; r++) { const t = (r + 0.5 - y) / ry, half = rx * Math.sqrt(1 - t * t), a = x - half, b = x + half; if (b > 0 && a < w) run(r * w + (a < 0 ? 0 : a | 0), r * w + (b > w ? w : Math.ceil(b)), r) }
  }
  /// A colour in one of four strengths of light, at one of ten depths of mist. Made once each.
  tone(c, light, mist, own) {
    const table = c.table?.key === this.key ? c.table : c.table = Object.assign([], {key: this.key}), i = (own ? 0 : 1 + mist * TONES + light) + (own ? 100 + mist : 0)
    if (table[i]) return table[i]
    const f = mist / FOGS, l = own ? 1.1 : 0.42 + 0.98 * light / (TONES - 1), s = this.sky; return table[i] = dye([0, 1, 2].map(m => (c[m] * l * (own ? 1 : [1, 0.97, 0.9][m] * light / 3 + [0.95, 1, 1.12][m] * (1 - light / 3))) * (1 - f) + s[m] * f))
  }
  /// One picture, as Painter.render packs it: this slice is `w` dots wide from `x0` on.
  paint(m) {
    const {V, eye, sky, w, h} = m; this.V = V; this.eye = eye; this.sky = sky; this.px = new Uint32Array(m.buf, 0, w * h); this.w = w; this.h = h; this.whole = m.whole; this.x0 = m.x0; this.sun = m.sun; this.hero = m.hero; this.time = m.time ?? 0; this.air = m.air; this.fires = m.fires ?? []
    this.fx = m.P[0] * m.whole / 2; this.fy = m.P[1] * h / 2; this.cx = m.whole / 2 * (1 - m.P[2]) - m.x0; this.cy = h / 2; this.items.length = this.count = this.spent = this.polys = 0; this.round = (this.round ?? 0) + 1
    if (this.land && this.round % 200 === 0) for (const l of this.land.groups) for (const o of l) if (o.kept?.last < this.round - 200) o.kept = null
    const key = sky.map(v => Math.round(v * 24)).join(); if (key !== this.key) { this.key = key; this.back = null }
    this.left = this.cx / this.fx; this.right = (w - this.cx) / this.fx; this.sideL = Math.hypot(1, this.left); this.sideR = Math.hypot(1, this.right); this.sideY = Math.hypot(1, h / 2 / this.fy)
    const ax = -V[2], az = -V[10], al = Math.hypot(ax, az) || 1; this.ahead = [ax / al, az / al]
    if (m.plain) return this.px.fill(dye(m.plain))
    this.crowd = new Map(); this.heaven(); if (this.land) { this.ground(); this.tufts(); for (const f of SCRIPTS) f(this) }
    for (const f of m.feet) this.shade(...f)
    for (let i = 0; i < m.things.length; i += 20) this.take(m.things[i], m.things[i + 1], m.things[i + 2] > 0, m.things.subarray(i + 3, i + 19), m.things[i + 19]); for (const b of this.crowd.values()) this.add(b.far / b.parts.length, {draw: () => this.body(b.parts)})
    if (m.trail.length) this.trail(m.trail); this.dots(m.dots, m.dyes)
    const keys = this.keys.subarray(0, this.count).sort()
    for (let i = keys.length - 1; i >= 0; i--) { const it = this.items[keys[i] % 1 * 16384 + 0.5 | 0]; if (typeof it === 'number') this.square(it); else if (it.draw) it.draw(); else this.keep(it.kept, it.d, it.fade) }
  }
  add(depth, item) { if (this.count < 16384 && depth > -50) { this.keys[this.count++] = Math.round((depth + 50) * 1024) + this.items.length / 16384; this.items.push(item) } }
  /// Sky, sun, clouds that stay where they are as the eye turns, and two ranges of hills in the haze.
  heaven() {
    const {w, h, V, px, fx, fy, cx, sky: s, x: X, y: Y} = this, up = Math.asin(Math.max(-1, Math.min(1, -V[6]))), line = this.cy + Math.tan(up) * fy
    if (!this.back) { const at = (k, a) => s.map((v, m) => v * k * (1 - a) + [0.10, 0.26, 0.62][m] * a), high = at(1, 0.55), low = at(1.12, 0); this.back = Uint32Array.from({length: 73}, (_, i) => i > 63 ? dye(at(0.9, 0).map((v, m) => v * (1 - (i - 64) / 8) + (this.land?.mean[m] ?? v) * (i - 64) / 8)) : dye(low.map((v, m) => ((v ** 0.45 * (63 - i) + high[m] ** 0.45 * i) / 63) ** (1 / 0.45)))) }
    const back = this.back, air = r => back[r + 0.5 > line ? 64 + Math.min(8, (r - line) / h * 40 | 0) : Math.min(63, (line - r) / h / 0.9 * 64 | 0)]
    for (let r = 0; r < h; r++) px.fill(air(r), r * w, r * w + w)
    const n = this.sun, z = V[2] * n[0] + V[6] * n[1] + V[10] * n[2]
    if (z < -0.1) for (const [q, k] of [[0.10, 1], [0.05, 2]]) this.disc(cx + (V[0] * n[0] + V[4] * n[1] + V[8] * n[2]) / -z * fx, this.cy - (V[1] * n[0] + V[5] * n[1] + V[9] * n[2]) / -z * fy, q * h, q * h, (a, b, r) => { let c = air(r); for (let i = 0; i < k; i++) c += ~c >>> 2 & 0x3f3f3f; px.fill(c, a, b) })
    const yaw = Math.atan2(-V[2], -V[10]), white = (a, b, r) => px.fill((air(r) >>> 1 & 0x7f7f7f) + 0xff7f7f7f, a, b)
    for (let i = 0; i < 9; i++) { let a = (i * 0.698 + i % 2 * 0.3 + this.time * (0.004 + i % 3 * 0.001) - yaw) % (2 * Math.PI); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; if (Math.abs(a) > 1.1) continue
      const x = cx - Math.tan(a) * fx, y = line - (0.30 + i * 7 % 5 * 0.07) * fy, r = (0.05 + i % 3 * 0.015) * fy; for (const [dx, k] of [[-1.7, 0.6], [-0.6, 1], [0.7, 0.85], [1.8, 0.5]]) this.disc(x + dx * r, y, r * k * 1.6, r * k * 0.5, white) }
    if (line < -h * 0.3) return
    for (const [a, high] of [[0.32, a => 2.3 + 0.9 * Math.sin(a * 3 + 1) + 0.5 * Math.sin(a * 7)], [0.2, a => 1.3 + 0.8 * Math.sin(a * 4 + 3) + 0.4 * Math.sin(a * 9 + 2)]]) {
      const c = dye(s.map((v, m) => v * (1 - a) + [0.12, 0.20, 0.34][m] * a)), step = this.whole / 24; Y[2] = Y[3] = line + 2
      for (let x = -this.x0 % step, y = null; x < w + step; x += step) { const to = line - high(yaw - Math.atan((x - cx) / fx)) * fy * 0.05; if (y !== null) { X[0] = X[3] = x - step; X[1] = X[2] = x; Y[0] = y; Y[1] = to; this.poly(LINE, 0, 4, c, SOLID, 0) } y = to }
    }
  }
  /// Queues a mesh. Those of one fighter go together, so that their triangles are sorted among each other.
  take(kind, id, own, M, who) {
    if (kind === 2) return this.add(this.depth(M[12], M[13], M[14]), {draw: () => this.fire(M)})
    const s = this.shapes[id]; if (kind === 1) return this.gleam(s, M)
    const [x, y, z] = s.mid, X = M[0] * x + M[4] * y + M[8] * z + M[12], Y = M[1] * x + M[5] * y + M[9] * z + M[13], Z = M[2] * x + M[6] * y + M[10] * z + M[14], d = this.sees(X, Y, Z, s.r * Math.hypot(M[0], M[1], M[2])); if (d === undefined || s.r * this.fy < d) return
    const b = this.crowd.get(who) ?? this.crowd.set(who, {far: 0, parts: []}).get(who); b.far += (X - this.eye[0]) * this.ahead[0] + (Z - this.eye[2]) * this.ahead[1]; b.parts.push({s, M, d, own})
  }
  body(parts) {
    const V = this.V, sun = this.sun, turn = this.turn
    for (const {s, M, d, own} of parts) {
      const o = d > 9 && s.far ? s.far : s, K = new Float64Array(12); for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) K[c * 3 + r] = V[r] * M[c * 4] + V[r + 4] * M[c * 4 + 1] + V[r + 8] * M[c * 4 + 2] + (c > 2 ? V[r + 12] : 0)
      const l = Math.hypot(M[0], M[1], M[2]) || 1, a = (sun[0] * M[0] + sun[1] * M[1] + sun[2] * M[2]) / l, b = (sun[0] * M[4] + sun[1] * M[5] + sun[2] * M[6]) / l, e = (sun[0] * M[8] + sun[1] * M[9] + sun[2] * M[10]) / l, ua = M[1] / l * 0.18, ub = M[5] / l * 0.18, ue = M[9] / l * 0.18
      // Sunlight and the sky's, for each of the 256 ways a triangle can look.
      for (let i = 0, k = 0; i < 256; i++, k += 3) { const x = WAYS[k], y = WAYS[k + 1], z = WAYS[k + 2], q = a * x + b * y + e * z; turn[i] = own ? LIGHTS << 8 : ((q > 0 ? q * 0.72 : 0) + ua * x + ub * y + ue * z + 0.2) * 14 << 8 }
      this.polys += o.c.length; this.load(o, K, this.ink(o.colors, d), turn)
    }
    this.flush(SOLID)
  }
  depth(x, y, z) { const V = this.V; return -(V[2] * x + V[6] * y + V[10] * z + V[14]) }
  /// How deep in the picture a ball lies, or undefined when this slice shows nothing of it.
  sees(x, y, z, r) {
    const V = this.V, d = this.depth(x, y, z); if (d < -r || d > FAR + r) return
    const a = V[0] * x + V[4] * y + V[8] * z + V[12], b = Math.abs(V[1] * x + V[5] * y + V[9] * z + V[13]); return -a - d * this.left > r * this.sideL || a - d * this.right > r * this.sideR || b - d * this.h / 2 / this.fy > r * this.sideY ? undefined : d
  }
  /// The ground in squares of 2, 4 and 8 metres, larger where it is further off, and the solids that stand on it.
  ground() {
    const L = this.land, [ex, ey, ez] = this.eye, half = L.half, hero = this.hero
    for (let bz = 0; bz < 20; bz++) for (let bx = 0; bx < 20; bx++) {
      const x = bx * 16 - half + 8, z = bz * 16 - half + 8, block = bz * 20 + bx, far = Math.hypot(x - ex, z - ez); if (far > FAR + 11) continue
      const y = L.mids[block], r = L.reach[block]; if (this.sees(x, y, z, r) === undefined) continue
      const step = far < 24 ? 1 : far < 52 ? 2 : 4, level = step >> 1
      for (let j = 0; j < 8; j += step) for (let i = 0; i < 8; i += step) {
        const u = bx * 8 + i, v = bz * 8 + j, X = (u + step / 2) * 2 - half, Z = (v + step / 2) * 2 - half, d = this.sees(X, L.y[(v + step / 2 | 0) * 161 + (u + step / 2 | 0)], Z, step * 1.9); if (d !== undefined) this.add((X - ex) * this.ahead[0] + (Z - ez) * this.ahead[1] + step * 1.45 + 0.7, (level << 16 | v << 8 | u))
      }
      for (const o of L.groups[block]) {
        const [x, y, z] = o.mid, d = this.sees(x, y, z, o.r); if (d === undefined || o.r * this.fy < d * 1.5) continue
        let fade = false; if (hero && d < hero.d) { const t = d / hero.d, V = this.V; fade = Math.hypot(V[0] * x + V[4] * y + V[8] * z + V[12] - hero.x * t, V[1] * x + V[5] * y + V[9] * z + V[13] - hero.y * t) < o.r * 0.9 + 0.3 }
        this.polys += o.f.length / 3; this.add((x - ex) * this.ahead[0] + (z - ez) * this.ahead[1], {kept: o, d, fade})
      }
    }
  }
  /// A triangle or a flat four-sided piece by its corners in the picture.
  piece(c, how, ...at) { const n = at.length / 2; for (let i = 0; i < n; i++) { this.x[i] = at[i * 2]; this.y[i] = at[i * 2 + 1] } this.poly(LINE, 0, n, c, how, 0) }
  /// Works out a mesh's corners and sets aside its triangles that look at the eye. `K`: from its space to the eye's; `turn`: the light by which way a triangle looks, if that is not in its colour.
  load({p, f, c, n: dir, r: size, mid}, K, ink, turn) {
    const n = p.length / 3, m = c.length, base = this.nv; if (base + n > this.x.length) { for (const a of ['x', 'y', 'z']) { const b = new Float64Array((base + n) * 1.5 | 0); b.set(this[a]); this[a] = b } } if (this.many + m > this.order.length) { const {order, corners, dye, many} = this; this.grow((many + m) * 1.5 | 0); this.order.set(order); this.corners.set(corners); this.dye.set(dye); this.many = many }
    const X = this.x, Y = this.y, Z = this.z, {order, corners, dye: dyes, fx, fy, cx, cy, w, h} = this, k = size / 32767, [mx, my, mz] = mid
    const a0 = K[0] * k, a1 = K[3] * k, a2 = K[6] * k, a3 = K[0] * mx + K[3] * my + K[6] * mz + K[9], b0 = K[1] * k, b1 = K[4] * k, b2 = K[7] * k, b3 = K[1] * mx + K[4] * my + K[7] * mz + K[10], c0 = -K[2] * k, c1 = -K[5] * k, c2 = -K[8] * k, c3 = -(K[2] * mx + K[5] * my + K[8] * mz + K[11])
    for (let i = base, j = 0; j < p.length; i++, j += 3) { const x = p[j], y = p[j + 1], z = p[j + 2], e = c0 * x + c1 * y + c2 * z + c3; Z[i] = e; X[i] = cx + (a0 * x + a1 * y + a2 * z + a3) / e * fx; Y[i] = cy - (b0 * x + b1 * y + b2 * z + b3) / e * fy }
    let many = this.many
    for (let i = 0, j = 0; i < m; i++, j += 3) {
      const a = f[j] + base, b = f[j + 1] + base, e = f[j + 2] + base, xa = X[a], ya = Y[a], xb = X[b], xe = X[e]
      if ((xb - xa) * (Y[e] - ya) - (Y[b] - ya) * (xe - xa) >= 0 || xa < 0 && xb < 0 && xe < 0 || xa > w && xb > w && xe > w) continue
      const za = Z[a], zb = Z[b], ze = Z[e]; if (za < NEAR || zb < NEAR || ze < NEAR) continue
      const q = turn ? turn[dir[i]] + c[i] : c[i], t = many * 3; corners[t] = a; corners[t + 1] = b; corners[t + 2] = e; dyes[many] = ink[q] || ink.mix(q)
      order[many] = ((za + zb + ze) * 1024 | 0) * 1048576 + many; many++   // the sort is the browser's own code, and the number carries its triangle along
    }
    this.nv = base + n; this.many = many
  }
  /// Paints the triangles set aside, from far to near.
  flush(how) {
    const {x: X, y: Y, corners: f, dye: dyes, order, many, w, h, px} = this; order.subarray(0, many).sort(); this.spent += many; this.nv = this.many = 0
    for (let q = many - 1; q >= 0; q--) {
      const i = order[q] % 1048576, j = i * 3, v = dyes[i]; let a = f[j], b = f[j + 1], e = f[j + 2], t
      if (Y[b] < Y[a]) { t = a; a = b; b = t } if (Y[e] < Y[a]) { t = a; a = e; e = t } if (Y[e] < Y[b]) { t = b; b = e; e = t }
      const xa = X[a], ya = Y[a], xb = X[b], yb = Y[b], xe = X[e], ye = Y[e]; if (ye < 0 || ya >= h) continue
      let r = Math.ceil(ya - 0.5), end = Math.ceil(ye - 0.5)
      if (r >= end) { const lo = xa < xb ? xa < xe ? xa : xe : xb < xe ? xb : xe, hi = xa > xb ? xa > xe ? xa : xe : xb > xe ? xb : xe; r = ya + ye >> 1; if (hi >= 0 && lo < w && r < h && r >= 0) px.fill(v, r * w + (lo < 0 ? 0 : lo | 0), r * w + (hi >= w ? w : (hi | 0) + 1)); continue }
      if (r < 0) r = 0; if (end > h) end = h
      const long = (xe - xa) / (ye - ya), up = yb > ya ? (xb - xa) / (yb - ya) : 0, down = ye > yb ? (xe - xb) / (ye - yb) : 0
      for (let at = r * w; r < end; r++, at += w) {
        const y = r + 0.5; let l = xa + long * (y - ya), g = y < yb ? xa + up * (y - ya) : xb + down * (y - yb); if (l > g) { const t = l; l = g; g = t }
        if (g < 0 || l >= w || how === VEIL && r & 3) continue
        l = l < 0 ? 0 : l | 0; g = g >= w ? w : (g | 0) + 1
        if (g - l > 4) px.fill(v, at + l, at + g); else for (; l < g; l++) px[at + l] = v
      }
    }
  }
  /// Some colours as dots, at one depth of mist: as they are, then in each strength of light. A dot is made when it is first asked for.
  ink(colors, d) {
    const mist = d < 49.5 ? 0 : Math.min(FOGS, Math.round((d - 45) / 90 * FOGS)), all = colors.inks?.key === this.key ? colors.inks : colors.inks = Object.assign([], {key: this.key}); if (all[mist]) return all[mist]
    const f = mist / FOGS, sky = this.sky, ink = all[mist] = new Uint32Array(256 * (LIGHTS + 1)); ink.mix = q => { const l = q >> 8, k = l === LIGHTS ? 1.1 : 0.4 + l / 13 * 1.05, sun = l / 13; return ink[q] = dye(colors[q & 255].map((v, m) => v * (l === LIGHTS ? 1.1 : k * ([1.04, 0.98, 0.88][m] * sun + [0.94, 1, 1.13][m] * (1 - sun))) * (1 - f) + sky[m] * f)) }; return ink
  }
  /// The land's colours have their light already.
  plainInk(d) { const ink = this.ink(this.land.lit, d); if (!ink.plain) { ink.plain = true; const mist = d < 49.5 ? 0 : Math.min(FOGS, Math.round((d - 45) / 90 * FOGS)) / FOGS; this.land.lit.forEach((c, i) => ink[i] = dye(c.map((v, m) => v * (1 - mist) + this.sky[m] * mist))) } return ink }
  mesh(o, d, how, lean = 0) {
    const V = this.V, K = [V[0], V[1], V[2], V[4], V[5], V[6], V[8], V[9], V[10], V[12], V[13], V[14]]; if (lean) { K[3] += lean / o.r / 2; K[9] -= lean / 2 * (o.mid[1] / o.r - 1) } this.load(o, K, this.plainInk(d), null); this.flush(how)
  }
  /// What stands on the land is drawn in full now and then, and in between that picture is put down again: it costs the same however many triangles it has.
  keep(o, d, fade) {
    const lean = o.soft ? this.wind(o.mid[0], o.mid[2]) * Math.sqrt(o.r) * 0.06 : 0, R = Math.ceil(o.r * this.fy / Math.max(d, 0.1)) + 2; if (d < o.r * 1.2 || R > this.h * 0.8) return this.mesh(o, d, fade ? VEIL : SOLID, lean)   // around or right before the eye
    const V = this.V, [x, y, z] = o.mid, X = this.cx + (V[0] * x + V[4] * y + V[8] * z + V[12]) / d * this.fx, Y = this.cy - (V[1] * x + V[5] * y + V[9] * z + V[13]) / d * this.fy, k = this.fy / d, ax = (this.eye[0] - x) / d, ay = (this.eye[1] - y) / d, az = (this.eye[2] - z) / d
    // How many dots the old picture is off by at worst, against what one hardly sees.
    let s = o.kept; const off = !s || s.key !== this.key ? 99 : R * Math.max(Math.abs(k / s.k - 1), Math.hypot(ax - s.ax, ay - s.ay, az - s.az) * 0.6, Math.hypot(X + this.x0 - s.X, Y - s.Y) / this.whole * 0.3) / 2.5
    if (off > 1 && (this.spent < 2500 || off > 4)) {
      const wide = Math.ceil(R * 1.25), w = wide * 2, was = [this.px, this.w, this.h, this.cx, this.cy], px = (this.sheet?.length >= w * w ? this.sheet : this.sheet = new Uint32Array(w * w)).fill(0, 0, w * w)
      this.px = px; this.w = this.h = w; this.cx += wide - X; this.cy += wide - Y; this.mesh(o, d, SOLID); [this.px, this.w, this.h, this.cx, this.cy] = was
      const runs = [], rows = [], from = []; for (let r = 0; r < w; r++) { const start = r * w, end = start + w; let i = start; while (i < end) { while (i < end && !px[i]) i++; if (i === end) break; const a = i; i = px.indexOf(0, i); if (i < 0 || i > end) i = end; runs.push(px.slice(a, i)); rows.push(r - wide); from.push(a - start - wide) } }
      s = o.kept = {runs, rows, from, k, ax, ay, az, X: X + this.x0, Y, key: this.key}
    }
    s.last = this.round; const {runs, rows, from} = s, w = this.w, h = this.h, px = this.px, x0 = Math.round(X), y0 = Math.round(Y), push = Math.abs(lean * k), bend = push < 0.5 ? CALM : this.bend
    // Each row goes aside by the square of its height, in whole dots: the same number for a run of rows.
    if (push >= 0.5) { bend.fill(0); for (let j = 1; j - 0.5 <= push; j++) bend.fill(lean < 0 ? -j : j, 0, Math.max(0, Math.round(1024 + R - 2 * R * Math.sqrt((j - 0.5) / push)))) }
    for (let i = 0; i < runs.length; i++) { const r = y0 + rows[i]; if (r < 0 || r >= h || fade && r & 3) continue; const run = runs[i], a = x0 + from[i] + bend[rows[i] + 1024], b = a + run.length; if (a >= 0 && b <= w) px.set(run, r * w + a); else if (b > 0 && a < w) px.set(run.subarray(a < 0 ? -a : 0, b > w ? w - a : run.length), r * w + (a < 0 ? 0 : a)) }
  }
  /// How far the wind pushes to the right in the picture what stands at a place: gusts that cross the land, and a shiver within them.
  wind(x, z) { const t = this.time; return this.mood[0] * (0.7 + 0.5 * Math.sin(t * 0.6 - x * 0.06 - z * 0.03)) * (this.V[0] * (0.4 + Math.sin(t * 1.7 + x * 0.3 + z * 0.22)) + this.V[8] * (0.2 + 0.7 * Math.sin(t * 2.1 + z * 0.35))) }
  /// For the scripts, a flat shape that faces the eye: its corners, right and up from its place, in `size` metres. `quads`: which corners make four-sided pieces, for one that bulges inwards.
  card(x, y, z, c, how, size, shape, quads) {
    const a = this.at(x, y, z); if (!a) return; const k = this.fy / a[2] * size, reach = k * 2 + 1, X = a[0], Y = a[1]; if (X < -reach || X > this.w + reach || Y < -reach || Y > this.h + reach) return
    this.add((x - this.eye[0]) * this.ahead[0] + (z - this.eye[2]) * this.ahead[1], {draw: () => {
      if (k < 1.2) return X >= 0 && X < this.w && Y >= 0 && Y < this.h && (this.px[(Y | 0) * this.w + (X | 0)] = c)
      const n = shape.length / 2; for (let i = 0; i < n; i++) { this.x[i] = X + shape[i * 2] * k; this.y[i] = Y - shape[i * 2 + 1] * k }
      if (quads) for (let i = 0; i < quads.length; i += 4) this.poly(quads, i, i + 4, c, how, 0); else this.poly(LINE, 0, n, c, how, 0)
    }})
  }
  /// A puff of smoke: lines of uneven length, fewer the older it is, as seeing through it dot by dot would take too long.
  puff(x, y, z, r, c, age, n) {
    const a = this.at(x, y, z); if (!a) return; const k = this.fx / a[2] * r; if (k < 0.8 || k > this.h * 0.4 || a[0] < -k || a[0] > this.w + k || a[1] < -k || a[1] > this.h + k) return
    this.add((x - this.eye[0]) * this.ahead[0] + (z - this.eye[2]) * this.ahead[1], {draw: () => {
      const w = this.w, top = Math.ceil(a[1] - k - 0.5); for (let r = Math.max(0, top), end = Math.min(this.h, a[1] + k - 0.5); r < end; r++) {
        const u = part(r - top + n, 0.618034), v = part(r - top + n, 0.7548777); if (u < age * 1.3 - 0.45) continue
        const t = (r + 0.5 - a[1]) / k, half = k * Math.sqrt(1 - t * t), p = a[0] - half * (1 - v * (0.3 + age * 0.5)), q = a[0] + half * (1 - (1 - v) * (0.3 + age * 0.5)); if (q > 0 && p < w) this.px.fill(c, r * w + (p < 0 ? 0 : p | 0), r * w + (q > w ? w : Math.ceil(q)))
      }
    }})
  }
  /// Tufts near the eye: always at the same places.
  tufts() {
    const L = this.land, [ex, , ez] = this.eye, fx = this.ahead[0], fz = this.ahead[1], ox = Math.round((ex + fx * 9) / 1.7), oz = Math.round((ez + fz * 9) / 1.7), R = 6
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const u = ox + i, v = oz + j, n = Math.abs(Math.imul(u, 374761393) ^ Math.imul(v, 668265263)) % 997; if (n % 5 < 2) continue
      const x = (u + n % 13 / 13) * 1.7, z = (v + n % 7 / 7) * 1.7, k = Math.round((z + L.half) / 2) * 161 + Math.round((x + L.half) / 2), y = L.y[k]; if (!(y > 0.05)) continue
      const id = L.paint[0][(z + L.half >> 1) * 160 + (x + L.half >> 1)], c = L.colors[id]; if (c[1] < c[0] * 1.15) continue   // only on green ground
      const d = this.sees(x, y, z, 0.4); if (d === undefined || d < 1.2) continue
      this.add((x - ex) * fx + (z - ez) * fz + 0.05, {draw: () => { const a = this.at(x, y - 0.05, z); if (!a) return; const s = this.fy / a[2], h = (0.24 + n % 11 * 0.018) * s, w = 0.03 * s, sway = this.wind(x, z) * 0.06 * s, green = this.tone(c.tuft ??= c.map((q, m) => q * [1.25, 1.35, 1.1][m]), 3, 0, true)
        for (const b of [-1, 0, 1]) { const q = a[0] + b * w * 2; this.piece(green, SOLID, q - w, a[1], q + b * h * 0.45 + (n % 3 - 1) * w + sway, a[1] - h * (b ? 0.8 : 1), q + w, a[1]) } }})
    }
  }
  square(it) {
    const L = this.land, V = this.V, level = it >> 16, step = 1 << level, v = it >> 8 & 255, u = it & 255, {fx, fy, cx, cy, x: X, y: Y} = this, c = []
    let near = false, deep = 0
    for (let k = 0; k < 4; k++) {
      const i = u + (k === 1 || k === 2 ? step : 0), j = v + (k > 1 ? step : 0), x = i * 2 - L.half, z = j * 2 - L.half, y = L.y[j * 161 + i], d = -(V[2] * x + V[6] * y + V[10] * z + V[14])
      c.push(V[0] * x + V[4] * y + V[8] * z + V[12], V[1] * x + V[5] * y + V[9] * z + V[13], d); if (d < NEAR) near = true; deep += d / 4
    }
    let q = c
    if (near) { q = []; for (let k = 0; k < 4; k++) { const a = k * 3, b = (k + 1) % 4 * 3, da = c[a + 2], db = c[b + 2]; if (da >= NEAR) q.push(c[a], c[a + 1], da); if (da >= NEAR !== db >= NEAR) { const t = (NEAR - da) / (db - da); q.push(c[a] + (c[b] - c[a]) * t, c[a + 1] + (c[b + 1] - c[a + 1]) * t, NEAR) } } if (!q.length) return }
    const n = q.length / 3; for (let k = 0; k < n; k++) { X[k] = cx + q[k * 3] / q[k * 3 + 2] * fx; Y[k] = cy - q[k * 3 + 1] / q[k * 3 + 2] * fy }
    this.poly(LINE, 0, n, this.tone(L.colors[L.paint[level][(v >> level) * (160 >> level) + (u >> level)]], 3, Math.max(0, Math.min(FOGS, Math.round((deep - 45) / 90 * FOGS))), true), SOLID, 1)
  }
  at(x, y, z) { const V = this.V, d = this.depth(x, y, z); return d < NEAR ? null : [this.cx + (V[0] * x + V[4] * y + V[8] * z + V[12]) / d * this.fx, this.cy - (V[1] * x + V[5] * y + V[9] * z + V[13]) / d * this.fy, d] }
  /// Three flames in one another, each pointed at the top and round at the foot.
  fire(M) {
    const a = this.at(M[12], M[13] - 0.2, M[14]); if (!a) return; const {w, px} = this, k = this.fy / a[2], tall = Math.hypot(M[4], M[5], M[6]), wide = Math.hypot(M[0], M[1], M[2])
    for (const [c, s] of [[0xff1e64e8, 1], [0xff2ca0ff, 0.68], [0xffa0e9ff, 0.38]]) { const top = a[1] - 1.15 * s * tall * k
      for (let r = Math.max(0, Math.ceil(top - 0.5)), end = Math.min(this.h, a[1]); r < end; r++) { const half = DROP[(r + 0.5 - top) / (a[1] - top) * 16 | 0] * 0.42 * s * wide * k * 1.4, x = a[0] - half, y = a[0] + half; if (y > 0 && x < w) px.fill(c, r * w + (x < 0 ? 0 : x | 0), r * w + (y > w ? w : Math.ceil(y))) } }
  }
  /// Light: the faces that look at the eye, added to what is behind.
  gleam({p, idx, tone}, M) {
    const d = this.depth(M[12], M[13], M[14]); if (d < -3) return
    this.add(d - 0.5, {draw: () => {
      const n = p.length / 3; if (n > this.x.length) { this.x = new Float64Array(n); this.y = new Float64Array(n) } const X = this.x, Y = this.y
      for (let i = 0; i < n; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], a = this.at(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]); if (!a) return; X[i] = a[0]; Y[i] = a[1] }
      for (let k = 0; k < idx.length; k += 3) { const a = idx[k], b = idx[k + 1], e = idx[k + 2]; if ((X[b] - X[a]) * (Y[e] - Y[a]) - (Y[b] - Y[a]) * (X[e] - X[a]) < 0) this.poly(idx, k, k + 3, tone, ADD, 0) }
    }})
  }
  trail(p) {
    this.add(this.depth(p[0], p[1], p[2]) - 0.6, {draw: () => { for (let i = 0; i + 6 < p.length; i += 6) { const [a, b, c, d] = [0, 3, 9, 6].map(k => this.at(p[i + k], p[i + k + 1], p[i + k + 2])); if (a && b && c && d) this.piece(0, PALE, a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]) } }})
  }
  dots(p, dyes) { for (let i = 0; i < dyes.length; i++) { const a = this.at(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); if (a) this.add(a[2], {draw: () => { const r = Math.max(0.8, 0.035 * this.fy / a[2]); this.piece(dyes[i], SOLID, a[0] - r, a[1] - r, a[0] + r, a[1] - r, a[0] + r, a[1] + r, a[0] - r, a[1] + r) }}) } }
  /// The dark under everyone's feet.
  shade(x, y, z, r) { this.add((x - this.eye[0]) * this.ahead[0] + (z - this.eye[2]) * this.ahead[1] + 0.5, {draw: () => { const a = this.at(x, y + 0.03, z); if (!a) return; const k = this.fx / a[2] * r, tilt = Math.min(1, Math.max(0.12, (this.eye[1] - y) / Math.hypot(this.eye[0] - x, this.eye[2] - z, 1))); this.disc(a[0], a[1], k, k * tilt, (a, b) => this.mix(a, b, 0, DARK)) }}) }
}

/// Stands in for three.js's WebGLRenderer. It packs each picture into numbers and has it drawn in slices, each on a core of its own while the rules work out the next.
class Painter {
  constructor(sun) {
    this.sun = sun.toArray(); this.domElement = document.createElement('canvas'); this.g = this.domElement.getContext('2d', {alpha: false}); this.shadowMap = {}; this.sky = [0.5, 0.6, 0.7]; this.told = []; this.pool = []; this.due = []; this.stuck = 0; this.cuts = [0, 1]; this.domElement.style.objectFit = 'cover'   // the last picture is not squeezed while the first of a new size is on its way
    try { this.crew = Array.from({length: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))}, () => { const w = new Worker('plain.js'); w.onmessage = e => this.show(w, e.data); w.onerror = w.onmessageerror = e => { console.error(e.message); this.alone() }; return w }); this.cuts = Array.from({length: this.crew.length + 1}, (_, i) => i / this.crew.length) } catch { this.alone() }
  }
  /// Goes on without the other cores: they cannot be had, or fell silent. The last picture may be lost with them, and a paused game asks for no other.
  alone() { if (this.solo) return; for (const w of this.crew ?? []) w.terminate(); this.crew = null; this.due = []; this.cuts = [0, 1]; this.solo = new Slice(); for (const m of this.told) try { this.solo.hear(m) } catch (e) { console.error(e) } if (this.last) this.render(...this.last) }
  tell(m) { this.told = this.told.filter(o => !(o.land && m.land)); this.told.push(m); if (this.solo) this.solo.hear(m); else for (const w of this.crew) w.postMessage(m) }
  dress(bodies) { this.lists = []; this.bodies = readBodies(bodies, this.lists); this.tell({bodies}) }
  raise(land, no) { this.tell({land, no}); this.ready = true }
  /// Whether two pictures are still being drawn. Asked once a refresh; when a picture is due and no slice comes for three seconds, the crew is given up. The page takes five for a sleep, and pauses.
  get busy() { if (this.solo || !this.due.length) { this.stuck = 0; return false } if (++this.stuck > 180) { this.alone(); return false } return this.due.length > 1 }
  getContext() { return {isContextLost: () => false} }
  setPixelRatio(r) { this.ratio = r } setSize(w, h) { const k = Math.min(this.ratio || 1, 720 / h); this.w = Math.max(64, Math.round(w * k)); this.h = Math.max(2, Math.round(h * k)); Object.assign(this.domElement.style, {width: w + 'px', height: h + 'px'}) }
  setClearColor(c) { this.sky = [c.r, c.g, c.b] } clear() {} clearDepth() {} compile() {} setRenderTarget() {}
  /// The number of a mesh's shape; one that is new is told to all.
  shape(geo, light) { const s = light ? geo.core ??= core(geo) : geo.solids ??= sketch(geo); if (s.id === undefined) { s.id = this.lists.push(s) - 1; this.tell({id: s.id, shape: s}) } return s.id }
  render(scene, camera) {
    this.last = [scene, camera]; scene.updateMatrixWorld(); camera.updateMatrixWorld(); const top = o => { while (o.parent && o.parent !== scene && o.parent.parent !== scene) o = o.parent; return o }, things = [], P = camera.projectionMatrix.elements, b = scene.background, m = {V: Float64Array.from(camera.matrixWorldInverse.elements), P: [P[0], P[5], P[8]], eye: camera.matrixWorld.elements.slice(12, 15), sky: this.sky, sun: this.sun, whole: this.w, h: this.h, plain: scene.fog ? null : b ? [b.r, b.g, b.b] : [0, 0, 0], hero: this.hero, feet: this.feet ?? [], time: this.time, fires: this.fires, air: this.air && [this.air.size.value, this.air.fall.value, dye(this.air.air.value.toArray().map((v, m) => { const k = this.air.dimmer.value; return v * (this.sky[m] * (1 - k) + 1.35 * k) }))], trail: [], dots: [], dyes: []}
    scene.traverseVisible(o => {
      if (o.isPoints) { const n = o.geometry.drawRange.count, {position: p, color: c} = o.geometry.attributes; if (Number.isFinite(n)) { m.dots = p.array.slice(0, n * 3); m.dyes = Uint32Array.from({length: n}, (_, i) => dye(c.array.subarray(i * 3))) } return }
      if (!o.isMesh) return
      const a = o.material, geo = o.geometry; let kind = 0
      if (a === this.flame) kind = 2; else if (a.isShaderMaterial || Array.isArray(a)) return
      if (!geo.index) return
      if (!kind && a.isMeshBasicMaterial && a.transparent) { if (!geo.attributes.normal) { const n = geo.drawRange.count / 6 + 1; if (n > 1 && n <= 20) m.trail = geo.attributes.position.array.slice(0, n * 6); return } kind = 1 }
      things.push(kind, kind > 1 ? 0 : this.shape(geo, kind), +!!a.isMeshBasicMaterial, ...o.matrixWorld.elements, top(o).id)
    })
    m.things = Float32Array.from(things)
    const n = this.cuts.length - 1, edge = i => Math.round(this.w * this.cuts[i]), picture = {w: this.w, h: this.h, parts: [], left: n}; this.due.push(picture)
    for (let i = 0; i < n; i++) {
      const x0 = edge(i), w = edge(i + 1) - x0, size = w * this.h * 4, at = this.pool.findIndex(b => b.byteLength >= size), buf = at < 0 ? new ArrayBuffer((w + 63 & -64) * this.h * 4) : this.pool.splice(at, 1)[0], part = {...m, x0, w, buf}
      if (this.crew) this.crew[i].postMessage(part, [buf]); else { try { this.solo.paint(part) } catch (e) { setTimeout(() => { throw e }) } this.show(null, part) }   // half a picture is better than one that stands still, and the page still hears of it
    }
  }
  /// A slice came back. Each core draws in order, so it belongs to the first picture that lacks one from there; a picture shows when it is whole.
  show(from, {buf, x0, w, ms = 0}) {
    const it = this.due.find(d => !d.parts.some(p => p.from === from)); this.stuck = 0; if (!it) return
    it.parts.push({from, buf, x0, w, ms}); if (--it.left) return
    this.due.shift()
    const c = this.domElement; if (c.width !== it.w || c.height !== it.h) { c.width = it.w; c.height = it.h; this.pool = [] }
    for (const p of it.parts) { this.g.putImageData(new ImageData(new Uint8ClampedArray(p.buf, 0, p.w * it.h * 4), p.w, it.h), p.x0, 0); this.pool.push(p.buf) } if (this.pool.length > 12) this.pool.splice(0, 6)
    this.share(it.parts.sort((a, b) => a.x0 - b.x0), it.w)
  }
  /// Moves the borders between the slices a little, to where all cores would have been done at the same time.
  share(parts, w) {
    const n = parts.length, each = parts.reduce((s, p) => s + p.ms, 0) / n; if (n < 2 || !each) return
    for (let i = 1, k = 0, sum = 0; i < n; i++) { while (k < n - 1 && sum + parts[k].ms < each * i) sum += parts[k++].ms; const p = parts[k], to = (p.x0 + p.w * Math.min(1, (each * i - sum) / (p.ms || 1))) / w; this.cuts[i] = Math.max(this.cuts[i - 1] + 0.05, Math.min(1 - (n - i) * 0.05, this.cuts[i] * 0.8 + to * 0.2)) }
  }
}
/// Reads a land from bake.cjs: the heights and colours of its ground, and the triangles of what stands on it.
function readLand(buf) {
  const r = reader(buf), y = new Float32Array(161 * 161); for (let i = 0; i < y.length; i++) y[i] = r.i16() / 128
  const marks = [], colors = r.colors(), paint = [160, 80, 40].map(n => r.bytes(n * n)), half = 160, clamp = c => Math.max(0, Math.min(19, Math.floor((c + half) / 16)))
  const groups = (() => {
    const blocks = Array.from({length: 400}, () => []); r.to(4); const [n, np, nf] = r.words(3), heads = r.words(n * 6), real = new Float32Array(heads.buffer, heads.byteOffset, n * 6), p = r.shorts(np), f = new Uint16Array(r.shorts(nf * 3).buffer, p.byteOffset + np * 2, nf * 3), c = r.bytes(nf)
    for (let i = 0, a = 0, b = 0; i < n; i++) { const mid = [...real.subarray(i * 6, i * 6 + 3)], size = real[i * 6 + 3], k = heads[i * 6 + 4] * 3, m = heads[i * 6 + 5]; if (!m) { marks.push([...mid, size]); continue } blocks[clamp(mid[2]) * 20 + clamp(mid[0])].push({mid, r: Math.abs(size), soft: size < 0, p: p.subarray(a, a += k), f: f.subarray(b * 3, (b + m) * 3), c: c.subarray(b, b += m), kept: null}) }
    return blocks
  })()
  const mids = new Float32Array(400), reach = new Float32Array(400); for (let b = 0; b < 400; b++) { let lo = 9e9, hi = -9e9; for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) { const h = y[((b / 20 | 0) * 8 + j) * 161 + b % 20 * 8 + i]; lo = Math.min(lo, h); hi = Math.max(hi, h) } let top = 0; for (const s of groups[b]) top = Math.max(top, Math.abs(s.mid[1] - (lo + hi) / 2) + s.r, Math.hypot(s.mid[0] - (b % 20 * 16 - 152), s.mid[2] - ((b / 20 | 0) * 16 - 152)) + s.r); mids[b] = (lo + hi) / 2; reach[b] = Math.hypot(11.4, Math.max((hi - lo) / 2, top)) }
  const mean = [0, 0, 0]; for (const i of paint[2]) for (let m = 0; m < 3; m++) mean[m] += colors[i][m] / 1600   // shows in the cracks between squares
  return {y, colors, lit: [...colors], paint, half, mids, reach, mean, groups, marks}
}
function reader(buf) {
  const v = new DataView(buf); let at = 0; const r = {i16: () => { const n = v.getInt16(at, true); at += 2; return n }, u8: () => v.getUint8(at++), to: n => { while (at % n) at++ }, words: n => { const b = new Uint32Array(buf, at, n); at += n * 4; return b }, shorts: n => { const b = new Int16Array(buf, at, n); at += n * 2; return b }, bytes: n => { const b = new Uint8Array(buf, at, n); at += n; return b }, colors() { const all = []; for (let n = r.i16(); n--;) all.push([r.u8() / 255, r.u8() / 255, r.u8() / 255].map(c => c * c)); return all }}; return r
}
/// The shapes of fighters by what the rules call their looks: one for each part, with a plainer one for further off, and one of the whole for standing far away.
function readBodies(buf, lists = []) {   // `lists` numbers them all, the same way wherever they are read
  const r = reader(buf), colors = r.colors(), all = new Map(), one = () => { r.to(4); const [np, nf] = r.words(2), [x, y, z, reach] = new Float32Array(r.words(4).slice().buffer), p = r.shorts(np * 3), f = new Uint16Array(r.shorts(nf * 3).slice().buffer); return {mid: [x, y, z], r: reach, p, f, c: r.bytes(nf), n: r.bytes(nf), colors} }, pair = () => { const s = one(); s.far = one(); s.id = lists.push(s) - 1; return s }
  for (let n = r.i16(); n--;) { const key = r.i16(), parts = Array.from({length: r.u8()}, pair), still = one(); still.id = lists.push(still) - 1; all.set(key, {parts, still}) }
  return all
}
/// Puts back the memory the rules had after making every land and body, which takes this browser minutes: pages of 4 KB, each behind its number.
function thaw(W, buf) {
  const v = new DataView(buf), need = v.getUint32(0, true) - W.memory.grow(0); if (need > 0) W.memory.grow(need)
  const size = W.memory.grow(0) * 65536, all = new Uint8Array(W.memory.buffer), from = new Uint8Array(buf); all.fill(0, 0, size);   // growing by nothing tells the size, and takes the old buffer away
  for (let at = 4; at < buf.byteLength; at += 4100) all.set(from.subarray(at + 4, at + 4100), v.getUint32(at, true) * 4096)
}
if (typeof importScripts === 'function') { const slice = new Slice(); onmessage = ({data: m}) => { if (!m.buf) return slice.hear(m); const t = performance.now(); slice.paint(m); postMessage({buf: m.buf, x0: m.x0, w: m.w, ms: performance.now() - t}, [m.buf]) } }   // on a core of its own
else if (typeof module !== 'undefined') module.exports = {lean, readLand, readBodies, thaw, Slice}
else Object.assign(globalThis, {Painter, thaw})
})()
