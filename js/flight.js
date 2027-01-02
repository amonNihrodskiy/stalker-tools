// Isolate the flight camera and GPU resources from the 2D editor.
;(() => {
  const dialog = $('flight'),
    view = $('flightView'),
    hud = $('flightHud'),
    status = $('flightStatus')
  const guide = dialog.querySelector('footer'),
    flightGuide = guide.textContent
  let showTrees = false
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
  const pda = document.querySelector('.atlas .pda')
  const panel = $('panel')
  function wide(on) {
    panel.classList.toggle('widePda', on)
    $('widePda').setAttribute('aria-pressed', String(on))
    $('widePda').title = on ? 'Свернуть' : 'На весь экран'
    $('widePda').setAttribute('aria-label', $('widePda').title)
    if (!on && document.fullscreenElement === panel) document.exitFullscreen().catch(() => {})
  }
  document.addEventListener('fullscreenchange', () => wide(document.fullscreenElement === panel))
  $('widePda').onclick = () => {
    const enter = !panel.classList.contains('widePda')
    wide(enter)
    if (enter) panel.requestFullscreen?.().catch(() => {})
    if (!dialog.hidden) hud.focus()
  }
  document.addEventListener('keydown', (e) => {
    if (
      e.key === 'Escape' &&
      dialog.hidden &&
      panel.classList.contains('widePda') &&
      !document.querySelector('dialog[open], :popover-open')
    )
      wide(false)
  })
  dialog.addEventListener('leaveScene', close)
  new MutationObserver(() => {
    if ($('workspace').hidden || panel.hidden || $('mapPanel').hidden) {
      if (panel.classList.contains('widePda')) wide(false)
      close()
    }
  }).observe($('workspace'), { attributes: true, subtree: true, attributeFilter: ['hidden'] })
  const axes = { rotate: 'y', stretch: 'x' }
  function updateTools() {
    const scale = document.querySelector('[data-tool=scale]')
    if (!routeMode()) {
      scale.title = 'Изменить размеры равномерно'
      scale.setAttribute('aria-label', scale.title)
    }
    const bar = $('flightAxes')
    if (dialog.hidden) return mapAxes()
    bar.hidden = !axes[modeTool] || routeMode()
    if (bar.hidden) return
    const dimensions = { x: 'Ширина', y: 'Высота', z: 'Длина' }
    for (const b of bar.children) {
      const axis = b.dataset.axis
      b.disabled = false
      const active = axes[modeTool] === axis
      b.classList.toggle('on', active)
      b.setAttribute('aria-pressed', String(active))
      b.title = (modeTool === 'stretch' ? dimensions[axis] : 'Поворот вокруг оси') + ' ' + axis.toUpperCase()
      b.setAttribute('aria-label', b.title)
    }
  }
  function close() {
    if (dialog.hidden) return
    $('flightName').textContent = ($('location').selectedOptions[0]?.text || '') + ' · 2D'
    cancelPlacement()
    operation()
    serial++
    worker?.terminate()
    const release = dispose
    dispose = null
    try {
      release?.()
    } finally {
      dialog.hidden = true
      if (axes[modeTool]) document.querySelector('[data-tool=pick]').click()
      updateTools()
      $('flightOpen').classList.remove('on')
      $('mapMode').classList.toggle('on', graphical)
      if (project && graphical) scheduleDraw()
    }
  }
  $('mapMode').addEventListener(
    'click',
    (e) => {
      if (dialog.hidden) return
      e.stopImmediatePropagation()
      close()
    },
    true,
  )
  $('flightOpen').onclick = () => {
    if (!dialog.hidden) return
    cancelPlacement()
    if (!graphical) {
      const row = current
      graphical = true
      showTab(tab)
      if (graphical && row && tab === 'alife') focusMapItem(visible.find((it) => it.r === row))
    }
    if (graphical) open()
  }
  async function geometry(level, kind) {
    const read = (name) => asset('levels/' + level + '/' + name)
    if (kind === 'cform') return read('level.cform')
    const buffer = await read('level.' + kind)
    return { level: await read('level'), [kind]: buffer }
  }
  function flightCamera(T) {
    return new T.PerspectiveCamera(63, 1, 0.12, 2500)
  }
  function fly(cam, key, fast, dt) {
    const speed = dt * (fast ? 75 : 11)
    cam.translateZ((key('S') - key('W')) * speed)
    cam.translateX((key('D') - key('A')) * speed)
    cam.position.y += (key('E') - key('Q')) * speed
  }
  function dolly(cam, e, top) {
    cam.translateZ(Math.sign(e.deltaY) * (e.shiftKey ? 30 : Math.max(3, (cam.position.y - top) * 0.11)))
  }
  function rotateCamera(cam, pitch, yaw, dx, dy) {
    cam.rotation.set(Math.max(-1.56, Math.min(1.56, pitch - dy * 0.004)), yaw - dx * 0.004, 0, 'YXZ')
  }
  function waypointMesh(T, cube, wayPaint, refs, paint) {
    const bars = [
      [0.019, 1.55, 0.019, 0.775],
      [1.1, 0.019, 0.019, 1.02],
      [0.019, 0.019, 1.1, 1.02],
    ]
    const wayMesh = new T.InstancedMesh(cube, wayPaint, bars.length * refs.length)
    wayMesh.userData.barsPerPoint = bars.length
    const matrix = new T.Matrix4()
    refs.forEach(({ p }, i) => {
      const [x, y, z] = p.xyz
      const color = new T.Color(paint(refs[i]))
      bars.forEach(([sx, sy, sz, h], j) => {
        const index = i * bars.length + j
        wayMesh.setMatrixAt(index, matrix.makeScale(sx, sy, sz).setPosition(x, y + h, -z))
        wayMesh.setColorAt(index, color)
      })
    })
    return wayMesh
  }
  window.levelViewResources = { engine, geometry, landscape, flightCamera, fly, dolly, rotateCamera, waypointMesh }
  async function open() {
    const id = ++serial,
      level = $('location').value
    const path = 'levels/' + level + '/level.cform'
    dialog.dataset.level = level
    $('flightName').textContent = $('location').selectedOptions[0].text + ' · 3D'
    $('flightPick').hidden = true
    $('flightCoords').textContent = ''
    for (const b of $('flightTools').querySelectorAll('button')) b.disabled = true
    operation('Чтение геометрии', 10)
    status.textContent = 'Чтение геометрии…'
    pda.insertBefore(dialog, pda.querySelector('.grille'))
    $('flightOpen').classList.add('on')
    $('mapMode').classList.remove('on')
    dialog.hidden = false
    updateTools()
    hud.focus()
    try {
      const T = await engine()
      if (id !== serial) return
      operation('Подготовка участков карты', 45)
      status.textContent = 'Подготовка участков карты…'
      function parseScene(input) {
        if (location.protocol === 'file:') return decodeCform(input)
        return new Promise((resolve, reject) => {
          const job = (worker = new Worker($('levelDecoder').src))
          job.onmessage = (e) => {
            job.terminate()
            if (e.data.error) reject(Error(e.data.error))
            else resolve(e.data)
          }
          job.onerror = () => {
            job.terminate()
            reject(Error('Не удалось прочитать геометрию'))
          }
          job.postMessage(input, input.level ? [input.level, input.geomx || input.geom] : [input])
        })
      }
      let result
      for (const kind of ['geom', 'geomx', 'cform']) {
        try {
          const input = await geometry(level, kind)
          if (id !== serial) return
          result = await parseScene(input)
          break
        } catch (e) {
          if (id !== serial) return
          if (kind === 'cform') throw e
        }
      }
      if (id !== serial) return
      status.textContent = ''
      start(T, result, level, id)
      operation()
    } catch (e) {
      if (id === serial) {
        operation()
        status.textContent = path + '\n' + e.message
      }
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
  function landscape(T, scene, data, webgl2) {
    const mapped = webgl2 && data.layers?.length
    const mapping = mapped ? new T.BufferAttribute(data.mapping, 3) : null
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
      diffuse: { value: null },
      terrainMap: { value: null },
      terrainLayer: { value: -1 },
      terrainBounds: {
        value: new T.Vector4(
          data.min[0],
          data.min[2],
          Math.max(1, data.max[0] - data.min[0]),
          Math.max(1, data.max[2] - data.min[2]),
        ),
      },
      terrainReady: { value: false },
      ready: { value: false },
    }
    const mat = new T.ShaderMaterial({
      uniforms,
      defines: mapped ? { LEVEL_UV: 1 } : {},
      side: T.DoubleSide,
      vertexShader: `varying vec3 p; attribute float surfaceKind; varying float kind;
    #ifdef LEVEL_UV
    attribute vec3 mapping; varying vec3 coord;
    #endif
    void main(){
    #ifdef LEVEL_UV
    coord=mapping;
    #endif
    kind=surfaceKind;p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 p; varying float kind;
   #ifdef LEVEL_UV
   varying vec3 coord;
   uniform highp sampler2DArray diffuse;

   uniform float terrainLayer;
   uniform bool ready;
   #endif
   uniform sampler2D turf,stone,atlas,terrainMap;
   uniform bool terrainReady;
   uniform vec4 terrainBounds;
   uniform vec4 bounds;
   uniform bool hasMap,detail;
   uniform float mist;
   void main(){
    vec3 n=normalize(cross(dFdx(p),dFdy(p)));
    float light=.67+.15*n.y+.36*max(0.,dot(n,normalize(vec3(-.5,.8,.4))));
    float fog=smoothstep(mist*.56,mist,distance(cameraPosition,p));
    #ifdef LEVEL_UV
    if(ready && abs(coord.z)>.5){
      vec4 texel=abs(abs(coord.z)-terrainLayer)<.5 ? texture2D(terrainMap,coord.xy)
        : texture(diffuse,vec3(coord.xy,abs(coord.z)-1.));
      if(abs(abs(coord.z)-terrainLayer)<.5)texel.rgb*=.78+.48*texture2D(turf,p.xz*.32).g;
      #ifdef CUTOUT
      if(texel.a<.38)discard;
      #endif
      gl_FragColor=vec4(mix(texel.rgb*light,vec3(.71,.77,.78),fog),1.);
      return;
    }
    #endif
    float up=smoothstep(.48,.92,n.y);
    if(kind>.5)up=kind<1.5?1.:0.;
    vec3 grass=vec3(0.);
    if(up>0. || (kind>1.5&&kind<2.5)){
    vec2 uv=(p.xz*vec2(1.,-1.)-bounds.xy)/max(bounds.zw,vec2(.01));
    grass=texture2D(turf,p.xz*.22).rgb*.58+texture2D(turf,p.zx*.047).rgb*.42;
    grass*=.8+.35*texture2D(turf,p.xz*.009).g;
    if(terrainReady && (kind<1.5||kind<2.5&&n.y>.45)){
      vec2 groundUV=(p.xz*vec2(1.,-1.)-terrainBounds.xy)/terrainBounds.zw;
      grass=texture2D(terrainMap,vec2(groundUV.x,1.-groundUV.y)).rgb*(.74+.54*texture2D(turf,p.xz*.32).g);
    }else if(hasMap && all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)))){
      vec3 aerial=texture2D(atlas,uv).rgb;
      grass=mix(grass,aerial*1.55*(grass+.62),.74);
    }
    }
    vec2 face=abs(n.y)>.75?p.xz:vec2(abs(n.x)>abs(n.z)?p.z:p.x,p.y);
    vec3 wall=up>=1.?grass:texture2D(stone,face*.31).rgb;
    if(terrainReady&&kind>1.5&&kind<2.5)wall=grass;else if(kind>1.5&&kind<2.5)wall=vec3(.31,.30,.28)*(.6+grass.r);
    if(kind>2.5&&kind<3.5)wall=vec3(.52,.38,.25)*(.45+texture2D(turf,face*vec2(.12,1.4)).r)*(.75+.25*smoothstep(.0,.06,fract(face.y*5.)));
    if(kind>3.5&&kind<4.5)wall=wall*vec3(.73,.62,.53);
    if(kind>4.5&&kind<5.5){
      vec2 brick=face*vec2(2.8,7.);
      brick.x+=floor(brick.y)*.5;
      wall*=mix(vec3(1.),vec3(1.,.62,.49),step(.055,fract(brick.x))*step(.085,fract(brick.y)));
    }
    vec3 col=detail?mix(wall,grass,up):vec3(.63);
    gl_FragColor=vec4(mix(col*light,vec3(.71,.77,.78),fog),1.);
   }`,
    })
    // Keep discard out of the opaque shader so depth testing can reject hidden fragments early.
    const cutout = new T.ShaderMaterial({
      uniforms,
      side: T.DoubleSide,
      defines: { ...mat.defines, CUTOUT: 1 },
      vertexShader: mat.vertexShader,
      fragmentShader: mat.fragmentShader,
    })
    const decal = new T.ShaderMaterial({
      uniforms,
      side: T.DoubleSide,
      defines: mat.defines,
      transparent: true,
      forceSinglePass: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      vertexShader: mat.vertexShader,
      fragmentShader: `
        varying vec3 coord;
        varying vec3 p;
        uniform highp sampler2DArray diffuse;
        uniform float mist;
        void main(){
          vec4 stain=texture(diffuse,vec3(coord.xy,abs(coord.z)-1.));
          float fade=1.-smoothstep(mist*.56,mist,distance(cameraPosition,p));
          gl_FragColor=vec4(stain.rgb,abs(coord.z)>.5?stain.a*fade:0.);
        }`,
    })
    const meshes = []
    for (const indices of data.tiles) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', positions)
      g.setAttribute('surfaceKind', kinds)
      if (mapping) g.setAttribute('mapping', mapping)
      g.setIndex(new T.BufferAttribute(indices, 1))
      const box = new T.Box3(),
        v = new T.Vector3()
      for (const i of indices) box.expandByPoint(v.fromBufferAttribute(positions, i))
      g.boundingBox = box
      g.boundingSphere = box.getBoundingSphere(new T.Sphere())
      const isDecal = data.decalTiles[meshes.length]
      const mesh = new T.Mesh(g, isDecal ? decal : data.cutoutTiles[meshes.length] ? cutout : mat)
      mesh.userData.decal = isDecal
      mesh.userData.foliage = data.vegetationTiles[meshes.length]
      mesh.frustumCulled = false
      mesh.matrixAutoUpdate = false
      meshes.push(mesh)
      scene.add(mesh)
    }
    return { meshes, mat, cutout, decal, uniforms, mapping }
  }
  function start(T, data, level, id) {
    const gl = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
    view.prepend(gl.domElement)
    const scene = new T.Scene(),
      cam = flightCamera(T)
    scene.background = new T.Color(0xb5c4c7)
    const { meshes, mat, cutout, decal, uniforms, mapping } = landscape(
      T,
      scene,
      data,
      gl.capabilities.isWebGL2,
    )
    const ctx = hud.getContext('2d'),
      keys = new Set(),
      ray = new T.Raycaster(),
      vector = new T.Vector3()
    let pins = level && !routeMode() ? visible.slice() : []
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
    let angles = null,
      loading = 0
    const rotation = (it) => nums(it.v.direction || '0,0,0')
    const models = new Map(),
      templates = new Map(),
      missing = new Set(),
      paths = new WeakMap()
    const outline = new T.Box3Helper(new T.Box3(), 0xffbe45)
    outline.visible = false
    const outlineFrame = new T.Group()
    outlineFrame.add(outline)
    scene.add(outlineFrame, new T.HemisphereLight(0xfff6de, 0x818274, 2))
    const sun = new T.DirectionalLight(0xfff2dc, 1.6)
    sun.position.set(-5, 10, 4)
    scene.add(sun)
    function pathOf(it) {
      const cached = paths.get(it)
      if (cached?.values === it.v) return cached.name
      const profile = it.v.character_profile
      const name = modelKey(
        it.model ||
          it.v.visual_name ||
          catalog.portraits.get(it.v.specific_character || catalog.profiles.get(profile)?.ref || profile)
            ?.visual ||
          settingsFor(catalog, it.r.cls).visual ||
          '',
      ).replace(/^meshes\//, '')
      paths.set(it, { values: it.v, name })
      return name
    }
    function discard(group) {
      for (const m of group.children) {
        m.geometry.dispose()
        m.material.map?.dispose()
        m.material.dispose()
      }
    }
    function destroyModels() {
      for (const group of templates.values()) if (group) discard(group)
      templates.clear()
      models.clear()
      outline.dispose()
    }
    async function loadTemplate(name) {
      loading++
      templates.set(name, null)
      try {
        const { parts, proxy } = await displayMesh(name)
        if (id !== serial) return
        if (proxy) throw Error()
        const group = new T.Group()
        for (const p of parts) {
          const g = new T.BufferGeometry(),
            b = new T.InterleavedBuffer(p.vertices, 5)
          g.setAttribute('position', new T.InterleavedBufferAttribute(b, 3, 0))
          g.setAttribute('uv', new T.InterleavedBufferAttribute(b, 2, 3))
          g.setIndex(new T.BufferAttribute(p.indices, 1))
          g.computeVertexNormals()
          const m = new T.MeshLambertMaterial({ color: 0xb89d72, side: T.DoubleSide, alphaTest: 0.4 })
          group.add(new T.Mesh(g, m))
        }
        templates.set(name, group)
        request()
        for (const [i, p] of parts.entries()) {
          if (!p.texture) continue
          try {
            const image = await cachedResource('textures/' + p.texture.replace(/\.dds$/i, '') + '.dds', dds)
            if (templates.get(name) !== group) return
            const m = group.children[i].material,
              tex = new T.CanvasTexture(image)
            tex.flipY = false
            tex.colorSpace = T.SRGBColorSpace
            tex.wrapS = tex.wrapT = T.RepeatWrapping
            m.map = tex
            m.color.set(0xffffff)
            m.needsUpdate = true
            request()
          } catch {}
        }
      } catch {
        templates.delete(name)
        missing.add(name)
      } finally {
        loading--
        request()
      }
    }
    let squadSpots, modelCandidates
    function refreshSquads() {
      squadSpots = level && !routeMode() ? activeSquadSpots() : []
      modelCandidates = pins.slice()
      // Preview only. The simulation picks the actual roster and positions at game start.
      for (const { pin, rows } of squadSpots) {
        const members = []
        for (const row of rows) {
          const count = row.random ? parseInt(row.cfg.npc_in_squad, 10) || 1 : row.members.length
          for (let i = 0; i < count && row.members.length && members.length < 6; i++)
            members.push(row.members[i % row.members.length])
        }
        const [x, y, z] = pin.xyz
        members.forEach(({ previewModel }, i) => {
          if (!previewModel) return
          const angle = (2 * Math.PI * i) / members.length
          const radius = members.length === 1 ? 0 : Math.max(0.8, members.length * 0.25)
          modelCandidates.push({
            squad: pin, model: previewModel, v: {},
            xyz: [x + radius * Math.cos(angle), y, z + radius * Math.sin(angle)],
          })
        })
      }
    }
    refreshSquads()
    // X-Ray setXYZ uses setHPB(y, x, z). With Z mirrored by world() and
    // scale.z = -1, the corresponding Three.js Euler angles are x, y, -z.
    function setSpawnRotation(obj, [x, y, z]) {
      obj.rotation.set(x, y, -z, 'YXZ')
    }
    function alignOutline(frame, helper, template, obj) {
      // Measure the untransformed template once, then follow the instance including its mirrored Z.
      if (frame.userData.template !== template) {
        helper.box.setFromObject(template)
        frame.userData.template = template
      }
      frame.position.copy(obj.position)
      frame.quaternion.copy(obj.quaternion)
      frame.scale.copy(obj.scale)
    }
    function syncModels() {
      const nearby = []
      for (const it of modelCandidates) {
        const name = pathOf(it)
        if (!name || missing.has(name)) continue
        const [x, y, z] = it.xyz,
          c = cam.position
        const d = it === item ? -1 : (x - c.x) ** 2 + (y - c.y) ** 2 + (z + c.z) ** 2
        if (d < 120 ** 2) nearby.push({ it, name, d })
      }
      nearby.sort((a, b) => a.d - b.d)
      const wanted = new Set(),
        used = new Set()
      outline.visible = false
      for (const { it, name } of nearby) {
        if (wanted.size >= 120) break
        if (!used.has(name) && used.size >= 40) continue
        used.add(name)
        if (!templates.has(name) && loading < 4) loadTemplate(name)
        const group = templates.get(name)
        if (!group) continue
        wanted.add(it)
        if (models.has(it) && models.get(it).userData.path !== name) {
          scene.remove(models.get(it))
          models.delete(it)
        }
        if (!models.has(it)) {
          const obj = group.clone()
          obj.userData.path = name
          obj.scale.z = -1
          for (const m of obj.children) m.userData.it = it
          models.set(it, obj)
          scene.add(obj)
        }
        const obj = models.get(it)
        obj.position.copy(world(it === item && point ? point : it.xyz))
        setSpawnRotation(obj, it === item && angles ? angles : rotation(it))
        if (it === item) {
          alignOutline(outlineFrame, outline, group, obj)
          outline.visible = true
        }
      }
      for (const [it, obj] of models)
        if (!wanted.has(it)) {
          scene.remove(obj)
          models.delete(it)
        }
      for (const [name, g] of templates)
        if (g && !used.has(name) && templates.size > 48) {
          discard(g)
          templates.delete(name)
        }
    }
    function request() {
      if (!frame && id === serial) frame = requestAnimationFrame(drawFrame)
    }
    const solid = meshes.filter((mesh) => !mesh.userData.decal)
    const bare = solid.filter((mesh) => !mesh.userData.foliage)
    const trees = $('flightTrees')
    let surfaces, walker
    function updateTrees() {
      trees.disabled = bare.length === solid.length
      trees.classList.toggle('on', showTrees && !trees.disabled)
      trees.setAttribute('aria-pressed', String(showTrees && !trees.disabled))
      trees.title = trees.disabled
        ? 'На этой карте нет отдельного слоя растительности'
        : showTrees
          ? 'Скрыть деревья и кусты'
          : 'Показать деревья и кусты'
      surfaces = showTrees ? solid : bare
      // Rebuild the local collision cache so hidden branches no longer block movement.
      walker = surfaces.length ? groundWalker(T, surfaces) : null
      $('walkMode').disabled = !walker
      if (!walker && walking) cameraMode(false, false)
    }
    let walking = false,
      jump = 0,
      velocity = 0,
      jumpTime = 0
    function cameraMode(on, activate = true) {
      if (on === walking) return
      if (on && !walker.snap(cam.position)) {
        ray.setFromCamera({ x: 0, y: 0 }, cam)
        const hit = ray.intersectObjects(surfaces, false)[0]
        const landing = hit?.point.clone()
        if (landing) landing.y += 0.2
        if (!landing || !walker.snap(landing)) {
          status.textContent = 'Нет подходящей поверхности под камерой. Направьте камеру на землю.'
          return
        }
        cam.position.copy(landing)
      }
      cam.position.y -= jump
      jump = velocity = 0

      walking = on
      keys.clear()
      status.textContent = ''
      if (on) cam.rotation.x = Math.max(-0.2, Math.min(0.2, cam.rotation.x))
      for (const [key, active] of [
        ['walkMode', on],
        ['flyMode', !on],
      ]) {
        $(key).classList.toggle('on', active)
        $(key).setAttribute('aria-pressed', String(active))
      }
      if (activate) followMouse(true)
      hud.focus()
      request()
    }
    $('walkMode').onclick = () => cameraMode(true)
    $('flyMode').onclick = () => cameraMode(false)
    function lookAt(target, height, back) {
      cameraMode(false)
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
      else if (level && squadPin) lookAt(world(squadPin.xyz), 3, 6)
    }
    const fields = []
    const precision = $('flightFields')
    precision.replaceChildren()
    for (const angular of [false, true]) {
      const group = document.createElement('div')
      const name = angular ? 'Поворот' : 'Позиция',
        unit = angular ? '°' : ' м'
      group.className = 'transformRow'
      const heading = document.createElement('div')
      heading.className = 'transformHeading'
      const step = document.createElement('select')
      step.setAttribute('aria-label', angular ? 'Шаг поворота' : 'Шаг перемещения')
      step.title = 'Шаг кнопок и перетаскивания. Shift уменьшает его в 10 раз'
      for (const n of angular ? [0.1, 1, 5, 15, 45, 90] : [0.001, 0.01, 0.1, 0.5, 1, 5]) {
        step.add(new Option(n.toLocaleString('ru') + unit, String(n)))
      }
      step.value = angular ? '5' : '0.1'
      heading.append(name, step)
      group.append(heading)
      for (const axis of 'XYZ') {
        const index = fields.length % 3
        const wrap = document.createElement('div'),
          handle = document.createElement('span'),
          input = document.createElement('input')
        wrap.className = 'transformAxis'
        wrap.dataset.axis = axis
        handle.textContent = axis
        handle.title = 'Тяните влево или вправо. Shift — точнее'
        input.type = 'text'
        input.inputMode = 'decimal'
        input.autocomplete = 'off'
        input.spellcheck = false
        input.setAttribute('aria-label', name + ' ' + axis + ' (' + unit.trim() + ')')
        input.title =
          '↑ ↓ или колесо в активном поле · Shift — точнее · Enter — применить · Esc — вернуть значение'
        const read = () =>
          angular ? ((angles || rotation(item))[index] * 180) / Math.PI : (point || item.xyz)[index]
        function write(n) {
          if (!item || !Number.isFinite(n) || Math.abs(n) > 1e6) return false
          const initial = angular ? rotation(item) : item.xyz
          const next = [...(angular ? angles || initial : point || initial)]
          next[index] = angular ? (n * Math.PI) / 180 : n
          if (Math.abs(next[index] - initial[index]) < 1e-10) next[index] = initial[index]
          const changed = next.some((v, i) => v !== initial[i])
          if (angular) angles = changed ? next : null
          else point = changed ? next : null
          controls()
          return true
        }
        let original
        input.onfocus = () => {
          original = read()
          input.select()
        }
        input.oninput = () => {
          const text = input.value.trim().replace(',', '.')
          const valid = /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text) && write(Number(text))
          input.setAttribute('aria-invalid', String(!valid))
          if (!valid) $('flightApply').disabled = true
        }
        input.onblur = () => {
          if (!item) return
          if (input.getAttribute('aria-invalid') === 'true') write(original)
          input.removeAttribute('aria-invalid')
          input.value = fmt(read())
        }
        function adjust(amount, e) {
          if (write(read() + amount * Number(step.value) * (e.shiftKey ? 0.1 : 1))) {
            input.value = fmt(read())
            input.removeAttribute('aria-invalid')
          }
        }
        input.onkeydown = (e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') adjust(e.key === 'ArrowUp' ? 1 : -1, e)
          else if (e.key === 'Escape') {
            write(original)
            input.removeAttribute('aria-invalid')
            input.blur()
          } else if (e.key === 'Enter') {
            if (input.getAttribute('aria-invalid') !== 'true') {
              input.blur()
              $('flightApply').click()
            }
          } else return
          e.preventDefault()
          e.stopPropagation()
        }
        input.addEventListener(
          'wheel',
          (e) => {
            if (document.activeElement !== input || !e.deltaY || e.ctrlKey) return
            e.preventDefault()
            adjust(-Math.sign(e.deltaY), e)
          },
          { passive: false },
        )
        let start
        handle.onpointerdown = (e) => {
          if (e.button !== 0) return
          document.activeElement?.blur()
          handle.setPointerCapture(e.pointerId)
          start = { x: e.clientX, value: read(), step: Number(step.value) * (e.shiftKey ? 0.1 : 1) }
        }
        handle.onpointermove = (e) => {
          if (start && handle.hasPointerCapture(e.pointerId))
            write(start.value + Math.round((e.clientX - start.x) / 6) * start.step)
        }
        handle.onlostpointercapture = () => {
          start = null
        }
        wrap.append(handle, input)
        for (const sign of [-1, 1]) {
          const button = document.createElement('button')
          button.textContent = sign < 0 ? '−' : '+'
          button.setAttribute(
            'aria-label',
            (sign < 0 ? 'Уменьшить' : 'Увеличить') + ' · ' + name + ' ' + axis,
          )
          button.title = 'На один шаг · Shift — десятая часть шага'
          button.onclick = (e) => adjust(sign, e)
          wrap.append(button)
        }
        group.append(wrap)
        fields.push(input)
      }
      precision.append(group)
    }
    // Match the spawn shape basis and offsets used by the 2D map.
    let zoneScale = null
    const zones = new Map(),
      zoneResources = [],
      paints = new Map()
    const cube = new T.BoxGeometry(),
      ball = new T.SphereGeometry(1, 16, 10)
    const edges = new T.EdgesGeometry(cube),
      rings = new T.WireframeGeometry(ball)
    const decorateAnomaly = anomalyPreview(T, zoneResources)
    const hitOnly = new T.MeshBasicMaterial({ visible: false, side: T.DoubleSide })
    zoneResources.push(cube, ball, edges, rings, hitOnly)
    function zonePaint(color) {
      if (!paints.has(color)) {
        const fill = new T.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.14,
          forceSinglePass: true,
          side: T.DoubleSide,
          depthWrite: false,
        })
        const line = new T.LineBasicMaterial({ color, transparent: true, opacity: 0.58, depthWrite: false })
        zoneResources.push(fill, line)
        paints.set(color, { fill, line })
      }
      return paints.get(color)
    }
    const wayPaint = new T.MeshBasicMaterial({ toneMapped: false })
    zoneResources.push(wayPaint)
    let wayMesh, wayList, wayRoute, wayPoint, wayRefs
    function syncWaypoints() {
      const routes = routeMode() ? shownRoutes : null
      if (wayList === routes && wayRoute === routeSelection && wayPoint === pointSelection) return
      wayList = routes
      wayRoute = routeSelection
      wayPoint = pointSelection
      if (wayMesh) {
        scene.remove(wayMesh)
        wayMesh.dispose()
        wayMesh = null
      }
      wayRefs = (routes || []).flatMap((t) => t.visiblePoints.map((p) => ({ t, p })))
      if (!wayRefs.length) return
      wayMesh = waypointMesh(T, cube, wayPaint, wayRefs, ({ t, p }) =>
        p === pointSelection || selectedPoints.has(p) ? 0xffcc44 : t === routeSelection ? 0xa0ff55 : 0x35ef49,
      )
      scene.add(wayMesh)
    }
    // Draw projected corner brackets in the HUD so the selection survives overlapping translucent zones.
    function drawZoneSelection(bounds, w, h) {
      let left = w, right = 0, top = h, bottom = 0
      for (let i = 0; i < 8; i++) {
        vector.set((i & 1 ? bounds.max : bounds.min).x, (i & 2 ? bounds.max : bounds.min).y,
          (i & 4 ? bounds.max : bounds.min).z).project(cam)
        if (vector.z < -1 || vector.z > 1) continue
        const x = (1 + vector.x) * w / 2, y = (1 - vector.y) * h / 2
        left = Math.min(left,x)
        right = Math.max(right,x)
        top = Math.min(top,y)
        bottom = Math.max(bottom,y)
      }
      if (left >= right || top >= bottom) return
      ctx.save()
      ctx.beginPath()
      for (const x of [left-6,right+6]) for (const y of [top-6,bottom+6]) {
        ctx.moveTo(x + (x<left ? 1 : -1)*Math.min(19,(right-left)/3+3), y)
        ctx.lineTo(x,y)
        ctx.lineTo(x,y + (y<top ? 1 : -1)*Math.min(19,(bottom-top)/3+3))
      }
      ctx.strokeStyle = '#171105'
      ctx.lineWidth = 6
      ctx.stroke()
      ctx.strokeStyle = '#ffda70'
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.restore()
    }
    function syncZone() {
      const active = new Set()
      for (const it of pins) {
        const v = it === item && zoneScale ? zoneScale.preview : it.v
        if (!v.shapes) continue
        const chosen = it === item
        const color = chosen
          ? '#ffc052'
          : it.anomaly
            ? anomalySigns[it.anomaly][1]
            : it.meta.sign === 'ladder'
              ? '#42dcff'
              : kinds[it.kind][1]
        active.add(it)
        let group = zones.get(it)
        if (!group || group.userData.values !== v || group.userData.color !== color) {
          if (group) scene.remove(group)
          group = new T.Group()
          group.userData = { values: v, color }
          zones.set(it, group)
          scene.add(group)
          const { fill, line } = zonePaint(color)
          for (const key of v.shapes.split(',').filter(Boolean)) {
            const round = v[key + ':type'] === 'sphere'
            const shape = new T.Mesh(round ? ball : cube, fill)
            shape.userData.it = it
            shape.matrixAutoUpdate = false
            if (round) shape.matrix.makeScale(...Array(3).fill(+v[key + ':radius']))
            else
              shape.matrix.makeBasis(
                ...['x', 'y', 'z'].map((axis) => new T.Vector3(...nums(v[key + ':axis_' + axis]))),
              )
            // Climbable OBB axes store half-extents. Keep the local offset unchanged.
            if (!round && it.meta.sign === 'ladder') shape.matrix.scale(new T.Vector3(2, 2, 2))
            shape.matrix.setPosition(...nums(v[key + ':offset']))
            if (it.anomaly) {
              if (!chosen) shape.material = hitOnly
              decorateAnomaly(shape, it.anomaly, round, line, chosen)
            } else shape.add(new T.LineSegments(round ? rings : edges, line))
            group.add(shape)
          }
        }
        // Stationary zones retain their world transform between camera frames.
        const preview = chosen && (angles || point)
        if (!preview && group.userData.bounds && !group.userData.preview) {
          group.visible = chosen || group.userData.bounds.distanceToPoint(cam.position) < 120
          continue
        }
        group.userData.preview = !!preview
        setSpawnRotation(group, chosen && angles ? angles : rotation(it))
        group.scale.set(1, 1, -1)
        group.position.copy(world(chosen && point ? point : it.xyz))
        group.userData.bounds = new T.Box3().setFromObject(group)
        group.visible = chosen || group.userData.bounds.distanceToPoint(cam.position) < 120
      }
      for (const [it, group] of zones)
        if (!active.has(it)) {
          scene.remove(group)
          zones.delete(it)
        }
    }
    function hasBox() {
      return item?.v.shapes?.split(',').some(key => item.v[key + ':type'] === 'box')
    }
    function controls() {
      updateTools()
      $('flightPick').hidden = !item
      $('flightFocus').disabled = !item && !(level && squadPin)
      $('flightMove').classList.toggle('on', mode)
      $('flightCancel').disabled = !(mode || point || angles || zoneScale)
      $('flightApply').disabled = !(point || angles || zoneScale)
      $('flightObject').textContent = item ? '#' + item.r.id + ' · ' + (item.name || item.r.cls) : ''
      if (item?.anomaly) $('flightObject').textContent += ' · ' + anomalySigns[item.anomaly][0]
      $('flightObject').title = $('flightObject').textContent
      if (item) {
        const values = [...(point || item.xyz), ...(angles || rotation(item)).map((v) => (v * 180) / Math.PI)]
        fields.forEach((input, i) => {
          if (document.activeElement !== input) input.value = fmt(values[i])
        })
      }
      status.textContent = mode && !point ? 'Щёлкните по поверхности для переноса' : ''
      if (level && (modeTool === 'scale' || modeTool === 'stretch') && item && !mode && !placing) {
        if (!item.v.shapes) status.textContent = 'У объекта нет зоны'
        else if (modeTool === 'stretch' && !hasBox()) status.textContent = 'Для сферы доступно только равномерное изменение размера'
        else $('flightObject').textContent += ' · Размер ' + (zoneScale ? zoneScale.label : '100 %')
      }
      request()
    }
    function reset() {
      dragging = null
      mode = false
      point = null
      angles = null
      zoneScale = null
      controls()
    }
    function rotateObject(amount) {
      const a = angles || rotation(item)
      a['xyz'.indexOf(axes.rotate)] += (amount * Math.PI) / 180
      angles = a
      controls()
    }
    for (const b of $('flightTools').querySelectorAll('button')) b.disabled = false
    updateTrees()
    const ai = createAiGrid({
      T,
      scene,
      cam,
      level,
      request,
      view,
      followMouse,
      surface: (p, a, b) => walker?.surface(p, a, b),
      clear: (p, d, l) => walker?.clearSegment(p, d, l),
      surfaces: () => bare,
    })
    trees.onclick = () => {
      showTrees = !showTrees
      updateTrees()
      hud.focus()
      request()
    }
    $('flightHome').onclick = home
    $('flightFocus').onclick = focus
    // A shared texture array keeps one draw call per tile even on dense city blocks.
    let loaded = 0
    async function readTexture(name) {
      try {
        return await asset('textures/' + name + '.dds')
      } catch (e) {
        if (!level || !name.startsWith('terrain/') || name.includes('..')) throw e
        const path = 'levels/' + level + '/' + name + '.dds'
        const f = directory ? await localFile(directory, path) : files.get(path)
        if (!f) throw e
        return f.arrayBuffer()
      }
    }
    function attachGround(image, layer) {
      const tex = new T.CanvasTexture(image)
      tex.flipY = false
      tex.wrapS = tex.wrapT = T.RepeatWrapping
      tex.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy())
      uniforms.terrainMap.value = tex
      uniforms.terrainLayer.value = layer
      uniforms.terrainReady.value = true
      request()
    }
    async function fallbackGround() {
      if (!level || uniforms.terrainReady.value || id !== serial) return
      const short = level.replace(/^l\d+u?_/, '')
      const names = new Set(
        (data.textures || []).filter((n) => n?.startsWith('terrain/') && !/mask|bump|_det/.test(n)),
      )
      for (const k of [short, level]) names.add('terrain/terrain_' + k)
      const prefix = 'levels/' + level + '/terrain/'
      try {
        let folder = directory
        if (folder)
          for (const part of prefix.split('/').filter(Boolean)) folder = await child(folder, part, true)
        const entries = folder
          ? folder.keys()
          : [...files.keys()].filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length))
        for await (const n of entries)
          if (/\.dds$/i.test(n) && !/mask|bump|_det/i.test(n))
            names.add('terrain/' + n.slice(0, -4).toLowerCase())
      } catch {}
      for (const name of names)
        try {
          const buffer = await readTexture(name)
          if (id !== serial) return
          attachGround(dds(buffer, true, 2048), -1)
          break
        } catch {}
    }
    async function loadLevelTextures() {
      const contextGL = gl.getContext()
      const count = Math.min(data.layers.length, contextGL.getParameter(contextGL.MAX_ARRAY_TEXTURE_LAYERS))
      const size = count > 256 ? 128 : 256,
        stride = size * size * 4,
        pixels = new Uint8Array(stride * count)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const context = canvas.getContext('2d', { willReadFrequently: true })
      // Terrain spans the entire level. Keep it out of the small tiled-material resolution budget.
      const terrain = data.layers.findIndex((name) => name.startsWith('terrain/') && !name.endsWith('_mask'))
      const available = new Set()
      let next = 0,
        since = performance.now()
      async function load() {
        while (id === serial && next < count + Number(terrain >= count)) {
          const layer = next === count ? terrain : next
          next++
          try {
            const bytes = await readTexture(data.layers[layer])
            if (id !== serial) return
            const image = dds(bytes, !data.cutouts.includes(layer + 1), layer === terrain ? 2048 : size)
            if (layer === terrain) {
              attachGround(image, layer + 1)
              available.add(layer + 1)
              if (layer >= count) continue
            }
            context.clearRect(0, 0, size, size)
            context.drawImage(image, 0, 0, size, size)
            pixels.set(context.getImageData(0, 0, size, size).data, layer * stride)
            available.add(layer + 1)
          } catch {
            /* Keep procedural shading for missing materials. */
          }
          if (performance.now() - since > 8) {
            await new Promise((resolve) => setTimeout(resolve, 0))
            since = performance.now()
          }
        }
      }
      await Promise.all([load(), load(), load()])
      if (id !== serial || !available.size) return
      for (let i = 2; i < data.mapping.length; i += 3)
        if (!available.has(Math.abs(data.mapping[i]))) data.mapping[i] = 0
      mapping.needsUpdate = true
      const tex = new T.DataArrayTexture(pixels, size, size, count)
      tex.wrapS = tex.wrapT = T.RepeatWrapping
      tex.generateMipmaps = true
      tex.minFilter = T.LinearMipmapLinearFilter
      tex.magFilter = T.LinearFilter
      tex.needsUpdate = true
      uniforms.diffuse.value = tex
      uniforms.ready.value = true
      loaded = available.size
      request()
    }
    if (mapping)
      loadLevelTextures()
        .catch(() => {})
        .then(fallbackGround)
    else fallbackGround()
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
    $('flightMove').onclick = () => {
      mode = !mode
      controls()
    }
    $('flightCancel').onclick = reset
    $('flightApply').onclick = () => {
      try {
        const before = content(item.r),
          changes = {}
        if (point) {
          const position = point
            .map((v, i) => (v === item.xyz[i] ? item.v.position.split(',')[i] : fmt(v)))
            .join(',')
          Object.assign(changes, { position }, objectVertices(item.r, point))
          for (const k of ['upd:position', 'upd:ph_position']) if (item.v[k]) changes[k] = position
        }
        if (angles) {
          const original = rotation(item)
          changes.direction = angles
            .map((v, i) => (v === original[i] ? item.v.direction.split(',')[i] : String(+v.toFixed(9))))
            .join(',')
        }
        if (zoneScale) Object.assign(changes, zoneScale.changes)
        const approximate = point && !prepareLevel(level).lookup
        updateRow(item.r, changes)
        refreshItem(item)
        recordEdit(item.r, before, 'Трансформация в 3D')
        reset()
        focusMapItem(item)
        if (approximate) status.textContent = 'Привязка к вершинам приблизительная. Проверьте перед сборкой.'
      } catch (e) {
        status.textContent = e.message
      }
    }
    const frustum = new T.Frustum(),
      clip = new T.Matrix4()
    // Only scale the 3D buffer during sustained slow motion. HUD and picking stay at CSS resolution.
    const previousCamera = new T.Matrix4()
    let slowFrames = 0,
      reduced = false,
      settle
    function renderSize() {
      const w = hud.width,
        h = hud.height
      const ratio = Math.min(1, Math.sqrt(1800000 / (w * h))) * (reduced ? 0.75 : 1)
      gl.setSize(Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)), false)
    }
    function restoreSize() {
      slowFrames = 0
      if (!reduced) return
      reduced = false
      renderSize()
      request()
    }
    function drawFrame(now) {
      frame = 0
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const key = (k) => Number(keys.has('Key' + k))
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight')
      if (walking) {
        cam.position.y -= jump
        walker.move(
          cam.position,
          cam.rotation.y,
          key('D') - key('A'),
          key('W') - key('S'),
          dt * (fast ? 6 : 2.7),
        )
        if (velocity || jump) {
          const elapsed = Math.max(0.001, Math.min(0.2, (now - jumpTime) / 1000))
          jumpTime = now
          const next = Math.max(0, jump + velocity * elapsed - 7 * elapsed * elapsed)
          velocity -= 14 * elapsed
          const ceiling = walker.clearance(cam.position)
          jump = Math.max(0, Math.min(ceiling, next))
          if (jump === 0 || jump < next) velocity = 0
          cam.position.y += jump
        }
      } else {
        fly(cam, key, fast, dt)
      }
      const far = Math.max(
        450,
        (cam.position.y - hi[1]) * 2.4,
        span < 300 ? span * 2 : 0,
        cam.position.distanceTo(center) - span * 0.75,
      )
      uniforms.mist.value = far
      if (cam.far !== far) {
        cam.far = far
        cam.updateProjectionMatrix()
      }
      syncModels()
      syncZone()
      // Zones already draw their rotated edges. Keep the world bounds for HUD corners only.
      if (zones.has(item)) outline.visible = false
      syncWaypoints()
      // AABB culling is much tighter than a bounding sphere for flat terrain.
      cam.updateMatrixWorld()
      if (!cam.matrixWorld.equals(previousCamera)) {
        previousCamera.copy(cam.matrixWorld)
        if (!reduced) {
          slowFrames = dt > 0.022 ? slowFrames + 1 : Math.max(0, slowFrames - 1)
          if (slowFrames >= 5) {
            reduced = true
            renderSize()
          }
        }
        clearTimeout(settle)
        settle = setTimeout(restoreSize, 250)
      }
      frustum.setFromProjectionMatrix(clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
      for (const mesh of meshes) {
        const box = mesh.geometry.boundingBox
        mesh.visible =
          (!mesh.userData.decal || uniforms.ready.value) &&
          frustum.intersectsBox(box) &&
          (!mesh.userData.foliage || (showTrees && box.distanceToPoint(cam.position) < 180))
      }
      ai.update()
      gl.render(scene, cam)
      const w = hud.width,
        h = hud.height
      ctx.clearRect(0, 0, w, h)
      spots = []
      const bounds = zones.get(item)?.userData.bounds
      if (bounds && !bounds.isEmpty()) drawZoneSelection(bounds, w, h)
      for (const it of pins) {
        if (
          it !== item &&
          cam.position.y < hi[1] + 80 &&
          vector.set(it.xyz[0], it.xyz[1], -it.xyz[2]).distanceToSquared(cam.position) > 120 ** 2
        )
          continue
        if (inBatch(it)) {
          vector.copy(world(it.xyz)).project(cam)
          if (Math.max(Math.abs(vector.x), Math.abs(vector.y), Math.abs(vector.z)) <= 1) {
            ctx.strokeStyle = '#ffd56d'
            ctx.strokeRect(((1 + vector.x) * w) / 2 - 12, ((1 - vector.y) * h) / 2 - 12, 24, 24)
          }
        }
        if (it.anomaly && zones.has(it)) {
          const group = zones.get(it)
          if (!group.visible || !group.children.length) continue
          vector.setFromMatrixPosition(group.children[0].matrixWorld).project(cam)
          if (Math.max(Math.abs(vector.x), Math.abs(vector.y), Math.abs(vector.z)) > 1) continue
          const x = ((1 + vector.x) * w) / 2,
            centerY = ((1 - vector.y) * h) / 2
          const extent = vector.setFromMatrixScale(group.children[0].matrixWorld).length() / Math.sqrt(3)
          vector.setFromMatrixPosition(group.children[0].matrixWorld)
          const offset =
            (extent * h * cam.projectionMatrix.elements[5]) /
            (2 * Math.max(0.1, vector.distanceTo(cam.position)))
          const y = centerY - Math.min(110, Math.max(21, offset * 0.84))
          spots.push({ x, y, it })
          ctx.drawImage(anomalyIcon(it.anomaly), x - 11, y - 11, 22, 22)
          continue
        }
        if (models.has(it) || zones.has(it)) continue
        vector.copy(world(it === item && point ? point : it.xyz)).project(cam)
        if (Math.max(Math.abs(vector.x), Math.abs(vector.y), Math.abs(vector.z)) > 1) continue
        const x = ((1 + vector.x) * w) / 2,
          y = ((1 - vector.y) * h) / 2
        spots.push({ x, y, it })
        const icon =
          it.anomaly || it.meta.sign
            ? anomalyIcon(it.anomaly || it.meta.sign)
            : it.stash || markerIcon(it.kind)
        ctx.drawImage(icon, x - 10, y - 10, 20, 20)
        if (it === item) {
          ctx.strokeStyle = '#ffb737'
          ctx.strokeRect(x - 11, y - 11, 22, 22)
        }
      }
      for (const { pin, rows } of squadSpots) {
        vector.copy(world(pin.xyz))
        vector.y += 1.9
        vector.project(cam)
        if (Math.max(Math.abs(vector.x), Math.abs(vector.y), Math.abs(vector.z)) > 1) continue
        const x = ((1 + vector.x) * w) / 2, y = ((1 - vector.y) * h) / 2
        paintSquadPin(ctx, pin, rows.length, x, y)
        spots.push({ x, y: y - 15, it: { squad: pin } })
      }
      $('flightCoords').textContent =
        label(xyz(cam.position)) +
        ' · ' +
        data.count.toLocaleString('ru') +
        ' △ · ' +
        (uniforms.hasMap.value ? 'DDS + ' : '') +
        (data.mapping ? 'GEOM · DDS ' + loaded + '/' + data.layers.length : data.fast ? 'GEOMX' : 'CFORM')
      if (keys.size || velocity || jump) request()
    }
    const events = new AbortController()
    const listen = (target, type, fn, capture = false) =>
      target.addEventListener(type, fn, { signal: events.signal, capture })
    if (level) {
      listen($('flightAxes'), 'click', (e) => {
        if (!e.target.dataset.axis) return
        axes[modeTool] = e.target.dataset.axis
        controls()
        hud.focus()
      })
      listen($('mapTools'), 'click', (e) => {
        if (!e.target.closest('[data-tool]')) return
        cancelPlacement()
        dragging = null
        mode = false
        controls()
      })
      listen($('library'), 'close', () => {
        if (placing) {
          mode = false
          controls()
        }
      })
      listen(
        $('mapTools'),
        'click',
        (e) => {
          if ((point || angles || zoneScale) && e.target.closest('#addObject,#inspect,#removeMap')) {
            e.stopPropagation()
            status.textContent = 'Примените правки или отмените их'
          }
        },
        true,
      )
    }
    listen(dialog, 'squadFilter', () => {
      refreshSquads()
      controls()
    })
    listen(dialog, 'routeFocus', () => {
      if (pointSelection) lookAt(world(pointSelection.xyz), 5, 8)
      request()
    })
    listen(dialog, 'sceneFilter', () => {
      if (!level) return
      if ((bulkSelection || (routeMode() && selectedPoints.size)) && following) followMouse(false)
      if (bulkSelection || selected || routeMode()) ai.clearSelection()
      pins = routeMode() ? [] : visible.slice()
      refreshSquads()
      if (item !== selected || !pins.includes(item)) {
        item = pins.includes(selected) ? selected : null
        reset()
      } else controls()
    })
    let following = false,
      ctrlAlone = false
    const locked = () => document.pointerLockElement === hud
    function followMouse(on) {
      following = on
      dragging = null
      ctrlAlone = false
      if (on) {
        hud.focus()
        // With no browser permission, relative movement still works over the canvas.
        try {
          hud.requestPointerLock?.()?.catch(() => {})
        } catch {}
      } else if (locked()) document.exitPointerLock()
      guide.textContent = walking
        ? 'WASD · идти　 Shift · бег　 Пробел · прыжок　 ' +
          (on ? 'Мышь · обзор　 Ctrl · освободить курсор' : 'Тяните фон мышью　 Ctrl · привязать камеру')
        : on
          ? 'Ctrl · освободить курсор　 Мышь · обзор　 WASD · полёт　 Q/E · высота　 Shift · ускорение'
          : flightGuide
    }
    listen(document, 'pointerlockchange', () => {
      if (locked() && !following) document.exitPointerLock()
      else if (!locked() && following) followMouse(false)
    })
    listen(hud, 'mousemove', (e) => {
      if (!following || document.querySelector('dialog[open]')) return
      rotateCamera(cam, cam.rotation.x, cam.rotation.y, e.movementX, e.movementY)
      request()
    })
    // Toggle on release so Ctrl+Z and other shortcuts keep their normal meaning.
    listen(
      window,
      'keydown',
      (e) => {
        if (e.key !== 'Control') ctrlAlone = false
        else if (!e.repeat)
          ctrlAlone =
            !e.altKey &&
            !e.shiftKey &&
            !e.metaKey &&
            !e.target.matches('input,textarea,select,[contenteditable]') &&
            !document.querySelector('dialog[open]')
      },
      true,
    )
    listen(window, 'keyup', (e) => {
      if (e.key !== 'Control' || !ctrlAlone) return
      ctrlAlone = false
      if (!document.querySelector('dialog[open]')) followMouse(!following)
    })
    listen(window, 'blur', () => {
      ctrlAlone = false
      if (following) followMouse(false)
    })
    listen(window, 'keydown', (e) => {
      if (document.querySelector('dialog[open]')) return
      if (e.defaultPrevented) return
      if (e.key === 'Escape' && dialog.contains(e.target)) hud.focus()
      else if (
        e.target.matches('input,textarea,select,[contenteditable]') ||
        document.querySelector('dialog[open]')
      )
        return
      if (walking && e.code === 'Space' && !e.target.matches('button')) {
        e.preventDefault()
        if (!e.repeat && !jump && !velocity) {
          velocity = 5
          jumpTime = performance.now()
          request()
        }
        return
      }
      if (e.key === 'Escape') {
        if (following) return followMouse(false)
        if (panel.classList.contains('widePda')) {
          wide(false)
          return
        }
        if (mode || angles || point || zoneScale) reset()
        else close()
        return
      }
      if (!/^(Key[WASDQE]|ShiftLeft|ShiftRight)$/.test(e.code) || e.ctrlKey || e.altKey) return
      e.preventDefault()
      keys.add(e.code)
      request()
    })
    listen(window, 'keyup', (e) => keys.delete(e.code))
    listen(window, 'blur', () => keys.clear())
    listen(hud, 'wheel', (e) => {
      e.preventDefault()
      if (walking) return
      dolly(cam, e, hi[1])
      request()
    })
    listen(hud, 'dblclick', (e) => {
      if (following || mode || placing) return
      if (item && pick(e) === item) {
        focus()
        return
      }
      ray.setFromCamera({ x: (2 * e.offsetX) / hud.width - 1, y: 1 - (2 * e.offsetY) / hud.height }, cam)
      const hit = ray.intersectObjects(surfaces, false)[0]
      if (hit) lookAt(hit.point, Math.min(18, hit.distance * 0.25), Math.min(30, hit.distance * 0.4))
    })
    function aim(e) {
      ray.setFromCamera({ x: (2 * e.offsetX) / hud.width - 1, y: 1 - (2 * e.offsetY) / hud.height }, cam)
    }
    function pick(e) {
      for (let i = spots.length - 1; i >= 0; i--) {
        const s = spots[i]
        if (s.it.squad && Math.abs(s.x - e.offsetX) <= 12 && Math.abs(s.y - e.offsetY) <= 12) return s.it
      }
      aim(e)
      const model = ray.intersectObjects([...models.values()], true)[0]
      // Ignore wireframe children. Their line tolerance can exceed the entire box.
      const zone = ray.intersectObjects(
        [...zones.values()].filter((group) => group.visible).flatMap((group) => group.children),
        false,
      )[0]
      if (model || zone) {
        const limit = (ray.intersectObjects(surfaces, false)[0]?.distance ?? Infinity) + 0.03
        if (model && model.distance <= limit) return model.object.userData.it
        if (zone && zone.distance <= limit) return zone.object.userData.it
      }
      let best = null,
        d = 12
      for (const s of spots) {
        const r = Math.hypot(s.x - e.offsetX, s.y - e.offsetY)
        if (r < d) {
          d = r
          best = s.it
        }
      }
      return best
    }
    listen(hud, 'contextmenu', (e) => e.preventDefault())
    listen(hud, 'pointerdown', (e) => {
      hud.focus()
      if (following) return
      hud.setPointerCapture(e.pointerId)
      const gridOnly = ai.editing() && ai.painting()
      const target = mode || placing || gridOnly || e.button !== 0 ? null : pick(e)
      if (target || mode || placing) ai.clearSelection()
      if (target?.squad) {
        if (point || angles || zoneScale) status.textContent = 'Примените правки или отмените их'
        else {
          item = null
          selectSquad(target.squad)
          reset()
        }
        return
      }
      if (target && e.shiftKey && e.button === 0) {
        if (point || angles || zoneScale) status.textContent = 'Примените правки или отмените их'
        else toggleObject(target)
        return
      }
      if (target && target !== item) {
        if (point || angles || zoneScale) {
          status.textContent = 'Примените правки или отмените их'
          return
        }
        item = target
        focusMapItem(item)
        reset()
      }
      dragging = {
        x: e.clientX,
        y: e.clientY,
        pitch: cam.rotation.x,
        yaw: cam.rotation.y,
        moved: false,
        target,
        resize:
          target &&
          level &&
          (modeTool === 'scale' || (modeTool === 'stretch' && hasBox())) &&
          item?.v.shapes &&
          !placing &&
          !mode &&
          e.button === 0,
        ratio: zoneScale?.ratios || { all: 1, x: 1, y: 1, z: 1 },
        axis: modeTool === 'stretch' ? axes.stretch : 'all',
        turn: modeTool === 'rotate',
      }
      if (target) {
        dragging.start = [...(point || target.xyz)]
        dragging.angles = angles || rotation(target)
        // Fixed screen scale avoids ray/plane intersections at the horizon.
        const start = world(dragging.start)
        const depth = Math.abs(start.clone().applyMatrix4(cam.matrixWorldInverse).z)
        dragging.unit = (2 * Math.tan((cam.fov * Math.PI) / 360) * Math.max(0.3, depth)) / hud.clientHeight
        dragging.floor = walker?.surface(start, 0.65, 12)?.point.y
        dragging.offset = dragging.floor == null ? 0 : start.y - dragging.floor
        dragging.lastX = e.clientX
        dragging.lastY = e.clientY
      }
    })
    listen(hud, 'pointermove', (e) => {
      if (!dragging) return
      const dx = e.clientX - dragging.x,
        dy = e.clientY - dragging.y
      if (!dragging.moved && Math.hypot(dx, dy) < 3) return
      dragging.moved = true
      if (dragging.resize) {
        const axis = dragging.axis
        dragging.vertical ??= Math.abs(dy) > Math.abs(dx)
        const delta = dragging.vertical ? -dy : dx
        const { ratio } = dragging
        const factor = Math.max(0.05, Math.min(20, ratio[axis] * Math.exp(delta / (e.shiftKey ? 500 : 100))))
        const ratios = { ...ratio, [axis]: factor }
        const changes = {}
        scaleZone(changes, item.v, ratios)
        const label = (axis === 'all' ? '' : axis.toUpperCase() + ' ') + Math.round(factor * 100) + ' %'
        zoneScale = Object.keys(changes).length
          ? { ratios, changes, label, preview: { ...item.v, ...changes } }
          : null
        controls()
        return
      }
      if (dragging.target && modeTool !== 'pick') {
        if (dragging.turn) {
          angles = [...dragging.angles]
          rotateObject(dx * (e.shiftKey ? 0.1 : 0.6))
        } else if (modeTool === 'move') {
          const speed = dragging.unit * (e.shiftKey ? 0.1 : 1)
          const side = (e.clientX - dragging.lastX) * speed
          const forward =
            ((dragging.lastY - e.clientY) * speed) / Math.max(0.4, Math.abs(Math.sin(dragging.pitch)))
          dragging.lastX = e.clientX
          dragging.lastY = e.clientY
          const pos = world(point || dragging.start),
            c = Math.cos(dragging.yaw),
            s = Math.sin(dragging.yaw)
          pos.x += side * c - forward * s
          pos.z -= side * s + forward * c
          const gap = Math.max(1, Math.hypot(side, forward))
          const floor = walker?.surface(new T.Vector3(pos.x, dragging.floor ?? pos.y, pos.z), gap, gap + 5)
          if (floor) {
            dragging.floor = floor.point.y
            pos.y = dragging.floor + dragging.offset
          }
          point = xyz(pos)
          controls()
        }
        return
      }
      rotateCamera(cam, dragging.pitch, dragging.yaw, dx, dy)
      request()
    })
    listen(hud, 'pointercancel', () => (dragging = null))
    listen(hud, 'pointerup', (e) => {
      const click = e.button === 0 && dragging && !dragging.moved && !dragging.target
      dragging = null
      if (!click) return
      if (ai.editing() && !mode && !placing && e.button === 0) {
        if (point || angles || zoneScale) {
          status.textContent = 'Примените правки объекта или отмените их'
          return
        }
        aim(e)
        if (item || bulkSelection) {
          item = null
          focusMapItem(null)
          reset()
        }
        ai.paint(ray, e.shiftKey)
        return
      }
      if (wayMesh && !mode && !placing) {
        aim(e)
        const hit = ray.intersectObject(wayMesh, false)[0]
        if (hit && hit.distance <= (ray.intersectObjects(surfaces, false)[0]?.distance ?? Infinity) + 0.03) {
          const { t, p } = wayRefs[Math.floor(hit.instanceId / wayMesh.userData.barsPerPoint)]
          if (e.shiftKey) togglePoints([p])
          else selectRoute(t, p)
        } else if (modeTool === 'move' && pointSelection) {
          const floor = ray.intersectObjects(surfaces, false)[0]
          if (floor)
            try {
              editPoints(routeSelection, [[pointSelection, xyz(floor.point)]])
            } catch (err) {
              status.textContent = err.message
            }
        } else if (e.button === 0 && (routeSelection || selectedPoints.size)) selectPoints([])
        return
      }
      if (mode || placing) {
        aim(e)
        const hit = ray.intersectObjects(surfaces, false)[0]
        if (!hit) {
          status.textContent = 'Выберите точку на поверхности'
          return
        }
        if (placing) {
          status.textContent = ''
          placeObject(null, xyz(hit.point)).catch((e) => {
            if (id === serial) status.textContent = e.message
          })
          return
        }
        point = xyz(hit.point)
        mode = false
        controls()
      } else if (!point && !angles && !zoneScale) {
        item = null
        if (level) focusMapItem(null)
        reset()
      }
    })
    const observer = new ResizeObserver(() => {
      const w = (hud.width = Math.max(1, view.clientWidth)),
        h = (hud.height = Math.max(1, view.clientHeight))
      renderSize()
      cam.aspect = w / h
      cam.updateProjectionMatrix()
      request()
    })
    observer.observe(view)
    dispose = () => {
      cameraMode(false, false)
      followMouse(false)
      $('flightPick').hidden = true
      for (const button of ['flightMove', 'flightCancel', 'flightApply']) $(button).onclick = null
      precision.replaceChildren()
      events.abort()
      clearTimeout(settle)
      observer.disconnect()
      cancelAnimationFrame(frame)
      ai.dispose()
      wayMesh?.dispose()
      for (const resource of zoneResources) resource.dispose()
      destroyModels()
      for (const mesh of meshes) mesh.geometry.dispose()
      for (const u of [uniforms.turf, uniforms.stone, uniforms.atlas, uniforms.diffuse, uniforms.terrainMap])
        u.value?.dispose()
      cutout.dispose()
      decal.dispose()
      mat.dispose()
      gl.dispose()
      gl.forceContextLoss()
      gl.domElement.remove()
      ctx.clearRect(0, 0, hud.width, hud.height)
      for (const b of pda.querySelectorAll('#flight button, #flightTools button')) b.onclick = null
    }
    reset()
    if (item || (level && squadPin)) {
      focus()
    } else if (
      data.textures?.includes('terrain/terrain_escape') &&
      lo[0] < -210 &&
      lo[2] < -150 &&
      hi[0] > 0 &&
      hi[2] > 0
    ) {
      lookAt(world([-205, -20, -135]), 24, 42)
    } else home()
    if (document.activeElement === hud && !document.querySelector('dialog[open]')) followMouse(true)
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
