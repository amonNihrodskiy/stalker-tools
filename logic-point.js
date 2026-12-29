// Orbit the static level, cutting above the chosen floor. X-Ray +Z is Three.js -Z.
async function logicPointScene(level, start, paths, probe, place, view, active, title) {
  const dialog = logicPopup(title + ' · 3D')
  dialog.classList.add('lsScene')
  const tools = lv(dialog, 'div', '', 'lsSceneTools')
  const cut = lvButton(tools, 'Срез сверху', null)
  const height = lv(tools, 'input')
  height.type = 'range'
  height.setAttribute('aria-label', 'Высота среза')
  height.step = '0.1'
  const label = lv(tools, 'output')
  const canvas = lv(dialog, 'canvas')
  const footer = lv(dialog, 'div', '', 'lsSceneTools')
  const status = lv(footer, 'strong', 'Выберите поверхность')
  const confirm = lvButton(footer, 'Поставить точку', () => {
    try {
      place(selected)
      dialog.close()
    } catch (e) {
      status.textContent = e.message
    }
  })
  confirm.className = 'primary'
  confirm.disabled = true
  lv(dialog, 'small', 'ЛКМ — выбрать · Перетаскивание — поворот · ПКМ — перемещение · Колесо — масштаб')
  let clipped = view.clipped ?? false,
    selected,
    renderer,
    observer,
    worker,
    cancelDecode
  const release = new Set()
  dialog.addEventListener('close', () => {
    cancelDecode?.()
    worker?.terminate()
    operation('', undefined, dialog)
    observer?.disconnect()
    for (const resource of release) resource.dispose()
    renderer?.dispose()
    renderer?.forceContextLoss()
  })
  tools.inert = true
  operation('Чтение геометрии…', null, dialog)
  try {
    const { engine, geometry } = window.levelViewResources
    const T = await engine()
    let data = view.data
    for (const kind of ['geom', 'geomx', 'cform']) {
      if (!dialog.open) return
      if (data) break
      try {
        const raw = await geometry(level, kind)
        if (!dialog.open) return
        if (location.protocol === 'file:') data = decodeCform(raw)
        else
          data = await new Promise((resolve, reject) => {
            cancelDecode = () => reject(Error('Окно закрыто'))
            worker = new Worker($('levelDecoder').src)
            worker.onmessage = (e) => (e.data.error ? reject(Error(e.data.error)) : resolve(e.data))
            worker.onerror = () => reject(Error('Ошибка геометрии'))
            worker.postMessage(raw, raw.level ? [raw.level, raw.geom || raw.geomx] : [raw])
          })
        break
      } catch (e) {
        if (!dialog.open) return
        if (kind === 'cform') throw Error('Нужна геометрия локации · level.geom или level.cform')
      } finally {
        worker?.terminate()
        cancelDecode = null
      }
    }
    if (!dialog.open) return
    view.data = data
    const scene = new T.Scene(),
      cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.05, 2000)
    const center = new T.Vector3(start[0], start[1], -start[2])
    renderer = new T.WebGLRenderer({ canvas, antialias: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
    renderer.setClearColor(0x202721)
    const sun = new T.DirectionalLight(0xffefd4, 2)
    sun.position.set(2, 6, 4)
    scene.add(sun, new T.HemisphereLight(0xfff5de, 0x5b625b, 1.5))
    const positions = new T.BufferAttribute(data.positions, 3)
    const mat = new T.MeshStandardMaterial({ color: 0xbcb5a3, flatShading: true, side: T.DoubleSide })
    release.add(mat)
    const meshes = []
    data.tiles.forEach((tile, i) => {
      if (data.vegetationTiles[i] || data.decalTiles[i]) return
      const geo = new T.BufferGeometry()
      geo.setAttribute('position', positions)
      geo.setIndex(new T.BufferAttribute(tile, 1))
      const bounds = new T.Box3(),
        v = new T.Vector3()
      for (const j of tile) bounds.expandByPoint(v.fromBufferAttribute(positions, j))
      geo.boundingBox = bounds
      geo.boundingSphere = bounds.getBoundingSphere(new T.Sphere())
      const mesh = new T.Mesh(geo, mat)
      meshes.push(mesh)
      scene.add(mesh)
      release.add(geo)
    })
    function marker(color) {
      const m = new T.Mesh(
        new T.SphereGeometry(0.14, 12, 8),
        new T.MeshBasicMaterial({ color, depthTest: false }),
      )
      m.renderOrder = 2
      release.add(m.geometry)
      release.add(m.material)
      scene.add(m)
      return m
    }
    const pins = paths.flatMap((p) =>
      p.points.map(({ xyz: [x, y, z] }) => {
        const pin = marker(p.look ? 0x8acbff : 0xffbf51)
        pin.position.set(x, y + 0.1, -z)
        return pin
      }),
    )
    const cursor = marker(0x91ff68)
    cursor.renderOrder = 3
    cursor.visible = false
    let yaw = view.yaw ?? 0,
      pitch = view.pitch ?? 0.85,
      span = view.span ?? 18,
      drag
    const more =
      active.multi &&
      lvButton(footer, 'Добавить и продолжить', () => {
        try {
          place(selected)
          const pin = marker(0xffbf51)
          const [x, y, z] = selected.xyz
          pin.position.set(x, y + 0.1, -z)
          pins.push(pin)
          updateCut()
          status.textContent = 'Точек · ' + active.points.length
        } catch (e) {
          status.textContent = e.message
        }
      })
    footer.append(confirm)
    function draw() {
      Object.assign(view, { yaw, pitch, span, clipped, height: Number(height.value) })
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
      cam.left = (-span * aspect) / 2
      cam.right = -cam.left
      cam.top = span / 2
      cam.bottom = -cam.top
      cam.position
        .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
        .multiplyScalar(500)
        .add(center)
      cam.lookAt(center)
      cam.updateProjectionMatrix()
      renderer.render(scene, cam)
    }
    observer = new ResizeObserver(() => {
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
      draw()
    })
    observer.observe(canvas)
    height.min = Math.min(start[1] - 10, data.min[1])
    height.max = Math.max(start[1] + 10, data.max[1] + 1)
    height.value = view.height ?? start[1] + 1.6
    function updateCut() {
      const y = Number(height.value)
      cut.setAttribute('aria-pressed', String(clipped))
      label.textContent = clipped ? 'Y ' + y.toFixed(1) + ' м' : 'Все этажи'
      renderer.clippingPlanes = clipped ? [new T.Plane(new T.Vector3(0, -1, 0), y)] : []
      for (const pin of pins) pin.visible = !clipped || pin.position.y <= y
      cursor.visible = false
      selected = null
      confirm.disabled = true
      if (more) more.disabled = true
      status.textContent = 'Выберите поверхность'
      draw()
    }
    cut.onclick = () => {
      clipped = !clipped
      updateCut()
    }
    height.oninput = () => {
      clipped = true
      updateCut()
    }
    tools.inert = false
    updateCut()
    const ray = new T.Raycaster()
    function pick(e, commit) {
      ray.setFromCamera(
        { x: (2 * e.offsetX) / canvas.clientWidth - 1, y: 1 - (2 * e.offsetY) / canvas.clientHeight },
        cam,
      )
      const hit = ray
        .intersectObjects(meshes, false)
        .find((h) => !clipped || h.point.y <= Number(height.value))
      const result =
        hit && probe(hit.point.x, -hit.point.z, hit.point.y, Math.min(0.4, (span * 10) / canvas.clientHeight))
      cursor.visible = !!result
      if (result) {
        const [x, y, z] = result.xyz
        cursor.position.set(x, y, -z)
        cursor.material.color.set(result.color)
      }
      status.textContent = result
        ? result.title +
          (result.error ? '' : ' · X ' + result.xyz[0].toFixed(2) + ' · Z ' + result.xyz[2].toFixed(2))
        : 'Нет поверхности'
      if (commit) {
        selected = result?.error ? null : result
        confirm.disabled = !result || !!result.error
        if (more) more.disabled = confirm.disabled
      }
      draw()
    }
    canvas.oncontextmenu = (e) => e.preventDefault()
    canvas.onwheel = (e) => {
      e.preventDefault()
      span = Math.max(2, Math.min(160, span * Math.exp(e.deltaY * 0.001)))
      draw()
    }
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId)
      drag = {
        x: e.clientX,
        y: e.clientY,
        pan: e.button !== 0 || e.shiftKey,
        center: center.clone(),
        yaw,
        pitch,
      }
    }
    canvas.onpointermove = (e) => {
      if (!drag) {
        if (!selected) pick(e, false)
        return
      }
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (drag.pan) {
        const k = span / canvas.clientHeight
        center
          .copy(drag.center)
          .add(
            new T.Vector3(-dx * k, 0, (-dy * k) / Math.sin(pitch)).applyAxisAngle(
              new T.Vector3(0, 1, 0),
              yaw,
            ),
          )
      } else {
        yaw = drag.yaw - dx * 0.009
        pitch = Math.min(1.56, Math.max(0.14, drag.pitch + dy * 0.009))
      }
      draw()
    }
    canvas.onpointerup = (e) => {
      if (drag && !drag.pan && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) pick(e, true)
      drag = null
    }
    canvas.onpointercancel = () => (drag = null)
  } catch (e) {
    dialog.close()
    throw e
  } finally {
    operation('', undefined, dialog)
  }
}
