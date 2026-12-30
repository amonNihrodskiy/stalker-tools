// Static editor silhouettes in a unit sphere. One shared geometry per family.
function anomalyPreview(T, resources) {
  const cache = new Map()
  const wire = new T.BufferGeometry()
  const loops = []
  for (let axis = 0; axis < 3; axis++)
    for (let i = 0; i < 48; i++)
      for (const j of [i, i + 1]) {
        const a = (j * Math.PI) / 24,
          point = [Math.cos(a), Math.sin(a)]
        point.splice(axis, 0, 0)
        loops.push(...point)
      }
  wire.setAttribute('position', new T.Float32BufferAttribute(loops, 3))
  const frame = new T.EdgesGeometry(new T.BoxGeometry(2, 2, 2))
  const arrow = new T.BufferGeometry()
  arrow.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [
        -0.055, 0.06, 0, 0.055, 0.06, 0, 0.055, 0.06, 0.85, -0.055, 0.06, 0, 0.055, 0.06, 0.85, -0.055, 0.06,
        0.85, -0.21, 0.06, 0.8, 0.21, 0.06, 0.8, 0, 0.06, 1.22,
      ],
      3,
    ),
  )
  const gold = new T.MeshBasicMaterial({ color: 0xffca41, side: T.DoubleSide })
  resources.push(frame, wire, arrow, gold)
  function build(type) {
    const accent = new T.Color(anomalySigns[type][1])
    const white = accent.clone().lerp(new T.Color(0xffffff), 0.8)
    const positions = [],
      colors = []
    function triangle(a, b, c, color) {
      positions.push(...a, ...b, ...c)
      for (let i = 0; i < 3; i++) colors.push(color.r, color.g, color.b)
    }
    function strand(count, path, width, color = accent) {
      let prev
      for (let i = 0; i <= count; i++) {
        const t = i / count,
          [x, y, z] = path(t),
          radius = typeof width === 'function' ? width(t) : width
        const section = [
          [x + radius, y, z],
          [x - radius, y, z],
          [x, y + radius, z + radius],
          [x, y - radius, z - radius],
        ]
        if (prev)
          for (let j = 0; j < 4; j += 2) {
            triangle(prev[j], prev[j + 1], section[j], color)
            triangle(section[j], section[j + 1], prev[j + 1], color)
          }
        prev = section
      }
    }
    function polar(a, r, y) {
      return [r * Math.cos(a), y, r * Math.sin(a)]
    }
    function speck([x, y, z], s, color) {
      const top = [x, y + s, z],
        bottom = [x, y - s, z]
      for (let i = 0; i < 4; i++) {
        const point = (j) => [x + s * Math.cos((j * Math.PI) / 2), y, z + s * Math.sin((j * Math.PI) / 2)]
        triangle(top, point(i), point(i + 1), color)
        triangle(bottom, point(i), point(i + 1), color)
      }
    }
    let seed = 1432
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    if (['electric', 'electricBall', 'emi', 'psychic'].includes(type)) {
      for (let i = 0; i < 12; i++) {
        const a = i * 2.4
        strand(
          11,
          (t) => polar(a + (random() - 0.5) * 0.32, 0.83 * t, 0.36 * (1 - t) + 0.21 * (random() - 0.5)),
          0.012,
          i % 2 ? white : accent,
        )
      }
      speck([0, 0.36, 0], 0.09, white)
    } else if (['heat', 'camp', 'fireball', 'heatField', 'firetube', 'steam'].includes(type)) {
      for (let i = 0; i < 19; i++) {
        const a = i * 2.4,
          r = 0.46 * random(),
          h = 0.87 - r
        strand(
          10,
          (t) => polar(a + t * 1.7, r * (1 - 0.7 * t) + 0.07 * Math.sin(5 * t), 0.02 + h * t),
          (t) => 0.105 * (1 - t),
          i % 3 ? accent : new T.Color(0xffdd69),
        )
      }
    } else if (type === 'teleport') {
      for (let i = 0; i < 4; i++)
        strand(
          64,
          (t) => {
            const a = 2 * Math.PI * t,
              r = 0.52 + i * 0.045
            return [r * Math.cos(a), 0.19 + r * Math.sin(a), 0.09 * Math.sin(3 * a + i)]
          },
          0.015,
          i === 0 ? white : accent,
        )
    } else if (['acid', 'acidField', 'acidBall', 'chemical', 'radiation', 'mine', 'staticMine'].includes(type)) {
      for (let i = 0; i < 4; i++)
        strand(
          56,
          (t) => polar(t * 2 * Math.PI, 0.27 + i * 0.15 + 0.045 * Math.sin(t * 31.416), 0.035),
          0.018,
        )
      for (let i = 0; i < 28; i++)
        speck(
          polar(i * 2.4, random() * 0.72, 0.05 + 0.34 * random()),
          0.018 + 0.041 * random(),
          i % 3 ? accent : white,
        )
    } else if (type === 'fuzz') {
      for (let i = 0; i < 28; i++) {
        const length = 0.45 + random() * 0.75
        strand(8, (t) => polar(i * 2.4, 0.38 + 0.05 * Math.sin(t * 7 + i), 0.62 - length * t), 0.009)
      }
    } else {
      const up = type === 'spring' || type === 'zero'
      for (let i = 0; i < 3; i++)
        strand(
          56,
          (t) => polar(i * 2.094 + t * 10, 0.15 + 0.56 * (up ? 1 - t : t), 0.04 + 0.64 * t),
          0.018,
          i === 1 ? white : accent,
        )
      for (let i = 0; i < 36; i++)
        speck(polar(i * 2.4, 0.3 + random() * 0.39, random() * 0.65), 0.012 + random() * 0.034, accent)
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    const material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d'),
      halo = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    halo.addColorStop(0, '#ffffffcc')
    halo.addColorStop(0.33, '#ffffff55')
    halo.addColorStop(1, '#ffffff00')
    ctx.fillStyle = halo
    ctx.fillRect(0, 0, 128, 128)
    const texture = new T.CanvasTexture(canvas)
    const glow = new T.SpriteMaterial({
      map: texture,
      color: accent,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
    resources.push(geometry, material, texture, glow)
    return { geometry, material, glow }
  }
  return (shape, type, round, line, chosen) => {
    if (!cache.has(type)) cache.set(type, build(type))
    const { geometry, material, glow } = cache.get(type)
    const block = new T.Group()
    if (!round) block.scale.setScalar(0.5)
    const light = new T.Sprite(glow)
    light.position.y = 0.24
    light.scale.setScalar(1.55)
    block.add(new T.LineSegments(frame, line), new T.Mesh(geometry, material), light, new T.Mesh(arrow, gold))
    if (round && chosen) block.add(new T.LineSegments(wire, line))
    shape.add(block)
  }
}
