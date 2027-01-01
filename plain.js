// The PlayStation 5's own 3D engine, as its browser has no WebGL to rely on: plain JavaScript that works out every dot itself, on several cores at once.
// Everything is triangles, sorted by the browser's own code. Fighters move all the time and are drawn anew, with as many corners as one can see.
// What stands on the land has all its triangles, hundreds of thousands: each tree or tent is drawn once, kept as a picture, and put down again until the eye has moved enough to tell.
// All that is painted from far to near, with the ground in pieces of a few metres: small squares near the eye, larger ones further off.
(function () {   // as in index.html
const FAR = 120, FOGS = 10, TONES = 4, NEAR = 0.12
const STEPS = [3, 4.5, 6, 8, 10, 12, 14, 16, 18, 20, 23, 26, 29, 32, 36, 40, 44, 48, 53, 58, 63, 68, 74, 80, 86, 92, 98, 105, 112, 120], STEP = Uint8Array.from({length: FAR + 1}, (_, l) => Math.max(0, STEPS.findLastIndex(t => t <= l)))   // metres from the eye at which the land's rise is taken, and the last one before each metre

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
function sketch(g) { const colors = [], known = new Map(), s = lean({p: g.attributes.position.array, n: g.attributes.normal.array, c: g.attributes.color.array, i: g.index.array}, 0.006, c => { const q = c.map(v => Math.round(Math.sqrt(Math.max(0, v)) * 12)), k = q.join(); let i = known.get(k); if (i === undefined) if (colors.length < 255) { known.set(k, i = colors.length); colors.push(q.map(v => (v / 12) ** 2)) } else i = 0; return i }); delete s.cols; return Object.assign(s, {colors}) }

/// A light that fades out, in three steps of strength: its four-sided pieces cut where it is so strong. A light that reaches below its own middle is a star, which is drawn on its own.
function core({attributes: {position: {array: from}, color: {array: c}}}) {
  const light = i => Math.max(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]), n = c.length / 3; let at = 0, low = 0, thin = 9; for (let i = 0; i < n; i++) { if (light(i) > light(at)) at = i; low = Math.min(low, from[i * 3 + 1]); thin = Math.min(thin, Math.hypot(from[i * 3], from[i * 3 + 2])) }
  const peak = light(at), hue = [0, 1, 2].map(m => c[at * 3 + m] / peak); if (low < -0.1) return {star: true, r: -low, tones: rays(hue)}
  const known = new Map(), p = [], cuts = [], corner = (...a) => { const k = a.map(v => Math.round(v * 4096)).join(); if (!known.has(k)) { known.set(k, known.size); p.push(...a) } return known.get(k) }
  for (const [step, lo, hi] of [[0, 0.008, 0.07], [1, 0.07, 0.45], [2, 0.45, 9]]) for (let i = 0; i < n; i += 4) {
    let q = [0, 1, 2, 3].map(e => [from[(i + e) * 3], from[(i + e) * 3 + 1], from[(i + e) * 3 + 2], light(i + e)])
    for (const [level, side] of [[lo, 1], [hi, -1]]) q = q.flatMap((a, e) => { const b = q[(e + 1) % q.length], x = (a[3] - level) * side, y = (b[3] - level) * side; return [...x >= 0 ? [a] : [], ...x * y < 0 ? [a.map((v, m) => v + (b[m] - v) * x / (x - y))] : []] })
    const f = q.map(a => corner(a[0], a[1], a[2])).filter((v, e, all) => v !== all[(e + 1) % all.length]); if (f.length > 2) cuts.push({f, step})
  }
  return {p: Float32Array.from(p), cuts, round: thin > 0.5, tones: tints(hue, Math.min(1, peak))}   // `round`: one stands inside it
}
const enc = v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)))
/// A colour as one dot of the picture.
const dye = c => (0xff000000 | enc(c[2]) << 16 | enc(c[1]) << 8 | enc(c[0])) >>> 0
const SOLID = 0, VEIL = 1, DARK = 2, QUARTER = 3, HALF = 4, ADD = 5, LIGHTS = 32   // how a shape goes over what is there
/// Light to add, at most half of what a channel holds: `mix` needs its top bit.
const soft = (c, k) => { const [r, g, b] = c.map(v => Math.min(127, enc(v) * k | 0)); return b << 16 | g << 8 | r }
/// A light's three steps: faint, half as strong, and its core with the ground's own light under it.
const tints = (hue, peak) => [soft(hue, 0.13), soft(hue, 0.45), dye(hue.map((v, m) => v * peak * 0.8 + [0.13, 0.14, 0.06][m]))]
const FLAME = 0xff000000 | 0x0a3076, rays = hue => [soft(hue, 0.13), 0, tints(hue, 1)[2]], FLASH = rays([1, 0.93, 0.75])
const CALM = new Int16Array(2048), LINE = Uint8Array.from({length: 64}, (_, i) => i), DROP = Float32Array.from({length: 17}, (_, i) => { const t = i / 16; return t < 0.7 ? 0.62 * (t / 0.7) ** 1.5 : 0.62 * Math.sqrt(Math.max(0, 1 - ((t - 0.7) / 0.3) ** 2)) })

/// What lives on the land without the rules knowing of it: a list of scripts. Each is asked for every picture and shows what it wants to at `s.time`, the seconds of the game, which stand still in a pause.
/// Every core asks them for itself, so all must come from the time, the place and fixed numbers, never from chance or from what the last picture showed.
/// There to use: the slice `s` with its eye, sky, land, mood, lit fires, and `card`, which puts a flat shape among the rest. To add one, write it into the list. A moth round each fire would be
///   s => { for (const [x, y, z] of s.fires) s.card(x + Math.sin(s.time * 3), y + 1, z + Math.cos(s.time * 2), 0xff304050, SOLID, 0.05, [-1, 1, 0, 0, 1, 1]) }
const part = (i, k) => (i * k + k) % 1, wrap = (v, size) => (v / size - Math.floor(v / size) - 0.5) * size
/// Of the three countries, each also as an arena, and in turn for the rings after them: how hard the wind blows, how many birds there are and how wide they circle, and how thick smoke is.
const MOODS = [[0.8, 9, 24, 1], [1.5, 4, 34, 1], [1, 12, 15, 1.7]]
const SCRIPTS = [
  // Pollen, leaves, marsh lights, snow or embers, whichever the rules say this place has, in a box that goes with the eye: `motes` in Grain.swift, with fewer.
  s => {
    if (!s.air) return; const [size, fall, c] = s.air, t = s.time, [ex, ey, ez] = s.eye, [fx, fz] = s.ahead
    for (let i = 0, n = 130 - 90 * s.lod; i < n; i++) {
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

// How far each size of the ground's squares reaches, from where on they turn into the next (no corner of a smaller square may lie beyond that), the corners of a piece's squares by how many it has on each side, and the swell of water.
const ENDS = [7, 15, 29, 50, 1e9], TURNS = [4.6, 13.3, 27.6, 42.9, 1e9], QUADS = [2, 4, 8].map(n => Uint16Array.from({length: n * n * 5}, (_, k) => (k / 5 | 0) + (k / 5 / n | 0) + [0, 1, n + 2, n + 1, 0][k % 5])), FOUR = [[-1, -1], [1, -1], [-1, 1], [1, 1]], WET = 240, SWELL = Uint8Array.from({length: 64}, (_, i) => Math.round(1.5 + 1.5 * Math.sin(i / 32 * Math.PI)))

const SIZES = [130, 90, 25]   // dots a metre below which a fighter's next plainer shape will do

/// Draws an upright slice of the picture, dot by dot. A convex shape has one run of dots on each line, and filling a run is a single call into the browser's own code: that is what makes this fast without a compiler.
class Slice {
  constructor() { this.x = new Float64Array(4096); this.y = new Float64Array(4096); this.keys = new Float64Array(16384); this.z = new Float64Array(4096); this.turn = new Uint16Array(256); this.lines = new Int32Array(81); this.grow(8192); this.nv = this.many = 0; this.items = []; this.bend = new Int16Array(2048); this.lit = new Map(); this.shapes = []; this.key = ''; this.row = new Uint32Array(4096); this.levels = new Map() }
  grow(n) { this.order = new Float64Array(n); this.corners = new Uint16Array(n * 3); this.dye = new Uint32Array(n) }
  /// What is told once: the shapes of all fighters, a land, which of the shapes will be needed soon, or one more shape.
  hear(m) { if (m.bodies) readBodies(m.bodies, this.shapes); else if (m.land) { this.levels.clear(); this.land = readLand(m.land); this.mood = MOODS[(m.no ?? 0) % 3]; this.back = null } else if (m.soon) this.soon = m.soon.flatMap(i => this.shapes[i].all ?? []); else this.shapes[m.id] = m.shape }
  /// Dots a to b of the picture, over what is there.
  mix(a, b, c, how) {
    const px = this.signed, under = this.under   // as signed numbers, which the interpreter reads without a detour; where the front is still empty, what lies behind it shines through
    while (a < b) {
      const q = px[a], p = q || under[a], from = a++; let now; while (a < b && px[a] === q && (q || under[a] === p)) a++   // neighbours are mostly alike
      if (how === DARK) now = p - (p >>> 2 & 0x3f3f3f) - (p >>> 3 & 0x1f1f1f)
      else if (how === HALF) now = (p >>> 1 & 0x7f7f7f) + c
      else if (how === QUARTER) now = p - (p >>> 2 & 0x3f3f3f) + c
      else { const s = (p & 0x7f7f7f) + c, over = p & s & 0x808080; now = s | p & 0xff808080 | over - (over >>> 7) }   // three sums at once, each held at 255
      if (a - from > 1) px.fill(now, from, a); else px[from] = now
    }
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
  /// One picture, as Painter.render packs it: this slice is `w` dots wide from `x0` on. A dot may be higher than wide, `oval` times.
  paint(m) {
    const {V, eye, sky, w, h} = m; this.V = V; this.day = m.day ?? [1, 1, 1]; this.mist = m.mist ?? [45, 135]; this.eye = eye; this.sky = sky; this.px = m.back = new Uint32Array(m.buf, 0, w * h); this.signed = new Int32Array(m.buf, 0, w * h); this.w = w; this.h = h; this.tall = m.tall ?? h; this.under = this.signed; this.whole = m.whole; this.x0 = m.x0; this.sun = m.sun; this.hero = m.hero; this.time = m.time ?? 0; this.air = m.air; this.lod = Math.min(1, Math.max(0, m.lod ?? 0)); this.fires = m.fires ?? []
    this.fx = m.P[0] * m.whole / 2; this.fy = m.P[1] * this.tall / 2; this.cx = m.whole / 2 * (1 - m.P[2]) - m.x0; this.cy = h / 2; this.items.length = this.count = this.spent = this.polys = 0; this.round = (this.round ?? 0) + 1
    if (this.land && this.round % 200 === 0) for (const l of this.land.groups) for (const o of l) if (o.kept?.last < this.round - 400) o.kept = null
    this.oval = this.fx / this.fy; const key = [...sky.map(v => Math.round(v * 24)), ...this.mist, ...this.day].join(); if (key !== this.key) { this.key = key; this.back = null }
    this.left = this.cx / this.fx; this.right = (w - this.cx) / this.fx; this.sideL = Math.hypot(1, this.left); this.sideR = Math.hypot(1, this.right); this.sideY = Math.hypot(1, h / 2 / this.fy)
    const ax = -V[2], az = -V[10], al = Math.hypot(ax, az) || 1; { const was = this.ahead ?? [ax / al, az / al]; this.ahead = [ax / al, az / al]; this.ease = (1 + Math.min(1.5, 12 * Math.abs(was[0] * this.ahead[1] - was[1] * this.ahead[0]))) * (1 + this.lod) }   // how much may be off: more while the view turns, as the eye cannot follow then
    if (m.plain) return this.px.fill(dye(m.plain))
    this.old = []; this.crowd = new Map(); this.split = m.split ?? -99; this.lies = false; this.heaven(); if (this.land) { this.ground(); this.lies = true; this.tufts(); for (const f of SCRIPTS) f(this) }
    this.lies = true; for (const f of m.feet) this.shade(...f); this.lies = false
    this.lit.clear(); for (let i = 0; i < m.things.length; i += 20) if (m.things[i] === 2) this.warm(m.things.subarray(i + 3, i + 19))
    for (let i = 0; i < m.things.length; i += 20) this.take(m.things[i], m.things[i + 1], m.things[i + 2] > 0, m.things.subarray(i + 3, i + 19), m.things[i + 19]); for (const [who, b] of this.crowd) { b.level = this.level(who, b); if (b.parts.length) this.add(b.far / b.n, {draw: () => this.body(b.parts, b.level), X: (b.x0 + b.x1) / 2, Y: (b.y0 + b.y1) / 2, R: Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2}) }
    if (m.trail.length) this.trail(m.trail); this.dots(m.dots, m.dyes, m.fly)
    const keys = this.keys.subarray(0, this.count).sort(), seen = []; this.bare()
    for (let i = 0; i < keys.length; i++) { const it = this.items[keys[i] % 1 * 16384 + 0.5 | 0]; if (!it.R || !this.behind(it)) seen.push(it) } this.choose()
    if (m.split) { const close = []; for (let i = seen.length - 1; i >= 0; i--) { const it = seen[i]; if (it.kept && close.some(f => !(Math.abs(f.X - it.X) > f.R + it.R || Math.abs(f.Y - it.Y) > f.R + it.R))) it.front = true; if (it.front && it.R) close.push(it) } }   // what stands before a fighter covers him
    for (const near of [undefined, true]) for (let i = seen.length - 1; i >= 0; i--) {
      const it = seen[i]; if (it.front !== near) { if (near && it.shade && m.box) { const back = this.under; this.signed = this.under = new Int32Array(m.buf, w * h * 4, w * h); it.draw(); this.signed = this.under = back } continue }   // a shadow falls on what stands in front as well
      if (typeof it === 'number') this.patch(it); else { if (it.front) this.fore(it, m); if (it.draw) it.draw(); else this.keep(it); if (it.front) { this.px = m.back; this.signed = this.under } } }
  }
  add(depth, item) { if (this.count < 16384 && depth > -50) { if (typeof item === 'object' && !this.lies && depth < this.split * (item.kept ? 0.6 : 1)) item.front = true; this.keys[this.count++] = Math.round((depth + 50) * 1024) + this.items.length / 16384; this.items.push(item) } }
  /// What stands near the eye goes into a picture of its own, empty but for that, behind the first in the same buffer. `box`: the part of it that is in use.
  fore({X, Y, R, push = 0, kept: o, d}, m) {
    const {w, h} = this; if (!m.box) { m.box = [w, h, 0, 0]; new Uint32Array(m.buf, w * h * 4, w * h).fill(0) } const b = m.box
    this.px = new Uint32Array(m.buf, w * h * 4, w * h); this.signed = new Int32Array(m.buf, w * h * 4, w * h); if (R === undefined) return m.box = [0, 0, w, h]
    R = Math.min(1e9, R * (o ? Math.max(1.25, d / (d - o.r) * (1 + Math.max(Math.abs(X - this.cx) / this.fx, Math.abs(Y - this.cy) / this.fy))) : 1.25) + push + 2); m.box = [Math.max(0, Math.min(b[0], X - R | 0)), Math.max(0, Math.min(b[1], Y - R | 0)), Math.min(w, Math.max(b[2], X + R | 0)), Math.min(h, Math.max(b[3], Y + R | 0))]
  }
  /// Sky, sun, clouds that stay where they are as the eye turns, and two ranges of hills in the haze.
  heaven() {
    const {w, h, V, px, fx, fy, cx, sky: s, x: X, y: Y, tall} = this, up = Math.asin(Math.max(-1, Math.min(1, -V[6]))), line = this.cy + Math.tan(up) * fy
    if (!this.back) { const at = (k, a) => s.map((v, m) => v * k * (1 - a) + [0.10, 0.26, 0.62][m] * a), high = at(1, 0.55), low = at(1.12, 0); this.back = Uint32Array.from({length: 81}, (_, i) => i > 63 ? this.sea(420 / (i - 63))[6] : dye(low.map((v, m) => ((v ** 0.45 * (63 - i) + high[m] ** 0.45 * i) / 63) ** (1 / 0.45)))) }
    const back = this.back, air = r => back[r + 0.5 > line ? 64 + Math.min(16, (r - line) / tall * 80 | 0) : Math.min(63, (line - r) / tall / 0.9 * 64 | 0)]
    for (let r = 0; r < h; r++) px.fill(air(r), r * w, r * w + w)
    const n = this.sun, z = V[2] * n[0] + V[6] * n[1] + V[10] * n[2]
    const veiled = this.mist[0] < 44   // a stage with a light of its own shows no sun, and its clouds take the sky's colour: `veil` in Grain.swift
    if (z < -0.1 && !veiled) for (const [q, k] of [[0.10, 1], [0.05, 2]]) this.disc(cx + (V[0] * n[0] + V[4] * n[1] + V[8] * n[2]) / -z * fx, this.cy - (V[1] * n[0] + V[5] * n[1] + V[9] * n[2]) / -z * fy, q * tall * this.oval, q * tall, (a, b, r) => { let c = air(r); for (let i = 0; i < k; i++) c += ~c >>> 2 & 0x3f3f3f; px.fill(c, a, b) })
    const yaw = Math.atan2(-V[2], -V[10]), cloud = dye(s.map(v => v * 1.5 + 0.02)), white = (a, b, r) => px.fill(veiled ? cloud : (air(r) >>> 1 & 0x7f7f7f) + 0xff7f7f7f, a, b)
    for (let i = 0; i < 9; i++) { let a = (i * 0.698 + i % 2 * 0.3 + this.time * (0.004 + i % 3 * 0.001) - yaw) % (2 * Math.PI); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; if (Math.abs(a) > 1.1) continue
      const x = cx - Math.tan(a) * fx, y = line - (0.30 + i * 7 % 5 * 0.07) * fy, r = (0.05 + i % 3 * 0.015) * fy; for (const [dx, k] of [[-1.7, 0.6], [-0.6, 1], [0.7, 0.85], [1.8, 0.5]]) this.disc(x + dx * r * this.oval, y, r * k * 1.6 * this.oval, r * k * 0.5, white) }
    if (line < -h * 0.3) return
    for (const [a, high] of [[0.32, a => 2.3 + 0.9 * Math.sin(a * 3 + 1) + 0.5 * Math.sin(a * 7)], [0.2, a => 1.3 + 0.8 * Math.sin(a * 4 + 3) + 0.4 * Math.sin(a * 9 + 2)]]) {
      const c = dye(s.map((v, m) => v * (1 - a) + [0.12, 0.20, 0.34][m] * a)), step = this.whole / 24; Y[2] = Y[3] = line + 2
      for (let x = -this.x0 % step - step, y = null; x < w + step; x += step) { const to = line - high(yaw - Math.atan((x - cx) / fx)) * fy * 0.05; if (y !== null) { X[0] = X[3] = x - step; X[1] = X[2] = x; Y[0] = y; Y[1] = to; this.poly(LINE, 0, 4, c, SOLID, 0) } y = to }
    }
  }
  /// Queues a mesh. Those of one fighter go together, so that their triangles are sorted among each other.
  take(kind, id, own, M, who) {
    if (kind === 2) return this.add(this.depth(M[12], M[13], M[14]), {draw: () => this.fire(M)})
    const s = this.shapes[id]; if (kind === 1) return this.gleam(s, M)
    const [x, y, z] = s.mid, X = M[0] * x + M[4] * y + M[8] * z + M[12], Y = M[1] * x + M[5] * y + M[9] * z + M[13], Z = M[2] * x + M[6] * y + M[10] * z + M[14], d = this.sees(X, Y, Z, s.r * Math.hypot(M[0], M[1], M[2])), b = this.crowd.get(who) ?? this.crowd.set(who, {far: 0, n: 0, size: Math.hypot(M[0], M[1], M[2]), parts: [], x0: 9e9, x1: -9e9, y0: 9e9, y1: -9e9}).get(who); b.n++; b.far += (X - this.eye[0]) * this.ahead[0] + (Z - this.eye[2]) * this.ahead[1]; if (d === undefined || s.r * this.fy < d || this.land && !own && this.hidden(X, Y + s.r, Z, s.r)) return
    const a = this.at(X, Y, Z), q = a ? s.r * Math.hypot(M[0], M[1], M[2]) * this.fx / Math.max(0.1, a[2] - s.r) : 9e9; if (a) { b.x0 = Math.min(b.x0, a[0] - q); b.x1 = Math.max(b.x1, a[0] + q); b.y0 = Math.min(b.y0, a[1] - q); b.y1 = Math.max(b.y1, a[1] + q) } else { b.x0 = b.y0 = -9e9; b.x1 = b.y1 = 9e9 } b.parts.push({s, M, d, own})
  }
  /// Which of a fighter's shapes to show, 0 the finest, by how many dots a metre of him takes up. He keeps the one he has until he is a tenth beyond its end. The hero, always in view and near, has the second at least: those after it lose hair and feet.
  level(who, {far, n, size}) {
    const dots = this.fy * size / Math.max(0.1, far / n) / (1 + this.lod), had = this.levels.get(who) ?? 0, most = who === this.hero?.who ? 1 : SIZES.length; let l = 0; while (l < most && dots < SIZES[l] * (had > l ? 1.1 : 0.9)) l++; this.levels.set(who, l); return l
  }
  body(parts, level) {
    const V = this.V, sun = this.sun, turn = this.turn
    for (const {s, M, d, own} of parts) {
      const o = s.all?.[Math.min(level, s.all.length - 1)] ?? s; if (o.raw) unpack(o); const K = new Float64Array(12); for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) K[c * 3 + r] = V[r] * M[c * 4] + V[r + 4] * M[c * 4 + 1] + V[r + 8] * M[c * 4 + 2] + (c > 2 ? V[r + 12] : 0)
      const l = Math.hypot(M[0], M[1], M[2]) || 1, a = (sun[0] * M[0] + sun[1] * M[1] + sun[2] * M[2]) / l, b = (sun[0] * M[4] + sun[1] * M[5] + sun[2] * M[6]) / l, e = (sun[0] * M[8] + sun[1] * M[9] + sun[2] * M[10]) / l, ua = M[1] / l * 0.18, ub = M[5] / l * 0.18, ue = M[9] / l * 0.18
      // Sunlight and the sky's, for each of the 256 ways a triangle can look that this part has.
      const ways = o.ways ??= Uint8Array.from(new Set(o.n)); for (let j = 0; j < ways.length; j++) { const i = ways[j], k = i * 3, x = WAYS[k], y = WAYS[k + 1], z = WAYS[k + 2], q = a * x + b * y + e * z; turn[i] = own ? LIGHTS << 8 : ((q > 0 ? q * 0.72 : 0) + ua * x + ub * y + ue * z + 0.2) * 30 << 8 }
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
  /// Whether something lies wholly behind the land: its highest point, seen from the eye, against how high the land before it rises in each direction it takes up.
  hidden(x, top, z, r) {
    const [ex, ey, ez] = this.eye, dx = x - ex, dz = z - ez, l = Math.hypot(dx, dz), before = l - r; if (before < 6) return false
    const L = this.land, m = this.rim; if (!m || m.land !== L || Math.hypot(ex - m.ex, ey - m.ey, ez - m.ez) > 0.2) this.rim = {land: L, ex, ey, ez, all: []}
    const {all} = this.rim, high = (top + 0.15 - ey) / l + 0.004, a = Math.atan2(dz, dx) / Math.PI * 128 + 256, half = r / l * 41 + 0.5, step = STEP[Math.min(FAR, before) | 0]
    for (let i = Math.floor(a - half), end = a + half; i <= end; i++) if ((all[i & 255] ??= this.crest(i & 255))[step] < high) return false
    return true
  }
  top(o) { if (o.top === undefined) { let t = 0; for (let i = 1; i < o.p.length; i += 3) if (o.p[i] > t) t = o.p[i]; o.top = o.mid[1] + t / 32767 * o.r } return o.top }
  /// How steeply the land rises to its highest point yet, for one of 256 directions at every step away from the eye. Of a square its lowest corner counts, in the size it is drawn in.
  crest(i) {
    const {y, half} = this.land, {ex, ey, ez} = this.rim, a = i / 128 * Math.PI, c = Math.cos(a), s = Math.sin(a), out = new Float32Array(STEPS.length); let best = -9
    for (let k = 0; k < STEPS.length; k++) {
      const t = STEPS[k], q = t < 12 ? 1 : t < 40 ? 2 : 4, u = ((ex + c * t + half) / 2 / q | 0) * q, v = ((ez + s * t + half) / 2 / q | 0) * q, at = v * 161 + u
      if (u >= 0 && v >= 0 && u + q < 161 && v + q < 161) { const g = (Math.min(y[at], y[at + q], y[at + q * 161], y[at + q * 162]) - ey) / t; if (g > best) best = g } out[k] = best
    }
    return out
  }
  /// The ground in pieces of 16, 8 and 4 metres, whose squares are of 0.5 to 8 metres, larger where they are further off, and the solids that stand on it.
  ground() {
    if (this.land.plots.size > 4000) this.land.plots.clear()   // 10 MB
    const L = this.land, [ex, ey, ez] = this.eye, half = L.half, hero = this.hero, gap = (x, z, r) => Math.hypot(Math.max(0, Math.abs(x - ex) - r), Math.max(0, Math.abs(z - ez) - r))
    const {lod} = this, least = o => 1.5 + (o.r < 1 ? 5 : 1.5) * lod   // how many dots across what is drawn at all must be
    const lay = (level, x, z, r) => {
      const s = 0.5 * 2 ** level, it = level << 24 | 2 * r / s << 20 | (z + half - r) / s << 10 | (x + half - r) / s, o = L.plots.get(it) ?? L.plot(it); if (this.sees(x, o.y, z, o.r) === undefined || this.hidden(x, o.top, z, o.r)) return
      this.add((x - ex) * this.ahead[0] + (z - ez) * this.ahead[1] + r * 1.42 + 0.7, it)
    }
    for (let bz = 0; bz < 20; bz++) for (let bx = 0; bx < 20; bx++) {
      const x = bx * 16 - half + 8, z = bz * 16 - half + 8, block = bz * 20 + bx, far = Math.hypot(x - ex, z - ez); if (far > FAR + 11) continue
      const y = L.mids[block], r = L.reach[block]; if (this.sees(x, y, z, r) === undefined) continue
      const d = gap(x, z, 8); if (d >= ENDS[2]) lay(d < ENDS[3] ? 3 : 4, x, z, 8)
      else for (const [i, j] of FOUR) { const X = x + i * 4, Z = z + j * 4, d = gap(X, Z, 4); if (d >= ENDS[0]) lay(d < ENDS[1] ? 1 : d < ENDS[2] ? 2 : 3, X, Z, 4); else for (const [i, j] of FOUR) lay(gap(X + i * 2, Z + j * 2, 2) < ENDS[0] && lod < 0.5 ? 0 : 1, X + i * 2, Z + j * 2, 2) }
      for (const o of L.groups[block]) {
        const [x, y, z] = o.mid, d = this.sees(x, y, z, o.r); if (d === undefined || o.r * this.fy < d * least(o) || this.hidden(x, this.top(o), z, o.r)) continue
        let fade = false; if (hero && d < hero.d) { const t = d / hero.d, V = this.V; fade = Math.hypot(V[0] * x + V[4] * y + V[8] * z + V[12] - hero.x * t, V[1] * x + V[5] * y + V[9] * z + V[13] - hero.y * t) < o.r * 0.9 + 0.3 }
        if (fade && o.r * this.fy > d * this.tall * 0.6) continue   // over most of the picture even a veil is in the way
        this.polys += o.c.length; const it = this.look(o, d, fade); if (lod) it.grown = Math.min(1, (o.r * this.fy / d / least(o) - 1) * 4); this.add((x - ex) * this.ahead[0] + (z - ez) * this.ahead[1], it)
      }
    }
  }
  /// A triangle or a flat four-sided piece by its corners in the picture.
  piece(c, how, ...at) { const n = at.length / 2; for (let i = 0; i < n; i++) { this.x[i] = at[i * 2]; this.y[i] = at[i * 2 + 1] } this.poly(LINE, 0, n, c, how, 0) }
  /// Works out a mesh's corners and sets aside its triangles that look at the eye. `K`: from its space to the eye's; `turn`: the light by which way a triangle looks, if that is not in its colour.
  load({p, f, c, n: dir, r: size, mid, near}, K, ink, turn, lean = 0) {
    const n = p.length / 3, m = c.length, base = this.nv; if (base + n > this.x.length) { for (const a of ['x', 'y', 'z']) { const b = new Float64Array((base + n) * 1.5 | 0); b.set(this[a]); this[a] = b } } if (this.many + m > this.order.length) { const {order, corners, dye, many} = this; this.grow((many + m) * 1.5 | 0); this.order.set(order); this.corners.set(corners); this.dye.set(dye); this.many = many }
    const X = this.x, Y = this.y, Z = this.z, {order, corners, dye: dyes, fx, fy, cx, cy, w, h} = this, k = size / 32767, [mx, my, mz] = mid
    const a0 = K[0] * k, a1 = K[3] * k, a2 = K[6] * k, a3 = K[0] * mx + K[3] * my + K[6] * mz + K[9], b0 = K[1] * k, b1 = K[4] * k, b2 = K[7] * k, b3 = K[1] * mx + K[4] * my + K[7] * mz + K[10], c0 = -K[2] * k, c1 = -K[5] * k, c2 = -K[8] * k, c3 = -(K[2] * mx + K[5] * my + K[8] * mz + K[11])
    for (let i = base, j = 0; j < p.length; i++, j += 3) { const x = p[j], y = p[j + 1], z = p[j + 2], e = c0 * x + c1 * y + c2 * z + c3; Z[i] = e; X[i] = cx + (a0 * x + a1 * y + a2 * z + a3) / e * fx; Y[i] = cy - (b0 * x + b1 * y + b2 * z + b3) / e * fy }
    if (lean) for (let i = base, j = 1; j < p.length; i++, j += 3) { const up = p[j] / 65534 + 0.5; X[i] += lean * up * up / Z[i] * fx }   // as `keep` bends its rows, or a tree would jump when one comes near
    let many = this.many
    for (let i = 0, j = 0; i < m; i++, j += 3) {
      const a = f[j] + base, b = f[j + 1] + base, e = f[j + 2] + base, xa = X[a], ya = Y[a], xb = X[b], xe = X[e]
      if ((xb - xa) * (Y[e] - ya) - (Y[b] - ya) * (xe - xa) >= 0 || xa < 0 && xb < 0 && xe < 0 || xa > w && xb > w && xe > w) continue
      const za = Z[a], zb = Z[b], ze = Z[e]; if (za < NEAR || zb < NEAR || ze < NEAR) continue
      const q = turn ? turn[dir[i]] + c[i] : c[i], t = many * 3; corners[t] = a; corners[t + 1] = b; corners[t + 2] = e; dyes[many] = ink[q] || ink.mix(q)
      order[many] = ((za + zb + ze + 1 - (near ? near[i] * 0.015 : 0)) * 1024 | 0) * 1048576 + many; many++   // the sort is the browser's own code, and the number carries its triangle along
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
      // Its longest side runs from the top to the foot; the other two follow each other on one side of it.
      const long = (xe - xa) / (ye - ya), lo = xa < xb ? xa < xe ? xa : xe : xb < xe ? xb : xe, hi = xa > xb ? xa > xe ? xa : xe : xb > xe ? xb : xe, bend = Math.ceil(yb - 0.5); if (hi < 0 || lo >= w) continue
      const whole = lo >= 0 && hi < w && how !== VEIL, right = xb > xa + long * (yb - ya); let at = r * w, x = xa + long * (r + 0.5 - ya)
      for (let part = 0; part < 2; part++) {
        const till = part || bend > end ? end : bend; if (r >= till) continue
        const side = part ? (xe - xb) / (ye - yb) : (xb - xa) / (yb - ya); let l = part ? xb + side * (r + 0.5 - yb) : xa + side * (r + 0.5 - ya), g = x, dl = side, dg = long; x += long * (till - r); if (right) { const t = l; l = g; g = t; dl = long; dg = side }
        if (whole) { l += at; g += at + 1; at += (till - r) * w; dl += w; dg += w; for (; r < till; r++) { px.fill(v, l, g); l += dl; g += dg } }   // a call costs as much as two dots by hand
        else for (; r < till; r++, at += w, l += dl, g += dg) if (g >= 0 && l < w && !(how === VEIL && r & 3)) px.fill(v, at + (l < 0 ? 0 : l | 0), at + (g >= w ? w : (g | 0) + 1))
      }
    }
  }
  /// How deep in the mist something is, in tenths.
  haze(d) { const [near, far] = this.mist; return Math.min(FOGS, Math.max(0, Math.round((d - near) / (far - near) * FOGS))) }
  /// Some colours as dots, at one depth of mist: as they are, then in each strength of light. A dot is made when it is first asked for.
  ink(colors, d) {
    const mist = this.haze(d), all = colors.inks?.key === this.key ? colors.inks : colors.inks = Object.assign([], {key: this.key}); if (all[mist]) return all[mist]
    const f = mist / FOGS, {sky, day} = this, ink = all[mist] = new Uint32Array(256 * (LIGHTS + 1)); ink.mix = q => { const l = q >> 8, k = l === LIGHTS ? 1.1 : 0.4 + l / 29 * 1.05, sun = l / 29, dim = Math.max(0, sun - 0.2) * 1.05 / k; return ink[q] = dye(colors[q & 255].map((v, m) => v * (l === LIGHTS ? 1.1 : k * ([1.04, 0.98, 0.88][m] * sun + [0.94, 1, 1.13][m] * (1 - sun)) * (1 - (1 - day[m]) * dim)) * (1 - f) + sky[m] * f)) }; return ink
  }
  /// The land's colours have their light already.
  plainInk(d, colors = this.land.lit) { const ink = this.ink(colors, d); if (!ink.plain) { ink.plain = true; const mist = this.haze(d) / FOGS; colors.forEach((c, i) => ink[i] = dye(c.map((v, m) => v * (1 - mist) + this.sky[m] * mist))) } return ink }
  mesh(o, d, how, lean = 0) {
    const V = this.V, K = [V[0], V[1], V[2], V[4], V[5], V[6], V[8], V[9], V[10], V[12], V[13], V[14]]; this.load(o, K, this.plainInk(d), null, lean); this.flush(how)
  }
  /// How something that stands on the land lies before the eye now, and by how many times what one hardly sees its old picture is off at worst. With no picture that is 99.
  /// `keep` puts it down `q` times as wide, `p` times as high and leaning by `skew` dots a line. With that a turn alone hardly makes a picture old, as things look wider and lean over towards the edges of the view.
  /// What is left is that level lines tilt, that what is nearer in it grows faster than the rest, and its other sides.
  look(o, d, fade) {
    const V = this.V, [x, y, z] = o.mid, s = o.kept, lean = o.soft ? this.wind(x, z) * Math.sqrt(o.r) * 0.06 : 0, u = (V[0] * x + V[4] * y + V[8] * z + V[12]) / d, v = (V[1] * x + V[5] * y + V[9] * z + V[13]) / d, long = Math.sqrt(1 + u * u + v * v), far = d * long, gust = Math.abs(lean * this.fx / d)
    // How a small thing at (u, v) that faces the eye lies in a picture whose eye looks down by an angle: to where one step to its right (a, b) and one up (c, e) lead.
    const cos = V[5], sin = -V[6], g = cos - sin * v, k = 1 / d / Math.sqrt(g * g + u * u), kx = this.fx * k, ky = this.fy * k, a = (g + cos * u * u) * kx, b = u * (sin + cos * v) * ky, c = -u * sin * long * kx, e = g * long * ky
    const it = {kept: o, d, fade, a, b, c, e, q: 1, p: 1, skew: 0, grown: 1, far, lean, gust, push: gust, R: Math.ceil(o.r * this.fx / Math.max(d, 0.1)) + 2, X: this.cx + u * this.fx, Y: this.cy - v * this.fy, ax: (this.eye[0] - x) / far, ay: (this.eye[1] - y) / far, az: (this.eye[2] - z) / far, off: -1, anew: false}
    if (d < o.r * 1.2 || it.R > this.tall * this.oval * 0.8) { it.R = undefined; return it }   // around or right before the eye: it may reach anywhere
    if (!s) { it.off = 99; return it }
    const all = s.a * s.e - s.b * s.c, q = it.q = (a * s.e - c * s.b) / all, p = it.p = (e * s.a - b * s.c) / all, tilt = (b * s.e - e * s.b) / all; it.skew = (a * s.c - c * s.a) / all / p; it.push += Math.abs(it.skew) * it.R
    it.off = Math.max(Math.abs(q - 1) * 2.5, Math.abs(p - 1) * 2.5, it.R / 2.5 / this.ease * Math.max(Math.abs(far / s.far - 1) * o.r / d, Math.hypot(it.ax - s.ax, it.ay - s.ay, it.az - s.az) * 0.6), it.R / 1.5 * Math.abs(tilt))   // tilted, the parts of a fence would stand like stairs
    if (s.key !== this.key) it.off = Math.max(it.off, 1.6)   // from one country to the next the sky changes a dozen times: its tint in the mist can wait, and all at once would take longer than a picture may
    return it
  }
  /// What to remember of a picture made now.
  mark({kept, a, b, c, e, far, ax, ay, az, X, Y}) { return kept.kept = {runs: null, a, b, c, e, far, ax, ay, az, X: X + this.x0, Y: Y - this.cy, key: this.key, born: this.round, last: this.round} }
  /// An empty map of what is covered. Each of its lines ends with a gap, so a search always ends there.
  bare() { const n = (this.w + 1) * Math.ceil(this.h / 8); if (this.full?.length === n) this.full.fill(0); else this.full = new Uint8Array(n) }
  /// Asked from near to far: whether nothing shows of what lies in a square of the picture, as nearer things cover it on every eighth line. If something does and it is large, it covers what comes next.
  behind(it) {
    const {X, Y, R, off, kept: o, fade, push = 0} = it, {w, h, full} = this, W = w + 1, a = Math.max(0, Math.floor(X - R - push)), b = Math.min(w, Math.ceil(X + R + push)), end = Math.min(h, Y + R) / 8; let k = Math.max(0, Math.ceil((Y - R) / 8)); if (R > 4 && k < end && a < b) { for (; k < end && full.indexOf(0, k * W + a) >= k * W + b; k++); if (k >= end) return true }
    if (off < 0 || !o) return false; const s = o.kept; if (off > 1 || !s.runs || off > 0.35 && this.round - s.born > 9) this.old.push(it); if (it.front || fade || R < 40 || off > 1 || !s.runs) return false
    const x = Math.round(X), y = Math.round(Y), rim = 2 + Math.ceil(push); for (const [i, from, n] of s.long) { const r = Math.round(i * it.p); if (y + r & 7 || y + r < 0 || y + r >= h) continue; const a = Math.max(0, x + from * it.q + rim | 0), b = Math.min(w, x + (from + n) * it.q - rim | 0); if (a < b) full.fill(1, (y + r >> 3) * W + a, (y + r >> 3) * W + b) }
    return false
  }
  /// Which old pictures are drawn anew this time: those most off first, as far as the time goes.
  choose() {
    let left = 4000 - 2500 * this.lod; for (const it of this.old.sort((a, b) => b.off - a.off)) if (it.off > 4 || !it.kept.kept.runs || left > (it.off > 1 ? 0 : 3600)) { it.anew = true; left -= it.kept.c.length }   // one that is good enough yet only when there is little else to do
  }
  /// What stands on the land is drawn in full now and then, and in between that picture is put down again: it costs the same however many triangles it has.
  keep(it) {
    const {kept: o, d, fade, anew, off, R, X, Y, lean, gust} = it; let s = o.kept; if (off < 0) return this.mesh(o, d, fade ? VEIL : SOLID, lean)
    if (anew) {
      const born = s?.born; s = this.mark(it); it.q = it.p = 1; it.skew = 0; it.push = gust
      if (off < 99 && off > (this.round - born) * 0.4) return this.mesh(o, d, fade ? VEIL : SOLID, lean)   // would be old again at once
      this.shoot(o, d, s, R, X, Y)
    }
    s.last = this.round; const {runs, rows, from} = s, {grown, skew, push} = it, q = it.q * grown, p = it.p * grown, w = this.w, h = this.h, px = this.px, x0 = Math.round(X), y0 = Math.round(Y + (1 - grown) * R / this.oval), n = runs.length, bend = push < 0.5 ? CALM : this.bend, high = Math.ceil(s.wide * Math.max(1, p)), wide = Math.ceil(s.wide * Math.max(1, q)) + Math.ceil(push * 1.25), all = !fade && x0 >= wide && x0 + wide <= w && y0 >= high && y0 + high <= h
    // Each row goes aside by the square of its height, in whole dots: the same number for a run of rows.
    if (push >= 0.5) { bend.fill(0); for (let j = 1; j - 0.5 <= gust; j++) bend.fill(lean < 0 ? -j : j, 0, Math.max(0, Math.round(1024 + (R - 2 * R * Math.sqrt((j - 0.5) / gust)) / this.oval))); if (Math.abs(skew) * R >= 0.5) for (let t = -Math.min(high, 1024); t <= high && t < 1024; t++) bend[t + 1024] += Math.round(skew * t) }
    if (Math.max(Math.abs(q - 1), Math.abs(p - 1)) * R > 1.5) return this.stretch(s, q, p, x0, y0, bend, all, fade)
    if (all) for (let i = 0, at = y0 * w + x0; i < n; i++) px.set(runs[i], at + rows[i] * w + from[i] + bend[rows[i] + 1024])
    else for (let i = 0; i < n; i++) { const r = y0 + rows[i]; if (r < 0 || r >= h || fade && r & 3) continue; const run = runs[i], a = x0 + from[i] + bend[rows[i] + 1024], b = a + run.length; if (a >= 0 && b <= w) px.set(run, r * w + a); else if (b > 0 && a < w) px.set(run.subarray(a < 0 ? -a : 0, b > w ? w - a : run.length), r * w + (a < 0 ? 0 : a)) }
  }
  /// Puts a kept picture down in another size: some rows and dots come twice or not at all, a few at a time.
  stretch({runs, rows, from}, q, p, x0, y0, bend, all, fade) {
    const {w, h, px, row} = this
    for (let i = 0, r0 = 1e9, top = 0, end = 0; i < runs.length; i++) {
      const run = runs[i], n = run.length, r1 = rows[i], l = Math.round(from[i] * q), m = Math.max(1, Math.round((from[i] + n) * q) - l), e = m - n, cuts = Math.min(Math.abs(e), 3 + (Math.abs(e) >> 2)); if (r1 !== r0) { r0 = r1; top = Math.round(r1 * p); end = Math.round((r1 + 1) * p) }
      for (let t = top; t < end; t++) {
        const r = y0 + t, a = x0 + l + bend[t + 1024], over = !all && (a < 0 || a + m > w || a + n > w); if (!all && (r < 0 || r >= h || fade && r & 3 || a >= w || a + m <= 0)) continue
        const to = over ? row : px, at = over ? 0 : r * w + a, past = e < 0 && px.slice(at + m, at + n); let z = at + n; to.set(run, at)
        if (e) { for (let j = cuts; j > 0; j--) { const c = (e * j / cuts | 0) - (e * (j - 1) / cuts | 0), k = at + (j * n / (cuts + 1) | 0); if (c > 0) to.copyWithin(k + c, k, z); else to.copyWithin(k, k - c, z); z += c } if (past && !over) px.set(past, at + m) }   // what lies past its end is put back
        if (over) px.set(row.subarray(a < 0 ? -a : 0, Math.min(m, w - a)), r * w + (a < 0 ? 0 : a))
      }
    }
  }
  /// Draws a picture to keep: its runs of dots, each with its line and first dot, counted from the middle.
  shoot(o, d, s, R, X, Y) {
    const wide = Math.ceil(R * 1.25), w = wide * 2, was = [this.px, this.w, this.h, this.cx, this.cy], px = (this.sheet?.length >= w * w ? this.sheet : this.sheet = new Uint32Array(w * w)).fill(0, 0, w * w)
    this.px = px; this.w = this.h = w; this.cx += wide - X; this.cy += wide - Y; this.mesh(o, d, SOLID); [this.px, this.w, this.h, this.cx, this.cy] = was
    const n = o.p.length / 3, xs = this.x.subarray(0, n), ys = this.y.subarray(0, n), edge = (f, v) => Math.max(0, Math.min(w, f.apply(null, v) | 0)), a0 = edge(Math.min, xs), a1 = edge(Math.max, xs) + 1, r1 = Math.min(w, edge(Math.max, ys) + 1), runs = [], rows = [], from = []
    for (let r = edge(Math.min, ys); r < r1; r++) { const start = r * w, end = start + Math.min(w, a1); let i = start + a0; while (i < end) { while (i < end && !px[i]) i++; if (i === end) break; const a = i; i = px.indexOf(0, i); if (i < 0 || i > end) i = end; runs.push(px.slice(a, i)); rows.push(r - wide); from.push(a - start - wide) } }
    s.long = []; if (R >= 40) for (let i = 0; i < runs.length; i++) if (runs[i].length > 12) s.long.push([rows[i], from[i], runs[i].length])
    s.runs = runs; s.rows = rows; s.from = from; s.wide = wide
  }
  /// Between two pictures: unpacks a shape that whoever is in this land has, or the first look at a new foe would take several pictures' time. Then gets the pictures of what stands beside and behind the eye ready for a turn, what is seen first before the rest. `left` is how many triangles to go through; true when more waits.
  scout(left) {
    if (this.soon?.length) { const s = this.soon.shift(); if (s.raw) unpack(s); return true }
    const L = this.land; if (!L || !this.eye || !this.ahead) return false
    const [ex, , ez] = this.eye, [ax, az] = this.ahead, V = this.V, t = this.tour
    if (!t || t.land !== L || t.key !== this.key || Math.hypot(ex - t.ex, ez - t.ez) > 6 || t.ax * ax + t.az * az < 0.8) {
      const near = []; for (let b = 0; b < 400; b++) { const x = b % 20 * 16 + 8 - L.half - ex, z = (b / 20 | 0) * 16 + 8 - L.half - ez, l = Math.hypot(x, z); if (l < FAR + 11 && L.groups[b].length) near.push([(x * ax + z * az) / (l + 16), b]) }
      this.tour = {land: L, key: this.key, ex, ez, ax, az, list: near.sort((a, b) => b[0] - a[0]).flatMap(e => L.groups[e[1]]), at: 0}; return true
    }
    for (; t.at < t.list.length && left > 0; left -= 8) {
      const o = t.list[t.at++], s = o.kept; if (s?.last === this.round) continue
      const [x, y, z] = o.mid, l = Math.hypot(x - ex, z - ez) || 1, c = (ax * (x - ex) + az * (z - ez)) / l, q = (ax * (z - ez) - az * (x - ex)) / l, T = this.V = V.slice()   // as if the eye had turned to it
      for (let r = 0; r < 3; r++) { T[r] = V[r] * c - V[8 + r] * q; T[8 + r] = V[8 + r] * c + V[r] * q; T[12 + r] = -(T[r] * ex + V[4 + r] * this.eye[1] + T[8 + r] * ez) }
      const d = this.depth(x, y, z), it = this.look(o, d, false); if (o.r * this.fy < d * 1.5 || d > FAR + o.r || it.off < 0 || this.hidden(x, this.top(o), z, o.r)) continue
      if (it.off < 1.5) { s.last = this.round; continue }
      this.shoot(o, d, this.mark(it), it.R, it.X, it.Y); left -= o.c.length
    }
    this.V = V; return t.at < t.list.length
  }
  /// How far the wind pushes to the right in the picture what stands at a place: gusts that cross the land, and a shiver within them.
  wind(x, z) { const t = this.time; return this.mood[0] * (0.7 + 0.5 * Math.sin(t * 0.6 - x * 0.06 - z * 0.03)) * (this.V[0] * (0.4 + Math.sin(t * 1.7 + x * 0.3 + z * 0.22)) + this.V[8] * (0.2 + 0.7 * Math.sin(t * 2.1 + z * 0.35))) }
  /// For the scripts, a flat shape that faces the eye: its corners, right and up from its place, in `size` metres. `quads`: which corners make four-sided pieces, for one that bulges inwards.
  card(x, y, z, c, how, size, shape, quads) {
    const a = this.at(x, y, z); if (!a) return; const k = this.fy / a[2] * size, reach = k * this.oval * 2 + 1, X = a[0], Y = a[1]; if (X < -reach || X > this.w + reach || Y < -reach || Y > this.h + reach) return
    this.add((x - this.eye[0]) * this.ahead[0] + (z - this.eye[2]) * this.ahead[1], {draw: () => {
      if (k < 1.2) return X >= 0 && X < this.w && Y >= 0 && Y < this.h && (this.px[(Y | 0) * this.w + (X | 0)] = c)
      const n = shape.length / 2; for (let i = 0; i < n; i++) { this.x[i] = X + shape[i * 2] * k * this.oval; this.y[i] = Y - shape[i * 2 + 1] * k }
      if (quads) for (let i = 0; i < quads.length; i += 4) this.poly(quads, i, i + 4, c, how, 0); else this.poly(LINE, 0, n, c, how, 0)
    }})
  }
  /// A puff of smoke: lines of uneven length, fewer the older it is, as seeing through it dot by dot would take too long.
  puff(x, y, z, r, c, age, n) {
    const a = this.at(x, y, z); if (!a) return; const k = this.fy / a[2] * r; if (k < 0.8 || k > this.tall * 0.4 || a[0] < -k * this.oval || a[0] > this.w + k * this.oval || a[1] < -k || a[1] > this.h + k) return
    this.add((x - this.eye[0]) * this.ahead[0] + (z - this.eye[2]) * this.ahead[1], {draw: () => {
      const w = this.w, top = Math.ceil(a[1] - k - 0.5); for (let r = Math.max(0, top), end = Math.min(this.h, a[1] + k - 0.5); r < end; r++) {
        const u = part(r - top + n, 0.618034), v = part(r - top + n, 0.7548777); if (u < age * 1.3 - 0.45) continue
        const t = (r + 0.5 - a[1]) / k, half = k * this.oval * Math.sqrt(1 - t * t), p = a[0] - half * (1 - v * (0.3 + age * 0.5)), q = a[0] + half * (1 - (1 - v) * (0.3 + age * 0.5)); if (q > 0 && p < w) this.px.fill(c, r * w + (p < 0 ? 0 : p | 0), r * w + (q > w ? w : Math.ceil(q)))
      }
    }})
  }
  /// Tufts near the eye: always at the same places.
  tufts() {
    const L = this.land, [ex, , ez] = this.eye, fx = this.ahead[0], fz = this.ahead[1], ox = Math.round((ex + fx * 9) / 1.7), oz = Math.round((ez + fz * 9) / 1.7), R = 6
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const u = ox + i, v = oz + j, n = Math.abs(Math.imul(u, 374761393) ^ Math.imul(v, 668265263)) % 997; if (n % 5 < 2) continue
      const x = (u + n % 13 / 13) * 1.7, z = (v + n % 7 / 7) * 1.7, p = (x + L.half) / 2, q = (z + L.half) / 2, k = (q | 0) * 161 + (p | 0), a = p % 1, b = q % 1, y = (L.y[k] * (1 - a) + L.y[k + 1] * a) * (1 - b) + (L.y[k + 161] * (1 - a) + L.y[k + 162] * a) * b; if (!(y > 0.05)) continue
      const c = L.soil[L.paint[2][(z + L.half >> 1) * 160 + (x + L.half >> 1)]]; if (!c || c[1] < c[0] * 1.15 || c[2] > c[1] * 0.8) continue   // only on green ground
      const d = this.sees(x, y, z, 0.4); if (d === undefined || d < 1.2) continue
      this.add((x - ex) * fx + (z - ez) * fz + 0.05, {draw: () => { const a = this.at(x, y - 0.05, z); if (!a) return; const s = this.fx / a[2], tall = 0.24 + n % 11 * 0.018, h = tall * this.fy / a[2], w = 0.03 * s, sway = this.wind(x, z) * 0.06 * s, green = this.tone(c.tuft ??= c.map((q, m) => q * [1.25, 1.35, 1.1][m]), 3, 0, true)
        for (const b of [-1, 0, 1]) { const q = a[0] + b * w * 2; this.piece(green, SOLID, q - w, a[1], q + b * tall * s * 0.45 + (n % 3 - 1) * w + sway, a[1] - h * (b ? 0.8 : 1), q + w, a[1]) } }})
    }
  }
  /// A piece of the ground: its corners once each, then its squares from far to near. Towards the end of its reach every corner goes to where the next larger squares have it, and the colours follow: so neither cracks nor jumps show.
  patch(it) {
    const L = this.land, V = this.V, level = it >> 24, v0 = it >> 10 & 1023, u0 = it & 1023, n = it >> 20 & 15, all = (n + 1) ** 2, o = L.plots.get(it), {p, q, c, far} = o, {fx, fy, cx, cy, w, x: X, y: Y, z: T} = this, [ex, ey, ez] = this.eye, f = QUADS[n >> 2]
    const px = this.px, h = this.h, R = this.lines, s = 0.5 * 2 ** level, r0 = n * s, x0 = (u0 + n / 2) * s - L.half, z0 = (v0 + n / 2) * s - L.half, away = Math.hypot(x0 - ex, z0 - ez), end = ENDS[level] * 0.955, from = TURNS[level], k = 1 / (end * end - from * from), a0 = V[0], a1 = V[4], a2 = V[8], a3 = V[12], b0 = V[1], b1 = V[5], b2 = V[9], b3 = V[13], c0 = -V[2], c1 = -V[6], c2 = -V[10], c3 = -V[14], least = level ? 0 : this.lod * 2, moves = least > 0 || away + r0 * 0.71 + s * 0.65 > from   // the smallest squares turn into the next as `lod` rises, and halfway are those
    for (let i = 0, j = 0; i < all; i++, j += 3) {
      let x = p[j], y = p[j + 1], z = p[j + 2]
      if (moves) { let t = ((x - ex) * (x - ex) + (z - ez) * (z - ez) - from * from) * k; if (t < least) t = least; T[i] = t; if (t > 0) { if (t > 1) t = 1; x += (q[j] - x) * t; y += (q[j + 1] - y) * t; z += (q[j + 2] - z) * t } }
      let d = c0 * x + c1 * y + c2 * z + c3; if (d < NEAR) d = NEAR; X[i] = cx + (a0 * x + a1 * y + a2 * z + a3) / d * fx; R[i] = (Y[i] = cy - (b0 * x + b1 * y + b2 * z + b3) / d * fy) + 0.5; if (d === NEAR && Y[i] < h) R[i] = (Y[i] = h) + 0.5   // ground beside or behind the eye belongs below the picture, or a slope would cross all of it
    }
    const y0 = o.y, deep = this.depth(x0, y0, z0), [thin, thick] = this.mist, d = away > thin ? thin + (away - thin) * Math.max(1, (thick - thin) / (FAR - thin)) : away, side = a0 * x0 + a1 * y0 + a2 * z0 + a3, ink = this.plainInk(d, L.soil), di = x0 > ex ? -1 : 1, dj = z0 > ez ? -1 : 1, t0 = this.time * 12 | 0
    const hot = this.lit.size && away < 60, whole = deep > o.r && -side - deep * this.left < -o.r * this.sideL && side - deep * this.right < -o.r * this.sideR; let sea = null   // nothing of it lies outside of this slice; the mist is full where the land ends, so that its end does not show
    for (let j = dj < 0 ? n - 1 : 0, rows = n; rows--; j += dj) for (let i = di < 0 ? n - 1 : 0, left = n; left--; i += di) {
      const e = j * n + i, o = e * 5, A = f[o], B = f[o + 1], C = f[o + 2], D = f[o + 3], ra = R[A], rb = R[B], rc = R[C], rd = R[D]
      let r = ra, end = ra, l = 0; if (rb < r) { r = rb; l = 1 } else if (rb > end) end = rb; if (rc < r) { r = rc; l = 2 } else if (rc > end) end = rc; if (rd < r) { r = rd; l = 3 } else if (rd > end) end = rd
      if (r === end || end <= 0 || r >= h) continue
      const xa = X[A], xb = X[B], xc = X[C], xd = X[D], ya = Y[A], ac = xc - xa, bc = Y[C] - ya, one = (xb - xa) * bc - (Y[B] - ya) * ac, two = ac * (Y[D] - ya) - bc * (xd - xa); if (one <= 0 && two <= 0) continue   // its back
      if (!whole) { if (xa < 0 && xb < 0 && xc < 0 && xd < 0 || xa >= w && xb >= w && xc >= w && xd >= w) continue }
      let g = c[e], t = moves ? T[A] : 0, ga; if (t > 0.67) g = far[e]
      if (g < WET) { const lit = hot ? this.lit.get((v0 + j + 0.5) * s << 9 | (u0 + i + 0.5) * s) : undefined, own = lit === undefined ? ink : this.plainInk(d, L.glow[lit]); ga = own[g]; if (t > 0.33 && t <= 0.67 && far[e] < WET) ga = ((ga & 0xfefefe) + (own[far[e]] & 0xfefefe) >>> 1) + 0xff000000 }
      else { sea ??= this.sea(d); const u = u0 + i, v = v0 + j; ga = sea[(g - WET) * 4 + (SWELL[u * 9 + v * 4 + t0 & 63] + SWELL[v * 13 - u * 6 + t0 & 63] >> 1)] }
      if (one <= 0) { this.poly(f, o + 2, o + 5, ga, SOLID, 0); continue } if (two <= 0) { this.poly(f, o, o + 3, ga, SOLID, 0); continue }   // half of it shows, on a crest
      // As in `poly`, but the sides cannot cross, squares share their corners to the last bit, and between two corners there is nothing to ask.
      if (r < 0) r = 0; if (end > h) end = h; let m = l, nl = r, nm = r, xl = 0, xm = 0, dl = 0, dm = 0
      while (r < end) {
        while (nl <= r) { const a = f[o + l]; l = l + 3 & 3; const b = f[o + l]; nl = R[b]; if (nl > r) { dl = (X[b] - X[a]) / (Y[b] - Y[a]); xl = X[a] + dl * (r + 0.5 - Y[a]); if (whole) { xl += r * w; dl += w } } }
        while (nm <= r) { const a = f[o + m]; m = m + 1 & 3; const b = f[o + m]; nm = R[b]; if (nm > r) { dm = (X[b] - X[a]) / (Y[b] - Y[a]); xm = X[a] + dm * (r + 0.5 - Y[a]) + 1; if (whole) { xm += r * w; dm += w } } }
        const stop = nl < nm ? nl < end ? nl : end : nm < end ? nm : end
        if (whole) for (; r < stop; r++) { px.fill(ga, xl, xm); xl += dl; xm += dm }
        else for (let at = r * w; r < stop; r++) { if (xm > 0 && xl < w) px.fill(ga, xl > 0 ? at + xl : at, xm < w ? at + xm : at + w); at += w; xl += dl; xm += dm }
      }
    }
  }
  /// The dots of water, for each depth in sun and shade and each height of the swell: the flatter one looks at it, the more it shows the sky.
  sea(d) {
    const mist = this.haze(d), glance = Math.round(12 * (1 - Math.min(1, Math.max(1, this.eye[1]) / d)) ** 5), all = this.seas?.key === this.key ? this.seas : this.seas = {key: this.key}, sky = this.sky
    return all[glance * 16 + mist] ??= Uint32Array.from({length: 32}, (_, i) => { const deep = i >> 2 & 3, wave = i & 3, dim = i > 15 ? 0.6 : 1, a = Math.min(1, 0.05 + glance / 12), f = mist / FOGS
      return dye([0, 1, 2].map(m => { const own = ([0.11, 0.20, 0.17][m] * (1 - deep / 3) + [0.018, 0.085, 0.115][m] * deep / 3) * (0.35 + sky[m]) * (0.8 + wave * 0.12), v = (own * (1 - a) + sky[m] * (0.72 + wave * 0.09) * a) * dim + (wave > 2 ? 0.05 * dim : 0); return (deep ? v : v * 0.55 + [0.80, 0.86, 0.86][m] * dim * (0.2 + wave * 0.09)) * (1 - f) + sky[m] * f })) })
  }
  at(x, y, z) { const V = this.V, d = this.depth(x, y, z); return d < NEAR ? null : [this.cx + (V[0] * x + V[4] * y + V[8] * z + V[12]) / d * this.fx, this.cy - (V[1] * x + V[5] * y + V[9] * z + V[13]) / d * this.fy, d] }
  /// Marks the square metres of ground that a fire lights, in three strengths; the rim moves as it flickers.
  warm(M) {
    const wide = Math.hypot(M[0], M[2]), half = this.land?.half, now = this.time; if (!half || wide < 0.5 || Math.hypot(M[12] - this.eye[0], M[14] - this.eye[2]) > 50) return
    const far = wide * (3.6 + 0.5 * Math.sin(now * 11 + M[12]) + 0.3 * Math.sin(now * 23)), a = M[12] + half - 0.5, b = M[14] + half - 0.5, end = half * 2
    for (let v = Math.max(0, Math.ceil(b - far)); v < end && v < b + far; v++) for (let u = Math.max(0, Math.ceil(a - far)); u < end && u < a + far; u++) { const k = Math.min(2, Math.floor((1 - Math.hypot(u - a, v - b) / far) * 4)); if (k >= (this.lit.get(v << 9 | u) ?? 0)) this.lit.set(v << 9 | u, k) }
  }
  /// Tongues of flame that sway, each pointed at the top and round at the foot: a rim one sees through, then hotter ones inside.
  fire(M) {
    const a = this.at(M[12], M[13] - 0.12 * Math.hypot(M[4], M[5], M[6]), M[14]); if (!a) return; const {w, px, time: now} = this, k = this.fy / a[2], tall = Math.hypot(M[4], M[5], M[6]) * 1.75 * k, wide = Math.hypot(M[0], M[1], M[2]) * k * this.oval; if (a[0] < -wide || a[0] > w + wide) return
    const seed = M[12] * 7 + M[14], tongues = [[-0.26, 0.62, 5], [0.24, 0.7, 9], [0, 1, 0]].map(([x, s, p]) => [x, s * (1 + 0.13 * Math.sin(now * 9 + seed + p)), p + seed])
    for (const [c, s, how] of [[FLAME, 1, HALF], [0xff1e64e8, 0.86, SOLID], [0xff2ca0ff, 0.6, SOLID], [0xffa0e9ff, 0.34, SOLID]]) for (const [dx, high, p] of tongues) {
      const top = a[1] - tall * s * high, x0 = a[0] + dx * wide * s, size = 0.68 * wide * s * high; if (how && a[1] - top < 12) continue
      for (let r = Math.max(0, Math.ceil(top - 0.5)), end = Math.min(this.h, a[1]); r < end; r++) { const t = (r + 0.5 - top) / (a[1] - top), half = DROP[t * 16 | 0] * size, m = x0 + Math.sin(now * 8 + p + t * 6) * (1 - t) * wide * 0.13 * s, x = m - half, y = m + half; if (y > 0 && x < w) { const from = r * w + (x < 0 ? 0 : x | 0), to = r * w + (y > w ? w : Math.ceil(y)); if (how) this.mix(from, to, c, how); else px.fill(c, from, to) } }
    }
  }
  /// Light. What one can stand in is put down in pieces as deep as they lie, so that it goes round behind those inside.
  gleam(s, M) {
    const d = this.depth(M[12], M[13], M[14]); if (d < -8) return
    if (s.star) return this.add(d - 0.5, {draw: () => { const a = this.at(M[12], M[13], M[14]); if (a) this.star(a[0], a[1], s.r * Math.hypot(M[4], M[5], M[6]) * this.fy / a[2], s.tones) }})
    const {p, cuts, tones} = s, n = p.length / 3, X = new Float64Array(n), Y = new Float64Array(n), D = new Float64Array(n), V = this.V, {fx, fy, cx, cy, w} = this
    for (let i = 0, j = 0; i < n; i++, j += 3) { const a = p[j], b = p[j + 1], c = p[j + 2], x = M[0] * a + M[4] * b + M[8] * c + M[12], y = M[1] * a + M[5] * b + M[9] * c + M[13], z = M[2] * a + M[6] * b + M[10] * c + M[14], e = D[i] = -(V[2] * x + V[6] * y + V[10] * z + V[14]); X[i] = cx + (V[0] * x + V[4] * y + V[8] * z + V[12]) / e * fx; Y[i] = cy - (V[1] * x + V[5] * y + V[9] * z + V[13]) / e * fy }
    const lots = new Map(), o = s.round ? (M[12] - this.eye[0]) * this.ahead[0] + (M[14] - this.eye[2]) * this.ahead[1] - d : 0   // the ground is sorted by how far ahead it is, whatever the eye's tilt
    for (const it of cuts) { const f = it.f; let near = 9e9, l = 9e9, r = -9e9; for (const i of f) { if (D[i] < near) near = D[i]; if (X[i] < l) l = X[i]; if (X[i] > r) r = X[i] } if (near < NEAR || r < 0 || l > w) continue; const k = s.round ? Math.floor(near + o) + 0.6 : d - 0.5, lot = lots.get(k); if (lot) lot.push(it); else lots.set(k, [it]) }
    for (const [k, lot] of lots) this.add(k, {draw: () => { const {x, y} = this; this.x = X; this.y = Y; for (const {f, step} of lot) this.poly(f, 0, f.length, tones[step], step > 1 ? SOLID : ADD, 0); this.x = x; this.y = y }})
  }
  /// Four long rays and a white heart in a soft disc.
  star(x, y, r, tones) {
    const {oval: o} = this; if (r < 1.5) return this.piece(tones[2], SOLID, x - r * o, y, x, y - r, x + r * o, y, x, y + r)
    for (const q of [0.5, 0.27]) this.disc(x, y, r * q * o, r * q, (a, b) => this.mix(a, b, tones[0], ADD))
    for (const [c, k, b] of [[tones[2], 1, r * 0.12], [0xffffffff, 0.5, r * 0.09]]) { this.piece(c, SOLID, x - r * k * 0.8 * o, y, x, y - b, x + r * k * 0.8 * o, y, x, y + b); this.piece(c, SOLID, x - b * o, y, x, y - r * k, x + b * o, y, x, y + r * k) }
  }
  /// The blade's path: fainter towards its tail, with a bright line where the point went.
  trail(p) {
    this.add(this.depth(p[0], p[1], p[2]) - 0.6, {draw: () => { const all = []; for (let i = 0; i < p.length; i += 3) all.push(this.at(p[i], p[i + 1], p[i + 2]))
      for (let i = 0, n = p.length / 6 - 1; i < n; i++) { const [a, b, c, d] = [all[i * 2], all[i * 2 + 1], all[i * 2 + 3], all[i * 2 + 2]], t = (i + 1) / n; if (!a || !b || !c || !d) continue
        this.piece(soft([1, 0.9, 0.7], t * 0.5), ADD, a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]); if (t > 0.5) this.piece(0xffe8f6ff, SOLID, b[0], b[1], c[0], c[1], c[0] + (d[0] - c[0]) * 0.07 * t, c[1] + (d[1] - c[1]) * 0.07 * t, b[0] + (a[0] - b[0]) * 0.07 * t, b[1] + (a[1] - b[1]) * 0.07 * t) } }})
  }
  /// What a blow throws up. `fly`: how fast each goes, and what it is with the time it has left: 0 a spark, 1 blood or a chip, 2 dust, 3 a flash.
  dots(p, dyes, fly) {
    for (let i = 0; i < dyes.length; i++) {
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], a = this.at(x, y, z), j = i * 4, kind = fly[j + 3] | 0, left = fly[j + 3] - kind; if (!a || a[0] < -60 || a[0] > this.w + 60) continue
      const k = this.fy / a[2], c = dyes[i]; if (kind === 3) { this.add(a[2] - 0.7, {draw: () => this.star(a[0], a[1], left * 4 * k, FLASH)}); continue }
      if (kind === 2) { if (i % 3 === 0) this.add(a[2], {draw: () => { const r = (0.34 - left * 0.5) * k; this.disc(a[0], a[1], r * this.oval, r * 0.8, (a, b) => this.mix(a, b, c >>> 2 & 0x3f3f3f, QUARTER)) }}); continue }
      const long = kind ? 0.022 : 0.04, b = this.at(x - fly[j] * long, y - fly[j + 1] * long, z - fly[j + 2] * long); if (!b) continue
      this.add(a[2], {draw: () => { const o = this.oval, l = Math.hypot((a[0] - b[0]) / o, a[1] - b[1]) || 1, r = Math.max(0.6, (kind ? 0.018 : 0.012) * k), u = (a[1] - b[1]) / l * r * o, v = (b[0] - a[0]) / o / l * r; this.piece(c, SOLID, b[0], b[1], a[0] + u, a[1] + v, a[0] - u, a[1] - v); const s = kind ? r : r * 1.5; this.piece(kind ? c : 0xffe0ffff, SOLID, a[0] - s * o, a[1], a[0], a[1] - s, a[0] + s * o, a[1], a[0], a[1] + s) }})
    }
  }
  /// How high the ground is.
  rise(x, z) { const {y, half} = this.land, a = Math.max(0, Math.min(159.99, (x + half) / 2)), b = Math.max(0, Math.min(159.99, (z + half) / 2)), i = (b | 0) * 161 + (a | 0), u = a % 1, v = b % 1; return (y[i] * (1 - u) + y[i + 1] * u) * (1 - v) + (y[i + 161] * (1 - u) + y[i + 162] * u) * v }
  /// The shadow of everyone, drawn out away from the sun, and darker right under the feet.
  shade(x, y, z, r) {
    if (!this.land) return; const [sx, sy, sz] = this.sun, l = Math.hypot(sx, sz), dx = -sx / l, dz = -sz / l, long = r * 3.6 * l / sy; if (this.sees(x, y, z, long + r) === undefined) return
    this.add((x - this.eye[0]) * this.ahead[0] + (z - this.eye[2]) * this.ahead[1] + 0.55, {shade: true, draw: () => { const all = []
      for (let i = 0; i < 12; i++) { const t = (i + 0.5) * Math.PI / 6, u = Math.cos(t), v = Math.sin(t), a = u * r * 0.8 + (u > 0 ? long : 0), b = v * r * (u > 0 ? 0.62 : 0.8), X = x + dx * a - dz * b, Z = z + dz * a + dx * b, q = this.at(X, this.rise(X, Z) + 0.03, Z); if (!q) return; all.push(q[0], q[1]) }
      this.piece(0, DARK, ...all); const a = this.at(x, y + 0.03, z); if (!a) return; const k = this.fx / a[2] * r * 0.75, tilt = Math.min(1, Math.max(0.12, (this.eye[1] - y) / Math.hypot(this.eye[0] - x, this.eye[2] - z, 1))); this.disc(a[0], a[1], k, k * tilt / this.oval, (a, b) => this.mix(a, b, 0, QUARTER)) }})
  }
}

/// Where the point (u, v) of the screen, in units of the focal length from its middle, lies in a picture drawn `from` another place and direction, when seen from `to`: below the horizon as if painted on the ground, above it as if very far away.
function seen(u, v, from, to) {
  const spin = (y, z, a) => [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)], [y, z] = spin(v, -1, to.pitch); let [Z, X] = spin(z, u, to.yaw), Y = y
  if (Y < 0) { const t = (to.eye[1] - from.low) / -Y; X = X * t + to.eye[0] - from.eye[0]; Z = Z * t + to.eye[2] - from.eye[2]; Y = from.low - from.eye[1] }
  const [c, x] = spin(Z, X, -from.yaw), [b, d] = spin(Y, c, -from.pitch); return [x / -d, b / -d]
}
/// The same for the browser's compositor, whose graphics chip then does it for every refresh of the screen: how it is to turn the sky's layer or the ground's, with `f` as the focal length on the screen and the picture `k` times enlarged. Without depth, or WebKit cuts the layers where they would pass through each other.
function spun(from, to, f, ground, k = 1) {
  const n = v => +v.toFixed(10), c = Math.cos(from.yaw), s = Math.sin(from.yaw), [x, y, z] = to.eye.map((v, m) => (v - from.eye[m]) * 100)
  const m = new DOMMatrix(`perspective(${n(f)}px) translateZ(${n(f)}px) rotateX(${n(to.pitch)}rad) rotateY(${n(from.yaw - to.yaw)}rad) ${ground ? `translate3d(${n(z * s - x * c)}px,${n(y)}px,${n(-x * s - z * c)}px) matrix3d(1,0,0,0,0,1,0,${n(0.01 / (from.eye[1] - from.low))},0,0,1,0,0,0,0,0.0001) ` : ''}rotateX(${n(-from.pitch)}rad) translateZ(${n(-f)}px) scale(${k})`); return `matrix3d(${[m.m11, m.m12, 0, m.m14, m.m21, m.m22, 0, m.m24, 0, 0, m.m44, 0, m.m41, m.m42, 0, m.m44].map(v => n(v / m.m44))})`
}

/// How long the screen shows a picture, in ms, and how many steps there are from the finest picture to the coarsest, which has half the lines.
const REFRESH = 1000 / 60, GRADES = 18
/// The mean of the middle half.
const middle = l => { const m = [...l].sort((a, b) => a - b).slice(l.length >> 2, -(l.length >> 2)); return m.reduce((a, b) => a + b) / m.length }
/// Stands in for three.js's WebGLRenderer. It packs each picture into numbers and has it drawn in slices, each on a core of its own while the rules work out the next.
class Painter {
  constructor(sun) {
    this.sun = sun.toArray(); this.domElement = document.createElement('canvas'); this.g = this.domElement.getContext('2d', {alpha: false}); this.shadowMap = {}; this.sky = [0.5, 0.6, 0.7]; this.told = []; this.pool = []; this.due = []; this.done = []; this.stuck = this.asked = this.no = 0; this.cuts = [0, 1]; this.ground = document.createElement('canvas'); this.front = document.createElement('canvas'); this.layers = [this.domElement, this.ground, this.front]; this.over = this.layers.slice(1).map(c => c.getContext('2d')); this.moves = []; this.gap = 50; this.worth = [[0, 0], [0, 0]]
    for (const c of this.layers) Object.assign(c.style, {willChange: 'transform', visibility: c === this.domElement ? '' : 'hidden'})   // layers of their own, enlarged by the GPU: with a width and height instead, the page's own thread would do that, for 15 ms a picture
    let pace = 1, step = 0; try { [this.noted, pace, step] = /^([1-4]) (\d|1[0-8])$/.exec(localStorage.getItem('pace')).map((v, i) => i ? +v : v); pace = Math.min(2, pace) } catch {}   // what the last visit found, for a fight and the menu
    this.gears = [0, 1].map(() => ({pace, step, over: 0, wait: [90, 90], costs: [], late: 0, rose: -1, calm: [0, 0]}))   // `wait` and `calm`: how many refreshes in peace the next try needs and has had, for a finer picture and for a faster pace; `rose`: which of the two is on trial
    this.page = 0; this.pace = 1; this.clock = globalThis.MessageChannel && new MessageChannel(); if (this.clock) this.clock.port1.onmessage = e => this.page += performance.now() - e.data   // comes when the refresh is over, with all the browser had to do for it
    this.tried = {}; this.console = /PlayStation 5\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? '?'; this.most = 8; let n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)), known = false
    try { const [no, best, ms, most] = localStorage.getItem('cores').split(' '); if (no === this.console && /^[1-8]$/.test(best)) { n = +best; this.usual = +ms || Infinity; known = ms > 0; this.most = +most || 8 } } catch {}
    globalThis.addEventListener?.('pagehide', () => { if (this.trial?.b > this.trial?.a) this.save(this.trial.a, 0) })   // whoever leaves while one more is tried has not run out of memory
    try { this.crew = []; while (this.crew.length < n) this.crew.push(this.hire()); this.duel(n, known ? n : n < this.most ? n + 1 : n - 1 || 1) } catch { this.alone() }
  }
  hire() { const w = new Worker('plain.js?3'); w.onmessage = e => this.show(w, e.data); w.onerror = w.onmessageerror = e => { console.error(e.message); if (w !== this.rookie) return this.alone(); w.terminate(); this.rookie = null; this.settle(this.trial?.a ?? this.crew.length) }; return w }
  /// Has the next pictures drawn by the first n of the crew, between the borders they had last.
  split(n) { this.cuts = (this.plans ??= {})[n] ??= Array.from({length: n + 1}, (_, i) => i / n) }
  /// How many cores are best has to be tried: the number a browser names may be made up, and the page, its painting and the console want some too. a and b cores take turns, 8 pictures each, so that a land that turns meanwhile counts for neither.
  /// More are only tried in the menu, as each takes a moment to join; whether fewer do as well shows in a fight, where the page has more to do itself.
  duel(a, b, menu = true) { this.trial = {a, b, menu, seen: -20, turn: 0, ms: [[], []]}; this.split(a) }
  /// What counts is how old a picture is when the next takes its place: that has both the time it was in the making and how many there are a second. Where one comes with every refresh, how long its slowest slice took.
  tune({n, asked, parts}) {
    const t = this.trial, last = this.before, now = performance.now(), size = this.cuts.length - 1; this.before = asked
    if (t && t.menu === this.menu && this.ready) {
      if (this.crew.length < Math.max(t.a, t.b)) { if (!this.rookie) try { this.save(t.a, 0, this.crew.length); this.rookie = this.hire(); for (const m of this.told) this.rookie.postMessage(m); this.drill = true } catch { this.settle(t.a) } }   // written down first: should the console run out of memory, the next visit stops there
      else if (n === size && ++t.seen > 3 && t.ms[t.turn & 1].push(Math.max(...now - last > REFRESH * 1.2 ? [now - last] : parts.map(p => p.ms))) % 8 === 0) { t.seen = 0; const [x, y] = t.ms.map(l => l.length && middle(l)); if (++t.turn === 6 || t.turn === 2 && t.a !== t.b && Math.max(x, y) > 1.3 * Math.min(x, y)) this.judge(t, x, y); else this.split(t.turn & 1 ? t.b : t.a) }
    } else if (t && t.seen > -20) this.duel(t.a, t.b, t.menu)   // cut short by a fight or its end
    const keep = !this.trial ? this.cuts.length - 1 : t.menu && this.menu ? 9 : this.trial.a; if (this.crew.length > keep && this.due.every(d => d.n <= keep)) { for (const w of this.crew.splice(keep)) w.terminate(); if (this.trial?.b > this.trial?.a) this.save(this.trial.a, 0) }
  }
  judge({a, b, menu}, x, y) {
    if (b > a) this.save(a, 0)   // one more was there long enough to have filled its memory
    if (menu) { this.tried[a] = x; this.tried[b] = y } if (a === b) { if (!(x > this.usual * 1.5)) return this.trial = null; return this.duel(a, a < this.most ? a + 1 : a - 1 || 1) }
    const up = b > a, won = y < x * (up ? 0.96 : 1.02), best = won ? b : a, next = won ? b + b - a : up ? a - 1 : 0   // one more must pay for its memory, one fewer need not be faster
    if (next > 0 && next <= this.most && !(menu && this.tried[next])) this.duel(best, next, menu); else if (menu && best > 1 && !(this.tried[best - 1] > this.tried[best] * 1.3)) this.duel(best, best - 1, false); else this.settle(best)
  }
  settle(n) { this.trial = null; this.split(n); this.save(n, this.tried[n] ?? Math.max(0, ...Object.values(this.tried))) }
  save(n, ms, most = this.most) { try { localStorage.setItem('cores', `${this.console} ${n} ${Math.round(ms)} ${most}`) } catch {} }
  /// Goes on without the other cores: they cannot be had, or fell silent. The last picture may be lost with them, and a paused game asks for no other.
  alone() { if (this.solo) return; if (this.crew?.length > this.trial?.a) this.save(this.trial.a, 0, this.trial.a); for (const w of [...this.crew ?? [], ...this.rookie ? [this.rookie] : []]) w.terminate(); this.crew = this.rookie = this.trial = null; this.due = []; this.cuts = [0, 1]; this.solo = new Slice(); for (const m of this.told) try { this.solo.hear(m) } catch (e) { console.error(e) } if (this.last) this.render(...this.last) }
  tell(m) { this.told = this.told.filter(o => !(o.land && m.land || o.soon && m.soon)); this.told.push(m); if (this.solo) this.solo.hear(m); else for (const w of this.rookie ? [...this.crew, this.rookie] : this.crew) w.postMessage(m) }
  /// Whether it is being tried out how many cores do best. All pictures are of one size meanwhile: the finest in the menu, the last one in a fight.
  get trying() { return !!this.trial && this.trial.menu === this.menu }
  /// Keeps the pace: 60 a second above all. What the last pictures really cost, their slowest slice or the page itself, says how fine the next can be: down as far as it takes after eight of them, up again one step at a time, and later after each step that was too much. Where the coarsest is too slow for every refresh, every second gets one, or every third: 30 all the time look better than 20 to 45.
  steer({parts, page, gear: g, step, pace}, gap) {
    if (this.trying || g !== this.gears[+!!this.menu] || step !== g.step || pace !== g.pace) return   // one from before the last change
    const n = g.costs.push(Math.max(page, ...parts.map(p => p.ms))), high = (l, k) => [...l].sort((a, b) => a - b)[l.length * k | 0]
    const change = (pace, step) => { if (pace !== g.pace && !this.worth.over) this.worth = [[0, 0], [0, 0]]; g.pace = pace; g.step = Math.max(0, Math.min(GRADES, step)); g.costs = []; g.late = g.over = g.calm[0] = 0; if (this.menu && !this.noted) Object.assign(this.gears[0], {pace, step: g.step}) }
    g.late = g.late * 0.875 + (gap > (pace + 0.5) * REFRESH ? 0.125 : 0); if (n < 8) return
    const room = pace * REFRESH * 0.85, cost = high(g.costs.slice(-8), 0.65) / room, slow = g.late > 0.4 ? Math.max(cost, 1.2) : cost; if (n > 2000) g.costs = g.costs.slice(-8)   // late though it costs little: the graphics chip or the rules hold it up
    if (slow > 1) {
      if (g.rose >= 0) g.wait[g.rose] = Math.min(g.wait[g.rose] * 2, 2880); g.rose = -1   // finer, or faster, was too much: the next try comes later
      if (step < GRADES) change(pace, step + Math.ceil(Math.log(slow) * GRADES)); else if (pace < 4 && (g.late > 0.4 || cost * 0.85 > 1) && (g.over += slow) > 50) change(pace + 1, Math.round(GRADES * (1 + Math.log(cost * pace / (pace + 1) / 0.9))))
      return
    } g.over = 0
    if (n < 90 / pace) return
    if (g.rose >= 0) g.wait[g.rose] = Math.max(90, g.wait[g.rose] / 2); g.rose = -1; if (!this.menu && this.noted !== pace + ' ' + step) try { localStorage.setItem('pace', this.noted = pace + ' ' + step) } catch {}
    const calm = g.late < 0.1, ripe = i => (g.calm[i] += n * pace) >= g.wait[i]
    if (calm && pace > 1 && high(g.costs, 0.65) * Math.exp((step / GRADES - 1) / 2) < (pace - 1) * REFRESH * 0.9 && ripe(1)) { change(pace - 1, GRADES); g.rose = 1; g.calm[1] = 0 } else if (calm && step && high(g.costs, 0.9) < room * 0.85 && ripe(0)) { change(pace, step - 1); g.rose = 0 } else g.costs = []
  }
  dress(bodies) { this.lists = []; this.bodies = readBodies(bodies, this.lists); this.tell({bodies}) }
  raise(land, no) { this.tell({land, no}); this.ready = true; if (this.trial) this.duel(this.trial.a, this.trial.b, this.trial.menu) }
  /// Puts the next whole picture on the screen when its turn has come, and says whether it is too early to begin another: two are on their way, or the pace is slower than the screen's. Asked once a refresh; when a picture is due and no slice comes for three seconds, the crew is given up. The page takes five for a sleep, and pauses; so a gap between two refreshes counts for a tenth of a second at most.
  get busy() { const now = performance.now(), since = Math.min(100, now - this.asked); this.asked = now; this.clock?.port2.postMessage(now); if (this.done.length && !(now - this.shown < (this.pace - 0.5) * REFRESH)) { this.shown = now; this.flip(this.done.shift()) } if (this.solo || !this.due.length) this.stuck = 0; else if ((this.stuck += since) > 3000) { this.alone(); return false } return this.due.length + this.done.length > 1 || now - this.begun < (this.pace - 0.5) * REFRESH }
  getContext() { return {isContextLost: () => false} }
  setPixelRatio(r) { this.ratio = r } setSize(w, h) { const k = Math.min(this.ratio || 1, 720 / h); this.w = Math.max(64, Math.round(w * k)); this.h = this.tall = Math.max(2, Math.round(h * k) & -2); this.box = [w, h]; this.fit(); if (this.trial) this.duel(this.trial.a, this.trial.b, this.trial.menu); if (!this.worth.over) this.worth = [[0, 0], [0, 0]] }   // times of two sizes cannot be compared
  /// Puts the middle of the layers in the middle of the screen. The last picture is not squeezed while the first of a new size is on its way: what is too much of it goes over the edge.
  fit() { const {width: W, height: H} = this.domElement, {w, h, box: [a, b]} = this.size ?? {w: W, h: H, box: this.box}, k = Math.max(this.box[0] / a, this.box[1] / b); this.scale = `${k * a / w},${k * b / h}`; for (const c of this.layers) Object.assign(c.style, {margin: `${(this.box[1] - H) / 2}px 0 0 ${(this.box[0] - W) / 2}px`, transform: `scale(${this.scale})`}) }
  setClearColor(c) { this.sky = [c.r, c.g, c.b] } clear() {} clearDepth() {} compile() {} setRenderTarget() {}
  /// The number of a mesh's shape; one that is new is told to all.
  shape(geo, light) { const s = light ? geo.core ??= core(geo) : geo.solids ??= sketch(geo); if (s.id === undefined) { s.id = this.lists.push(s) - 1; this.tell({id: s.id, shape: s}) } return s.id }
  /// How many lines a picture has: all, or down to half of them. Always an even number, so that its middle stays where it is.
  lines(step) { return Math.round(this.tall * (1 - step / GRADES / 2) / 2) * 2 }
  render(scene, camera) {
    this.begun = this.asked; const g = this.gears[+!!this.menu], gear = this.trying ? {pace: 1, step: this.menu ? 0 : g.step} : g, {pace, step} = gear, page = this.page; this.page = 0; this.pace = pace; this.h = this.lines(step)
    this.last = [scene, camera]; camera.updateMatrixWorld(); const top = o => { while (o.parent && o.parent !== scene && o.parent.parent !== scene) o = o.parent; return o }, things = [], P = camera.projectionMatrix.elements, b = scene.background, m = {V: Float64Array.from(camera.matrixWorldInverse.elements), P: [P[0], P[5], P[8]], eye: camera.matrixWorld.elements.slice(12, 15), sky: this.sky, sun: this.sun, day: this.day, mist: scene.fog && [scene.fog.near, scene.fog.far], whole: this.w, h: this.h, lod: step / GRADES, plain: scene.fog ? null : b ? [b.r, b.g, b.b] : [0, 0, 0], hero: this.hero, feet: this.feet ?? [], time: this.time, fires: this.fires, air: this.air && [this.air.size.value, this.air.fall.value, dye(this.air.air.value.toArray().map((v, m) => { const k = this.air.dimmer.value; return v * (this.sky[m] * (1 - k) + 1.35 * k) }))], trail: [], dots: [], dyes: [], fly: []}
    scene.traverseVisible(o => {
      if (o.matrixAutoUpdate) o.updateMatrix(); if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix)   // three.js would do so for all that is hidden too, four times as many
      if (o.isPoints) { const n = o.geometry.drawRange.count, {position: p, color: c} = o.geometry.attributes; if (Number.isFinite(n)) { m.dots = p.array.slice(0, n * 3); m.fly = o.geometry.fly.slice(0, n * 4); m.dyes = Uint32Array.from({length: n}, (_, i) => dye(c.array.subarray(i * 3))) } return }
      if (!o.isMesh) return
      const a = o.material, geo = o.geometry; let kind = 0
      if (a === this.flame) kind = 2; else if (geo === this.spark) kind = 1; else if (a.isShaderMaterial || Array.isArray(a)) return
      if (!geo.index) return
      if (!kind && a.isMeshBasicMaterial && a.transparent) { if (!geo.attributes.normal) { const n = geo.drawRange.count / 6 + 1; if (n > 1 && n <= 20) m.trail = geo.attributes.position.array.slice(0, n * 6); return } kind = 1 }
      things.push(kind, kind > 1 ? 0 : this.shape(geo, kind), +!!a.isMeshBasicMaterial, ...o.matrixWorld.elements, top(o).id)
    })
    m.things = Float32Array.from(things)
    const pose = {yaw: camera.rotation.y, pitch: camera.rotation.x, eye: m.eye, low: this.low}, turn = this.turning(pose), [l, r, up] = turn ? this.rim(pose, this.guess(pose, 1.3)).map((v, i) => i < 2 ? Math.min(Math.ceil(v) + 2, this.w * 0.09 | 0) : Math.min(Math.ceil(v) + 5, this.h * 0.09) & -4) : [0, 0, 0]; this.pose = pose
    if (turn) m.split = m.hero ? m.hero.d * 2 : 1.2
    m.tall = this.h; m.h = this.h + up * 2; const n = this.cuts.length - 1, wide = this.w + l + r, edge = i => Math.round(wide * this.cuts[i]) - l, picture = {w: this.w, h: this.h, tall: this.tall, box: this.box, gear, pace, step, page, parts: [], left: n, n, no: m.no = ++this.no, asked: performance.now(), l, r, up, pose, turn}; this.due.push(picture)
    for (let i = 0; i < n; i++) {
      const x0 = edge(i), w = edge(i + 1) - x0, size = w * m.h * (turn ? 8 : 4), at = this.pool.findIndex(b => b.byteLength >= size), buf = at < 0 ? new ArrayBuffer((w + 63 & -64) * m.h * (turn ? 8 : 4)) : this.pool.splice(at, 1)[0], part = {...m, x0, w, buf}
      if (this.crew) this.crew[i].postMessage(part, [buf]); else { try { this.solo.paint(part) } catch (e) { setTimeout(() => { throw e }) } this.show(null, part) }   // half a picture is better than one that stands still, and the page still hears of it
    }
    if (this.drill) { this.drill = false; const w = Math.round(this.w / (n + 1)), buf = new ArrayBuffer(w * m.h * (turn ? 8 : 4)); this.rookie?.postMessage({...m, x0: this.w - w, w, buf}, [buf]) }   // a core that joins draws one for itself first, as that takes far longer than any later one
  }
  /// Whether the next picture will show another direction, so that it is worth being drawn in layers that the compositor turns until then. Blocks of a dozen pictures with and without it show whether this machine can afford it: if it costs a seventh more time, it is given up.
  turning(pose) {
    const was = this.pose; if (was) pose.yaw += Math.round((was.yaw - pose.yaw) / 2 / Math.PI) * 2 * Math.PI   // the rules count from -180 to 180 degrees, and the layers must not go all the way back
    const d = this.step = was && this.turns && was.low !== undefined && pose.eye[1] - pose.low > 0.5 ? {yaw: pose.yaw - was.yaw, pitch: pose.pitch - was.pitch, eye: pose.eye.map((v, i) => v - was.eye[i])} : null
    if (!d || Math.hypot(d.yaw, d.pitch) < 0.003 || Math.hypot(d.yaw, d.pitch) > 0.5 || Math.hypot(...d.eye) > 2) return false
    if (this.trying || this.pace === 1) return false   // first how many cores, then this; and never between pictures that come with every refresh
    const [[t0, n0], [t1, n1]] = this.worth; if (this.worth.over ??= n0 > 40 && n1 > 40 ? {bad: t1 / n1 > t0 / n0 * 1.15} : undefined) return !this.worth.over.bad
    return (this.turned = (this.turned ?? 0) + 1) % 24 < 12
  }
  /// Where the eye will be if it goes on as from the last picture to this one.
  guess(p, k) { const d = this.step; return {yaw: p.yaw + d.yaw * k, pitch: p.pitch + d.pitch * k, eye: p.eye.map((v, i) => v + d.eye[i] * k)} }
  /// How many dots beyond the edges of a picture the screen needs when it is turned: left, right, and the more of above and below. It is enough to ask for the corners and the ends of the horizon.
  rim(from, to, h = this.h) {
    const [P0, P5] = this.last[1].projectionMatrix.elements.filter((_, i) => i === 0 || i === 5), sky = -Math.tan(to.pitch), all = [1 / P5, -1 / P5, ...Math.abs(sky) < 1 / P5 ? [sky + 1e-6, sky - 1e-6] : []].flatMap(v => [-1 / P0, 1 / P0].map(u => seen(u, v, from, to)))
    return [Math.max(0, ...all.map(a => -a[0] * P0 - 1)) * this.w / 2, Math.max(0, ...all.map(a => a[0] * P0 - 1)) * this.w / 2, Math.max(0, ...all.map(a => Math.abs(a[1]) * P5 - 1)) * h / 2]
  }
  /// Has the compositor turn the layers from this picture towards the next, as far as there is something to show.
  spin(it, next) {
    for (const a of this.moves) a.cancel(); this.moves = []; for (const c of this.layers.slice(1)) c.style.visibility = it.turn ? '' : 'hidden'; if (!it.turn) return
    const from = it.pose, to = k => ({yaw: from.yaw + (next.yaw - from.yaw) * k, pitch: from.pitch + (next.pitch - from.pitch) * k, eye: from.eye.map((v, i) => v + (next.eye[i] - v) * k)}), fits = k => { const [l, r, up] = this.rim(from, to(k), it.h); return l <= it.l && r <= it.r && up <= it.up }
    let k = 1; if (!fits(1)) for (let i = 1, low = k = 0; i < 7; i++) { if (fits(low + 0.5 ** i)) k = low += 0.5 ** i }
    const f = this.last[1].projectionMatrix.elements[5] * this.box[1] / 2, ways = [0, 1 / 3, 2 / 3, 1].map(t => to(k * t)); try { this.moves = [0, 1].map(i => this.layers[i].animate(ways.map(w => ({transform: spun(from, w, f, i, this.scale)})), {duration: this.gap, fill: 'forwards'})) } catch (e) { console.error(e); this.worth.over = {bad: true} }   // a browser that cannot goes on without. By itself it goes evenly from one to the next, which is exact enough over a third of the way
  }
  /// A slice came back. A picture is done when it is whole, and one still in the making before it never.
  show(from, {buf, x0, w, no, box, ms = 0}) {
    if (from && from === this.rookie) { this.rookie = null; this.crew.push(from); return }
    const it = this.due.find(d => d.no === no); this.stuck = 0; if (!it) return
    it.parts.push({buf, x0, w, box, ms}); if (--it.left) return
    this.due.splice(0, this.due.indexOf(it) + 1); const now = performance.now(), gap = now - this.came; this.came = now; if (gap < 250) { this.gap += (gap - this.gap) * 0.2; if (this.step && it.turn === this.spun && !this.trying && it.pace > 1) { const t = this.worth[+it.turn]; if (it.turn || Math.abs(this.step.yaw) > 0.003) { t[0] += gap; t[1]++ } } } this.spun = it.turn; this.done.push(it); if (this.solo) this.flip(this.done.shift())
    if (it.n === this.cuts.length - 1) this.share(it.parts.sort((a, b) => a.x0 - b.x0), it.w + it.l + it.r, it.l); this.steer(it, it.asked - this.before); if (this.crew) this.tune(it); else this.before = it.asked
  }
  /// Puts a picture on the screen. The canvases are as large as the finest needs, with the picture in their middle: another size of them would cost a new surface each time.
  flip(it) {
    const c = this.domElement, rx = it.w * 0.09 | 0, ry = it.tall * 0.09 | 0, W = it.w + 2 * rx, H = it.tall + 2 * ry, h = it.h + 2 * it.up, y = (H - h) / 2, fresh = c.width !== W || c.height !== H; if (fresh) { for (const c of this.layers) { c.width = W; c.height = H } this.pool = []; this.top = 0; this.used = null } if (fresh || it.h !== this.size?.h) { this.size = it; this.fit() }
    const line = it.turn ? Math.max(0, Math.min(h, Math.round(h / 2 + Math.tan(it.pose.pitch) * this.last[1].projectionMatrix.elements[5] * it.h / 2))) : h, [ground, front] = this.over; if (it.turn) {   // only what was in use: all of a canvas that is touched is painted and sent to the graphics chip anew
      if (y + line > this.top) ground.clearRect(0, this.top, W, y + line - this.top); this.top = y + line; if (this.used) front.clearRect(...this.used); let a = W, b = H, c = 0, d = 0; for (const {box, x0} of it.parts) if (box) { a = Math.min(a, box[0] + x0 + rx); b = Math.min(b, box[1] + y); c = Math.max(c, box[2] + x0 + rx); d = Math.max(d, box[3] + y) } this.used = c && [a, b, c - a, d - b]
    }
    for (const p of it.parts) {
      const all = new ImageData(new Uint8ClampedArray(p.buf, 0, p.w * h * 4), p.w, h), x = p.x0 + rx; this.g.putImageData(all, x, y, 0, 0, p.w, Math.min(h, line + 3)); if (it.turn) ground.putImageData(all, x, y, 0, line, p.w, h - line)
      else for (const [dx, dy, ...edge] of [[0, -1, 0, 0, p.w, 1], [0, 1, 0, h - 1, p.w, 1], ...p.x0 ? [] : [[-1, 0, 0, 0, 1, h]], ...p.x0 + p.w < it.w ? [] : [[1, 0, p.w - 1, 0, 1, h]]]) this.g.putImageData(all, x + dx, y + dy, ...edge)   // its edges once more, or enlarging it would mix them with the black around it
      if (p.box) front.putImageData(new ImageData(new Uint8ClampedArray(p.buf, p.w * h * 4, p.w * h * 4), p.w, h), x, y, p.box[0], p.box[1], p.box[2] - p.box[0], p.box[3] - p.box[1])
      this.pool.push(p.buf)
    } if (this.pool.length > 4 * it.n) this.pool.splice(0, 2 * it.n)
    this.spin(it, (this.done[0] ?? this.due[0])?.pose ?? (it.turn && this.guess(it.pose, 1)))
  }
  /// Moves the borders between the slices a little, to where all cores would have been done at the same time.
  share(parts, w, l) {
    const n = parts.length, each = parts.reduce((s, p) => s + p.ms, 0) / n; if (n < 2 || !each) return
    for (let i = 1, k = 0, sum = 0; i < n; i++) { while (k < n - 1 && sum + parts[k].ms < each * i) sum += parts[k++].ms; const p = parts[k], to = (p.x0 + l + p.w * Math.min(1, (each * i - sum) / (p.ms || 1))) / w; this.cuts[i] = Math.max(this.cuts[i - 1] + 0.05, Math.min(1 - (n - i) * 0.05, this.cuts[i] * 0.8 + to * 0.2)) }
  }
}
/// Reads a land from bake.cjs: the heights and colours of its ground, and the triangles of what stands on it.
function readLand(buf) {
  const r = reader(buf), y = new Float32Array(161 * 161); for (let i = 0; i < y.length; i++) y[i] = r.i16() / 128
  const marks = [], soil = r.colors(), paint = [640, 320, 160, 80, 40].map(n => r.bytes(n * n)), shift = [641, 321, 161, 81, 41].map(n => r.bytes(n * n)), colors = r.colors(), half = 160, clamp = c => Math.max(0, Math.min(19, Math.floor((c + half) / 16)))
  const groups = (() => {
    const blocks = Array.from({length: 400}, () => []); r.to(4); const [n, np, nf] = r.words(3), heads = r.words(n * 6), real = new Float32Array(heads.buffer, heads.byteOffset, n * 6), p = r.shorts(np), f = new Uint16Array(r.shorts(nf * 3).buffer, p.byteOffset + np * 2, nf * 3), c = r.bytes(nf)
    for (let i = 0, a = 0, b = 0; i < n; i++) { const mid = [...real.subarray(i * 6, i * 6 + 3)], size = real[i * 6 + 3], k = heads[i * 6 + 4] * 3, m = heads[i * 6 + 5]; if (!m) { marks.push([...mid, size]); continue } blocks[clamp(mid[2]) * 20 + clamp(mid[0])].push({mid, r: Math.abs(size), soft: size < 0, p: p.subarray(a, a += k), f: f.subarray(b * 3, (b + m) * 3), c: c.subarray(b, b += m), kept: null}) }
    return blocks
  })()
  const mids = new Float32Array(400), reach = new Float32Array(400); for (let b = 0; b < 400; b++) { let lo = 9e9, hi = -9e9; for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) { const h = Math.max(0, y[((b / 20 | 0) * 8 + j) * 161 + b % 20 * 8 + i]); lo = Math.min(lo, h); hi = Math.max(hi, h) } let top = 0; for (const s of groups[b]) top = Math.max(top, Math.abs(s.mid[1] - (lo + hi) / 2) + s.r, Math.hypot(s.mid[0] - (b % 20 * 16 - 152), s.mid[2] - ((b / 20 | 0) * 16 - 152)) + s.r); mids[b] = (lo + hi) / 2; reach[b] = Math.hypot(11.4, Math.max((hi - lo) / 2, top)) }
  // The corners of a piece of the ground, where they go for the next larger squares, and both colours. Worked out when first seen.
  const plots = new Map(), corner = (level, i, j) => {
    const o = shift[level][j * ((640 >> level) + 1) + i], s = 0.5 * 2 ** level, x = (i + (o >> 4) / 16 - 0.5) * s, z = (j + (o & 15) / 16 - 0.5) * s, a = Math.max(0, Math.min(159, x >> 1)), b = Math.max(0, Math.min(159, z >> 1)), u = x / 2 - a, v = z / 2 - b, k = b * 161 + a
    return [x - half, Math.max(0, u + v <= 1 ? y[k] + (y[k + 1] - y[k]) * u + (y[k + 161] - y[k]) * v : y[k + 162] + (y[k + 161] - y[k + 162]) * (1 - u) + (y[k + 1] - y[k + 162]) * (1 - v)), z - half]
  }
  const plot = it => {
    const n = it >> 20 & 15, level = it >> 24, v0 = it >> 10 & 1023, u0 = it & 1023, p = [], q = [], c = new Uint8Array(n * n), far = new Uint8Array(n * n), up = Math.min(4, level + 1), h = up - level, side = 640 >> level
    for (let j = v0; j <= v0 + n; j++) for (let i = u0; i <= u0 + n; i++) { p.push(...corner(level, i, j)); const a = corner(up, i >> h, j >> h), b = corner(up, i + h >> h, j + h >> h); q.push(...a.map((v, m) => (v + b[m]) / 2)) }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { c[j * n + i] = paint[level][(v0 + j) * side + u0 + i]; far[j * n + i] = paint[up][(v0 + j >> h) * (side >> h) + (u0 + i >> h)] }
    const x = (u0 + n / 2) * (320 / side) - half, y = p[p.length >> 1], z = (v0 + n / 2) * (320 / side) - half; let r = 0; for (const a of [p, q]) for (let k = 0; k < a.length; k += 3) r = Math.max(r, Math.hypot(a[k] - x, a[k + 1] - y, a[k + 2] - z)); const piece = {p: Float32Array.from(p), q: Float32Array.from(q), c, far, y, r, top: Math.max(0, ...p.filter((_, k) => k % 3 === 1), ...q.filter((_, k) => k % 3 === 1))}; plots.set(it, piece); return piece
  }
  const glow = [1, 2, 3].map(k => soil.map(c => c.map((v, m) => v * (1 + k * [0.14, 0.05, 0][m]) + k * [0.025, 0.01, 0][m])))   // the ground by a fire
  return {y, colors, lit: [...colors], soil, glow, paint, half, mids, reach, plots, plot, groups, marks}
}
function reader(buf) {
  const v = new DataView(buf); let at = 0; const r = {i16: () => { const n = v.getInt16(at, true); at += 2; return n }, u8: () => v.getUint8(at++), to: n => { while (at % n) at++ }, words: n => { const b = new Uint32Array(buf, at, n); at += n * 4; return b }, shorts: n => { const b = new Int16Array(buf, at, n); at += n * 2; return b }, bytes: n => { const b = new Uint8Array(buf, at, n); at += n; return b }, colors() { const all = []; for (let n = r.i16(); n--;) all.push([r.u8() / 255, r.u8() / 255, r.u8() / 255].map(c => c * c)); return all }}; return r
}
/// The shapes of fighters by what the rules call their looks: one for each part and one of the whole for standing far away, each with plainer ones for further off (`all`, from the finest on). Looks share what is alike.
function readBodies(buf, lists = []) {   // `lists` numbers them all, the same way wherever they are read
  const r = reader(buf), palettes = Array.from({length: r.i16()}, () => r.colors()), all = new Map(); let colors; const one = () => { r.to(4); const [np, nf] = r.words(2), [x, y, z, reach] = new Float32Array(r.words(4).slice().buffer); return {mid: [x, y, z], r: reach, np, nf, raw: r.bytes(np * 6 + nf * 9), colors} }
  for (let n = r.i16(), i = 0; i < n; i++) { const many = r.u8(); colors = palettes[r.u8()]; const s = lists[i] = one(); s.id = i; s.all = [s]; while (s.all.length < many) s.all.push(one()) }
  for (let n = r.i16(); n--;) { const key = r.i16(), parts = Array.from({length: r.u8()}, () => lists[r.i16()]); all.set(key, {parts, still: lists[r.i16()]}) }
  return all
}
/// Undoes `mesh` in bake.cjs, for a shape that is drawn for the first time: all at once would take a second.
function unpack(s) {
  const {raw, np, nf} = s, p = s.p = new Int16Array(np * 3), f = s.f = new Uint16Array(nf * 3), a = np * 3, b = a * 2, e = b + nf * 3, c = e + nf * 3
  for (let i = 0; i < a; i++) p[i] = (raw[i] | raw[i + a] << 8) * 16 + (i > 2 ? p[i - 3] : 0)
  for (let i = 0, top = 0, k = b; k < e; i++, k++) { const v = f[i] = top - (raw[k] | raw[k + nf * 3] << 8) & 65535; if (v >= top) top = v + 1 }
  s.c = raw.subarray(c, c + nf); s.n = raw.subarray(c + nf, c + nf * 2); s.near = new Int8Array(raw.buffer, raw.byteOffset + c + nf * 2, nf); s.raw = null
}
/// Puts back the memory the rules had after making every land and body, which takes this browser minutes: pages of 4 KB, each behind its number.
function thaw(W, buf) {
  const v = new DataView(buf), need = v.getUint32(0, true) - W.memory.grow(0); if (need > 0) W.memory.grow(need)
  const size = W.memory.grow(0) * 65536, all = new Uint8Array(W.memory.buffer), from = new Uint8Array(buf); all.fill(0, 0, size);   // growing by nothing tells the size, and takes the old buffer away
  for (let at = 4; at < buf.byteLength; at += 4100) all.set(from.subarray(at + 4, at + 4100), v.getUint32(at, true) * 4096)
}
/// Puts the whole memory of one copy of the rules into another. All that the rules know is in there, so the other goes on where the first one was, to the last bit.
const flit = W => W.memory.buffer.slice(0, W.memory.grow(0) * 65536)
function pour(W, memory) { const more = memory.byteLength / 65536 - W.memory.grow(0); if (more > 0) W.memory.grow(more); new Uint8Array(W.memory.buffer).set(new Uint8Array(memory)) }
/// The rules of a fight on a core of their own: takes the memory of the page's copy, answers each `ask` with the numbers and words of the next picture, and brings the memory back. What the page saves follows by itself: after a kill, a fire or a wave,
/// and the skills used at least once a second. After a fire or a wave all the memory goes home too, for the page to go on from should this core fall silent.
function serve(W, post) {
  let n = 0; const said = k => new TextDecoder().decode(new Uint8Array(W.memory.buffer, W.textPtr(), k)).split('\n'), send = home => { const memory = flit(W); post({memory, home}, [memory]) }
  return m => {
    if (m.memory) pour(W, m.memory)
    if (m.ask) {
      const words = said(W.frame(...m.ask)), o = new Float32Array(m.buf), kinds = []; o.set(new Float32Array(W.memory.buffer, W.outPtr(), o.length))
      for (let i = 0, at = 44 + o[21] * 13 + o[22] * 6 + o[24] * 13; i < o[23]; i++, at += 11) kinds.push(o[at])
      post({o, words}, [m.buf])
      const mark = kinds.includes(9) || kinds.includes(15), grown = mark || kinds.includes(14); if (grown || ++n % 60 === 0) post({gains: grown && said(W.skills())[0].split('\t'), deeds: said(W.deeds())[0].split('\t')[0]}); if (mark) send(false)
    }
    if (m.home) send(true)
  }
}
if (typeof importScripts === 'function') {   // on a core of its own
  const slice = new Slice(), scout = () => { if (slice.scout(600)) later = setTimeout(scout) }; let later = 0
  const rule = code => { (0, eval)(new TextDecoder().decode(code)); const W = rulesJS({wasi_snapshot_preview1: new Proxy({}, {get: () => () => 8})}), next = serve(W, postMessage); W._initialize(); onmessage = e => next(e.data); postMessage('ready') }
  onmessage = ({data: m}) => { clearTimeout(later); if (m.rules) return rule(m.rules); if (!m.buf) return slice.hear(m); const t = performance.now(); slice.paint(m); postMessage({buf: m.buf, x0: m.x0, w: m.w, no: m.no, box: m.box, ms: performance.now() - t}, [m.buf]); scout() }
}
else if (typeof module !== 'undefined') module.exports = {seen, spun, lean, way, unpack, readLand, readBodies, thaw, flit, pour, serve, Slice}
else Object.assign(globalThis, {Painter, thaw, flit, pour})
})()
