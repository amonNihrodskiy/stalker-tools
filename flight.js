// Isolate the flight camera and GPU resources from the 2D editor.
;(() => {
  const dialog = $('flight'),
    view = $('flightView'),
    hud = $('flightHud'),
    status = $('flightStatus')
  let library,
    worker,
    dispose,
    serial = 0
  function engine() {
    if (!library)
      library = new Promise((resolve, reject) => {
        const s = document.createElement('script')
        s.src = 'vendor/three.min.js'
        s.onload = () => resolve(window.THREE)
        s.onerror = () => {
          library = null
          reject(Error('Не загружен модуль 3D'))
        }
        document.head.append(s)
      })
    return library
  }
  function close() {
    serial++
    worker?.terminate()
    dispose?.()
    dispose = null
    if (dialog.open) dialog.close()
  }
  dialog.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  $('flightClose').onclick = close
  $('flightFile').onclick = () => $('cformFile').click()
  $('cformFile').onchange = (e) => {
    const file = new Map([...e.target.files].map((f) => [f.name.toLowerCase(), f]))
    e.target.value = ''
    if (file.size) open(file)
  }
  $('flightOpen').onclick = () => {
    if (!graphical || tab !== 'alife') {
      const row = current
      graphical = true
      showTab('alife')
      if (graphical && row && tab === 'alife') focusMapItem(visible.find((it) => it.r === row))
    }
    if (graphical) open()
  }
  async function geometry(file, level) {
    const read = (name) => (file ? file.get(name)?.arrayBuffer() : asset('levels/' + level + '/' + name))
    if (!file || (file.has('level') && file.has('level.geomx'))) {
      try {
        const geomx = await read('level.geomx')
        return { level: await read('level'), geomx }
      } catch (e) {
        if (file) throw e
      }
    }
    if (file && !file.has('level.cform'))
      throw Error('Выберите level.cform или сразу два файла — level и level.geomx')
    return read('level.cform')
  }
  async function open(file) {
    const id = ++serial,
      level = file ? null : $('location').value
    const path = 'levels/' + level + '/level.cform'
    $('flightName').textContent = file
      ? file.has('level.geomx')
        ? 'level + level.geomx'
        : 'level.cform'
      : $('location').selectedOptions[0].text + ' · 3D'
    $('flightPick').hidden = true
    $('flightCoords').textContent = ''
    for (const b of dialog.querySelectorAll('header button')) b.disabled = b.id !== 'flightClose'
    status.textContent = 'Чтение геометрии…'
    dialog.showModal()
    hud.focus()
    try {
      const [T, data] = await Promise.all([engine(), geometry(file, level)])
      if (id !== serial) return
      status.textContent = 'Подготовка участков карты…'
      function parseScene(input) {
        if (location.protocol === 'file:') return decodeCform(input)
        return new Promise((resolve, reject) => {
          const job = (worker = new Worker('cform.js'))
          job.onmessage = (e) => {
            job.terminate()
            if (e.data.error) reject(Error(e.data.error))
            else resolve(e.data)
          }
          job.onerror = () => {
            job.terminate()
            reject(Error('Не удалось прочитать геометрию'))
          }
          job.postMessage(input, input.geomx ? [input.level, input.geomx] : [input])
        })
      }
      let result
      try {
        result = await parseScene(data)
      } catch (e) {
        if (!data.geomx || id !== serial || (file && !file.has('level.cform'))) throw e
        const fallback = await (file ? file.get('level.cform').arrayBuffer() : asset(path))
        if (id !== serial) return
        result = await parseScene(fallback)
      }
      if (id !== serial) return
      status.textContent = ''
      start(T, result, level, id)
    } catch (e) {
      if (id === serial) status.textContent = (file ? '' : path + '\n') + e.message
    }
  }
  // Tiled fine detail remains available with a standalone collision file.
  function surface(T, stone) {
    const c = document.createElement('canvas')
    c.width = c.height = 512
    const ctx = c.getContext('2d'),
      img = ctx.createImageData(512, 512)
    let seed = 819
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const field = new Float32Array(512 * 512)
    for (let n = 4; n <= 512; n *= 2) {
      const samples = Float32Array.from({ length: n * n }, () => rand() - 0.5)
      const at = (x, y) => samples[(x % n) + (y % n) * n]
      for (let y = 0; y < 512; y++)
        for (let x = 0; x < 512; x++) {
          const u = (x * n) / 512,
            v = (y * n) / 512,
            i = Math.floor(u),
            j = Math.floor(v),
            a = u - i,
            b = v - j
          field[y * 512 + x] +=
            ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) +
              (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) *
            (n >= 128 ? 48 : 23)
        }
    }
    for (let i = 0; i < field.length; i++) {
      const x = i % 512,
        y = i >> 9
      const d = field[i],
        joint = stone && ((x + Math.floor(y / 128) * 128) % 256 < 2 || y % 128 < 2)
      const base = stone ? [146, 140, 128] : [119, 122, 78]
      for (let j = 0; j < 3; j++) img.data[i * 4 + j] = base[j] + d - (joint ? 46 : 0)
      img.data[i * 4 + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
    const tex = new T.CanvasTexture(c)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    return tex
  }
  function landscape(T, scene, data) {
    const positions = new T.BufferAttribute(data.positions, 3)
    const kinds = new T.BufferAttribute(data.materials || new Uint8Array(positions.count), 1)
    const uniforms = {
      turf: { value: surface(T, false) },
      stone: { value: surface(T, true) },
      atlas: { value: null },
      hasMap: { value: false },
      bounds: { value: new T.Vector4() },
      detail: { value: true },
      mist: { value: 390 },
    }
    const mat = new T.ShaderMaterial({
      uniforms,
      side: T.DoubleSide,
      vertexShader: `varying vec3 p; attribute float surfaceKind; varying float kind;
    void main(){kind=surfaceKind;p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 p; varying float kind;
   uniform sampler2D turf,stone,atlas;
   uniform vec4 bounds;
   uniform bool hasMap,detail;
   uniform float mist;
   void main(){
    vec3 n=normalize(cross(dFdx(p),dFdy(p)));
    float up=smoothstep(.48,.92,n.y);
    vec2 uv=(p.xz*vec2(1.,-1.)-bounds.xy)/max(bounds.zw,vec2(.01));
    vec3 grass=texture2D(turf,p.xz*.22).rgb*.58+texture2D(turf,p.zx*.047).rgb*.42;
    grass*=.8+.35*texture2D(turf,p.xz*.009).g;
    if(hasMap && all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)))){
      vec3 aerial=texture2D(atlas,uv).rgb;
      grass=mix(grass,aerial*1.55*(grass+.62),.74);
    }
    vec2 face=abs(n.y)>.75?p.xz:vec2(abs(n.x)>abs(n.z)?p.z:p.x,p.y);
    vec3 wall=texture2D(stone,face*.31).rgb;
    if(kind>.5)up=kind<1.5?1.:0.;
    if(kind>1.5&&kind<2.5)wall=vec3(.31,.30,.28)*(.6+grass.r);
    if(kind>2.5&&kind<3.5)wall=vec3(.52,.38,.25)*(.45+texture2D(turf,face*vec2(.12,1.4)).r)*(.75+.25*smoothstep(.0,.06,fract(face.y*5.)));
    if(kind>3.5&&kind<4.5)wall=wall*vec3(.73,.62,.53);
    if(kind>4.5&&kind<5.5){
      vec2 brick=face*vec2(2.8,7.);
      brick.x+=floor(brick.y)*.5;
      wall*=mix(vec3(1.),vec3(1.,.62,.49),step(.055,fract(brick.x))*step(.085,fract(brick.y)));
    }
    vec3 col=detail?mix(wall,grass,up):vec3(.63);
    float light=.67+.15*n.y+.36*max(0.,dot(n,normalize(vec3(-.5,.8,.4))));
    float fog=smoothstep(mist*.56,mist,distance(cameraPosition,p));
    gl_FragColor=vec4(mix(col*light,vec3(.71,.77,.78),fog),1.);
   }`,
    })
    const meshes = []
    for (const indices of data.tiles) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', positions)
      g.setAttribute('surfaceKind', kinds)
      g.setIndex(new T.BufferAttribute(indices, 1))
      const box = new T.Box3(),
        v = new T.Vector3()
      for (const i of indices) box.expandByPoint(v.fromBufferAttribute(positions, i))
      g.boundingBox = box
      g.boundingSphere = box.getBoundingSphere(new T.Sphere())
      const mesh = new T.Mesh(g, mat)
      meshes.push(mesh)
      scene.add(mesh)
    }
    return { meshes, mat, uniforms }
  }
  function start(T, data, level, id) {
    const gl = new T.WebGLRenderer({ antialias: true })
    view.prepend(gl.domElement)
    const scene = new T.Scene(),
      cam = new T.PerspectiveCamera(63, 1, 0.12, 2500)
    scene.background = new T.Color(0xb5c4c7)
    const { meshes, mat, uniforms } = landscape(T, scene, data)
    const ctx = hud.getContext('2d'),
      keys = new Set(),
      ray = new T.Raycaster(),
      vector = new T.Vector3()
    const pins = level && !routeMode() ? visible.slice() : []
    let item = pins.includes(selected) ? selected : null,
      point,
      mode = false,
      spots = [],
      dragging,
      frame,
      last = 0
    const [lo, hi] = [data.min, data.max],
      span = Math.max(hi[0] - lo[0], hi[2] - lo[2], 10)
    const center = new T.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, -(lo[2] + hi[2]) / 2)
    const xyz = (v) => [v.x, v.y, -v.z]
    const world = (a) => new T.Vector3(a[0], a[1], -a[2])
    const label = (a) => a.map((x, i) => 'XYZ'[i] + ' ' + x.toFixed(2)).join('  ')
    let model,
      modelTicket = 0
    function releaseModel() {
      modelTicket++
      if (!model) return
      scene.remove(model)
      for (const m of model.children) {
        m.geometry.dispose()
        m.material.map?.dispose()
        m.material.dispose()
      }
      model = null
    }
    async function preview() {
      releaseModel()
      const ticket = modelTicket,
        name = item?.model || item?.v.visual_name
      if (!name) return
      try {
        const { parts, proxy } = await displayMesh(name)
        if (proxy || ticket !== modelTicket) return
        model = new T.Group()
        scene.add(model)
        model.position.copy(world(point || item.xyz))
        model.scale.z = -1
        const [x, y, z] = nums(item.v.direction || '0,0,0')
        model.rotation.set(-x, -y, z, 'YXZ')
        for (const p of parts) {
          const g = new T.BufferGeometry(),
            b = new T.InterleavedBuffer(p.vertices, 5)
          g.setAttribute('position', new T.InterleavedBufferAttribute(b, 3, 0))
          g.setAttribute('uv', new T.InterleavedBufferAttribute(b, 2, 3))
          g.setIndex(new T.BufferAttribute(p.indices, 1))
          const m = new T.MeshBasicMaterial({ color: 0xe3ab64, side: T.DoubleSide, alphaTest: 0.4 })
          model.add(new T.Mesh(g, m))
          if (p.texture)
            cachedResource('textures/' + p.texture.replace(/\.dds$/i, '') + '.dds', dds)
              .then((image) => {
                if (ticket !== modelTicket) return
                const tex = new T.CanvasTexture(image)
                tex.flipY = false
                tex.colorSpace = T.SRGBColorSpace
                tex.wrapS = tex.wrapT = T.RepeatWrapping
                m.map = tex
                m.color.set(0xffffff)
                m.needsUpdate = true
                request()
              })
              .catch(() => {})
        }
        request()
      } catch {}
    }
    function request() {
      if (!frame && id === serial) frame = requestAnimationFrame(drawFrame)
    }
    function lookAt(target, height, back) {
      cam.position.copy(target).add(new T.Vector3(0, height, back))
      cam.rotation.order = 'YXZ'
      cam.lookAt(target)
      request()
    }
    function home() {
      lookAt(center, span * 0.83, span * 0.56)
    }
    function focus() {
      if (item) lookAt(world(point || item.xyz), 3, 6)
    }
    function controls() {
      $('flightPick').hidden = !item
      $('flightFocus').disabled = !item
      $('flightMove').hidden = mode
      $('flightCancel').hidden = !mode
      $('flightApply').hidden = !point
      $('flightObject').textContent = item
        ? '#' + item.r.id + ' · ' + (item.name || item.r.cls) + ' · ' + label(point || item.xyz)
        : ''
      status.textContent = mode && !point ? 'Щёлкните по поверхности для переноса' : ''
      if (model) model.position.copy(world(point || item.xyz))
      request()
    }
    function reset() {
      mode = false
      point = null
      controls()
    }
    for (const b of dialog.querySelectorAll('header button')) b.disabled = false
    $('flightHome').onclick = home
    $('flightFocus').onclick = focus
    $('flightPins').disabled = !pins.length
    for (const [key, on, fn] of [
      ['flightPins', true, () => {}],
      ['flightWire', false, (v) => (mat.wireframe = v)],
      ['flightTexture', true, (v) => (uniforms.detail.value = v)],
    ]) {
      const b = $(key)
      b.classList.toggle('on', on)
      b.onclick = () => {
        fn(b.classList.toggle('on'))
        request()
      }
    }
    const fileInput = $('flightDDS')
    if (level && data.fast) {
      for (const [slot, path] of [
        ['stone', 'ston/ston_beton_stena_iov_hi'],
        ['turf', 'grnd/grnd_zemlya_iov'],
      ]) {
        if (!data.textures.includes(path)) continue
        const original = uniforms[slot].value
        asset('textures/' + path + '.dds')
          .then((buffer) => {
            if (id !== serial || original !== uniforms[slot].value) return
            const tex = new T.CanvasTexture(dds(buffer, true))
            tex.wrapS = tex.wrapT = T.RepeatWrapping
            uniforms[slot].value = tex
            original.dispose()
            request()
          })
          .catch(() => {})
      }
    }
    for (const [button, slot] of [
      ['flightGround', 'turf'],
      ['flightWalls', 'stone'],
    ]) {
      $(button).onclick = () => {
        fileInput.value = ''
        fileInput.onchange = async () => {
          const file = fileInput.files[0]
          if (!file) return
          try {
            const data = await file.arrayBuffer()
            if (id !== serial) return
            const tex = new T.CanvasTexture(dds(data, true))
            tex.wrapS = tex.wrapT = T.RepeatWrapping
            uniforms[slot].value.dispose()
            uniforms[slot].value = tex
            uniforms.detail.value = true
            $('flightTexture').classList.add('on')
            status.textContent = ''
            request()
          } catch (e) {
            if (id === serial) status.textContent = e.message
          }
        }
        fileInput.click()
      }
    }
    $('flightMove').onclick = () => {
      mode = true
      controls()
    }
    $('flightCancel').onclick = reset
    $('flightApply').onclick = () => {
      try {
        const before = content(item.r),
          position = point.map(fmt).join(',')
        const changes = { position, ...movedVertices(point) }
        for (const k of ['upd:position', 'upd:ph_position']) if (item.v[k]) changes[k] = position
        updateRow(item.r, changes)
        refreshItem(item)
        recordEdit(item.r, before, 'Перемещение в 3D')
        reset()
        focusMapItem(item)
        if (!prepareLevel(level).lookup)
          status.textContent = 'Привязка к вершинам приблизительная. Проверьте перед сборкой.'
      } catch (e) {
        status.textContent = e.message
      }
    }
    function drawFrame(now) {
      frame = 0
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const key = (k) => Number(keys.has('Key' + k))
      const speed = dt * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 75 : 11)
      cam.translateZ((key('S') - key('W')) * speed)
      cam.translateX((key('D') - key('A')) * speed)
      cam.position.y += (key('E') - key('Q')) * speed
      const far = Math.max(
        450,
        (cam.position.y - hi[1]) * 2.4,
        span < 300 ? span * 2 : 0,
        cam.position.distanceTo(center) - span * 0.75,
      )
      uniforms.mist.value = far
      cam.far = far
      cam.updateProjectionMatrix()
      gl.render(scene, cam)
      const w = hud.width,
        h = hud.height
      ctx.clearRect(0, 0, w, h)
      spots = []
      const show = $('flightPins').classList.contains('on')
      for (const it of pins) {
        if (!show && it !== item) continue
        vector.copy(world(it === item && point ? point : it.xyz)).project(cam)
        if (Math.max(Math.abs(vector.x), Math.abs(vector.y), Math.abs(vector.z)) > 1) continue
        const x = ((1 + vector.x) * w) / 2,
          y = ((1 - vector.y) * h) / 2
        spots.push({ x, y, it })
        ctx.beginPath()
        ctx.arc(x, y, it === item ? 8 : 4, 0, 2 * Math.PI)
        ctx.fillStyle = it === item ? '#ffb737' : kinds[it.kind][1]
        ctx.fill()
        ctx.strokeStyle = it === item ? 'white' : '#151711'
        ctx.stroke()
      }
      $('flightCoords').textContent =
        label(xyz(cam.position)) +
        ' · ' +
        data.count.toLocaleString('ru') +
        ' △ · ' +
        (uniforms.hasMap.value ? 'DDS + ' : '') +
        (data.fast ? 'GEOMX' : 'CFORM')
      if (keys.size) request()
    }
    const events = new AbortController()
    const listen = (target, type, fn) => target.addEventListener(type, fn, { signal: events.signal })
    listen(window, 'keydown', (e) => {
      if (!/^(Key[WASDQE]|ShiftLeft|ShiftRight)$/.test(e.code) || e.ctrlKey || e.altKey) return
      e.preventDefault()
      keys.add(e.code)
      request()
    })
    listen(window, 'keyup', (e) => keys.delete(e.code))
    listen(window, 'blur', () => keys.clear())
    listen(hud, 'wheel', (e) => {
      e.preventDefault()
      cam.translateZ(Math.sign(e.deltaY) * (e.shiftKey ? 30 : Math.max(3, (cam.position.y - hi[1]) * 0.11)))
      request()
    })
    listen(hud, 'dblclick', (e) => {
      if (mode) return
      ray.setFromCamera({ x: (2 * e.offsetX) / hud.width - 1, y: 1 - (2 * e.offsetY) / hud.height }, cam)
      const hit = ray.intersectObjects(meshes, false)[0]
      if (hit) lookAt(hit.point, Math.min(18, hit.distance * 0.25), Math.min(30, hit.distance * 0.4))
    })
    listen(hud, 'pointerdown', (e) => {
      hud.setPointerCapture(e.pointerId)
      dragging = { x: e.clientX, y: e.clientY, pitch: cam.rotation.x, yaw: cam.rotation.y, moved: false }
    })
    listen(hud, 'pointermove', (e) => {
      if (!dragging) return
      const dx = e.clientX - dragging.x,
        dy = e.clientY - dragging.y
      if (!dragging.moved && Math.hypot(dx, dy) < 3) return
      dragging.moved = true
      cam.rotation.set(
        Math.max(-1.56, Math.min(1.56, dragging.pitch - dy * 0.004)),
        dragging.yaw - dx * 0.004,
        0,
        'YXZ',
      )
      request()
    })
    listen(hud, 'pointercancel', () => (dragging = null))
    listen(hud, 'pointerup', (e) => {
      const click = dragging && !dragging.moved
      dragging = null
      if (!click) return
      if (mode) {
        ray.setFromCamera({ x: (2 * e.offsetX) / hud.width - 1, y: 1 - (2 * e.offsetY) / hud.height }, cam)
        const hit = ray.intersectObjects(meshes, false)[0]
        if (!hit) {
          status.textContent = 'Выберите точку на поверхности'
          return
        }
        point = xyz(hit.point)
        controls()
        return
      }
      let d = 12
      item = null
      for (const s of spots) {
        const r = Math.hypot(s.x - e.offsetX, s.y - e.offsetY)
        if (r < d) {
          d = r
          item = s.it
        }
      }
      if (level && item) focusMapItem(item)
      reset()
      preview()
    })
    const observer = new ResizeObserver(() => {
      const w = (hud.width = Math.max(1, view.clientWidth)),
        h = (hud.height = Math.max(1, view.clientHeight))
      gl.setSize(w, h, false)
      cam.aspect = w / h
      request()
    })
    observer.observe(view)
    dispose = () => {
      fileInput.onchange = null
      fileInput.value = ''
      events.abort()
      observer.disconnect()
      cancelAnimationFrame(frame)
      releaseModel()
      for (const mesh of meshes) mesh.geometry.dispose()
      for (const u of [uniforms.turf, uniforms.stone, uniforms.atlas]) u.value?.dispose()
      mat.dispose()
      gl.dispose()
      gl.forceContextLoss()
      gl.domElement.remove()
      ctx.clearRect(0, 0, hud.width, hud.height)
      for (const b of dialog.querySelectorAll('button:not(#flightClose)')) b.onclick = null
    }
    reset()
    if (item) {
      focus()
      preview()
    } else if (
      data.textures?.includes('terrain/terrain_escape') &&
      lo[0] < -210 &&
      lo[2] < -150 &&
      hi[0] > 0 &&
      hi[2] > 0
    ) {
      lookAt(world([-205, -20, -135]), 24, 42)
    } else home()
    if (level) {
      let info = levelMap(catalog, level)
      const attach = (layer) => {
        if (id !== serial || !layer?.image || !validTerrain(layer.rect)) return
        const [x, z, X, Z] = layer.rect
        uniforms.bounds.value.set(x, z, X - x, Z - z)
        uniforms.atlas.value = new T.CanvasTexture(layer.image)
        uniforms.hasMap.value = true
        request()
      }
      async function terrain() {
        if (!validTerrain(info?.rect)) {
          try {
            const config = { sections: new Map() }
            readLtx(config, decodeConfig(await asset('levels/' + level + '/level.ltx')).replaceAll('\0', ''))
            const m = config.sections.get('level_map')?.props
            if (m) info = { rect: [m.x1, m.z1, m.x2, m.z2].map(Number), texture: info?.texture || m.texture }
          } catch {}
        }
        if (id !== serial) return
        attach(
          await terrainFor(prepareLevel(level), info?.rect, info?.texture, level, [
            lo[0],
            lo[2],
            hi[0],
            hi[2],
          ]),
        )
      }
      terrain().catch(() => {})
    }
  }
})()
