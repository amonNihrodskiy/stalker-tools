// Decode the top mip level. Map alpha is a game overlay mask.
function dds(buffer, opaque = false, limit = Infinity) {
  const view = new DataView(buffer),
    u = (i) => view.getUint32(i, true),
    w = u(16),
    h = u(12)
  check(
    u(0) === 0x20534444 && w > 0 && h > 0 && w <= 8192 && h <= 8192 && w * h <= 16777216,
    'Некорректный DDS',
  )
  // Skip large top levels when the file already contains smaller DXT mipmaps.
  const code = String.fromCharCode(...new Uint8Array(buffer, 84, 4))
  let offset = 128,
    width = w,
    height = h
  if (u(80) & 4 && ['DXT1', 'DXT3', 'DXT5'].includes(code)) {
    for (let i = 1; i < u(28) && Math.max(width, height) > limit && Math.max(width, height) > 1; i++) {
      offset += Math.ceil(width / 4) * Math.ceil(height / 4) * (code === 'DXT1' ? 8 : 16)
      width = Math.max(1, width >> 1)
      height = Math.max(1, height >> 1)
    }
  }
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const context = out.getContext('2d'),
    pixels = context.createImageData(width, height),
    p = pixels.data
  if (!(u(80) & 4)) {
    check(u(88) === 32, 'Ожидается 32-битная текстура DDS')
    const order = [92, 96, 100, 104].map((i) => [255, 65280, 16711680, 4278190080].indexOf(u(i)))
    check(
      order.slice(0, 3).every((x) => x >= 0),
      'Неизвестная маска DDS',
    )
    for (let i = 0; i < width * height * 4; i += 4)
      for (let j = 0; j < 4; j++)
        p[i + j] = order[j] < 0 || (opaque && j === 3) ? 255 : view.getUint8(128 + i + order[j])
  } else {
    check(['DXT1', 'DXT3', 'DXT5'].includes(code), 'Не поддерживается DDS ' + code)
    const rgb = (n) => [((n >> 11) * 255) / 31, (((n >> 5) & 63) * 255) / 63, ((n & 31) * 255) / 31, 255]
    for (let y = 0; y < height; y += 4)
      for (let x = 0; x < width; x += 4) {
        const start = offset
        if (code !== 'DXT1') offset += 8
        const a = view.getUint16(offset, true),
          b = view.getUint16(offset + 2, true),
          indices = u(offset + 4)
        offset += 8
        const colors = [rgb(a), rgb(b)]
        const mix = (t) => colors[0].map((c, i) => c * (1 - t) + colors[1][i] * t)
        if (a > b || code !== 'DXT1') colors.push(mix(1 / 3), mix(2 / 3))
        else colors.push(mix(0.5), [0, 0, 0, 0])
        const alphas = [view.getUint8(start), view.getUint8(start + 1)]
        if (code === 'DXT5') {
          const n = alphas[0] > alphas[1] ? 7 : 5
          for (let i = 1; i < n; i++) alphas.push(((n - i) * alphas[0] + i * alphas[1]) / n)
          alphas.push(0, 255)
        }
        for (let i = 0; i < 16; i++) {
          const X = x + (i % 4),
            Y = y + (i >> 2)
          if (X >= width || Y >= height) continue
          const at = (Y * width + X) * 4,
            color = colors[(indices >>> (i * 2)) & 3]
          p.set(color, at)
          if (opaque) p[at + 3] = 255
          else if (code === 'DXT3') p[at + 3] = ((view.getUint8(start + (i >> 1)) >> ((i % 2) * 4)) & 15) * 17
          else if (code === 'DXT5')
            p[at + 3] = alphas[(view.getUint16(start + 2 + ((i * 3) >> 3), true) >> (i * 3) % 8) & 7]
        }
      }
  }
  context.putImageData(pixels, 0, 0)
  return out
}
function ogf(buffer) {
  const v = new DataView(buffer),
    u = (i) => v.getUint32(i, true)
  function chunks([start, end]) {
    const map = new Map()
    for (let i = start; i < end; ) {
      const id = u(i),
        next = i + 8 + u(i + 4)
      check(next <= end, 'Повреждённый блок OGF')
      map.set(id, [i + 8, next])
      i = next
    }
    return map
  }
  const parts = []
  function parseMesh(range, depth) {
    check(depth < 8, 'Слишком много вложенных моделей')
    const c = chunks(range)
    check(c.has(1) && v.getUint8(c.get(1)[0]) === 4, 'Поддерживается OGF v4')
    if (c.has(9)) for (const child of chunks(c.get(9)).values()) parseMesh(child, depth + 1)
    if (!c.has(3) || !c.has(4)) return
    const [s, end] = c.get(3),
      count = u(s + 4),
      stride = (end - s - 8) / count
    // Position and UV byte offsets for static FVF and 1/2/3/4 bone vertex layouts.
    const layout = { 32: [0, 24], 60: [0, 48], 64: [4, 56], 70: [6, 62], 76: [8, 68] }[stride]
    check(layout && count <= 1000000, 'Неизвестный формат вершин OGF · ' + stride)
    const vertices = new Float32Array(count * 5)
    for (let i = 0; i < count; i++)
      for (let j = 0; j < 5; j++) {
        const off = j < 3 ? layout[0] + 4 * j : layout[1] + 4 * (j - 3)
        vertices[i * 5 + j] = v.getFloat32(s + 8 + i * stride + off, true)
        check(Number.isFinite(vertices[i * 5 + j]), 'Ошибка координат OGF')
      }
    const [p, limit] = c.get(4)
    let n = u(p),
      first = 0
    if (c.has(6)) {
      const [sw, stop] = c.get(6)
      if (stop - sw >= 28 && u(sw + 16)) {
        first = u(sw + 20)
        n = v.getUint16(sw + 24, true) * 3
      }
    }
    check(p + 4 + (first + n) * 2 <= limit && n % 3 === 0, 'Ошибка индексов OGF')
    const indices = new Uint16Array(n)
    for (let i = 0; i < n; i++) {
      indices[i] = v.getUint16(p + 4 + 2 * (first + i), true)
      check(indices[i] < count, 'Индекс вне модели')
    }
    let texture = ''
    if (c.has(2)) {
      const [a, b] = c.get(2)
      texture = new TextDecoder('windows-1251').decode(new Uint8Array(buffer, a, b - a)).split('\0')[0]
    }
    parts.push({ vertices, indices, texture })
  }
  parseMesh([0, buffer.byteLength], 0)
  check(parts.length, 'В OGF нет встроенной геометрии')
  return parts
}
// Some stash OGF files contain only the transparent interaction volume.
function ghostPart(p) {
  return modelKey(p.texture).replace(/\.dds$/, '') === 'glow/glow_ghost'
}
async function displayMesh(name) {
  const current = catalog
  const path = modelKey(name)
  const load = async (key) => ogf(await cachedResource('meshes/' + key + '.ogf'))
  const parts = await load(path)
  const visible = parts.filter((p) => !ghostPart(p))
  if (visible.length) return { parts: visible }
  const paired = path.replace(/_case$/, '')
  if (paired !== path && current === catalog) {
    try {
      const alternatives = (await load(paired)).filter((p) => !ghostPart(p))
      if (alternatives.length) return { parts: alternatives, paired }
    } catch {}
  }
  return { parts, proxy: true }
}
let previewId = 0,
  releaseModel
async function showModel(name) {
  const token = ++previewId
  $('mesh').hidden = true
  $('modelNote').textContent = ''
  try {
    const { parts, proxy, paired } = await displayMesh(name)
    const missing = []
    for (const p of parts) {
      if (token !== previewId) return
      if (proxy) continue
      try {
        p.image = await cachedResource('textures/' + p.texture.replace(/\.dds$/i, '') + '.dds', dds)
      } catch {
        missing.push(p.texture || 'без материала')
      }
    }
    if (token !== previewId) return
    releaseModel?.()
    releaseModel = renderMesh($('mesh'), parts)
    $('preview').hidden = false
    $('mesh').hidden = false
    $('modelNote').textContent =
      (proxy
        ? 'Служебный объём тайника. В файле нет видимой модели.'
        : paired
          ? 'Для просмотра использована парная модель ' + paired + '.ogf'
          : 'Тяните для вращения, колесо для приближения.') +
      (missing.length ? ' Без текстуры — ' + missing.join(', ') : '')
  } catch (err) {
    if (token === previewId) $('preview').hidden = true
  }
}
function renderMesh(canvas, parts, thumbnail = false, sideView = false) {
  const gl = canvas.getContext('webgl2', { antialias: true })
  check(gl, 'Для просмотра нужен WebGL 2')
  const program = gl.createProgram()
  function shader(type, code) {
    const obj = gl.createShader(type)
    gl.shaderSource(obj, '#version 300 es\n' + code)
    gl.compileShader(obj)
    check(gl.getShaderParameter(obj, gl.COMPILE_STATUS), gl.getShaderInfoLog(obj))
    gl.attachShader(program, obj)
    gl.deleteShader(obj)
  }
  shader(
    gl.VERTEX_SHADER,
    `
 layout(location=0) in vec3 pos;
 layout(location=1) in vec2 uv;
 uniform float aspect;
 uniform vec3 center;
 uniform vec3 camera;
 out vec2 tex;
 out vec3 point;
 void main(){
  vec3 v=(pos-center)*camera.z;
  float a=camera.x,b=camera.y;
  v.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*v.xz;
  v.yz=mat2(cos(b),sin(b),-sin(b),cos(b))*v.yz;
  point=v;tex=uv;
  gl_Position=vec4(v.x*aspect,v.y,-v.z*0.1,1.);
 }`,
  )
  shader(
    gl.FRAGMENT_SHADER,
    `
 precision highp float;
 in vec2 tex;
 in vec3 point;
 uniform sampler2D material;
 out vec4 color;
 void main(){
  vec4 base=texture(material,tex);
  if(base.a<0.15)discard;
  vec3 n=normalize(cross(dFdx(point),dFdy(point)));
  color=vec4(base.rgb*(0.52+0.65*abs(dot(n,normalize(vec3(0.4,0.6,1.))))),1.);
 }`,
  )
  gl.linkProgram(program)
  check(gl.getProgramParameter(program, gl.LINK_STATUS), 'Ошибка WebGL')
  gl.useProgram(program)
  const min = [Infinity, Infinity, Infinity],
    max = min.map((x) => -x)
  const resources = []
  for (const p of parts) {
    p.vao = gl.createVertexArray()
    gl.bindVertexArray(p.vao)
    for (const [target, data] of [
      [gl.ARRAY_BUFFER, p.vertices],
      [gl.ELEMENT_ARRAY_BUFFER, p.indices],
    ]) {
      const b = gl.createBuffer()
      gl.bindBuffer(target, b)
      gl.bufferData(target, data, gl.STATIC_DRAW)
      resources.push(() => gl.deleteBuffer(b))
    }
    for (let j = 0; j < 2; j++) {
      gl.enableVertexAttribArray(j)
      gl.vertexAttribPointer(j, j ? 2 : 3, gl.FLOAT, false, 20, j ? 12 : 0)
    }
    p.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, p.tex)
    if (p.image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p.image)
    else
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([180, 180, 170, 255]),
      )
    gl.generateMipmap(gl.TEXTURE_2D)
    for (let i = 0; i < p.vertices.length; i += 5)
      for (let j = 0; j < 3; j++) {
        min[j] = Math.min(min[j], p.vertices[i + j])
        max[j] = Math.max(max[j], p.vertices[i + j])
      }
  }
  gl.uniform3fv(
    gl.getUniformLocation(program, 'center'),
    min.map((x, i) => (x + max[i]) / 2),
  )
  gl.uniform1f(gl.getUniformLocation(program, 'aspect'), canvas.height / canvas.width)
  const extents = min.map((x, i) => max[i] - x)
  let yaw = Math.PI + (sideView && extents[2] > extents[0] ? 1.1 : thumbnail ? (extents[2] > extents[0] ? 1.05 : 0.55) : 0.25),
    pitch = thumbnail ? 0.34 : 0.08,
    size = thumbnail ? 1.98 / Math.hypot(...extents) : 1.8 / Math.max(...extents)
  function redraw() {
    gl.enable(gl.DEPTH_TEST)
    if (thumbnail) gl.clearColor(0, 0, 0, 0)
    else if (document.documentElement.classList.contains('light')) gl.clearColor(0.906, 0.929, 0.898, 1)
    else gl.clearColor(0.08, 0.11, 0.1, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.uniform3f(gl.getUniformLocation(program, 'camera'), yaw, pitch, size)
    for (const p of parts) {
      gl.bindVertexArray(p.vao)
      gl.bindTexture(gl.TEXTURE_2D, p.tex)
      gl.drawElements(gl.TRIANGLES, p.indices.length, gl.UNSIGNED_SHORT, 0)
    }
  }
  canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId)
  canvas.onpointermove = (e) => {
    if (e.buttons) {
      yaw -= e.movementX * 0.012
      pitch += e.movementY * 0.012
      redraw()
    }
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    size *= e.deltaY < 0 ? 1.12 : 0.89
    redraw()
  }
  redraw()
  return () => {
    for (const p of parts) {
      gl.deleteVertexArray(p.vao)
      gl.deleteTexture(p.tex)
    }
    resources.forEach((fn) => fn())
    gl.deleteProgram(program)
    canvas.onpointermove = canvas.onwheel = null
  }
}
$('properties').onclose = () => {
  previewId++
  releaseModel?.()
  releaseModel = null
}
