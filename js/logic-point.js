// Fly through the level, cutting above the chosen floor. X-Ray +Z is Three.js -Z.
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
  const help =
    'ЛКМ · выбрать　 Ctrl · обзор мышью　 WASD · полёт　 Q/E · высота　 Shift · ускорение　 Колесо · вперёд и назад'
  const guide = lv(dialog, 'small', help)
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
    const { engine, geometry, landscape, flightCamera, fly, turn, dolly, waypointMesh } =
      window.levelViewResources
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
      cam = flightCamera(T)
    const center = new T.Vector3(start[0], start[1], -start[2])
    renderer = new T.WebGLRenderer({ canvas, antialias: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
    scene.background = new T.Color(0xb5c4c7)
    const ceiling = { value: 1e9 }
    const terrain = landscape(T, scene, data, renderer.capabilities.isWebGL2, ceiling)
    for (const resource of [
      terrain.mat,
      terrain.cutout,
      terrain.decal,
      terrain.uniforms.turf.value,
      terrain.uniforms.stone.value,
    ])
      release.add(resource)
    const meshes = terrain.meshes.filter((mesh) => {
      release.add(mesh.geometry)
      mesh.frustumCulled = true
      mesh.visible = !mesh.userData.foliage && !mesh.userData.decal
      return mesh.visible
    })
    const cube = new T.BoxGeometry(),
      paint = new T.MeshBasicMaterial({ toneMapped: false })
    release.add(cube)
    release.add(paint)
    let pins,
      drag,
      frame,
      last,
      following = false,
      ctrl = false
    function syncPins() {
      if (pins) {
        scene.remove(pins)
        release.delete(pins)
        pins.dispose()
      }
      const refs = paths.flatMap((t) => t.points.map((p) => ({ t, p })))
      pins = waypointMesh(T, cube, paint, refs, ({ t }) => (t === active ? 0xa0ff55 : 0x35ef49))
      release.add(pins)
      scene.add(pins)
    }
    const cursor = waypointMesh(T, cube, paint, [{ p: { xyz: [0, 0, 0] } }], () => 0xffffff)
    cursor.material = paint.clone()
    release.add(cursor.material)
    release.add(cursor)
    scene.add(cursor)
    cursor.visible = false
    function home() {
      cam.position.copy(center).add(new T.Vector3(0, 3, 6))
      cam.rotation.order = 'YXZ'
      cam.lookAt(center)
    }
    home()
    if (view.position) {
      cam.position.copy(view.position)
      cam.rotation.copy(view.rotation)
    }
    lvButton(tools, '⌖', () => {
      home()
      draw()
    }).title = 'Вернуться к точке'
    syncPins()
    const more =
      active.multi &&
      lvButton(footer, 'Добавить и продолжить', () => {
        try {
          place(selected)
          syncPins()
          updateCut()
          status.textContent = 'Точек · ' + active.points.length
        } catch (e) {
          status.textContent = e.message
        }
      })
    footer.append(confirm)
    function draw() {
      Object.assign(view, {
        position: cam.position.clone(),
        rotation: cam.rotation.clone(),
        clipped,
        height: Number(height.value),
      })
      cam.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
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
      ceiling.value = clipped ? y : 1e9
      renderer.clippingPlanes = clipped ? [new T.Plane(new T.Vector3(0, -1, 0), y)] : []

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
        hit &&
        probe(
          hit.point.x,
          -hit.point.z,
          hit.point.y,
          Math.min(0.4, (hit.distance * 12) / canvas.clientHeight),
        )
      cursor.visible = !!result
      if (result) {
        const [x, y, z] = result.xyz
        cursor.position.set(x, y, -z)
        cursor.material.color.set(commit && !result.error ? 0xffcc44 : result.color)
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
    const keys = new Set(),
      events = new AbortController()
    const listen = (target, type, fn) => target.addEventListener(type, fn, { signal: events.signal })
    function move(now) {
      frame = 0
      if (!keys.size || !dialog.open) return
      fly(
        cam,
        (k) => Number(keys.has('Key' + k)),
        keys.has('ShiftLeft') || keys.has('ShiftRight'),
        Math.min(0.05, (now - last) / 1000),
      )
      last = now
      draw()
      frame = requestAnimationFrame(move)
    }
    function follow(on) {
      following = on
      drag = null
      if (on) {
        canvas.focus()
        try {
          canvas.requestPointerLock?.()?.catch(() => {})
        } catch {}
      } else if (document.pointerLockElement === canvas) document.exitPointerLock()
      guide.textContent = on
        ? 'Ctrl · освободить курсор　 Мышь · обзор　 WASD · полёт　 Q/E · высота　 Shift · ускорение'
        : help
    }
    canvas.tabIndex = 0
    canvas.focus()
    listen(document, 'pointerlockchange', () => {
      if (following && document.pointerLockElement !== canvas) follow(false)
    })
    listen(dialog, 'keydown', (e) => {
      if (!e.repeat) ctrl = e.key === 'Control' && !e.altKey && !e.shiftKey
      if (e.key === 'Escape' && following) {
        e.preventDefault()
        follow(false)
        return
      }
      if (!/^(Key[WASDQE]|ShiftLeft|ShiftRight)$/.test(e.code) || e.ctrlKey || e.altKey) return
      e.preventDefault()
      keys.add(e.code)
      if (!frame) {
        last = performance.now()
        frame = requestAnimationFrame(move)
      }
    })
    listen(dialog, 'keyup', (e) => {
      keys.delete(e.code)
      if (e.key === 'Control' && ctrl) {
        ctrl = false
        follow(!following)
      }
    })
    function stop() {
      keys.clear()
      ctrl = false
      follow(false)
      cancelAnimationFrame(frame)
      frame = 0
    }
    listen(window, 'blur', stop)
    dialog.addEventListener('close', () => {
      stop()
      events.abort()
    })
    canvas.oncontextmenu = (e) => e.preventDefault()
    canvas.onwheel = (e) => {
      e.preventDefault()
      dolly(cam, e, data.max[1])
      draw()
    }
    canvas.onpointerdown = (e) => {
      if (following) return
      canvas.focus()
      canvas.setPointerCapture(e.pointerId)
      drag = { x: e.clientX, y: e.clientY, pitch: cam.rotation.x, yaw: cam.rotation.y }
    }
    canvas.onpointermove = (e) => {
      if (following) {
        turn(cam, cam.rotation.x, cam.rotation.y, e.movementX, e.movementY)
        draw()
      } else if (drag) {
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y
        if (Math.hypot(dx, dy) >= 4) drag.moved = true
        if (drag.moved) {
          turn(cam, drag.pitch, drag.yaw, dx, dy)
          draw()
        }
      } else if (!selected) pick(e, false)
    }
    canvas.onpointerup = (e) => {
      if (drag && !drag.moved && e.button === 0) pick(e, true)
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
