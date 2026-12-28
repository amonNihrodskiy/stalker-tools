// A snapshot of the selected source. No dependency on a loaded spawn or its caches.
class NpcSource {
  constructor(root) {
    this.root = root instanceof Map ? new Map(root) : root
    this.signal = typeof gamedata !== 'undefined' ? gamedata.controller.signal : null
    this.cat = makeCatalog()
    this.paths = new Map()
    this.docs = new Map()
    this.dialogs = new Map()
    this.dialogFiles = new Map()
    this.voices = new Map()
    this.images = new Map()
    this.errors = []
    this.models = new Set()
    this.cat.local = typeof root !== 'string'
    this.cat.standardPortraits = root === defaultSource
  }
  async read(path) {
    this.signal?.throwIfAborted()
    const key = path.toLowerCase().replaceAll('\\', '/')
    if (key.split('/').some((x) => !x || x === '..' || x === '.')) throw Error('Недопустимый путь')
    if (typeof this.root === 'string') {
      const url = parseSource(this.root) + key.split('/').map(encodeURIComponent).join('/')
      const reply = await fetch(url, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal:
          this.signal && AbortSignal.any
            ? AbortSignal.any([this.signal, AbortSignal.timeout(15000)])
            : AbortSignal.timeout(15000),
      })
      if (!reply.ok || reply.headers.get('content-type')?.includes('text/html'))
        throw Error('Нет файла ' + path)
      return reply.arrayBuffer()
    }
    if (this.root instanceof Map) {
      const file = this.root.get(key)
      if (!file) throw Error('Нет файла ' + path)
      return file.arrayBuffer()
    }
    return (await localFile(this.root, key)).arrayBuffer()
  }
  image(name) {
    const path = 'textures/' + modelKey(name).replace(/\.dds$/, '') + '.dds'
    if (!this.images.has(path))
      this.images.set(
        path,
        this.read(path)
          .then((b) => dds(b))
          .catch(() => null),
      )
    return this.images.get(path)
  }
  async index({ includeAdditional = false } = {}) {
    const add = (path) => {
      const key = path.toLowerCase()
      if (/^sounds\/characters_voice\/.+\/.+\.ogg$/.test(key)) {
        const folder = key.split('/').slice(1, -1).slice(0, 3).join('\\') + '\\'
        if (!this.voices.has(folder)) this.voices.set(folder, [])
        this.voices.get(folder).push(key)
      }
      if (/^config\/.*\.(xml|ltx)$/.test(key)) this.paths.set(key, path)
      if (/^meshes\/actors?\/.*\.ogf$/.test(key)) this.models.add(path.slice(7, -4).replaceAll('/', '\\'))
    }
    if (this.root instanceof Map) for (const path of this.root.keys()) add(path)
    else if (typeof this.root === 'string') {
      const paths = (prefix, names, suffix = '.xml') =>
        names.split(' ').forEach((name) => add('config/' + prefix + name + suffix))
      paths(
        'gameplay/character_desc_',
        'escape general garbage agroprom bar darkvalley yantar military radar pripyat aes aes2 dar deadcity sarcofag simulation bandit dolg ecolog killer monolit soldier stalker svoboda zombied kishka',
      )
      paths('gameplay/', 'dialogs character_food character_drugs character_items')
      paths('misc/', 'death_generic', '.ltx')
      paths('creatures/', 'game_relations', '.ltx')
      paths('gameplay/dialogs_', 'escape bar darkvalley military yantar repair alchemy faction_change')
      paths(
        'text/' + (this.cat.standardPortraits ? 'eng' : 'rus') + '/',
        'stable_bio_name stable_dialogs stable_dialogs_escape stable_dialogs_bar stable_dialogs_darkvalley stable_dialogs_military stable_dialogs_yantar string_table_items string_table_general',
      )
      paths('text/rus/', 'stable_bio_name')
      paths('misc/', 'items artefacts outfit quest_items unique_items', '.ltx')
      paths(
        'weapons/',
        'w_abakan w_ak74 w_ak74u w_beretta w_binoc w_bm16 w_bolt w_colt1911 w_desert_eagle w_f1 w_fn2000 w_fort w_g36 w_gauss w_groza w_hpsa w_knife w_l85 w_lr300 w_mac10 w_mp5 w_pb w_pm w_rg6 w_rgd5 w_rpg7 w_sig220 w_sig550 w_spas12 w_svd w_svu w_toz34 w_ups w_val w_vintorez w_walther w_wincheaster1300 weapons',
        '.ltx',
      )
      if (!this.cat.standardPortraits) paths('ui/', 'ui_icons_npc ui_iconstotal ui_npc_unique')
    } else {
      await allow(this.root, 'read')
      async function walk(dir, base) {
        for await (const [name, f] of dir.entries()) {
          const path = base + '/' + name
          if (f.kind === 'directory') await walk(f, path)
          else add(path)
        }
      }
      const config = await child(this.root, 'config', true)
      await walk(await child(config, 'gameplay', true), 'config/gameplay')
      add('config/system.ltx')
      add('config/creatures/game_relations.ltx')
      this.scanConfig = () => Promise.all(['text','ui','weapons','misc','mods'].map(async folder => {
        try { await walk(await child(config, folder, true), 'config/' + folder) } catch {}
      }))
      this.scanExtraItems = async () => {
        for await (const [name, entry] of config.entries()) {
          if (this.signal?.aborted) return
          if (/^(text|ui|weapons|misc|mods|gameplay)$/i.test(name)) continue
          if (entry.kind === 'directory') await walk(entry, 'config/' + name)
          else if (name.endsWith('.ltx')) add('config/' + name)
        }
      }
      const scan = (top, folder) => async () => {
        try {
          await walk(await child(await child(this.root, top, true), folder, true), top + '/' + folder)
        } catch {}
      }
      this.scanVoice = scan('sounds', 'characters_voice')
      this.scanModels = () => Promise.all(['actors', 'actor'].map(folder => scan('meshes', folder)()))
    }
    const online = typeof this.root === 'string'
    let system = ''
    if (online || this.paths.has('config/system.ltx')) {
      try {
        system = decodeConfig(await this.read('config/system.ltx'))
      } catch (e) {
        if (!online && e.name !== 'NotFoundError') throw e
      }
    }
    const registered = profilePaths(system, true)
    const profiles = new Set(registered || [])
    if (!registered || includeAdditional) {
      for (const path of [...this.paths.keys()].sort())
        if (/^config\/gameplay\/(?:.*\/)?character_desc[^/]*\.xml$/.test(path)) profiles.add(path)
    }
    const processed = new Set()
    while (profiles.size > processed.size) {
      await this.pool(
        [...profiles].filter((path) => !processed.has(path)),
        async (path) => {
          processed.add(path)
          try {
            if (online) this.paths.set(path, path)
            const data = await this.read(path)
            const text = decodeConfig(data)
            for (const ref of includedProfiles(text, path)) {
              if ((!online && this.paths.has(ref)) || (online && profiles.size < 512)) profiles.add(ref)
            }
            if (!/<specific_character\s/.test(text) && !path.split('/').at(-1).startsWith('character_desc'))
              return
            const doc = NpcXml.open(data)
            if (!doc.people.length && !registered?.includes(path) && online) return
            this.docs.set(path, doc)
            for (const p of doc.people) if (p.values.visual) this.models.add(p.values.visual)
          } catch (e) {
            if (!online || registered?.includes(path) || !e.message.startsWith('Нет файла ')) this.errors.push(path + ' · ' + e.message)
          }
        },
      )
      if (this.signal?.aborted) return
    }
    this.docs = new Map([...this.docs].sort(([a], [b]) => a.localeCompare(b)))
    if (!this.docs.size) throw Error(this.errors[0] || 'Не найдены config/gameplay/character_desc*.xml')
  }
  async pool(paths, fn) {
    let i = 0
    const worker = async () => {
      while (!this.signal?.aborted && i < paths.length) await fn(paths[i++])
    }
    await Promise.all(Array.from({ length: 6 }, worker))
  }
  readDialogs(path, text, external = false) {
    const xml = new DOMParser().parseFromString(
      '<root>' +
        text
          .replace(/<!--[\s\S]*?-->|<\?xml[^>]*>/gi, '')
          .replace(/&(?!#\d+;|amp;|lt;|gt;|quot;|apos;)/g, '&amp;') +
        '</root>',
      'application/xml',
    )
    const nodes = [...xml.querySelectorAll('dialog[id]')]
    if (external && (xml.querySelector('parsererror') || !nodes.length))
      throw Error('Нужен XML с диалогами и списками реплик.')
    const ids = new Set()
    for (const node of nodes) {
      const id = node.getAttribute('id').trim()
      if (!id) continue
      if (external && (this.dialogs.has(id) || ids.has(id)))
        throw Error('Диалог с таким идентификатором уже загружен. Выберите его в списке файлов.')
      ids.add(id)
    }
    for (const node of nodes) {
      const id = node.getAttribute('id').trim()
      if (!id) continue
      this.dialogs.set(id,node)
      this.dialogFiles.set(id,path)
    }
  }
  async resources() {
    await this.scanConfig?.()
    const paths = [...this.paths.keys()].filter((k) =>
      /^config\/(text\/(rus|eng)\/.*\.xml|ui\/.*\.xml|gameplay\/.*dialog.*\.xml|creatures\/game_relations\.ltx|(?:weapons|misc|mods)\/.*\.ltx)$/.test(
        k,
      ),
    )
    const texts = new Map()
    await this.pool(paths, async (path) => {
      try {
        const data = await this.read(path)
        if (/\/death_(generic|deneric)\.ltx$/i.test(path)) {
          const bytes = new Uint8Array(data)
          const {enabled} = NpcSupplies.keep(bytes)
          if (!this.death || path.endsWith('/death_generic.ltx')) this.death = {path, bytes, enabled}
        }
        texts.set(path, decodeConfig(data))
      } catch {}
    })
    for (const path of paths.sort((a, b) => Number(a.includes('/rus/')) - Number(b.includes('/rus/')))) {
      const text = texts.get(path)
      if (!text || this.signal?.aborted) continue
      if (path === 'config/text/rus/stable_bio_name.xml') this.russian = text
      if (path.endsWith('.ltx')) readLtx(this.cat, text)
      else if (path.includes('/gameplay/')) {
        this.readDialogs(path,text)
      } else readXml(this.cat, path, text)
    }
    if (this.cat.standardPortraits) fillOutfitIcons(this.cat)
  }
  async localize(profilePath, id, edits, build) {
    const path = 'config/text/rus/stable_bio_name.xml'
    if (/^GENERATE_NAME_/i.test(edits.name)) {
      edits = { ...edits }
      delete edits.name
    }
    if (!this.russian || this.root.kind !== 'directory' || !Object.keys(edits).length) return build(edits)
    const old = NpcXml.open(await this.read(path))
    if (decodeConfig(old.bytes.buffer) !== this.russian) throw Error('Русские тексты изменились. Перечитайте НПС.')
    const { result, keys } = NpcXml.translations(old, id, edits, this.cat.strings)
    const profile = build(keys)
    if (result !== old) {
      await allow(this.root, 'readwrite')
      let current = this.root
      const parts = this.paths.get(profilePath).split('/')
      for (const part of parts.slice(0, -1)) current = await child(current, part, true)
      await verify(await child(current, parts.at(-1)), this.docs.get(profilePath).bytes, 'Профиль изменён. Перечитайте НПС.')
      let handle = this.root
      const folders = this.paths.get(path).split('/')
      for (const part of folders.slice(0, -1)) handle = await child(handle, part, true)
      handle = await child(handle, folders.at(-1))
      await verify(handle, old.bytes, 'Файл русских текстов изменён. Перечитайте НПС.')
      await writeChecked(handle, result.bytes)
      this.russian = decodeConfig(result.bytes.buffer)
      for (const k in keys) if (keys[k]) this.cat.strings.set(keys[k], edits[k])
    }
    return profile
  }
  async extraItems() {
    await this.scanExtraItems?.()
    const paths = [...this.paths.keys()].filter(path =>
      /^config\/(?!(?:weapons|misc|mods)\/).*\.ltx$/.test(path))
    const extra = new Map()
    await this.pool(paths, async path => {
      try {
        const text = decodeConfig(await this.read(path))
        if (/^\s*(?:inv_(?:name|grid_x)|\[[^\]]+\]\s*:)/im.test(text)) extra.set(path, text)
      } catch {}
    })
    for (const path of paths.sort()) if (extra.has(path)) readLtx(this.cat, extra.get(path))
  }
  async bundles() {
    const paths = new Set([...this.paths.keys()].filter(p =>
      /^config\/gameplay\/(?!character_desc|dialog|npc_profile|storyline|info_|tasks_|encyclopedia).*\.xml$/.test(p)))
    for (const doc of this.docs.values())
      for (const p of doc.people)
        for (const key of NpcSupplies.parse(p.values.supplies).includes.keys()) paths.add('config/' + key)
    const result = new Map()
    await this.pool([...paths], async path => {
      try {
        const raw = decodeConfig(await this.read(path)).replace(/<!--[\s\S]*?-->/g,'').trim()
        if (!raw || raw.includes('<') || /^\s*\[/m.test(raw)) return
        const {items} = NpcSupplies.parse(raw, true)
        if (items.size && (/\\n/.test(raw) || [...items.keys()].some(id => this.cat.sections.has(id))))
          result.set(path.slice(7), items)
      } catch {}
    })
    return result
  }
  download(path, bytes, type) {
    const link = document.createElement('a')
    link.download = this.paths.get(path).split('/').at(-1)
    link.href = URL.createObjectURL(new Blob([bytes], { type }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  async save(path, result, keep = new Set()) {
    const death = keep.size ? this.death : null
    if (keep.size && !death) throw Error('Нет файла с секцией [keep_items]')
    const patch = death && NpcSupplies.keep(death.bytes, keep)
    const old = this.docs.get(path)
    if (!old || !this.paths.has(path)) throw Error('Файл не выбран')
    if (this.root.kind === 'directory') {
      await allow(this.root, 'readwrite')
      let dir = this.root
      const parts = this.paths.get(path).split('/')
      for (const part of parts.slice(0, -1)) dir = await child(dir, part, true)
      const handle = await child(dir, parts.at(-1))
      await verify(handle, old.bytes, 'XML изменён другой программой. Запись отменена. Перечитайте папку.')
      let target
      if (death) {
        const parts = this.paths.get(death.path).split('/')
        target = this.root
        for (const part of parts.slice(0,-1)) target = await child(target, part, true)
        target = await child(target, parts.at(-1))
        await verify(target, death.bytes, 'Файл добычи изменён. Перечитайте НПС.')
        await writeChecked(target, patch.bytes)
      }
      try {
        await writeChecked(handle, result.bytes)
      } catch (error) {
        if (target) {
          await verify(target, patch.bytes, 'Не удалось отменить изменение файла добычи. Проверьте его вручную.')
          await writeChecked(target, death.bytes)
        }
        throw error
      }
    } else {
      this.download(path, result.bytes, 'application/xml')
      if (death) this.download(death.path, patch.bytes, 'application/octet-stream')
    }
    if (death) Object.assign(death, patch)
    this.docs.set(path, result)
  }
}
