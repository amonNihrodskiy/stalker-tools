// Keep the original lines, comments and encoding. A file can contain several
// variants and their shared attack, movement and damage sections.
const MutantLtx = (() => {
  function parse(text) {
    const lines = text.split(/(\r\n|\n|\r)/)
    const fields = []
    let section = '', parents = ''
    lines.forEach((line,index) => {
      const header = line.match(/^\s*\[([^\]]+)\]\s*(?::([^;]*))?/)
      if (header) {
        section = header[1].trim()
        parents = header[2]?.trim() || ''
        return
      }
      const m = line.match(/^(\s*([^;#=\s][^;=]*?)\s*=\s*)((?:"[^"]*"|[^";])*?)(\s*(?:;.*)?)$/)
      if (!m || !section) return
      fields.push({section,parents,index,key:m[2].trim(),prefix:m[1],value:m[3],suffix:m[4]})
    })
    return {lines,fields}
  }
  function build(doc,edits) {
    const lines = doc.lines.slice()
    for (const f of doc.fields) if (edits.has(f.index)) {
      const value = edits.get(f.index)
      if (/[\r\n]/.test(value) || !/^(?:"[^"]*"|[^";])*$/.test(value))
        throw Error('Проверьте кавычки и разделители в ' + f.key)
      lines[f.index] = f.prefix + value + f.suffix
    }
    const nl = lines.find(s=>/^[\r\n]+$/.test(s)) || '\r\n'
    for (const f of doc.overrides?.values() || []) {
      if (!edits.has(f.index)) continue
      const value = edits.get(f.index)
      if (/[;\r\n]/.test(value)) throw Error('Некорректное значение ' + f.key)
      lines[f.after] += nl + f.key + ' = ' + value
    }
    return lines.join('')
  }
  function isMutant(doc,stem,known) {
    if (/^(army|bandit|fraction|person|phantom|stalker|actor|trader|human)(_|$)/i.test(stem)) return false
    return doc.fields.some(f=>{
      const key=f.key.toLowerCase()
      if (key==='visual' && /^"?monsters[\\/]/i.test(f.value)) return true
      if (key==='class' && /^SM_(?!STALK|ACTOR|TRADER|PHANT)/i.test(f.value)) return true
      if (/(^|,\s*)monster_base\b/i.test(f.parents)) return true
      return known && ['class','visual','health'].includes(key)
    })
  }
  return {parse,build,isMutant}
})()
if (typeof module !== 'undefined') module.exports = MutantLtx
if (typeof document !== 'undefined') (() => {
  const panel = $('mut'), list = $('mutList'), body = $('mutBody'), status = $('mutStatus')
  const section = $('mutSection'), filter = $('mutFilter'), search = $('mutSearch')
  let docs = [], current, page = 0, ticket = 0, busy = false, release
  const dirty = () => docs.some(d => d.edits.size)
  const el = (parent,tag,text='') => {
    const node = document.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }
  const names = {
    scheduled:'Симуляция ALife',human:'Человек',groupcontrolsection:'Управление группой',
    spacerestrictionsection:'Ограничения перемещения',going_speed:'Скорость перехода',search_speed:'Скорость поиска',
    velocity_stand:'Стойка',velocity_walkfwdnormal:'Ходьба',velocity_walkfwddamaged:'Ходьба при ранении',
    velocity_runfwdnormal:'Бег',velocity_runfwddamaged:'Бег при ранении',velocity_drag:'Перетаскивание',
    velocity_steal:'Подкрадывание',accel_generic:'Ускорение',accel_calm:'Ускорение в покое',
    accel_aggressive:'Ускорение при агрессии',jump_factor:'Сила прыжка',jump_max_angle:'Предельный угол прыжка',
    sound_eat:'Поедание пищи',sound_aggressive:'Агрессия',sound_attack_hit:'Попадание при атаке',
    sound_take_damage:'Получение урона',sound_threaten:'Угроза',sound_panic:'Паника',sound_growling:'Рычание',
    sound_landing:'Приземление',sound_steal:'Подкрадывание',sound_die_in_anomaly:'Гибель в аномалии',
    min_view_distance:'Минимальная дальность обзора',max_view_distance:'Максимальная дальность обзора',
    health:'Здоровье',maxhealthvalue:'Максимум здоровья',visual:'Модель',corpse_visual:'Модель трупа',
    icon:'Иконка',ph_mass:'Масса',panic_threshold:'Порог паники',minspeed:'Минимальная скорость',
    maxspeed:'Максимальная скорость',minattackdist:'Минимальная дистанция атаки',
    maxattackdist:'Максимальная дистанция атаки',hit_type:'Тип урона',jump_delay:'Пауза между прыжками',
    jump_min_dist:'Минимальная дистанция прыжка',jump_max_dist:'Максимальная дистанция прыжка',
    spawn_inventory_item_section:'Предмет',spawn_inventory_item_probability:'Вероятность выпадения',
    eye_range:'Дальность зрения',eye_fov:'Поле зрения',sound_idle:'Звук в покое',sound_die:'Звук смерти',
    fire_wound_immunity:'Пулевой урон',explosion_immunity:'Взрыв',burn_immunity:'Огонь',
    shock_immunity:'Электричество',strike_immunity:'Удар',wound_immunity:'Раны',
    radiation_immunity:'Радиация',chemical_burn_immunity:'Химический ожог',telepatic_immunity:'Пси-воздействие',
    bleeding_v:'Кровотечение',wound_incarnation_v:'Заживление ран',satiety_v:'Сытость',
    script_binding:'Скрипт',class:'Класс',immunities_sect:'Секция иммунитетов'
  }
  const tabs = [...$('mutTabs').children]
  const tools = panel.querySelector('.mutTools')
  const value = f => current.edits.get(f.index) ?? f.value
  const writable = doc => doc?.handle || doc?.src.root.kind === 'directory'
  function dispose() {
    release?.()
    release = null
  }
  function index(doc) {
    doc.sections = new Map()
    doc.overrides = new Map()
    for (const f of doc.fields) {
      f.id = f.key.toLowerCase()
      f.label = names[f.id] || f.key
      if (!doc.sections.has(f.section)) doc.sections.set(f.section,[])
      doc.sections.get(f.section).push(f)
    }
    doc.variants = [...doc.sections].filter(([,fields])=>fields.some(f=>['visual','health','class'].includes(f.id))).map(([key])=>key)
    for (const [key,fields] of doc.sections)
      if (!doc.variants.includes(key) && doc.variants.some(v=>fields[0].parents.toLowerCase().split(/\s*,\s*/).includes(v.toLowerCase()))) doc.variants.push(key)
    doc.variant = doc.variants[0]
  }
  function resolve(key,seen=new Set()) {
    const name = [...current.sections.keys()].find(k=>k.toLowerCase()===key.toLowerCase())
    const fields = current.sections.get(name)
    const result = new Map()
    if (!fields || seen.has(name)) return result
    seen.add(name)
    for (const parent of fields[0].parents.split(/\s*,\s*/).filter(Boolean))
      for (const [id,f] of resolve(parent,seen)) result.set(id,f)
    for (const f of fields) result.set(f.id,f)
    for (const f of current.overrides.values())
      if (f.section===name && current.edits.has(f.index)) result.set(f.id,f)
    return result
  }
  function localField(f) {
    if (f.section===current.variant) return f
    const index = current.variant+'|'+f.id
    const copy = {...f,section:current.variant,index,after:current.sections.get(current.variant).at(-1).index,value:value(f)}
    current.overrides.set(index,copy)
    return copy
  }
  function reset() {
    panel.querySelector(".npcLayout").inert = false
    dispose()
    ticket++
    docs = []
    current = undefined
    search.value = filter.value = status.textContent = ''
    for (const node of [section,list,body]) node.replaceChildren()
    controls()
  }
  gamedata.register({name:'Редактор мутантов',dirty,reset,busy:()=>busy})
  window.addEventListener('beforeunload',e => {
    if (dirty()) { e.preventDefault(); e.returnValue = true }
  })
  panel.onkeydown = e => e.stopPropagation()
  for (const id of ['settings','work','npcTool']) $(id).addEventListener('click',() => {
    dispose()
    panel.hidden = true
    $('mutTool').classList.remove('on')
  },true)
  $('mutTool').onclick = () => {
    settings(false)
    $('workspace').hidden = true
    $('work').classList.remove('on')
    $('mutTool').classList.add('on')
    panel.hidden = false
    if (!docs.length) load()
    else if (!busy) render()
  }
  const folder = 'config/creatures/'
  async function load(files,handles) {
    if (busy) return
    if (dirty() && !await compassPrompt('Сбросить несохранённые изменения во всех файлах мутантов?')) return
    const root = files || gamedata.root
    if (!root) { status.textContent = 'Подключите gamedata в настройках или откройте файлы LTX.'; return }
    const id = ++ticket
    busy = true
    controls()
    panel.querySelector('.npcLayout').inert = true
    status.textContent = 'Чтение конфигураций…'
    try {
      const src = new NpcSource(root)
      let paths = []
      if (root instanceof Map) paths = [...root.keys()]
      else if (typeof root === 'string') {
        paths = 'dog boar flesh pseudodog psy_dog bloodsucker controller gigant poltergeist snork tushkano burer chimera zombie cat rat fracture crow'.split(' ').map(n=>folder+'m_'+n+'.ltx')
        paths.push(folder+'monsters.ltx')
      } else {
        await allow(root,'read')
        const dir = await child(await child(root,'config',true),'creatures',true)
        for await (const name of dir.keys()) paths.push(folder+name.toLowerCase())
      }
      const found = []
      let failed = 0
      await src.pool(paths, async path => {
        if (!path.endsWith('.ltx') || (!files && !path.startsWith(folder))) return
        if (id !== ticket) return
        const file = path.split('/').pop()
        const stem = file.replace(/^m_/,'').replace(/\.ltx$/,'')
        const species = mutantTypes.find(([re])=>re.test(stem))?.[1]
        if (!files && !species && !/^(m_|monst|mutant)/.test(file)) return
        try {
          const data = await src.read(path)
          let text, encoding = "utf-8"
          try { text = new TextDecoder(encoding,{fatal:true,ignoreBOM:true}).decode(data) }
          catch { encoding = "windows-1251"; text = new TextDecoder(encoding).decode(data) }
          const doc = MutantLtx.parse(text)
          if (!doc.fields.length || (!files && !MutantLtx.isMutant(doc,stem,!!species))) return
          Object.assign(doc,{src,path,file,title:species || (stem==='monsters'?'Общие настройки':stem),
            encoding,bytes:new Uint8Array(data),edits:new Map(),handle:handles?.get(path)})
          index(doc)
          found.push(doc)
        } catch { failed++ }
      })
      if (id !== ticket) return
      if (!found.length) throw Error('Не удалось найти параметры мутантов. Откройте LTX вручную.')
      reset()
      docs = found.sort((a,b)=>a.title.localeCompare(b.title,'ru'))
      select(docs[0])
      if (failed && typeof root !== 'string') status.textContent = 'Не удалось прочитать файлов · '+failed
    } catch(e) { if (id===ticket) status.textContent = e.message }
    finally { busy = false; controls(); if (id===ticket) panel.querySelector('.npcLayout').inert = false }
  }
  $('mutReload').onclick = () => load()
  $('mutOpen').onclick = async () => {
    if (!window.showOpenFilePicker) return $('mutFiles').click()
    try {
      const handles = await showOpenFilePicker({multiple:true,types:[{description:'Конфигурации',accept:{'text/plain':['.ltx']}}]})
      const files = new Map(), targets = new Map()
      for (const h of handles) {
        const path = h.name.toLowerCase()
        if (files.has(path)) throw Error('Выберите файлы с разными именами.')
        files.set(path,await h.getFile())
        targets.set(path,h)
      }
      await load(files,targets)
    } catch(e) { if (e.name!=='AbortError') status.textContent = e.message }
  }
  $('mutFiles').onchange = e => {
    const files = new Map(Array.from(e.target.files,f=>[f.name.toLowerCase(),f]))
    if (files.size) load(files)
    e.target.value = ''
  }
  function controls() {
    $('mutOpen').disabled = $('mutReload').disabled = busy
    $('mutReset').disabled = busy || !current?.edits.size
    $('mutSave').disabled = busy || !current?.edits.size || !writable(current)
    if (current?.button) current.button.classList.toggle('changed',!!current.edits.size)
  }
  function select(doc) {
    current = doc
    for (const d of docs) {
      if (!d.button) {
        d.button = el(list,'button')
        el(d.button,'strong',d.title)
        el(d.button,'small',d.variants.length ? 'Разновидностей · '+d.variants.length : d.file)
        d.button.title = d.file
        d.button.onclick = () => select(d)
      }
      d.button.classList.toggle('on',d===doc)
    }
    section.replaceChildren(new Option('Все секции',''))
    for (const key of doc.sections.keys()) section.add(new Option(key,key))
    filter.value = ''
    page = doc.variant ? 0 : 2
    status.textContent = writable(doc) ? '' : 'Только просмотр. Для записи подключите папку gamedata или откройте файл с доступом на запись.'
    render()
    controls()
  }
  search.oninput = () => {
    for (const d of docs) d.button.hidden = !(d.title+' '+d.file).toLowerCase().includes(search.value.toLowerCase())
  }
  section.onchange = filter.oninput = render
  tabs.forEach((b,i)=>b.onclick=()=>{page=i;render()})
  const tips = {
    minattackdist:'Ближняя граница дистанции атаки в метрах. Если цель ближе, мутант может отойти, чтобы начать атаку.',
    maxattackdist:'Наибольшая дистанция в метрах, с которой мутант может начать атаку. Дальность попадания также зависит от анимации.',
    hit_type:'Тип урона, который наносит мутант. От него зависит, какую защиту цели учтёт игра.',
    jump_min_dist:'Минимальное расстояние до цели для атаки в прыжке, в метрах.',
    jump_max_dist:'Максимальное расстояние до цели для атаки в прыжке, в метрах.',
    jump_delay:'Пауза между прыжками в миллисекундах. 1 000 мс — одна секунда.',
    minspeed:'Нижняя граница скорости движения в метрах в секунду. Для отдельных анимаций заданы свои скорости.',
    maxspeed:'Верхняя граница скорости движения в метрах в секунду. Скорости бега и прыжков могут задаваться отдельно.',
    going_speed:'Скорость перемещения между точками в симуляции ALife, в метрах в секунду.',
    search_speed:'Скорость перемещения при поиске в симуляции ALife, в метрах в секунду.',
    health:'Начальное здоровье в симуляции ALife. Может отличаться от максимума здоровья в бою.',
    maxhealthvalue:'Максимальный запас здоровья активного мутанта.',
    ph_mass:'Масса тела в килограммах. Влияет на реакцию на столкновения и импульсы.',
    panic_threshold:'Порог, при котором мутант может запаниковать. Реакция зависит от логики вида.',
    eye_range:'Базовая дальность зрения в метрах. На обнаружение влияют также освещение и движение цели.',
    eye_fov:'Угол обзора в градусах. Чем больше угол, тем шире поле зрения.',
    spawn_inventory_item_section:'Часть мутанта, которую можно найти при обыске. Выберите предмет по картинке.',
    spawn_inventory_item_probability:'Шанс появления выбранной части. При 0 % она не появится, при 100 % будет выдана всегда.',
    visual:'Внешний вид живого мутанта. Выбирайте модель с совместимым скелетом и анимациями. Модель трупа задаётся отдельно.',
    variant:'Выберите разновидность. Изменения базовых параметров наследуют разновидности без своих значений.'
  }
  function popup(title) {
    const dialog=el(panel,'dialog')
    dialog.className='npcPicker mutPicker'
    const bar=el(dialog,'div')
    bar.className='npBar'
    el(bar,'strong',title)
    el(bar,'button','Закрыть ×').onclick=()=>dialog.close()
    dialog.setAttribute('aria-label',title)
    dialog.onclose=()=>dialog.remove()
    dialog.showModal()
    return dialog
  }
  function help(parent,key,title) {
    const b=el(parent,'button','?')
    b.className='mutHelp'
    b.setAttribute('aria-label','Справка · '+title)
    b.onclick=()=>{
      const d=popup(title)
      d.classList.add('mutHint')
      el(d,'p',tips[key] || 'Множитель входящего урона для этого типа. При 0 урона нет, при 0,5 мутант получает половину, при 1 — полный урон, при 1,5 — в полтора раза больше. Процент справа показывает долю получаемого урона.')
    }
  }
  async function pathsUnder(source,folder,ext) {
    if (source.root instanceof Map)
      return [...source.root.keys()].filter(p=>p.startsWith(folder+'/') && p.endsWith(ext))
    if (source.root.kind!=='directory') return []
    const paths=[]
    async function visit(dir,base) {
      for await (const [name,entry] of dir.entries()) {
        source.signal?.throwIfAborted()
        const path=base+'/'+name.toLowerCase()
        if (entry.kind==='directory') await visit(entry,path)
        else if (path.endsWith(ext)) paths.push(path)
      }
    }
    try {
      let dir=source.root
      for (const k of folder.split('/')) dir=await child(dir,k,true)
      await visit(dir,folder)
    } catch {}
    return paths
  }
  function library(doc) {
    if (!doc.handle || !gamedata.root) return doc.src
    return doc.src.resourcesSource ??= new NpcSource(gamedata.root)
  }
  const partNames = {
    mutant_boar_leg:'Копыто кабана',mutant_dog_tail:'Хвост слепой собаки',mutant_flesh_eye:'Глаз плоти',
    mutant_psevdodog_tail:'Хвост псевдособаки',mutant_burer_hand:'Рука бюрера',
    mutant_krovosos_jaw:'Щупальца кровососа',mutant_snork_leg:'Стопа снорка',
    mutant_controller_hand:'Рука контролёра',mutant_chimera_kogot:'Коготь химеры'
  }
  async function loadParts(source) {
    const cat=makeCatalog()
    const online=typeof source.root==='string'
    const paths=online ? ['config/misc/items.ltx','config/misc/monster_items.ltx','config/misc/monster_parts.ltx',
      'config/misc/quest_items.ltx','config/text/rus/string_table_enc_equipment.xml','config/text/rus/string_table_enc_mutants.xml']
      : [...await pathsUnder(source,'config/misc','.ltx'),...await pathsUnder(source,'config/text/rus','.xml')]
    await source.pool(paths,async path=>{
      try {
        const text=decodeConfig(await source.read(path))
        if (path.endsWith('.ltx')) readLtx(cat,text)
        else if (/mutant|monster|част[ьи] мутант|хвост|копыто|бюрер|кровосос/i.test(text)) readXml(cat,path,text)
      } catch {}
    })
    return cat
  }
  function partTile(button,id,cat,source) {
    const cfg=settingsFor(cat,id)
    const title=cat.strings.get(cfg.inv_name) || partNames[id] || cfg.inv_name || id
    const icon=el(button,'span','◇')
    el(button,'span',title)
    if (cfg.inv_grid_x==null || cfg.inv_grid_y==null) return
    source.image(cfg.icons_texture || 'ui/ui_icon_equipment').then(image=>{
      if (!image || !button.isConnected) return
      const x=Number(cfg.inv_grid_x)*50,y=Number(cfg.inv_grid_y)*50
      const w=(Number(cfg.inv_grid_width)||1)*50,h=(Number(cfg.inv_grid_height)||1)*50
      if (!(x>=0 && y>=0 && w>0 && h>0 && x+w<=image.width && y+h<=image.height)) return
      const c=document.createElement('canvas')
      c.width=w;c.height=h
      c.getContext('2d').drawImage(image,x,y,w,h,0,0,w,h)
      icon.replaceChildren(c)
    })
  }
  function choose(f,next,d) {
    if (next===f.value) current.edits.delete(f.index)
    else current.edits.set(f.index,next)
    d.close()
    status.textContent=''
    controls()
    render()
  }
  function partButton(parent,f) {
    const source=library(current)
    const id=value(f).trim().toLowerCase()
    const b=el(parent,'button',partNames[id] || 'Выбрать часть')
    b.className='mutPart'
    b.disabled=!writable(current)
    const ready=source.mutParts ??= loadParts(source)
    ready.then(cat=>{
      if (!b.isConnected || !id) return
      b.replaceChildren()
      partTile(b,id,cat,source)
    })
    b.onclick=async()=>{
      const d=popup('Части мутантов')
      const grid=el(d,'div','Загрузка предметов…')
      grid.className='mutTiles'
      const cat=await ready
      if (!d.open) return
      grid.replaceChildren()
      const ids=new Set([...cat.sections.keys()].filter(k=>{
        if (!/^mutant_/.test(k)) return false
        const cfg=settingsFor(cat,k)
        return cfg.inv_name || cfg.inv_grid_x!=null
      }))
      for (const doc of docs) for (const field of doc.fields)
        if (field.id==='spawn_inventory_item_section' && /^mutant_\w+$/i.test(field.value)) ids.add(field.value.toLowerCase())
      if (!ids.size) grid.textContent='В подключённой gamedata нет частей мутантов.'
      for (const key of [...ids].sort()) {
        const tile=el(grid,'button')
        tile.classList.toggle('on',key===id)
        partTile(tile,key,cat,source)
        tile.onclick=()=>choose(f,key,d)
      }
    }
  }
  async function chooseModel(f) {
    const source=library(current)
    const d=popup('Модели мутантов')
    const search=el(d,'input')
    search.placeholder='Найти модель'
    const grid=el(d,'div','Чтение папки моделей…')
    grid.className='mutTiles models'
    const selected=modelKey(value(f))
    const paths=new Set([selected])
    for (const doc of docs) for (const field of doc.fields)
      if (field.id==='visual' && field.value) paths.add(modelKey(field.value))
    for (const path of await (source.mutPaths ??= pathsUnder(source,'meshes/monsters','.ogf')))
      paths.add(modelKey(path.slice(7)))
    if (!d.open) return
    grid.replaceChildren()
    const images=Object.create(source)
    images.images=new Map()
    const pending=new Set()
    let active=0
    function pump() {
      while (d.open && active<2 && pending.size) {
        const tile=pending.values().next().value
        pending.delete(tile)
        observer.unobserve(tile)
        active++
        npcModelParts(source,tile.value,images).then(parts=>{
          if (!d.open) return
          const canvas=modelThumbnail(parts)
          if (!canvas) throw Error()
          tile.firstChild.replaceChildren(canvas)
          tile.disabled=false
        }).catch(()=>tile.firstChild.textContent='Нет модели').finally(()=>{
          while(images.images.size>12) images.images.delete(images.images.keys().next().value)
          active--
          pump()
        })
      }
    }
    const observer=new IntersectionObserver(entries=>{
      for (const entry of entries) {
        if (entry.isIntersecting) pending.add(entry.target)
        else pending.delete(entry.target)
      }
      pump()
    },{root:grid})
    d.addEventListener('close',()=>observer.disconnect())
    const family=selected.split('/').slice(0,-1).join('/')+'/'
    for (const path of [...paths].filter(Boolean).sort((a,b)=>Number(b.startsWith(family))-Number(a.startsWith(family)))) {
      const tile=el(grid,'button')
      tile.value=path
      tile.disabled=true
      tile.classList.toggle('on',path===selected)
      el(tile,'span','…')
      el(tile,'span',path.split('/').pop().replaceAll('_',' '))
      tile.title=path
      tile.onclick=()=>choose(f,path===selected?value(f):path.replaceAll('/','\\'),d)
      observer.observe(tile)
    }
    search.oninput=()=>{
      for (const tile of grid.children) tile.hidden=!tile.value.replaceAll('_',' ').includes(search.value.trim().toLowerCase().replaceAll('_',' '))
    }
  }
  const hitTypes = {
    wound:'Рана',strike:'Удар',fire_wound:'Пулевое ранение',burn:'Ожог',shock:'Электричество',
    radiation:'Радиация',telepatic:'Пси-воздействие',chemical_burn:'Химический ожог',explosion:'Взрыв'
  }
  function combatField(label,f) {
    const factor=f.id.endsWith('_immunity')
    const raw=value(f)
    const row=el(label,'div')
    row.className='mutAdjust'
    function update(next) {
      if (next===f.value || (next.trim() && f.value.trim() && Number(next)===Number(f.value))) current.edits.delete(f.index)
      else current.edits.set(f.index,next)
      label.classList.toggle('changed',current.edits.has(f.index))
      status.textContent=''
      controls()
    }
    if (f.id==='hit_type') {
      const select=el(row,'select')
      const choices=new Map(Object.entries(hitTypes))
      for (const doc of docs) for (const field of doc.fields)
        if (field.id==='hit_type' && !choices.has(field.value)) choices.set(field.value,field.value)
      if (!choices.has(raw)) choices.set(raw,raw)
      for (const [key,name] of choices) select.add(new Option(name,key))
      select.value=raw
      select.setAttribute('aria-label',f.label)
      select.disabled=!writable(current)
      select.onchange=()=>update(select.value)
      return
    }
    const delay=f.id==='jump_delay'
    const speed=f.id.includes('speed')
    const unit=delay?'мс':speed?'м/с':'м'
    const slider=el(row,'input')
    slider.type='range'
    slider.min=Math.min(0,Number(raw))
    slider.max=Math.max(factor?2:delay?10000:speed?15:10,Number(raw))
    slider.step=factor?'0.001':delay?'1':'0.01'
    const number=el(row,'input')
    number.type='number'
    number.step='any'
    number.value=raw
    number.setAttribute('aria-label',f.label)
    slider.setAttribute('aria-label','Регулировать · '+f.label)
    slider.disabled=number.disabled=!writable(current)
    const output=el(row,'output',factor?'':unit)
    function sync() {
      const n=number.valueAsNumber
      if (factor) {
        output.textContent=Number.isFinite(n)?+(n*100).toFixed(4)+' %':'—'
        output.className=n>1?'vulnerable':n<1?'resistant':''
      }
      if (!Number.isFinite(n)) return
      if (n>Number(slider.max)) slider.max=n
      if (n<Number(slider.min)) slider.min=n
      slider.value=n
      slider.style.setProperty('--fill',100*(n-slider.min)/(slider.max-slider.min)+'%')
    }
    slider.oninput=()=>{number.value=slider.value;sync();update(number.value)}
    number.oninput=()=>{sync();update(number.value)}
    sync()
  }
  function field(grid,f,advanced=false) {
    const label = el(grid,'div')
    label.className='mutField'
    const chance = !advanced && f.id==='spawn_inventory_item_probability' && Number.isFinite(Number(value(f)))
    const caption=el(label,'strong',chance?'Шанс выпадения':f.label)
    if (!advanced && (tips[f.id] || page===1)) help(caption,f.id,f.label)
    label.classList.toggle('changed',current.edits.has(f.index))
    if (!advanced && page===1 && (f.id==='hit_type' || (value(f).trim() && Number.isFinite(Number(value(f)))))) return combatField(label,f)
    if (!advanced && f.id==='spawn_inventory_item_section') return partButton(label,f)
    const note = f.suffix.replace(/^\s*;+/,'').trim()
    if (advanced) label.title = [f.key,note].filter(Boolean).join(' · ')
    if (advanced && (note || f.label!==f.key)) el(label,'small',label.title)
    if (f.value.split(',').length>4) label.classList.add('vector')
    const pair = [['true','false'],['on','off'],['yes','no']].find(p=>p.includes(f.value.toLowerCase()))
    const input = el(label,pair?'select':'input')
    if (pair) pair.forEach((k,i)=>input.add(new Option(i?'Нет':'Да',k===f.value.toLowerCase()?f.value:k)))
    input.setAttribute('aria-label',f.label)
    const percent=chance && el(caption,'output')
    if (chance) { input.type='range';input.min=0;input.max=100;input.step=0.1 }
    input.value = chance ? +(Number(value(f))*100).toFixed(8) : value(f)
    if (chance) percent.textContent=input.value+' %'
    input.oninput = () => {
      if (chance) percent.textContent=input.value+' %'
      const next = chance ? (input.value && input.validity.valid ? String(Number(input.value)/100) : '') : input.value
      if (next===f.value || (chance && next && Number(next)===Number(f.value))) current.edits.delete(f.index)
      else current.edits.set(f.index,next)
      label.classList.toggle('changed',current.edits.has(f.index))
      status.textContent = ''
      controls()
    }
    input.disabled = !writable(current)
  }
  async function preview(parent,path) {
    const stage = el(parent,'div')
    stage.className = 'mutStage'
    const note = el(stage,'span','Загрузка модели…')
    if (!path) { note.textContent='Модель не указана';return }
    try {
      const source = library(current)
      const parts = await npcModelParts(source,path.trim().replace(/^"|"$/g,''))
      if (!stage.isConnected || panel.hidden) return
      const canvas = el(stage,'canvas')
      canvas.width = 900
      canvas.height = Math.round(900*stage.clientHeight/Math.max(1,stage.clientWidth))
      release = renderMesh(canvas,parts,false,true)
      note.textContent = 'Перетащите для вращения · Колесо для масштаба'
    } catch(e) {
      stage.querySelector('canvas')?.remove()
      note.textContent = 'Модель недоступна. Проверьте папку meshes в gamedata.'
      note.title = e.message
    }
  }
  function render() {
    if (!current) return
    dispose()
    tabs.forEach((b,i)=>{b.classList.toggle('on',page===i); b.disabled=!current.variant && i!==2})
    tools.hidden = page!==2
    body.replaceChildren()
    body.scrollTop = 0
    if (page===2) {
      const query = filter.value.trim().toLowerCase()
      const fields = [...current.fields,...[...current.overrides.values()].filter(f=>current.edits.has(f.index))]
      let last,grid
      for (const f of fields) {
        if (section.value && section.value!==f.section) continue
        if (![f.section,f.label,f.key,f.suffix,value(f)].join(' ').toLowerCase().includes(query)) continue
        if (last!==f.section) {
          last=f.section
          el(body,'h3',last)
          grid=el(body,'div')
          grid.className='mutGrid'
        }
        field(grid,f,true)
      }
      if (!last) el(body,'p','Нет подходящих параметров')
      return
    }
    const head = el(body,'div')
    head.className = 'mutHead'
    help(el(head,'h3',current.title),'variant','Разновидность')
    const picker = el(head,'select')
    picker.setAttribute('aria-label','Разновидность')
    const titles = {weak:'Слабый',normal:'Обычный',strong:'Сильный',arena:'Арена',black:'Чёрный',red:'Рыжий',white:'Белый'}
    for (const key of current.variants) {
      const words = key.toLowerCase().split('_').map(w=>titles[w]).filter(Boolean)
      const label = words.length ? words.join(' · ') : key===current.variants[0]?'Базовый':key
      picker.add(new Option([...picker.options].some(o=>o.text===label)?key:label,key))
    }
    picker.value=current.variant
    picker.onchange=()=>{current.variant=picker.value;render()}
    const params=resolve(current.variant)
    // Allow a model to be set even if the parent lives in another LTX.
    if (!params.has('visual')) params.set('visual',{key:'visual',id:'visual',value:'',suffix:''})
    const wrap=el(body,'section')
    wrap.className=page?'mutOverview mutCombat':'mutOverview'
    if (!page) {
      const model=el(wrap,'div')
      model.className='mutModel'
      const visual=params.has('visual') && localField(params.get('visual'))
      preview(model,visual?value(visual):'')
      if (visual) {
        const bar=el(model,'div')
        const change=el(bar,'button','Сменить модель')
        change.disabled=!writable(current)
        change.onclick=()=>chooseModel(visual)
        help(bar,'visual','Модель')
      }
    }
    const info=el(wrap,'div')
    function block(title,keys) {
      const items=keys.split(' ').filter(k=>params.has(k))
      if (!items.length) return
      el(info,'h3',title)
      const grid=el(info,'div')
      grid.className='mutGrid'
      for (const key of items) field(grid,localField(params.get(key)))
    }
    if (page===0) {
      block('Характеристики','health maxhealthvalue ph_mass panic_threshold')
      block('Восприятие','eye_range eye_fov')
      block('Добыча','spawn_inventory_item_section spawn_inventory_item_probability')
    } else {
      block('Атака','minattackdist maxattackdist hit_type')
      block('Прыжок','jump_min_dist jump_max_dist jump_delay')
      block('Передвижение','minspeed maxspeed going_speed search_speed')
      const immunity=params.get('immunities_sect')
      const values=immunity ? resolve(value(immunity)) : params
      const factors=[...values.values()].filter(f=>f.id.endsWith('_immunity'))
      if (factors.length) {
        el(info,'h3','Получаемый урон')
        el(info,'small','100 % — полный урон. Меньше — защита, больше — уязвимость.'+(immunity?' Правки затронут всех, кто использует секцию '+value(immunity)+'.':''))
        const grid=el(info,'div')
        grid.className='mutGrid'
        for (const f of factors) field(grid,f)
      }
    }
    if (!info.children.length) el(info,'p','Другие параметры доступны во вкладке «Дополнительно».')
  }
  $('mutReset').onclick = async () => {
    const doc = current
    if (await compassPrompt('Сбросить правки в '+doc.file+'?')) {
      doc.edits.clear()
      doc.overrides.clear()
      render()
      controls()
    }
  }
  $('mutSave').onclick = async () => {
    const doc = current
    if (busy || !writable(doc) || !doc.edits.size) return
    busy=true
    panel.querySelector('.npcLayout').inert=true
    controls()
    try {
      for (const f of [...doc.fields,...doc.overrides.values()]) {
        if (!doc.edits.has(f.index)) continue
        const n=value(f).trim()
        if (f.id==='spawn_inventory_item_probability' && !(n && Number(n)>=0 && Number(n)<=1))
          throw Error('Вероятность выпадения должна быть от 0 до 100 %.')
        if (f.value.trim() && Number.isFinite(Number(f.value)) && (!n || !Number.isFinite(Number(n))))
          throw Error('Введите число в поле «'+f.label+'»')
      }
      const text=MutantLtx.build(doc,doc.edits)
      const bytes=NpcXml.encode(text,doc.encoding)
      await allow(doc.handle || doc.src.root,'readwrite')
      let handle=doc.handle
      if (!handle) {
        const dir=await child(await child(doc.src.root,'config',true),'creatures',true)
        handle=await child(dir,doc.file)
      }
      await verify(handle,doc.bytes,'Файл изменился на диске. Запись отменена. Перечитайте конфигурации.')
      await writeChecked(handle,bytes)
      const variant=doc.variant
      Object.assign(doc,MutantLtx.parse(text),{bytes})
      doc.edits.clear()
      index(doc)
      if (doc.variants.includes(variant)) doc.variant=variant
      status.textContent='Сохранено · '+doc.file
      render()
    } catch(e) {status.textContent=e.message}
    finally {
      busy=false
      panel.querySelector('.npcLayout').inert=false
      controls()
    }
  }
})()
