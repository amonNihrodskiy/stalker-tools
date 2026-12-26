// Only test triangles near the player, even on levels with very large terrain tiles.
function groundWalker(T, meshes) {
  const eye = 1.7,
    step = 0.43,
    radius = 0.24
  const down = new T.Vector3(0, -1, 0),
    up = new T.Vector3(0, 1, 0)
  const ray = new T.Raycaster()
  const origin = new T.Vector3(),
    probe = new T.Vector3()
  const local = new T.BufferGeometry()
  local.setAttribute('position', meshes[0].geometry.attributes.position)
  const floor = new T.Mesh(local, meshes[0].material)
  let center
  function collect(p) {
    if (center && Math.abs(p.x - center.x) < 3 && Math.abs(p.z - center.z) < 3) return
    center = p.clone()
    const ids = [],
      v = local.attributes.position.array
    for (const mesh of meshes) {
      const { boundingBox: b, index } = mesh.geometry
      if (b.max.x < p.x - 5 || b.min.x > p.x + 5 || b.max.z < p.z - 5 || b.min.z > p.z + 5) continue
      const f = index.array
      for (let i = 0; i < f.length; i += 3) {
        const a = f[i] * 3,
          b = f[i + 1] * 3,
          c = f[i + 2] * 3
        if (
          Math.max(v[a], v[b], v[c]) < p.x - 5 ||
          Math.min(v[a], v[b], v[c]) > p.x + 5 ||
          Math.max(v[a + 2], v[b + 2], v[c + 2]) < p.z - 5 ||
          Math.min(v[a + 2], v[b + 2], v[c + 2]) > p.z + 5
        )
          continue
        ids.push(f[i], f[i + 1], f[i + 2])
      }
    }
    local.setIndex(ids)
    local.boundingSphere = new T.Sphere(p.clone(), Infinity)
  }
  function hit(p, dir, far) {
    ray.set(p, dir)
    ray.far = far
    return ray.intersectObject(floor, false)[0]
  }
  function land(p, initial) {
    collect(p)
    origin.copy(p)
    if (!initial) origin.y += step - eye
    const h = hit(origin, down, initial ? Infinity : step + 1.2)
    if (!h || Math.abs(h.face.normal.y) < 0.61) return false
    origin.copy(h.point)
    origin.y += 0.03
    if (hit(origin, up, eye + 0.09)) return false
    p.y = h.point.y + eye
    return true
  }
  const delta = new T.Vector3()
  function advance(p, x, z) {
    const d = Math.hypot(x, z)
    if (!d) return false
    collect(p)
    delta.set(x / d, 0, z / d)
    for (const y of [step, 0.98, eye]) {
      origin.copy(p)
      origin.y += y - eye
      const wall = hit(origin, delta, d + radius)
      if (wall && wall.distance > 0.0001 && Math.abs(wall.face.normal.y) < 0.61) return false
    }
    probe.copy(p)
    probe.x += x
    probe.z += z
    if (!land(probe, false)) return false
    p.copy(probe)
    return true
  }
  return {
    clearSegment(p, dir, length) {
      collect(p)
      return !hit(p, dir, length)
    },
    surface(p, above = 1, below = 5) {
      collect(p)
      origin.copy(p)
      origin.y += above
      ray.set(origin, down)
      ray.far = above + below
      return ray
        .intersectObject(floor, false)
        .filter((h) => Math.abs(h.face.normal.y) > 0.55)
        .sort((a, b) => Math.abs(a.point.y - p.y) - Math.abs(b.point.y - p.y))[0]
    },
    clearance(p) {
      collect(p)
      return Math.max(0, (hit(p, up, 1.2)?.distance ?? 1.2) - 0.1)
    },
    snap: (p) => land(p, true),
    move(p, yaw, right, forward, distance) {
      const length = Math.hypot(right, forward)
      if (!length || !distance) return
      const steps = Math.ceil(distance / 0.16),
        k = distance / length / steps
      const x = (right * Math.cos(yaw) - forward * Math.sin(yaw)) * k
      const z = (-right * Math.sin(yaw) - forward * Math.cos(yaw)) * k
      for (let i = 0; i < steps; i++) if (!advance(p, x, z) && !advance(p, x, 0) && !advance(p, 0, z)) break
    },
  }
}
if (typeof module !== 'undefined') module.exports = groundWalker
