// The PlayStation 5's own 3D engine, as its browser has no WebGL to rely on: plain JavaScript that works out every dot itself, on several cores at once.
// Everything is a handful of small convex solids. The faces of one that look at the eye never cover each other, so they need no sorting;
// the solids and the squares of the ground are painted from far to near.
(function () {   // as in index.html
const DIRS = []; for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) { const n = Math.hypot(x, y, z); if (n) DIRS.push([x / n, y / n, z / n]) }
const FAR = 120, FOGS = 10, TONES = 4, NEAR = 0.12

/// The faces of the smallest convex solid around some points: each its corners in order, seen from outside, and its normal.
function convex(all) {
  const q = [], faces = []; let size = 0
  for (const a of all) if (!q.some(b => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 0.004)) q.push(a)
  for (const a of q) size = Math.max(size, Math.hypot(a[0] - q[0][0], a[1] - q[0][1], a[2] - q[0][2]))
  const eps = Math.max(0.002, size * 0.012)
  for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) for (let k = j + 1; k < q.length; k++) {
    const a = q[i], ux = q[j][0] - a[0], uy = q[j][1] - a[1], uz = q[j][2] - a[2], vx = q[k][0] - a[0], vy = q[k][1] - a[1], vz = q[k][2] - a[2]
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z); if (l < 1e-7 + size * size * 0.0004) continue
    x /= l; y /= l; z /= l; const d = x * a[0] + y * a[1] + z * a[2]; let over = false, under = false
    for (const p of q) { const s = x * p[0] + y * p[1] + z * p[2] - d; if (s > eps) over = true; else if (s < -eps) under = true; if (over && under) break }
    if (over && under) continue
    for (const f of over ? [-1] : under ? [1] : [1, -1]) {
      const n = [x * f, y * f, z * f]; if (faces.some(g => g.on.includes(i) && g.on.includes(j) && g.on.includes(k) && g.n[0] * n[0] + g.n[1] * n[1] + g.n[2] * n[2] > 0)) continue
      const on = q.map((p, i) => i).filter(i => Math.abs(x * q[i][0] + y * q[i][1] + z * q[i][2] - d) <= eps), c = [0, 1, 2].map(m => on.reduce((s, i) => s + q[i][m], 0) / on.length)
      const u = [ux, uy, uz], w = [n[1] * uz - n[2] * uy, n[2] * ux - n[0] * uz, n[0] * uy - n[1] * ux], turn = i => { const e = [q[i][0] - c[0], q[i][1] - c[1], q[i][2] - c[2]]; return Math.atan2(e[0] * w[0] + e[1] * w[1] + e[2] * w[2], e[0] * u[0] + e[1] * u[1] + e[2] * u[2]) }
      faces.push({n, on: on.map(i => [turn(i), i]).sort((a, b) => a[0] - b[0]).map(e => e[1])})
    }
  }
  return {q, faces}
}
/// One solid, packed for painting: its points, its faces as "how many, which...", their normals, its colour, middle and reach.
function pack(points, color) {
  const {q, faces} = convex(points); if (faces.length < 2) return null
  const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (const p of q) for (let m = 0; m < 3; m++) { lo[m] = Math.min(lo[m], p[m]); hi[m] = Math.max(hi[m], p[m]) }
  const mid = lo.map((l, m) => (l + hi[m]) / 2)
  return {p: Float32Array.from(q.flat()), f: Uint8Array.from(faces.flatMap(f => [f.on.length, ...f.on])), n: Float32Array.from(faces.flatMap(f => f.n)), c: color, mid, r: Math.hypot(...hi.map((h, m) => h - mid[m]))}
}
/// How much room the smallest convex solid around some points takes, and a trace of its surface, which tells flat ones apart.
function room(points) {
  const {q, faces} = convex(points), o = q[0]; let all = 0
  for (const {on} of faces) for (let i = 2; i < on.length; i++) { const [a, b, c] = [on[0], on[i - 1], on[i]].map(k => q[k].map((v, m) => v - o[m])); const x = b[1] * c[2] - b[2] * c[1], y = b[2] * c[0] - b[0] * c[2], z = b[0] * c[1] - b[1] * c[0]; all += Math.abs(a[0] * x + a[1] * y + a[2] * z) / 6 + Math.hypot(...[0, 1, 2].map(m => (b[(m + 1) % 3] - a[(m + 1) % 3]) * (c[(m + 2) % 3] - a[(m + 2) % 3]) - (b[(m + 2) % 3] - a[(m + 2) % 3]) * (c[(m + 1) % 3] - a[(m + 1) % 3]))) * 1e-4 }
  return all
}
/// Takes a mesh apart: what hangs together is one solid, or one for each of its main colours. `cuts`: how often each may be cut in two where it is hollow, such as a dead tree; slow, so only for bake.cjs.
function solids(p, c, idx, {from = 0, most = 9, least = 0.1, small = 0.035, cuts = 0} = {}) {
  const n = p.length / 3, up = new Int32Array(n), seen = new Map(), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i }
  for (let i = 0; i < n; i++) { const k = Math.imul(p[i * 3] * 500 | 0, 73856093) ^ Math.imul(p[i * 3 + 1] * 500 | 0, 19349663) ^ Math.imul(p[i * 3 + 2] * 500 | 0, 83492791), j = seen.get(k); if (j === undefined) { seen.set(k, i); up[i] = i } else up[i] = j }
  for (let k = from; k < idx.length; k += 3) { const a = root(idx[k]); up[root(idx[k + 1])] = a; up[root(idx[k + 2])] = a }
  const groups = new Map()   // by the root and a coarse colour
  for (let k = from; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, d = idx[k + 2] * 3, r = root(idx[k]), hue = (Math.sqrt(c[a]) * 3.99 | 0) * 16 + (Math.sqrt(c[a + 1]) * 3.99 | 0) * 4 + (Math.sqrt(c[a + 2]) * 3.99 | 0)
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2]
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) + 1e-9
    let g = groups.get(r); if (!g) groups.set(r, g = {area: 0, hues: new Map()}); g.area += area
    let h = g.hues.get(hue); if (!h) g.hues.set(hue, h = {area: 0, c: [0, 0, 0], t: []}); h.area += area; for (let m = 0; m < 3; m++) h.c[m] += c[a + m] * area; h.t.push(k)
  }
  const parts = [], corners = t => {
    const best = DIRS.map(() => [-9e9, 0]); for (const k of t) for (let j = k; j < k + 3; j++) { const i = idx[j] * 3; for (let e = 0; e < 26; e++) { const d = DIRS[e], s = p[i] * d[0] + p[i + 1] * d[1] + p[i + 2] * d[2]; if (s > best[e][0]) { best[e][0] = s; best[e][1] = i } } }
    return [...new Set(best.map(b => b[1]))].map(i => [p[i], p[i + 1], p[i + 2]])
  }
  const cut = (t, pts, c, left, thin) => {   // `thin`: into flat pieces too; else a roof would fall apart into its slopes
    if (left) {
      const whole = room(pts); let few = whole * 0.6, two = null
      for (let m = 0; m < 3; m++) { const mid = (Math.min(...pts.map(a => a[m])) + Math.max(...pts.map(a => a[m]))) / 2, half = [[], []]; for (const k of t) half[+(p[idx[k] * 3 + m] + p[idx[k + 1] * 3 + m] + p[idx[k + 2] * 3 + m] > mid * 3)].push(k)
        if (!half[0].length || !half[1].length) continue; const q = half.map(corners), [a, b] = q.map(room), sum = a + b; if (sum < few && (thin || Math.min(a, b) > whole * 0.02)) { few = sum; two = [half, q] } }
      if (two) return two[0].forEach((h, i) => cut(h, two[1][i], c, left - 1, thin))
    }
    let size = 0; for (const a of pts) size = Math.max(size, Math.hypot(a[0] - pts[0][0], a[1] - pts[0][1], a[2] - pts[0][2])); parts.push({pts, size, c})
  }
  for (const g of groups.values()) {
    const hues = [...g.hues.values()].sort((a, b) => b.area - a.area), main = hues[0], all = [...main.t]
    for (const h of hues.slice(1)) if (h.area < g.area * 0.14 || main.area > g.area * 0.72) {
      if (cuts) { const a = corners(all), b = corners(h.t); if (room([...a, ...b]) > (room(a) + room(b)) * 1.25) continue }   // a trunk stays apart from its crown
      all.push(...h.t); h.t = null
    }
    main.t = all; const [a, b] = hues.map(h => cuts && h.t ? corners(h.t) : []), striped = a && b?.length && room([...a, ...b]) < (room(a) + room(b)) * 0.6; for (const h of hues) if (h.t) cut(h.t, corners(h.t), h.c.map(v => v / h.area), cuts, striped)
  }
  parts.sort((a, b) => b.size - a.size)
  return parts.filter((s, i) => i < most && s.size > small && s.size > parts[0].size * least).map(s => pack(s.pts, s.c)).filter(s => s)
}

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
const SOLID = 0, DARK = 1, VEIL = 2, ADD = 3, PALE = 4   // how a shape goes over what is there
const LINE = Uint8Array.from({length: 64}, (_, i) => i), DROP = Float32Array.from({length: 17}, (_, i) => { const t = i / 16; return t < 0.7 ? 0.62 * (t / 0.7) ** 1.5 : 0.62 * Math.sqrt(Math.max(0, 1 - ((t - 0.7) / 0.3) ** 2)) })

/// Draws an upright slice of the picture, dot by dot. A convex shape has one run of dots on each line, and filling a run is a single call into the browser's own code: that is what makes this fast without a compiler.
class Slice {
  constructor() { this.x = new Float64Array(4096); this.y = new Float64Array(4096); this.keys = new Float64Array(16384); this.seen = new Uint16Array(256); this.lit = new Uint8Array(256); this.items = []; this.shapes = []; this.key = '' }
  /// What is told once: the shapes of all fighters, a land, or one more shape.
  hear(m) { if (m.bodies) readBodies(m.bodies, this.shapes); else if (m.land) { this.land = readLand(m.land); this.back = null } else this.shapes[m.id] = m.shape }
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
    const {V, eye, sky, w, h} = m; this.V = V; this.eye = eye; this.sky = sky; this.px = new Uint32Array(m.buf, 0, w * h); this.w = w; this.h = h; this.whole = m.whole; this.x0 = m.x0; this.sun = m.sun; this.hero = m.hero
    this.fx = m.P[0] * m.whole / 2; this.fy = m.P[1] * h / 2; this.cx = m.whole / 2 * (1 - m.P[2]) - m.x0; this.cy = h / 2; this.items.length = this.count = 0
    const key = sky.map(v => Math.round(v * 24)).join(); if (key !== this.key) { this.key = key; this.back = null }
    this.left = this.cx / this.fx; this.right = (w - this.cx) / this.fx; this.sideL = Math.hypot(1, this.left); this.sideR = Math.hypot(1, this.right); this.sideY = Math.hypot(1, h / 2 / this.fy)
    const ax = -V[2], az = -V[10], al = Math.hypot(ax, az) || 1; this.ahead = [ax / al, az / al]
    if (m.plain) return this.px.fill(dye(m.plain))
    this.heaven(); if (this.land) { this.ground(); this.tufts() }
    for (const f of m.feet) this.shade(...f)
    for (let i = 0; i < m.things.length; i += 19) this.take(m.things[i], m.things[i + 1], m.things[i + 2] > 0, m.things.subarray(i + 3, i + 19))
    if (m.trail.length) this.trail(m.trail); this.dots(m.dots, m.dyes)
    const keys = this.keys.subarray(0, this.count).sort()
    for (let i = keys.length - 1; i >= 0; i--) { const it = this.items[keys[i] % 1 * 16384 + 0.5 | 0]; if (typeof it === 'number') this.square(it); else if (it.draw) it.draw(); else this.solid(it) }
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
    for (let i = 0; i < 9; i++) { let a = (i * 0.698 + i % 2 * 0.3 - yaw) % (2 * Math.PI); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; if (Math.abs(a) > 1.1) continue
      const x = cx - Math.tan(a) * fx, y = line - (0.30 + i * 7 % 5 * 0.07) * fy, r = (0.05 + i % 3 * 0.015) * fy; for (const [dx, k] of [[-1.7, 0.6], [-0.6, 1], [0.7, 0.85], [1.8, 0.5]]) this.disc(x + dx * r, y, r * k * 1.6, r * k * 0.5, white) }
    if (line < -h * 0.3) return
    for (const [a, high] of [[0.32, a => 2.3 + 0.9 * Math.sin(a * 3 + 1) + 0.5 * Math.sin(a * 7)], [0.2, a => 1.3 + 0.8 * Math.sin(a * 4 + 3) + 0.4 * Math.sin(a * 9 + 2)]]) {
      const c = dye(s.map((v, m) => v * (1 - a) + [0.12, 0.20, 0.34][m] * a)), step = this.whole / 24; Y[2] = Y[3] = line + 2
      for (let x = -this.x0 % step, y = null; x < w + step; x += step) { const to = line - high(yaw - Math.atan((x - cx) / fx)) * fy * 0.05; if (y !== null) { X[0] = X[3] = x - step; X[1] = X[2] = x; Y[0] = y; Y[1] = to; this.poly(LINE, 0, 4, c, SOLID, 0) } y = to }
    }
  }
  /// Queues what a mesh is made of.
  take(kind, id, own, M) {
    if (kind === 2) return this.add(this.depth(M[12], M[13], M[14]), {draw: () => this.fire(M)})
    const list = this.shapes[id]; if (kind === 1) return this.gleam(list, M)
    let K; for (const b of list) {
      const [x, y, z] = b.mid, X = M[0] * x + M[4] * y + M[8] * z + M[12], Y = M[1] * x + M[5] * y + M[9] * z + M[13], Z = M[2] * x + M[6] * y + M[10] * z + M[14], d = this.sees(X, Y, Z, b.r * Math.hypot(M[0], M[1], M[2]))
      if (d !== undefined && b.r * this.fy > d * 2.4) this.add((X - this.eye[0]) * this.ahead[0] + (Z - this.eye[2]) * this.ahead[1] - Y * 0.03, {b, K: K ??= this.lens(M), d, own})
    }
  }
  depth(x, y, z) { const V = this.V; return -(V[2] * x + V[6] * y + V[10] * z + V[14]) }
  /// How deep in the picture a ball lies, or undefined when this slice shows nothing of it.
  sees(x, y, z, r) {
    const V = this.V, d = this.depth(x, y, z); if (d < -r || d > FAR + r) return
    const a = V[0] * x + V[4] * y + V[8] * z + V[12], b = Math.abs(V[1] * x + V[5] * y + V[9] * z + V[13]); return -a - d * this.left > r * this.sideL || a - d * this.right > r * this.sideR || b - d * this.h / 2 / this.fy > r * this.sideY ? undefined : d
  }
  /// From a mesh's own space to the picture's: twelve numbers, then where the eye is and where the sun, seen from in there.
  lens(M) {
    const V = this.V, K = new Float64Array(18), [x, y, z] = this.eye, n = this.sun
    for (let c = 0; c < 4; c++) { const i = c * 4, a = M[i], b = M[i + 1], d = M[i + 2], l = a * a + b * b + d * d || 1
      for (let r = 0; r < 3; r++) K[r * 4 + c] = V[r] * a + V[r + 4] * b + V[r + 8] * d + (c > 2 ? V[r + 12] : 0)
      if (c < 3) { K[12 + c] = ((x - M[12]) * a + (y - M[13]) * b + (z - M[14]) * d) / l; K[15 + c] = (n[0] * a + n[1] * b + n[2] * d) / Math.sqrt(l) } }
    return K
  }
  /// The plane of each face, and where it begins in `f`. An eye beyond the plane sees the face, so the hidden ones cost next to nothing.
  planes(b) {
    const {p, f, n} = b, q = b.q = new Float32Array(n.length / 3 * 4), at = b.at = new Uint16Array(n.length / 3)
    for (let i = 0, k = 0; k < f.length; i++, k += f[k] + 1) {
      const [a, e, c] = [1, 2, 3].map(m => p.subarray(f[k + m] * 3)), u = [0, 1, 2].map(m => e[m] - a[m]), v = [0, 1, 2].map(m => c[m] - a[m]); let w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const l = Math.hypot(...w); w = l > 1e-9 ? w.map(v => v / l) : n.subarray(i * 3, i * 3 + 3); at[i] = k; q.set(w, i * 4); q[i * 4 + 3] = w[0] * a[0] + w[1] * a[1] + w[2] * a[2]
    }
    return q
  }
  solid({b, K, d, own, fade}) {
    const {p, f, n} = b, q = b.q ?? this.planes(b), at = b.at, X = this.x, Y = this.y, seen = this.seen, lit = this.lit, {fx, fy, cx, cy} = this, ex = K[12], ey = K[13], ez = K[14], sx = K[15], sy = K[16], sz = K[17]; let many = 0
    for (let i = 0, k = 0; k < q.length; i++, k += 4) if (q[k] * ex + q[k + 1] * ey + q[k + 2] * ez > q[k + 3]) {
      let t = 3; if (!own) { const l = (n[i * 3] * sx + n[i * 3 + 1] * sy + n[i * 3 + 2] * sz) * 2.4 + 1.34; t = l < 1 ? 0 : l < 3 ? l | 0 : 3 }
      seen[many] = at[i]; lit[many++] = t
    }
    if (!many) return
    const a0 = K[0], a1 = K[1], a2 = K[2], a3 = K[3], b0 = K[4], b1 = K[5], b2 = K[6], b3 = K[7], c0 = K[8], c1 = K[9], c2 = K[10], c3 = K[11]
    for (let i = 0, k = 0; k < p.length; i++, k += 3) { const x = p[k], y = p[k + 1], z = p[k + 2]; let d = -(c0 * x + c1 * y + c2 * z + c3); if (d < NEAR) d = NEAR; X[i] = cx + (a0 * x + a1 * y + a2 * z + a3) / d * fx; Y[i] = cy - (b0 * x + b1 * y + b2 * z + b3) / d * fy }
    const mist = d < 49.5 ? 0 : Math.min(FOGS, Math.round((d - 45) / 90 * FOGS)), how = fade ? VEIL : SOLID
    for (let i = 0; i < many; i++) { const k = seen[i]; this.poly(f, k + 1, k + 1 + f[k], this.tone(b.c, lit[i], mist, own), how, 0) }
  }
  /// The ground in squares of 2, 4 and 8 metres, larger where it is further off, and the solids that stand on it.
  ground() {
    const L = this.land, [ex, ey, ez] = this.eye, half = L.half, hero = this.hero, K = this.lens([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    for (let bz = 0; bz < 20; bz++) for (let bx = 0; bx < 20; bx++) {
      const x = bx * 16 - half + 8, z = bz * 16 - half + 8, block = bz * 20 + bx, far = Math.hypot(x - ex, z - ez); if (far > FAR + 11) continue
      const y = L.mids[block], r = L.reach[block]; if (this.sees(x, y, z, r) === undefined) continue
      const step = far < 24 ? 1 : far < 52 ? 2 : 4, level = step >> 1
      for (let j = 0; j < 8; j += step) for (let i = 0; i < 8; i += step) {
        const u = bx * 8 + i, v = bz * 8 + j, X = (u + step / 2) * 2 - half, Z = (v + step / 2) * 2 - half, d = this.sees(X, L.y[(v + step / 2 | 0) * 161 + (u + step / 2 | 0)], Z, step * 1.9); if (d !== undefined) this.add((X - ex) * this.ahead[0] + (Z - ez) * this.ahead[1] + step * 1.45 + 0.7, (level << 16 | v << 8 | u))
      }
      for (const b of L.blocks[block]) {
        const d = this.sees(b.mid[0], b.mid[1], b.mid[2], b.r); if (d === undefined || b.r * this.fy < d * 7) continue
        let fade = false; if (hero && d < hero.d) { const t = d / hero.d, V = this.V, a = V[0] * b.mid[0] + V[4] * b.mid[1] + V[8] * b.mid[2] + V[12] - hero.x * t, e = V[1] * b.mid[0] + V[5] * b.mid[1] + V[9] * b.mid[2] + V[13] - hero.y * t; fade = Math.hypot(a, e) < b.r * 0.9 + 0.3 }
        this.add((b.mid[0] - ex) * this.ahead[0] + (b.mid[2] - ez) * this.ahead[1] - Math.max(-0.6, Math.min(0.6, (b.mid[1] - ey) * 0.25)), {b, K, d, fade})   // a roof after its walls
      }
    }
  }
  /// A triangle or a flat four-sided piece by its corners in the picture.
  piece(c, how, ...at) { const n = at.length / 2; for (let i = 0; i < n; i++) { this.x[i] = at[i * 2]; this.y[i] = at[i * 2 + 1] } this.poly(LINE, 0, n, c, how, 0) }
  /// Tufts near the eye: always at the same places.
  tufts() {
    const L = this.land, [ex, , ez] = this.eye, fx = this.ahead[0], fz = this.ahead[1], ox = Math.round((ex + fx * 9) / 1.7), oz = Math.round((ez + fz * 9) / 1.7), R = 6
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const u = ox + i, v = oz + j, n = Math.abs(Math.imul(u, 374761393) ^ Math.imul(v, 668265263)) % 997; if (n % 5 < 2) continue
      const x = (u + n % 13 / 13) * 1.7, z = (v + n % 7 / 7) * 1.7, k = Math.round((z + L.half) / 2) * 161 + Math.round((x + L.half) / 2), y = L.y[k]; if (!(y > 0.05)) continue
      const id = L.paint[0][(z + L.half >> 1) * 160 + (x + L.half >> 1)], c = L.colors[id]; if (c[1] < c[0] * 1.15) continue   // only on green ground
      const d = this.sees(x, y, z, 0.4); if (d === undefined || d < 1.2) continue
      this.add((x - ex) * fx + (z - ez) * fz + 0.05, {draw: () => { const a = this.at(x, y - 0.05, z); if (!a) return; const s = this.fy / a[2], h = (0.24 + n % 11 * 0.018) * s, w = 0.03 * s, green = this.tone(c.tuft ??= c.map((q, m) => q * [1.25, 1.35, 1.1][m]), 3, 0, true)
        for (const b of [-1, 0, 1]) { const q = a[0] + b * w * 2; this.piece(green, SOLID, q - w, a[1], q + b * h * 0.45 + (n % 3 - 1) * w, a[1] - h * (b ? 0.8 : 1), q + w, a[1]) } }})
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
    this.sun = sun.toArray(); this.domElement = document.createElement('canvas'); this.g = this.domElement.getContext('2d', {alpha: false}); this.shadowMap = {}; this.sky = [0.5, 0.6, 0.7]; this.told = []; this.pool = []; this.due = []; this.stuck = 0; this.cuts = [0, 1]
    try { this.crew = Array.from({length: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))}, () => { const w = new Worker('plain.js'); w.onmessage = e => this.show(w, e.data); w.onerror = e => { console.error(e.message); this.alone() }; return w }); this.cuts = Array.from({length: this.crew.length + 1}, (_, i) => i / this.crew.length) } catch { this.alone() }
  }
  /// Goes on without the other cores: they cannot be had, or fell silent.
  alone() { if (this.solo) return; for (const w of this.crew ?? []) w.terminate(); this.crew = null; this.due = []; this.cuts = [0, 1]; this.solo = new Slice(); for (const m of this.told) this.solo.hear(m) }
  tell(m) { this.told = this.told.filter(o => !(o.land && m.land)); this.told.push(m); if (this.solo) this.solo.hear(m); else for (const w of this.crew) w.postMessage(m) }
  dress(bodies) { this.lists = []; this.bodies = readBodies(bodies, this.lists); this.tell({bodies}) }
  raise(land) { this.tell({land}); this.ready = true }
  /// Whether two pictures are still being drawn. Asked once a refresh; after some seconds of nothing else the crew is given up.
  get busy() { if (this.solo || this.due.length < 2) { this.stuck = 0; return false } if (++this.stuck > 300) { this.alone(); return false } return true }
  getContext() { return {isContextLost: () => false} }
  setPixelRatio(r) { this.ratio = r } setSize(w, h) { const k = Math.min(this.ratio || 1, 720 / h); this.w = Math.max(2, Math.round(w * k)); this.h = Math.max(2, Math.round(h * k)); Object.assign(this.domElement.style, {width: w + 'px', height: h + 'px'}) }
  setClearColor(c) { this.sky = [c.r, c.g, c.b] } clear() {} clearDepth() {} compile() {} setRenderTarget() {}
  /// The number of a mesh's shape; one that is new is told to all.
  shape(geo, light) { const s = light ? geo.core ??= core(geo) : geo.solids ??= solids(geo.attributes.position.array, geo.attributes.color.array, geo.index.array); if (s.id === undefined) { s.id = this.lists.push(s) - 1; this.tell({id: s.id, shape: s}) } return s.id }
  render(scene, camera) {
    scene.updateMatrixWorld(); camera.updateMatrixWorld(); const things = [], P = camera.projectionMatrix.elements, b = scene.background, m = {V: Float64Array.from(camera.matrixWorldInverse.elements), P: [P[0], P[5], P[8]], eye: camera.matrixWorld.elements.slice(12, 15), sky: this.sky, sun: this.sun, whole: this.w, h: this.h, plain: scene.fog ? null : b ? [b.r, b.g, b.b] : [0, 0, 0], hero: this.hero, feet: this.feet ?? [], trail: [], dots: [], dyes: []}
    scene.traverseVisible(o => {
      if (o.isPoints) { const n = o.geometry.drawRange.count, {position: p, color: c} = o.geometry.attributes; if (Number.isFinite(n)) { m.dots = p.array.slice(0, n * 3); m.dyes = Uint32Array.from({length: n}, (_, i) => dye(c.array.subarray(i * 3))) } return }
      if (!o.isMesh) return
      const a = o.material, geo = o.geometry; let kind = 0
      if (a === this.flame) kind = 2; else if (a.isShaderMaterial || Array.isArray(a)) return
      if (!geo.index) return
      if (!kind && a.isMeshBasicMaterial && a.transparent) { if (!geo.attributes.normal) { const n = geo.drawRange.count / 6 + 1; if (n > 1 && n <= 20) m.trail = geo.attributes.position.array.slice(0, n * 6); return } kind = 1 }
      things.push(kind, kind > 1 ? 0 : this.shape(geo, kind), +!!a.isMeshBasicMaterial, ...o.matrixWorld.elements)
    })
    m.things = Float32Array.from(things)
    const n = this.cuts.length - 1, edge = i => Math.round(this.w * this.cuts[i]), picture = {w: this.w, h: this.h, parts: [], left: n}; this.due.push(picture)
    for (let i = 0; i < n; i++) {
      const x0 = edge(i), w = edge(i + 1) - x0, size = w * this.h * 4, at = this.pool.findIndex(b => b.byteLength >= size), buf = at < 0 ? new ArrayBuffer((w + 63 & -64) * this.h * 4) : this.pool.splice(at, 1)[0], part = {...m, x0, w, buf}
      if (this.crew) this.crew[i].postMessage(part, [buf]); else { this.solo.paint(part); this.show(null, part) }
    }
  }
  /// A slice came back. Each core draws in order, so it belongs to the first picture that lacks one from there; a picture shows when it is whole.
  show(from, {buf, x0, w, ms = 0}) {
    const it = this.due.find(d => !d.parts.some(p => p.from === from)); if (!it) return
    it.parts.push({from, buf, x0, w, ms}); if (--it.left) return
    const c = this.domElement; if (c.width !== it.w || c.height !== it.h) { c.width = it.w; c.height = it.h; this.pool = [] }
    for (const p of it.parts) { this.g.putImageData(new ImageData(new Uint8ClampedArray(p.buf, 0, p.w * it.h * 4), p.w, it.h), p.x0, 0); this.pool.push(p.buf) } this.due.shift(); if (this.pool.length > 12) this.pool.splice(0, 6)
    this.share(it.parts.sort((a, b) => a.x0 - b.x0), it.w)
  }
  /// Moves the borders between the slices a little, to where all cores would have been done at the same time.
  share(parts, w) {
    const n = parts.length, each = parts.reduce((s, p) => s + p.ms, 0) / n; if (n < 2 || !each) return
    for (let i = 1, k = 0, sum = 0; i < n; i++) { while (k < n - 1 && sum + parts[k].ms < each * i) sum += parts[k++].ms; const p = parts[k], to = (p.x0 + p.w * Math.min(1, (each * i - sum) / (p.ms || 1))) / w; this.cuts[i] = Math.max(this.cuts[i - 1] + 0.05, Math.min(1 - (n - i) * 0.05, this.cuts[i] * 0.8 + to * 0.2)) }
  }
}
/// Reads a land from bake.cjs: the heights and colours of its ground, and the solids on it.
function readLand(buf) {
  const r = reader(buf), y = new Float32Array(161 * 161); for (let i = 0; i < y.length; i++) y[i] = r.i16() / 128
  const colors = r.colors(), paint = [160, 80, 40].map(n => r.bytes(n * n)), blocks = Array.from({length: 400}, () => []), half = 160, clamp = c => Math.max(0, Math.min(19, Math.floor((c + half) / 16)))
  for (let n = r.i16(); n--;) { const s = r.solid(colors, 64); blocks[clamp(s.mid[2]) * 20 + clamp(s.mid[0])].push(s) }
  const mids = new Float32Array(400), reach = new Float32Array(400); for (let b = 0; b < 400; b++) { let lo = 9e9, hi = -9e9; for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) { const h = y[((b / 20 | 0) * 8 + j) * 161 + b % 20 * 8 + i]; lo = Math.min(lo, h); hi = Math.max(hi, h) } let top = 0; for (const s of blocks[b]) top = Math.max(top, Math.abs(s.mid[1] - (lo + hi) / 2) + s.r, Math.hypot(s.mid[0] - (b % 20 * 16 - 152), s.mid[2] - ((b / 20 | 0) * 16 - 152)) + s.r); mids[b] = (lo + hi) / 2; reach[b] = Math.hypot(11.4, Math.max((hi - lo) / 2, top)) }
  const mean = [0, 0, 0]; for (const i of paint[2]) for (let m = 0; m < 3; m++) mean[m] += colors[i][m] / 1600   // shows in the cracks between squares
  return {y, colors, paint, blocks, half, mids, reach, mean}
}
/// Solids as bake.cjs wrote them: a middle, counts, a colour, the points from the middle, the faces and their normals.
function reader(buf) {
  const v = new DataView(buf); let at = 0; const r = {i16: () => { const n = v.getInt16(at, true); at += 2; return n }, u8: () => v.getUint8(at++), bytes: n => { const b = new Uint8Array(buf, at, n); at += n; return b }, solid(colors, fine) {
    const mid = [r.i16() / fine, r.i16() / fine, r.i16() / fine], k = r.u8(), nf = r.u8(), len = r.i16(), c = colors[r.u8()], p = new Float32Array(k * 3), n = new Float32Array(nf * 3); let reach = 0
    for (let i = 0; i < k; i++) { const x = r.i16() / fine / 4, y = r.i16() / fine / 4, z = r.i16() / fine / 4; reach = Math.max(reach, Math.hypot(x, y, z)); p[i * 3] = mid[0] + x; p[i * 3 + 1] = mid[1] + y; p[i * 3 + 2] = mid[2] + z }
    const f = r.bytes(len); for (let i = 0; i < nf * 3; i++) n[i] = v.getInt8(at++) / 127
    return {p, f, n, c, mid, r: reach}
  }, colors() { const all = []; for (let n = r.i16(); n--;) all.push([r.u8() / 255, r.u8() / 255, r.u8() / 255].map(c => c * c)); return all }}; return r
}
/// The shapes of fighters by what the rules call their looks: a list of solids for each part, and one for standing far away.
function readBodies(buf, lists = []) {   // `lists` numbers them all, the same way wherever they are read
  const r = reader(buf), colors = r.colors(), all = new Map(), list = () => { const l = Array.from({length: r.i16()}, () => r.solid(colors, 2048)); l.id = lists.push(l) - 1; return l }
  for (let n = r.i16(); n--;) { const key = r.i16(), parts = Array.from({length: r.u8()}, list); all.set(key, {parts, still: list()}) }
  return all
}
/// Puts back the memory the rules had after making every land and body, which takes this browser minutes: pages of 4 KB, each behind its number.
function thaw(W, buf) {
  const v = new DataView(buf), need = v.getUint32(0, true) - W.memory.grow(0); if (need > 0) W.memory.grow(need)
  const size = W.memory.grow(0) * 65536, all = new Uint8Array(W.memory.buffer), from = new Uint8Array(buf); all.fill(0, 0, size);   // growing by nothing tells the size, and takes the old buffer away
  for (let at = 4; at < buf.byteLength; at += 4100) all.set(from.subarray(at + 4, at + 4100), v.getUint32(at, true) * 4096)
}
if (typeof importScripts === 'function') { const slice = new Slice(); onmessage = ({data: m}) => { if (!m.buf) return slice.hear(m); const t = performance.now(); slice.paint(m); postMessage({buf: m.buf, x0: m.x0, w: m.w, ms: performance.now() - t}, [m.buf]) } }   // on a core of its own
else if (typeof module !== 'undefined') module.exports = {solids, readLand, readBodies, thaw, Slice}
else Object.assign(globalThis, {Painter, thaw})
})()
