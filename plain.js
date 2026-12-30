// Draws the game on the PlayStation 5, whose browser has no WebGL to rely on: a stand-in for three.js's WebGLRenderer that needs only a 2D canvas.
// Everything is a handful of small convex solids. The faces of one that look at the eye never cover each other, so a solid is two or three fills
// without any sorting; the solids and the squares of the ground are painted from far to near. The browser's own code does the filling.
{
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
  return {p, idx, tone: `rgb(${[0, 1, 2].map(m => enc(c[at * 3 + m] * 0.6))})`}
}
const enc = v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)))
class Painter {
  constructor(sun) {
    this.sun = sun; this.domElement = document.createElement('canvas'); this.g = this.domElement.getContext('2d', {alpha: false}); this.shadowMap = {}; this.sky = [0.5, 0.6, 0.7]; this.key = ''
    this.x = new Float64Array(512); this.y = new Float64Array(512); this.keys = new Float64Array(16384); this.seen = new Uint16Array(256); this.lit = new Uint8Array(256); this.items = []; this.land = null
  }
  getContext() { return {isContextLost: () => false} }
  setPixelRatio(r) { this.ratio = r } setSize(w, h) { this.css = [w, h]; const k = Math.min(this.ratio || 1, 720 / h), c = this.domElement; c.width = Math.max(2, Math.round(w * k)); c.height = Math.max(2, Math.round(h * k)); c.style.width = w + 'px'; c.style.height = h + 'px' }
  setClearColor(c) { this.sky = [c.r, c.g, c.b] } clear() {} clearDepth() {} compile() {} setRenderTarget() {}
  /// The fill of a colour in one of four strengths of light, at one of ten depths of mist. Made once each.
  tone(c, light, mist, own) {
    const table = c.table?.key === this.key ? c.table : c.table = Object.assign([], {key: this.key}), i = mist * TONES + light
    if (table[i]) return table[i]
    const f = mist / FOGS, l = own ? 1.1 : 0.42 + 0.98 * light / (TONES - 1), s = this.sky, v = [0, 1, 2].map(m => enc((c[m] * l * (own ? 1 : [1, 0.97, 0.9][m] * light / 3 + [0.95, 1, 1.12][m] * (1 - light / 3))) * (1 - f) + s[m] * f)); return table[i] = `rgb(${v})`
  }
  render(scene, camera) {
    const g = this.g, w = this.domElement.width, h = this.domElement.height; scene.updateMatrixWorld(); camera.updateMatrixWorld()
    const V = this.V = camera.matrixWorldInverse.elements, P = camera.projectionMatrix.elements; this.fx = P[0] * w / 2; this.fy = P[5] * h / 2; this.cx = w / 2 * (1 - (P[8] || 0)); this.cy = h / 2; this.w = w; this.h = h
    this.eye = camera.matrixWorld.elements.slice(12, 15); const s = this.sky, key = s.map(v => Math.round(v * 24)).join(); if (key !== this.key) { this.key = key; this.back = null }
    this.sideX = Math.hypot(1, w / 2 / this.fx); this.sideY = Math.hypot(1, h / 2 / this.fy); this.items.length = 0; this.count = 0
    const ax = -V[2], az = -V[10], al = Math.hypot(ax, az) || 1; this.ahead = [ax / al, az / al]
    this.heaven(scene, camera)
    if (this.land && scene.fog) { this.ground(); this.tufts() }
    for (const f of this.feet ?? []) this.shade(...f)
    scene.traverseVisible(o => { if (o.isMesh || o.isPoints) this.take(o, camera) })
    const keys = this.keys.subarray(0, this.count).sort(); let open = ''
    for (let i = keys.length - 1; i >= 0; i--) {
      const it = this.items[keys[i] % 1 * 16384 + 0.5 | 0]
      if (typeof it === 'number') { const style = this.square(it, open); open = style } else { if (open) { g.fill(); open = '' } it.draw ? it.draw() : this.solid(it) }
    }
    if (open) g.fill()
  }
  add(depth, item) { if (this.count < 16384 && depth > -50) { this.keys[this.count++] = Math.round((depth + 50) * 1024) + this.items.length / 16384; this.items.push(item) } }
  /// Sky, mist at its foot, and the sun.
  heaven(scene, camera) {
    const g = this.g, {w, h} = this, V = this.V
    if (!scene.fog) { const b = scene.background; g.fillStyle = b ? `rgb(${[b.r, b.g, b.b].map(enc)})` : '#111'; return g.fillRect(0, 0, w, h) }
    const up = Math.asin(Math.max(-1, Math.min(1, -V[6]))), s = this.sky, line = this.cy + Math.tan(up) * this.fy
    if (!this.back) { const at = (k, a) => `rgb(${s.map((v, m) => enc(v * k * (1 - a) + [0.10, 0.26, 0.62][m] * a))})`; this.back = [at(1.12, 0), at(1, 0.55), at(0.9, 0)] }
    const top = g.createLinearGradient(0, line - h * 0.9, 0, line); top.addColorStop(0, this.back[1]); top.addColorStop(1, this.back[0]); g.fillStyle = top; g.fillRect(0, 0, w, Math.max(0, Math.min(h, line + 1)))
    if (line < h) { g.fillStyle = this.back[2]; g.fillRect(0, Math.max(0, line), w, h) }
    // Two ranges of hills in the haze, and clouds that stay where they are as the eye turns.
    const yaw = Math.atan2(-V[2], -V[10]), hill = (n, c, f) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, line + 2); for (let i = 0; i <= n; i++) { const x = i / n * w; g.lineTo(x, line - f(yaw - Math.atan((x - this.cx) / this.fx)) * this.fy * 0.05) } g.lineTo(w, line + 2); g.fill() }, haze = a => `rgb(${s.map((v, m) => enc(v * (1 - a) + [0.12, 0.20, 0.34][m] * a))})`
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath()
    for (let i = 0; i < 9; i++) { let a = (i * 0.698 + i % 2 * 0.3 - yaw) % (2 * Math.PI); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; if (Math.abs(a) > 1.1) continue
      const x = this.cx - Math.tan(a) * this.fx, y = line - (0.30 + i * 7 % 5 * 0.07) * this.fy, r = (0.05 + i % 3 * 0.015) * this.fy; for (const [dx, k] of [[-1.7, 0.6], [-0.6, 1], [0.7, 0.85], [1.8, 0.5]]) { g.moveTo(x + dx * r + r * k * 1.6, y); g.ellipse(x + dx * r, y, r * k * 1.6, r * k * 0.5, 0, 0, 7) } }
    g.fill()
    if (line > -h * 0.3) { hill(24, haze(0.32), a => 2.3 + 0.9 * Math.sin(a * 3 + 1) + 0.5 * Math.sin(a * 7)); hill(24, haze(0.2), a => 1.3 + 0.8 * Math.sin(a * 4 + 3) + 0.4 * Math.sin(a * 9 + 2)) }
    const n = this.sun, z = V[2] * n.x + V[6] * n.y + V[10] * n.z
    if (z < -0.1) { g.fillStyle = 'rgba(255,248,220,0.25)'; for (const r of [0.10, 0.05]) { g.beginPath(); g.arc(this.cx + (V[0] * n.x + V[4] * n.y + V[8] * n.z) / -z * this.fx, this.cy - (V[1] * n.x + V[5] * n.y + V[9] * n.z) / -z * this.fy, r * h, 0, 7); g.fill() } }
  }
  /// Queues what a mesh is made of.
  take(o, camera) {
    if (o.isPoints) return this.dots(o)
    const m = o.material, geo = o.geometry, M = o.matrixWorld.elements
    if (m === this.flame) { if (geo.index) this.add(this.depth(M[12], M[13], M[14]), {draw: () => this.fire(M)}); return }
    if (m.isShaderMaterial || Array.isArray(m) || !geo.index) return
    if (m.isMeshBasicMaterial && m.transparent) return geo.attributes.normal ? this.gleam(o) : this.trail(o)
    const list = geo.solids ??= solids(geo.attributes.position.array, geo.attributes.color.array, geo.index.array, this.fine ?? {})
    let K; for (const b of list) {
      const [x, y, z] = b.mid, X = M[0] * x + M[4] * y + M[8] * z + M[12], Y = M[1] * x + M[5] * y + M[9] * z + M[13], Z = M[2] * x + M[6] * y + M[10] * z + M[14], d = this.sees(X, Y, Z, b.r * Math.hypot(M[0], M[1], M[2]))
      if (d !== undefined && b.r * this.fy > d * 2.4) this.add((X - this.eye[0]) * this.ahead[0] + (Z - this.eye[2]) * this.ahead[1] - Y * 0.03, {b, K: K ??= this.lens(M), d, own: m.isMeshBasicMaterial})
    }
  }
  depth(x, y, z) { const V = this.V; return -(V[2] * x + V[6] * y + V[10] * z + V[14]) }
  /// How deep in the picture a ball lies, or undefined when it is out of sight.
  sees(x, y, z, r) {
    const V = this.V, d = this.depth(x, y, z); if (d < -r || d > FAR + r) return
    const a = Math.abs(V[0] * x + V[4] * y + V[8] * z + V[12]), b = Math.abs(V[1] * x + V[5] * y + V[9] * z + V[13]); return a - d * this.w / 2 / this.fx > r * this.sideX || b - d * this.h / 2 / this.fy > r * this.sideY ? undefined : d
  }
  /// From a mesh's own space to the picture's: twelve numbers, then where the eye is and where the sun, seen from in there.
  lens(M) {
    const V = this.V, K = new Float64Array(18), [x, y, z] = this.eye, n = this.sun
    for (let c = 0; c < 4; c++) { const i = c * 4, a = M[i], b = M[i + 1], d = M[i + 2], l = a * a + b * b + d * d || 1
      for (let r = 0; r < 3; r++) K[r * 4 + c] = V[r] * a + V[r + 4] * b + V[r + 8] * d + (c > 2 ? V[r + 12] : 0)
      if (c < 3) { K[12 + c] = ((x - M[12]) * a + (y - M[13]) * b + (z - M[14]) * d) / l; K[15 + c] = (n.x * a + n.y * b + n.z * d) / Math.sqrt(l) } }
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
    const g = this.g, {p, f, n} = b, q = b.q ?? this.planes(b), at = b.at, X = this.x, Y = this.y, seen = this.seen, lit = this.lit, {fx, fy, cx, cy} = this, ex = K[12], ey = K[13], ez = K[14], sx = K[15], sy = K[16], sz = K[17]; let many = 0, used = 0, all = 0
    for (let i = 0, k = 0; k < q.length; i++, k += 4) if (q[k] * ex + q[k + 1] * ey + q[k + 2] * ez > q[k + 3]) {
      let t = 3; if (!own) { const l = (n[i * 3] * sx + n[i * 3 + 1] * sy + n[i * 3 + 2] * sz) * 2.4 + 1.34; t = l < 1 ? 0 : l < 3 ? l | 0 : 3 }
      seen[many] = at[i]; lit[many++] = t; used |= 1 << t; all += t
    }
    if (!many) return
    if (b.r * fy < d * 10) used = 1 << Math.round(all / many)   // a few dots: one fill
    const a0 = K[0], a1 = K[1], a2 = K[2], a3 = K[3], b0 = K[4], b1 = K[5], b2 = K[6], b3 = K[7], c0 = K[8], c1 = K[9], c2 = K[10], c3 = K[11]
    for (let i = 0, k = 0; k < p.length; i++, k += 3) { const x = p[k], y = p[k + 1], z = p[k + 2]; let d = -(c0 * x + c1 * y + c2 * z + c3); if (d < NEAR) d = NEAR; X[i] = cx + (a0 * x + a1 * y + a2 * z + a3) / d * fx; Y[i] = cy - (b0 * x + b1 * y + b2 * z + b3) / d * fy }
    const mist = d < 49.5 ? 0 : Math.min(FOGS, Math.round((d - 45) / 90 * FOGS))
    if (fade) g.globalAlpha = 0.25
    let under = true   // the darkest goes under all of them, so that no gap shows between two
    for (let t = 0; t < TONES; t++) if (used >> t & 1) {
      g.fillStyle = this.tone(b.c, t, mist, own); g.beginPath()
      for (let i = 0; i < many; i++) if (under || lit[i] === t) { let k = seen[i], j = f[k + 1]; const end = k + f[k]; g.moveTo(X[j], Y[j]); for (k += 2; k <= end; k++) { j = f[k]; g.lineTo(X[j], Y[j]) } }
      g.fill(); under = false
    }
    if (fade) g.globalAlpha = 1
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
  /// Tufts near the eye: always at the same places, in one fill.
  tufts() {
    const L = this.land, [ex, , ez] = this.eye, g = this.g, fx = this.ahead[0], fz = this.ahead[1], ox = Math.round((ex + fx * 9) / 1.7), oz = Math.round((ez + fz * 9) / 1.7), R = 6
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const u = ox + i, v = oz + j, n = Math.abs(Math.imul(u, 374761393) ^ Math.imul(v, 668265263)) % 997; if (n % 5 < 2) continue
      const x = (u + n % 13 / 13) * 1.7, z = (v + n % 7 / 7) * 1.7, k = Math.round((z + L.half) / 2) * 161 + Math.round((x + L.half) / 2), y = L.y[k]; if (!(y > 0.05)) continue
      const id = L.paint[0][(z + L.half >> 1) * 160 + (x + L.half >> 1)], c = L.colors[id]; if (c[1] < c[0] * 1.15) continue   // only on green ground
      const d = this.sees(x, y, z, 0.4); if (d === undefined || d < 1.2) continue
      this.add((x - ex) * fx + (z - ez) * fz + 0.05, {draw: () => { const a = this.at(x, y - 0.05, z); if (!a) return; const s = this.fy / a[2], h = (0.24 + n % 11 * 0.018) * s, w = 0.03 * s; g.fillStyle = this.tone(c.tuft ??= c.map((q, m) => q * [1.25, 1.35, 1.1][m]), 3, 0, true); g.beginPath()
        for (const b of [-1, 0, 1]) { const q = a[0] + b * w * 2; g.moveTo(q - w, a[1]); g.lineTo(q + b * h * 0.45 + (n % 3 - 1) * w, a[1] - h * (b ? 0.8 : 1)); g.lineTo(q + w, a[1]) } g.fill() }})
    }
  }
  square(it, open) {
    const g = this.g, L = this.land, V = this.V, level = it >> 16, step = 1 << level, v = it >> 8 & 255, u = it & 255, {fx, fy, cx, cy} = this, c = []
    let near = false, deep = 0
    for (let k = 0; k < 4; k++) {
      const i = u + (k === 1 || k === 2 ? step : 0), j = v + (k > 1 ? step : 0), x = i * 2 - L.half, z = j * 2 - L.half, y = L.y[j * 161 + i], d = -(V[2] * x + V[6] * y + V[10] * z + V[14])
      c.push(V[0] * x + V[4] * y + V[8] * z + V[12], V[1] * x + V[5] * y + V[9] * z + V[13], d); if (d < NEAR) near = true; deep += d / 4
    }
    let q = c
    if (near) { q = []; for (let k = 0; k < 4; k++) { const a = k * 3, b = (k + 1) % 4 * 3, da = c[a + 2], db = c[b + 2]; if (da >= NEAR) q.push(c[a], c[a + 1], da); if (da >= NEAR !== db >= NEAR) { const t = (NEAR - da) / (db - da); q.push(c[a] + (c[b] - c[a]) * t, c[a + 1] + (c[b + 1] - c[a + 1]) * t, NEAR) } } if (!q.length) return open }
    const style = this.tone(L.colors[L.paint[level][(v >> level) * (160 >> level) + (u >> level)]], 3, Math.max(0, Math.min(FOGS, Math.round((deep - 45) / 90 * FOGS))), true)
    if (style !== open) { if (open) g.fill(); g.fillStyle = style; g.beginPath() }
    const n = q.length / 3, X = this.x, Y = this.y; for (let k = 0; k < n; k++) { X[k] = cx + q[k * 3] / q[k * 3 + 2] * fx; Y[k] = cy - q[k * 3 + 1] / q[k * 3 + 2] * fy }
    let a = X[n - 1] - X[0], b = Y[n - 1] - Y[0], l = 0.7 / (Math.hypot(a, b) || 1), px = -b * l, py = a * l   // each side moves out by half a dot or more, or the sky shows between two squares
    for (let k = 0; k < n; k++) { const m = k + 1 < n ? k + 1 : 0; a = X[k] - X[m]; b = Y[k] - Y[m]; l = 0.7 / (Math.hypot(a, b) || 1); const nx = -b * l, ny = a * l; if (k) g.lineTo(X[k] + px + nx, Y[k] + py + ny); else g.moveTo(X[k] + px + nx, Y[k] + py + ny); px = nx; py = ny }
    return style
  }
  at(x, y, z) { const V = this.V, d = this.depth(x, y, z); return d < NEAR ? null : [this.cx + (V[0] * x + V[4] * y + V[8] * z + V[12]) / d * this.fx, this.cy - (V[1] * x + V[5] * y + V[9] * z + V[13]) / d * this.fy, d] }
  fire(M) {
    const a = this.at(M[12], M[13] - 0.2, M[14]); if (!a) return; const g = this.g, k = this.fy / a[2], tall = Math.hypot(M[4], M[5], M[6]), wide = Math.hypot(M[0], M[1], M[2])
    for (const [c, s] of [['#e8641e', 1], ['#ffa02c', 0.68], ['#ffe9a0', 0.38]]) { const w = 0.42 * s * wide * k, h = 1.15 * s * tall * k; g.fillStyle = c; g.beginPath(); g.moveTo(a[0], a[1] - h); g.bezierCurveTo(a[0] + w * 0.4, a[1] - h * 0.6, a[0] + w * 1.4, a[1] - h * 0.2, a[0], a[1]); g.bezierCurveTo(a[0] - w * 1.4, a[1] - h * 0.2, a[0] - w * 0.4, a[1] - h * 0.6, a[0], a[1] - h); g.fill() }
  }
  /// Light: the faces that look at the eye, added to what is behind.
  gleam(o) {
    const M = o.matrixWorld.elements, geo = o.geometry, d = this.depth(M[12], M[13], M[14]); if (d < -3) return
    this.add(d - 0.5, {draw: () => {
      const {p, idx, tone} = geo.core ??= core(geo), g = this.g, n = p.length / 3, X = n > 512 ? geo.px ??= new Float64Array(n) : this.x, Y = n > 512 ? geo.py ??= new Float64Array(n) : this.y
      for (let i = 0; i < n; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], a = this.at(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]); if (!a) return; X[i] = a[0]; Y[i] = a[1] }
      g.globalCompositeOperation = 'lighter'; g.fillStyle = tone; g.beginPath()
      for (let k = 0; k < idx.length; k += 3) { const a = idx[k], b = idx[k + 1], e = idx[k + 2]; if ((X[b] - X[a]) * (Y[e] - Y[a]) - (Y[b] - Y[a]) * (X[e] - X[a]) < 0) { g.moveTo(X[a], Y[a]); g.lineTo(X[b], Y[b]); g.lineTo(X[e], Y[e]) } }
      g.fill(); g.globalCompositeOperation = 'source-over'
    }})
  }
  trail(o) {
    const n = o.geometry.drawRange.count / 6 + 1, p = o.geometry.attributes.position.array; if (!(n > 1) || n > 20) return
    this.add(this.depth(p[0], p[1], p[2]) - 0.6, {draw: () => { const g = this.g, side = k => { const r = []; for (let i = 0; i < n; i++) { const a = this.at(p[i * 6 + k], p[i * 6 + k + 1], p[i * 6 + k + 2]); if (a) r.push(a) } return r }, line = [...side(0), ...side(3).reverse()]; if (line.length < 3) return
      g.fillStyle = 'rgba(255,248,230,0.38)'; g.beginPath(); line.forEach((a, i) => i ? g.lineTo(a[0], a[1]) : g.moveTo(a[0], a[1])); g.fill() }})
  }
  dots(o) {
    const n = o.geometry.drawRange.count, p = o.geometry.attributes.position.array, c = o.geometry.attributes.color.array; if (!Number.isFinite(n)) return
    for (let i = 0; i < n; i++) { const a = this.at(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); if (a) this.add(a[2], {draw: () => { const r = Math.max(1.5, 0.07 * this.fy / a[2]); this.g.fillStyle = `rgb(${[enc(c[i * 3]), enc(c[i * 3 + 1]), enc(c[i * 3 + 2])]})`; this.g.fillRect(a[0] - r / 2, a[1] - r / 2, r, r) }}) }
  }
  /// The dark under everyone's feet.
  shade(x, y, z, r) { this.add((x - this.eye[0]) * this.ahead[0] + (z - this.eye[2]) * this.ahead[1] + 0.5, {draw: () => { const g = this.g, a = this.at(x, y + 0.03, z); if (!a) return; const k = this.fx / a[2] * r, tilt = Math.min(1, Math.max(0.12, (this.eye[1] - y) / Math.hypot(this.eye[0] - x, this.eye[2] - z, 1))); g.fillStyle = 'rgba(20,24,30,0.34)'; g.beginPath(); g.ellipse(a[0], a[1], k, k * Math.min(1, tilt), 0, 0, 7); g.fill() }}) }
}
/// Reads a land from bake.cjs: the heights and colours of its ground, and the solids on it.
function readLand(buf) {
  const r = reader(buf), y = new Float32Array(161 * 161); for (let i = 0; i < y.length; i++) y[i] = r.i16() / 128
  const colors = r.colors(), paint = [160, 80, 40].map(n => r.bytes(n * n)), blocks = Array.from({length: 400}, () => []), half = 160, clamp = c => Math.max(0, Math.min(19, Math.floor((c + half) / 16)))
  for (let n = r.i16(); n--;) { const s = r.solid(colors, 64); blocks[clamp(s.mid[2]) * 20 + clamp(s.mid[0])].push(s) }
  const mids = new Float32Array(400), reach = new Float32Array(400); for (let b = 0; b < 400; b++) { let lo = 9e9, hi = -9e9; for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) { const h = y[((b / 20 | 0) * 8 + j) * 161 + b % 20 * 8 + i]; lo = Math.min(lo, h); hi = Math.max(hi, h) } let top = 0; for (const s of blocks[b]) top = Math.max(top, Math.abs(s.mid[1] - (lo + hi) / 2) + s.r, Math.hypot(s.mid[0] - (b % 20 * 16 - 152), s.mid[2] - ((b / 20 | 0) * 16 - 152)) + s.r); mids[b] = (lo + hi) / 2; reach[b] = Math.hypot(11.4, Math.max((hi - lo) / 2, top)) }
  return {y, colors, paint, blocks, half, mids, reach}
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
function readBodies(buf) {
  const r = reader(buf), colors = r.colors(), all = new Map(), list = () => Array.from({length: r.i16()}, () => r.solid(colors, 2048))
  for (let n = r.i16(); n--;) { const key = r.i16(), parts = Array.from({length: r.u8()}, list); all.set(key, {parts, still: list()}) }
  return all
}
/// Puts back the memory the rules had after making every land and body, which takes this browser minutes: pages of 4 KB, each behind its number.
function thaw(W, buf) {
  const v = new DataView(buf), need = v.getUint32(0, true) - W.memory.grow(0); if (need > 0) W.memory.grow(need)
  const size = W.memory.grow(0) * 65536, all = new Uint8Array(W.memory.buffer), from = new Uint8Array(buf); all.fill(0, 0, size);   // growing by nothing tells the size, and takes the old buffer away
  for (let at = 4; at < buf.byteLength; at += 4100) all.set(from.subarray(at + 4, at + 4100), v.getUint32(at, true) * 4096)
}
Object.assign(globalThis, {Painter, readLand, readBodies, thaw}); if (typeof module !== 'undefined') module.exports = {solids, readLand, readBodies, thaw}
}
