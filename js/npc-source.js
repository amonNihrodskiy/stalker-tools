function communityTitle(id, title) {
  if (!id) return 'Без группировки'
  const hero=id==='actor' || id.startsWith('actor_')
  const base=id.replace(/^actor_/,'')
  const name=title || communityLabels.get(base) || ({arena_enemy:'Бойцы арены', stranger:'Чужаки'})[base] || base.replaceAll('_',' ')
  return hero && !/\(гг\)$/i.test(name)?name+' (ГГ)':name
}

// A snapshot of the selected source. No dependency on a loaded spawn or its caches.
class NpcSource {
  constructor(root) {
    this.root = root instanceof Map ? new Map(root) : root
    this.signal = typeof gamedata !== 'undefined' ? gamedata.controller.signal : null
    this.cat = makeCatalog()
    this.paths = new Map()
    this.docs = new Map()
    this.russian = new Map()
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
  syncFactions({text,xml,names}) {
    for (const key of ['game_relations','communities_relations','communities_sympathy']) this.cat.sections.delete(key)
    readLtx(this.cat,text)
    this.groupNames=names
    if (xml) this.russian.set((typeof gameId !== 'undefined' && gameId !== 'soc' ? 'config/text/rus/ui_st_pda.xml' : 'config/text/rus/string_table_general.xml'),{text:xml.text,ids:new Set(names.keys())})
  }
  drawSprite(parent, sprite, button) {
    if (!sprite) return
    return this.image(sprite.name).then((image) => {
      if (!image || !parent.isConnected) return
      const [x, y, w, h] = sprite.rect
      if (x < 0 || y < 0 || !(w > 0 && h > 0) || x + w > image.width || y + h > image.height) return
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      canvas.getContext('2d').drawImage(image, x, y, w, h, 0, 0, w, h)
      parent.replaceChildren(canvas)
      if (button) button.disabled = false
    })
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
  async index({ quests = false, includeAdditional = false, equipment = false } = {}) {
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
      if (!equipment) await walk(await child(config, 'gameplay', true), 'config/gameplay')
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
    if (quests) {
      await this.scanConfig?.()
      return
    }
    if (equipment) {
      await this.scanConfig?.()
      await this.scanExtraItems?.()
      return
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
        if (path===(typeof gameId !== 'undefined' && gameId !== 'soc' ? 'config/text/rus/ui_st_pda.xml' : 'config/text/rus/string_table_general.xml')) {
          try { this.groupNames=NpcXml.stringValues(NpcXml.open(data)) } catch {}
        }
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
      if (path.startsWith('config/text/rus/')) {
        const ids = new Set(Array.from(text.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<string\s+id\s*=\s*["']([^"']+)/gi),m=>m[1]))
        this.russian.set(path,{text,ids})
      }
      if (path.endsWith('.ltx')) readLtx(this.cat, text)
      else if (path.includes('/gameplay/')) {
        this.readDialogs(path,text)
      } else readXml(this.cat, path, text)
    }
    if (this.cat.standardPortraits) fillOutfitIcons(this.cat)
  }
  async localize(profilePath, id, edits, build) {
    if (this.root.kind !== 'directory') return build(edits)
    const grouped = new Map(), keys = {}, files = []
    for (const [field, value] of Object.entries(edits)) {
      if (!value || (field==='name' && /^GENERATE_NAME_/i.test(value))) {
        keys[field]=value
        continue
      }
      const key=id+'_'+field
      const paths=[...this.russian.keys()]
      const owns=paths.filter(p=>this.russian.get(p).ids.has(key))
      if (owns.length>1) throw Error('Строка '+key+' встречается в нескольких русских таблицах.')
      const dedicated=field==='bio' ? /\/(?:stable_|st_)?(?:bio|bios|biographies|character_bio)\.xml$/ : /\/(?:stable_|st_)?(?:name|names|character_names)\.xml$/
      // Prefer tables actually referenced by NPCs over unrelated item names.
      const references = new Set([...this.docs.values()].flatMap(d=>d.people.map(p=>p.values[field])).filter(Boolean))
      const candidates = paths.map(path=>{
        const ids=this.russian.get(path).ids
        let score=0
        for (const key of references) if (ids.has(key)) score++
        return {path,score}
      }).sort((a,b)=>b.score-a.score)
      const path=owns[0] || paths.find(p=>dedicated.test(p)) ||
        candidates.find(c=>c.score)?.path || paths.find(p=>p.endsWith('/stable_bio_name.xml')) ||
        paths.find(p=>/bio|character|npc/.test(p) && [...this.russian.get(p).ids].some(k=>k.endsWith('_'+field)))
      if (!path) throw Error('Не найдена русская таблица для '+key+' в config/text/rus.')
      if (!grouped.has(path)) grouped.set(path,{})
      grouped.get(path)[field]=value
    }
    for (const [path, changes] of grouped) {
      const old=NpcXml.open(await this.read(path))
      if (decodeConfig(old.bytes.buffer)!==this.russian.get(path).text)
        throw Error('Изменён '+path+'. Перечитайте НПС.')
      const patch=NpcXml.translations(old,id,changes)
      Object.assign(keys,patch.keys)
      files.push({path,old,...patch,changes})
    }
    const profile=build(keys)
    profile.translations=files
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
  // CCharacterInfo resolves [profiles] files before looking up the specific character.
  async profileWrite(id) {
    check(/^[\w.:-]+$/.test(id), 'Недопустимый ID профиля')
    const system = decodeConfig(await this.read('config/system.ltx'))
    const files = logicField(logicDocument(system), 'profiles', 'files')
    check(files, 'В system.ltx не задан список [profiles] files')
    const paths = new Set(files.split(',').map(s => s.trim().toLowerCase().replaceAll('\\', '/')
      .replace(/^gameplay\//, '').replace(/\.xml$/, '')).filter(Boolean).map(s => 'config/gameplay/' + s + '.xml'))
    let target, linked = false
    for (const path of paths) {
      check(this.paths.has(path), 'Не найден файл профилей · ' + path)
      const doc = NpcXml.open(await this.read(path))
      for (const ref of includedProfiles(doc.text, path)) paths.add(ref)
      for (const root of doc.roots) {
        if (doc.roots.length === 1 && !root.single && root.name !== 'character' &&
            (!target || path === 'config/gameplay/npc_profile.xml')) target = { path, doc, root }
        for (const node of root.name === 'character' ? [root] : root.children) {
          if (node.name !== 'character') continue
          const key = node.tag.match(/\sid\s*=\s*["']([^"']+)["']/)?.[1]
          if (key?.toLowerCase() !== id.toLowerCase()) continue
          const ref = node.children.find(n => n.name === 'specific_character')
          check(!linked && key === id && ref && doc.text.slice(ref.body, ref.close).trim() === id,
            'ID ' + id + ' уже занят другим профилем · ' + path)
          linked = true
        }
      }
    }
    if (linked) return null
    check(target, 'Не найден общий XML для профилей НПС')
    const { path, doc, root } = target
    check(!project?.logicFiles?.has(path), 'Сначала сохраните изменения в ' + path)
    const nl = doc.text.includes('\r\n') ? '\r\n' : '\n'
    const block = ['\t<character id="' + id + '">', '\t\t<specific_character>' + id + '</specific_character>',
      '\t</character>', ''].join(nl)
    const text = doc.text.slice(0, root.close) + nl + block + doc.text.slice(root.close)
    return { path, before: doc.bytes, after: NpcXml.open(NpcXml.encode(text, doc.encoding)).bytes }
  }
  async save(path, result, keep = new Set(), profileId = null) {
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
      const translations=result.translations || []
      const writes=translations.map(t=>({path:t.path, before:t.old.bytes, after:t.result.bytes}))
      if (profileId) {
        const profile = await this.profileWrite(profileId)
        if (profile) writes.push(profile)
      }
      if (death) writes.push({path:death.path,before:death.bytes,after:patch.bytes})
      const done=[]
      try {
        for (const w of writes) {
          const parts=this.paths.get(w.path).split('/')
          let dir=this.root
          for (const part of parts.slice(0,-1)) dir=await child(dir,part,true)
          w.handle=await child(dir,parts.at(-1))
          await verify(w.handle,w.before,'Файл изменён. Перечитайте НПС. '+w.path)
          await writeChecked(w.handle,w.after,dir,w.before)
          done.push(w)
        }
        if (writes.length) await verify(handle,old.bytes,'Профиль изменён. Перечитайте НПС.')
        await writeChecked(handle, result.bytes, dir, old.bytes)
      } catch (error) {
        const failed=[]
        for (const w of done.reverse()) {
          try {
            await verify(w.handle,w.after,'Файл изменён')
            await writeChecked(w.handle,w.before)
          } catch { failed.push(w.path) }
        }
        if (failed.length) throw Error(error.message+' Не удалось отменить запись в '+failed.join(', '))
        throw error
      }
      for (const t of translations) {
        const table=this.russian.get(t.path)
        table.text=decodeConfig(t.result.bytes.buffer)
        for (const [field,key] of Object.entries(t.keys)) {
          table.ids.add(key)
          this.cat.strings.set(key,t.changes[field])
        }
      }
      delete result.translations
    } else {
      this.download(path, result.bytes, 'application/xml')
      if (death) this.download(death.path, patch.bytes, 'application/octet-stream')
    }
    if (death) Object.assign(death, patch)
    this.docs.set(path, result)
  }
}
