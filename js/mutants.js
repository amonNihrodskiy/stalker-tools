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
    const created = new Map()
    const nl = lines.find(s=>/^[\r\n]+$/.test(s)) || '\r\n'
    for (const f of doc.overrides?.values() || []) {
      if (!edits.has(f.index)) continue
      const value = edits.get(f.index)
      if (/[;\r\n]/.test(value)) throw Error('Некорректное значение ' + f.key)
      const assignment = f.key + ' = ' + value
      if (f.after==null) {
        if (!created.has(f.section)) created.set(f.section,[])
        created.get(f.section).push(assignment)
      } else lines[f.after] += nl + assignment
    }
    for (const [key,fields] of created) {
      if (!/^[a-z0-9_@.-]+$/i.test(key)) throw Error('Некорректное имя секции защиты')
      lines.push(nl+nl+'['+key+']'+nl+fields.join(nl)+nl)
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
  function velocity(raw) {
    const parts=raw.split(',')
    return parts.length===5 && parts.every(p=>p.trim() && Number.isFinite(Number(p))) ? parts : null
  }
  return {parse,build,isMutant,velocity}
})()
if (typeof module !== 'undefined') module.exports = MutantLtx
if (typeof document !== 'undefined') (() => {
  const panel = $('mut'), list = $('mutList'), body = $('mutBody'), status = $('mutStatus')
  const search = $('mutSearch')
  let docs = [], current, page = 0, ticket = 0, busy = false, release
  const dirty = () => docs.some(d => d.edits.size)
  const el = (parent,tag,text='') => {
    const node = document.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }
  const names = {
    current_level_going_speed:'Переход на текущей локации',velocity_runattack:'Атака на бегу',
    velocity_walksmelling:'Поиск по запаху',velocity_walkgrowl:'Ходьба с рычанием',velocity_invisible:'Движение в невидимости',
    jump_trace_dist:'Проверка препятствий',ph_crash_speed_min:'Нижний порог столкновения',
    ph_crash_speed_max:'Верхний порог столкновения',ph_after_death_velocity_factor:'Передача скорости после смерти',
    morale_take_heart_speed:'Рост боевого духа',morale_despondent_speed:'Падение боевого духа',
    morale_stable_speed:'Восстановление боевого духа',gravi_speed:'Скорость гравитационной волны',
    gravi_step:'Шаг гравитационной волны',scan_velocity_threshold:'Порог обнаружения движения',
    velocity_factor:'Влияние движения на заметность',step_params:'Настройки шагов',as_step:'Шаг атаки',
    sound_bkgnd:'Фоновый звук',sound_distant_idle:'Звук вдали',sound_gravi_attack:'Гравитационная атака',
    sound_tele_attack:'Телекинетическая атака',sound_gravi_wave:'Гравитационная волна',
    idle_sound_delay:'Пауза в покое',eat_sound_delay:'Пауза при поедании',attack_sound_delay:'Пауза при атаке',
    distant_idle_sound_delay:'Пауза между дальними звуками',distant_idle_sound_range:'Дальность звука',
    soundthreshold:'Порог слышимости',scheduled:'Симуляция ALife',human:'Человек',groupcontrolsection:'Управление группой',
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
  const value = f => current.edits.get(f.index) ?? f.value
  const writable = doc => doc?.src.root.kind === 'directory'
  function dispose() {
    silence()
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
    const name = [...current.sections.keys()].find(k=>k.toLowerCase()===key.toLowerCase()) || key
    const fields = current.sections.get(name) || []
    const result = new Map()
    if (seen.has(name)) return result
    seen.add(name)
    for (const parent of (fields[0]?.parents || '').split(/\s*,\s*/).filter(Boolean))
      for (const [id,f] of resolve(parent,seen)) result.set(id,f)
    for (const f of fields) result.set(f.id,f)
    for (const f of current.overrides.values())
      if (f.section===name && current.edits.has(f.index)) result.set(f.id,f)
    return result
  }
  const lootKey='spawn_inventory_item_section', chanceKey='spawn_inventory_item_probability'
  const spelling = {health:'Health',maxhealthvalue:'MaxHealthValue',minspeed:'MinSpeed',maxspeed:'MaxSpeed',
    minattackdist:'MinAttackDist',maxattackdist:'MaxAttackDist',[lootKey]:'Spawn_Inventory_Item_Section',
    [chanceKey]:'Spawn_Inventory_Item_Probability'}
  function missing(id) {
    return {key:spelling[id] || id,id,label:names[id] || id,value:'',suffix:'',missing:true}
  }
  function localField(f,target=current.variant) {
    if (f.section===target) return f
    const index = target+'|'+f.id
    if (current.edits.has(index)) return current.overrides.get(index)
    const copy = {...f,section:target,index,after:current.sections.get(target)?.at(-1).index,value:value(f)}
    current.overrides.set(index,copy)
    return copy
  }
  function reset() {
    panel.querySelector(".npcLayout").inert = false
    dispose()
    ticket++
    docs = []
    current = undefined
    page = 0
    group = ''
    search.value = status.textContent = ''
    for (const node of [list,body]) node.replaceChildren()
    controls()
  }
  const editor={name:'Редактор мутантов',dirty,reset,busy:()=>busy}
  gamedata.register(editor)
  window.addEventListener('beforeunload',e => {
    if (dirty()) { e.preventDefault(); e.returnValue = true }
  })
  panel.onkeydown = e => e.stopPropagation()
  for (const id of ['talkTool','questTool','gearTool','settings','work','npcTool','facTool']) $(id).addEventListener('click',() => {
    dispose()
    panel.hidden = true
    $('mutTool').classList.remove('on')
  },true)
  $('mutTool').onclick = editorLanding('mut', () => {
    if (!docs.length) load()
    else if (!busy) render()
  }, editor)
  const folder = 'config/creatures/'
  async function load() {
    if (busy) return
    if (dirty() && !await compassPrompt('Сбросить несохранённые изменения во всех файлах мутантов?')) return
    const root = gamedata.root
    if (!root) { status.textContent = 'Выберите папку игры в настройках.'; return }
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
        if (!path.endsWith('.ltx') || !path.startsWith(folder)) return
        if (id !== ticket) return
        const file = path.split('/').pop()
        const stem = file.replace(/^m_/,'').replace(/\.ltx$/,'')
        const species = mutantTypes.find(([re])=>re.test(stem))?.[1]
        if (!species && !/^(m_|monst|mutant)/.test(file)) return
        try {
          const data = await src.read(path)
          let text, encoding = "utf-8"
          try { text = new TextDecoder(encoding,{fatal:true,ignoreBOM:true}).decode(data) }
          catch { encoding = "windows-1251"; text = new TextDecoder(encoding).decode(data) }
          const doc = MutantLtx.parse(text)
          if (!doc.fields.length || !MutantLtx.isMutant(doc,stem,!!species)) return
          Object.assign(doc,{src,path,file,title:species || (stem==='monsters'?'Общие настройки':stem),
            encoding,bytes:new Uint8Array(data),edits:new Map()})
          index(doc)
          found.push(doc)
        } catch { failed++ }
      })
      if (id !== ticket) return
      if (!found.length) throw Error('Не удалось найти параметры мутантов. Проверьте папку config/creatures.')
      reset()
      docs = found.sort((a,b)=>a.title.localeCompare(b.title,'ru'))
      select(docs[0])
      if (failed && typeof root !== 'string') status.textContent = 'Не удалось прочитать файлов · '+failed
    } catch(e) { if (id===ticket) status.textContent = e.message }
    finally { busy = false; controls(); if (id===ticket) panel.querySelector('.npcLayout').inert = false }
  }
  $('mutReload').onclick = () => load()
  function controls() {
    $('mutReload').disabled = busy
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
    if (!doc.variant) page = 2
    status.textContent = writable(doc) ? '' : 'Только просмотр. Для записи подключите папку игры.'
    render()
    controls()
  }
  search.oninput = () => {
    for (const d of docs) d.button.hidden = !(d.title+' '+d.file).toLowerCase().includes(search.value.toLowerCase())
  }
  tabs.forEach((b,i)=>b.onclick=()=>{page=i;render()})
  const tips = {
    distant_idle_sound_range:'Если игрок дальше этого расстояния, мутант в покое использует дальний звук вместо обычного. Это порог переключения, а не предел слышимости.',
    current_level_going_speed:'Скорость перехода между точками на текущей локации в симуляции ALife.',
    accel_generic:'Общий параметр разгона. Некоторые версии движка используют только ускорение в спокойном состоянии и в бою.',
    accel_calm:'Разгон при спокойном перемещении. При низком значении переход к ходьбе становится плавнее.',
    accel_aggressive:'Разгон при агрессии. Чем выше значение, тем быстрее мутант выходит на скорость преследования.',
    jump_factor:'Коэффициент силы прыжка. Проверяйте изменения на открытом месте и рядом с препятствиями.',
    jump_max_angle:'Допустимое отклонение направления прыжка от цели в радианах. Чем меньше значение, тем точнее мутант должен повернуться к цели.',
    jump_trace_dist:'Дистанция проверки пути перед прыжком, в метрах.',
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
    spawn_inventory_item_section:'Часть мутанта, которую можно найти при обыске. Выберите предмет по картинке. Если шанс не задан или равен нулю, при выборе предмета он станет 100 %. «Без добычи» отключает выпадение.',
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
  function help(parent,key,title,description) {
    const b=el(parent,'button','?')
    b.className='mutHelp'
    b.setAttribute('aria-label','Справка · '+title)
    b.onclick=()=>{
      const d=popup(title)
      d.classList.add('mutHint')
      el(d,'p',description || tips[key] || 'Множитель входящего урона для этого типа. При 0 урона нет, при 0,5 мутант получает половину, при 1 — полный урон, при 1,5 — в полтора раза больше. Процент справа показывает долю получаемого урона.')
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
  async function monsterPortraits(source) {
    const paths=typeof source.root==='string'
      ? ['ui_npc_monster','ui_npc_monsters','ui_iconstotal','ui_icons_npc','ui_npc_unique'].map(k=>'config/ui/'+k+'.xml')
      : await pathsUnder(source,'config/ui','.xml')
    await source.pool(paths,async path=>{
      try {
        const text=decodeConfig(await source.read(path))
        if (/<texture\s/i.test(text)) readXml(source.cat,path,text)
      } catch {}
    })
    return source.cat.sprites
  }
  function portraitName(id) {
    const stem=id.toLowerCase().replace(/^ui_npc_monster_|^ui_npc_/,'').replace(/^mutant_/,'').replace(/^kontroler/,'controller')
    const kind=mutantTypes.find(([re])=>re.test(stem))
    if (!kind) return stem.replaceAll('_',' ')
    const suffix=stem.replace(kind[0],'').replaceAll('_',' ').trim()
    return kind[1]+(suffix?' · '+suffix:'')
  }
  function monsterPortrait(card,f,update) {
    const source=current.src
    const ready=source.mutPortraits ??= monsterPortraits(source)
    const pick=el(card,'button')
    pick.className='mutPortraitButton'
    pick.disabled=!writable(current)
    function show() {
      const key=value(f)
      pick.replaceChildren()
      pick.title=key
      const face=el(pick,'span','…')
      face.className='npcPortrait'
      el(pick,'span','Сменить портрет')
      ready.then(sprites=>{
        if (face.isConnected) {
          face.textContent='Нет портрета'
          source.drawSprite(face,monsterSprite(sprites,key))
        }
      })
    }
    show()
    pick.onclick=async()=>{
      const d=popup('Портрет мутанта')
      d.classList.add('mutChoices','mutPortraitPicker')
      const search=el(d,'input')
      search.placeholder='Найти мутанта или портрет'
      search.type='search'
      const grid=el(d,'div','Загрузка портретов…')
      grid.className='npGrid portraits'
      const sprites=await ready
      if (!d.open) return
      grid.replaceChildren()
      const ids=new Map()
      for (const doc of docs) for (const item of doc.fields) {
        if (item.id==='icon' && item.value) ids.set(item.value.toLowerCase(),item.value)
      }
      for (const [key,sprite] of sprites)
        if (/monster|mutant/i.test(key+' '+sprite.name) && !ids.has(key)) ids.set(key,key)
      ids.set(value(f).toLowerCase(),value(f))
      const active=value(f).toLowerCase()
      const tiles=[]
      for (const [id,key] of ids) {
        if (!key) continue
        const b=el(grid,'button')
        tiles.push(b)
        b.classList.toggle('on',id===active)
        b.title=key
        const face=el(b,'div','Нет портрета')
        face.className='npcPortrait'
        source.drawSprite(face,sprites.get(id))
        el(b,'span',portraitName(id))
        b.onclick=()=>{update(key);show();d.close()}
      }
      const empty=el(d,'small','Совпадений нет')
      search.oninput=()=>{
        const query=search.value.trim().toLowerCase()
        for (const b of tiles) b.hidden=!(b.title+' '+b.textContent).toLowerCase().includes(query)
        empty.hidden=tiles.some(b=>!b.hidden)
      }
      search.oninput()
      grid.querySelector('.on')?.scrollIntoView({block:'nearest'})
      search.focus()
    }
  }
  function partButton(parent,f) {
    const source=current.src
    const probability=localField(resolve(current.variant).get(chanceKey) || missing(chanceKey))
    const off=value(probability)!=='' && Number(value(probability))===0
    const id=off?'':value(f).trim().toLowerCase()
    const b=el(parent,'button',partNames[id] || (id?'Выбрать часть':'Без добычи'))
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
      const none=el(d,'button','Без добычи')
      none.classList.toggle('on',!id)
      none.onclick=()=>{
        if (!f.value) current.edits.delete(f.index)
        choose(probability, f.value ? '0' : probability.value,d)
      }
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
        tile.onclick=()=>{
          if (!Number(value(probability))) {
            if (Number(probability.value)>0) current.edits.delete(probability.index)
            else current.edits.set(probability.index,'1')
          }
          choose(f,key,d)
        }
      }
    }
  }
  async function chooseModel(f) {
    const source=current.src
    const d=popup(f.id==='visual'?'Модели мутантов':f.label)
    const search=el(d,'input')
    search.placeholder='Найти модель'
    const grid=el(d,'div','Чтение папки моделей…')
    grid.className='mutTiles models'
    const selected=modelKey(value(f))
    const paths=new Set([selected])
    if (f.id==='destroyed_vis_name') for (const path of await (source.remainsPaths ??= pathsUnder(source,'meshes/physics/dead_body','.ogf')))
      paths.add(modelKey(path.slice(7)))
    for (const doc of docs) for (const field of doc.fields)
      if ((field.id==='visual'||field.id===f.id) && field.value) paths.add(modelKey(field.value))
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
      tile.onclick=()=>{
        const top=body.scrollTop
        choose(f,path===selected?value(f):path.replaceAll('/','\\'),d)
        body.scrollTop=top
      }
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
  const damageIcons={
    wound:'M12 2C10 7 5 11 5 15a7 7 0 0 0 14 0C19 11 14 7 12 2ZM8 15q0 3 3 4',
    strike:'M4 12V6a2 2 0 0 1 4 0v4-6a2 2 0 0 1 4 0v6-5a2 2 0 0 1 4 0v6-4a2 2 0 0 1 4 0v8l-3 6H8l-5-7q-2-5 3-3l4 3h5',
    fire_wound:'M8 16V9q0-4 4-7 4 3 4 7v7ZM8 19h8v3H8ZM8 10h8',
    burn:'M11 2c2 7-9 9-5 16a7 7 0 0 0 13-4l-2-6-2 4q0-7-4-10ZM12 14q-5 7 0 7t0-7Z',
    shock:'M14 2 4 14h7l-1 8 10-13h-7Z',
    radiation:'M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 12H2q0-5 5-9l3 5ZM16 12h6q0-5-5-9l-3 5ZM10 16l-3 5q5 2 10 0l-3-5Z',
    telepatic:'M2 12Q12-2 22 12 12 26 2 12ZM8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
    chemical_burn:'M8 3h8M10 3v7L4 20q0 1 2 1h12q2 0 2-1L14 10V3M8 14h8M11 17h1',
    explosion:'M11 2l3 7 7-5-4 8 5 4-8-1-3 7-2-7-7 2 5-6-4-6 7 4Z'
  }
  function damageChoice(row,raw,update) {
    row.className='mutDamage'
    const caption=el(row.parentNode.firstChild,'output')
    const choices=new Map(Object.entries(hitTypes))
    for (const doc of docs) for (const f of doc.fields)
      if (f.id==='hit_type' && f.value && !choices.has(f.value)) choices.set(f.value,f.value)
    if (raw && !choices.has(raw)) choices.set(raw,raw)
    function mark(id) {
      caption.textContent=choices.get(id)||'Не задано'
      for (const b of row.children) b.setAttribute('aria-pressed',String(b.value===id))
    }
    for (const [id,name] of choices) {
      const b=el(row,'button')
      b.value=id
      b.title=name
      b.disabled=!writable(current)
      b.setAttribute('aria-label',name)
      const path=Object.hasOwn(damageIcons,id) && damageIcons[id]
      if (path) {
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
        svg.setAttribute('viewBox','0 0 24 24')
        const icon=document.createElementNS(svg.namespaceURI,'path')
        icon.setAttribute('d',path)
        svg.append(icon)
        b.append(svg)
      } else b.textContent=id.slice(0,2)
      b.onclick=()=>{update(id);mark(id)}
    }
    mark(raw)
  }

  const soundPath=s=>s.trim().replaceAll('\\','/').replace(/^sounds\//i,'').replace(/\.ogg$/i,'').toLowerCase()
  const isSound=f=>/^sound_|^voice_|_sound$/i.test(f.id) && !/(delay|threshold|range|volume|distance|period|interval|factor|radius|time|count)$/i.test(f.id) &&
    (!value(f) || /[\\/]/.test(value(f)) || /^[a-z_]\w*$/i.test(value(f)))
  let player,objectUrl,clearPreview,playTicket=0
  function silence() {
    playTicket++
    clearPreview?.()
    clearPreview=null
    if (player) {
      player.pause()
      player.removeAttribute('src')
      player.load()
      player=null
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl=null
  }
  async function soundBank(source) {
    const paths=await pathsUnder(source,'sounds','.ogg')
    const bank=new Map()
    for (const path of paths.sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}))) {
      const key=soundPath(path)
      const prefix=key.replace(/\d+$/,'')
      for (const id of new Set([key,prefix])) {
        if (!id) continue
        if (!bank.has(id)) bank.set(id,[])
        bank.get(id).push(path)
      }
    }
    return bank
  }
  async function listen(source,path,audio,message) {
    if (message!==status) silence()
    const ticket=playTicket
    if (message!==status) message.textContent='Загрузка…'
    try {
      const data=await source.read(path)
      if (ticket!==playTicket || !message.isConnected) return
      player=audio
      objectUrl=URL.createObjectURL(new Blob([data],{type:'audio/ogg'}))
      audio.src=objectUrl
      await audio.play()
      if (ticket===playTicket && message!==status) message.textContent=''
    } catch {
      if (ticket===playTicket) {
        silence()
        message.textContent='Не удалось воспроизвести '+path.split('/').pop()
      }
    }
  }
  function soundField(label,f) {
    const src=current.src, raw=value(f), id=soundPath(raw)
    const bar=el(label,'div')
    bar.className='mutSound'
    const b=el(bar,'button',id.split('/').pop() || 'Выбрать звук')
    b.title=raw || 'Выбрать звук'
    const play=el(bar,'button','▶︎')
    play.title='Прослушать'
    play.setAttribute('aria-label','Прослушать · '+f.label)
    play.disabled=!id
    const bank=()=>src.soundBank ??= soundBank(src)
    const seek=el(bar,'input')
    seek.type='range'
    seek.className='mutSeek'
    function resetSeek() {
      seek.disabled=true
      seek.value=0
      seek.style.setProperty('--fill','0%')
      seek.removeAttribute('aria-valuetext')
    }
    resetSeek()
    seek.min=0
    seek.step='any'
    seek.setAttribute('aria-label','Позиция · '+f.label)
    const audio=new Audio()
    function state(symbol,title) {
      play.classList.toggle('isPlaying',symbol==='pause')
      play.textContent=symbol==='pause'?'':symbol
      play.title=title
      play.setAttribute('aria-label',title+' · '+f.label)
    }
    function progress() {
      if (player!==audio || !Number.isFinite(audio.duration) || !audio.duration) return
      seek.disabled=false
      seek.max=audio.duration
      seek.value=audio.currentTime
      seek.style.setProperty('--fill',100*audio.currentTime/audio.duration+'%')
      seek.setAttribute('aria-valuetext',audio.currentTime.toFixed(1)+' из '+audio.duration.toFixed(1)+' с')
    }
    seek.oninput=()=>{audio.currentTime=seek.valueAsNumber;progress()}
    audio.ontimeupdate=audio.ondurationchange=progress
    audio.onplaying=()=>{
      if (player!==audio) return
      state('pause','Пауза')
      progress()
    }
    audio.onpause=()=>{
      if (player===audio && !audio.ended) state('▶︎','Продолжить')
    }
    audio.onended=()=>{if (player===audio) silence()}
    play.onclick=async()=>{
      if (player===audio) {
        if (!audio.paused) return audio.pause()
        try { await audio.play() } catch {
          if (player===audio) { silence(); status.textContent='Не удалось продолжить воспроизведение' }
        }
        return
      }
      silence()
      const ticket=playTicket
      state('…','Загрузка')
      clearPreview=()=>{
        resetSeek()
        state('▶︎','Прослушать')
      }
      try {
        const matches=(await bank()).get(id)
        if (ticket!==playTicket || !play.isConnected) return
        await listen(src,matches?.[0] || 'sounds/'+id+'.ogg',audio,status)
      } catch {
        if (ticket===playTicket) { silence(); status.textContent='Не удалось прочитать папку звуков' }
      }
    }
    b.onclick=async()=>{
      silence()
      const d=popup('Выбор звука · '+f.label)
      d.addEventListener('close',silence)
      const search=el(d,'input')
      search.type='search'
      search.placeholder='Поиск по папке или названию'
      const note=el(d,'small','Чтение папки sounds…')
      const audio=el(d,'audio')
      audio.controls=true
      const grid=el(d,'div')
      grid.className='mutAudioList'
      const sounds=await bank()
      if (!d.open) return
      const folder=id.slice(0,id.lastIndexOf('/')+1)
      const score=k=>k===id?0:folder && k.startsWith(folder)?1:k.startsWith('monsters/')?2:3
      const keys=[...sounds.keys()].sort((a,b)=>score(a)-score(b))
      note.textContent=keys.length?'Выберите запись для прослушивания.':'Звуковые файлы не найдены в sounds.'
      function draw() {
        const query=soundPath(search.value)
        grid.replaceChildren()
        const matches=keys.filter(k=>k.includes(query))
        let count=0
        function more() {
          for (const key of matches.slice(count,count+60)) {
            count++
            const files=sounds.get(key)
            const row=el(grid,'div')
            row.classList.toggle('selected',key===id)
            const info=el(row,'div')
            el(info,'strong',key.split('/').pop())
            el(info,'small',key.slice(0,key.lastIndexOf('/')+1))
            let index=0
            const test=el(row,'button',files.length>1?'▶︎ 1 / '+files.length:'▶︎')
            test.title='Прослушать'
            test.onclick=()=>{
              listen(src,files[index],audio,note)
              if (files.length>1) {
                index=(index+1)%files.length
                test.textContent='▶︎ '+(index+1)+' / '+files.length
              }
            }
            const apply=el(row,'button',key===id?'Выбран':'Выбрать')
            apply.disabled=!writable(current)||key===id
            apply.onclick=()=>choose(f,key.replaceAll('/','\\'),d)
          }
          if (count<matches.length) {
            const next=el(grid,'button','Показать ещё')
            next.onclick=()=>{next.remove();more()}
          }
        }
        if (!matches.length) el(grid,'p','Нет подходящих записей')
        more()
      }
      search.oninput=draw
      draw()
    }
  }
  function combatField(label,f,advanced=false) {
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
    if (f.id==='hit_type') return damageChoice(row,raw,update)
    const delay=/_delay$/.test(f.id)
    const speed=/speed$/.test(f.id) && !f.id.startsWith('morale_')
    const angle=/eye_fov|_angle$/.test(f.id)
    const distance=/dist$|distance$|_range$/.test(f.id)
    const ratio=/_probability$|^panic_threshold$/.test(f.id)
    const accel=f.id.startsWith('accel_')
    const unit=accel?'м/с²':f.id==='jump_max_angle'?'рад':delay?'мс':speed?'м/с':angle?'°':distance?'м':f.id==='ph_mass'?'кг':''
    const ceiling=f.id==='distant_idle_sound_range'?Math.max(500,Math.abs(Number(f.value))*2):
      accel?Math.max(20,Math.abs(Number(f.value))*2):f.id==='jump_max_angle'?Math.PI:ratio?1:factor?2:delay?120000:angle?360:speed?15:distance?10:Math.max(1,Math.ceil(Math.abs(Number(f.value))*2))
    const slider=el(row,'input')
    slider.type='range'
    slider.min=Math.min(0,Number(raw),Number(f.value))
    slider.max=Math.max(advanced ? ceiling : delay?10000:ceiling,Number(raw),Number(f.value))
    slider.step=f.id==='distant_idle_sound_range'?'1':factor || ratio?'0.001':delay?'1':advanced?String(Math.min(0.01,ceiling/1000)):'0.01'
    slider.setAttribute('aria-label',f.label)
    slider.disabled=!writable(current)
    slider.value=raw
    const output=el(label.firstChild,'output')
    const format=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:8})
    function sync(n) {
      output.textContent=factor || ratio ? format.format(n*100)+' %' : format.format(n)+' '+unit
      if (factor) output.className=n>1?'vulnerable':n<1?'resistant':''
      slider.setAttribute('aria-valuetext',output.textContent)
      slider.style.setProperty('--fill',100*(n-slider.min)/(slider.max-slider.min)+'%')
    }
    slider.oninput=()=>{sync(slider.valueAsNumber);update(slider.value)}
    sync(Number(raw))
    if (!raw) {output.textContent='—';slider.setAttribute('aria-valuetext','Не задано')}
  }
  const motionGroups=[
    ['Ходьба и бег','Чтобы мутант быстрее догонял игрока, увеличьте скорость бега. Для раненого мутанта есть отдельные настройки.',/^velocity_/],
    ['Разгон','Чем выше ускорение, тем быстрее мутант набирает скорость.',/^accel_/],
    ['Прыжок','Условия и параметры прыжка для видов, которые умеют прыгать.',/^jump_/],
    ['Перемещение и поиск','Общие ограничения и перемещение в симуляции ALife. Скорость конкретной анимации меняется выше.',/.*/]
  ]
  function movementPanel(fields) {
    for (const [title,note,pattern] of motionGroups) {
      const items=fields.filter(f=>pattern.test(f.id))
      fields=fields.filter(f=>!pattern.test(f.id))
      if (!items.length) continue
      const heading=el(body,'h3',title)
      heading.className='mutGroupHeading'
      el(body,'small',note)
      const grid=el(body,'div')
      grid.className='mutGrid mutMotions'
      for (const f of items) {
        field(grid,f,true)
        const card=grid.lastChild
        if (f.section!==current.variants[0]) el(card.firstChild,'small',f.section)
      }
    }
    if (!body.children.length) el(body,'p','Нет подходящих параметров')
  }
  const velocityParts=[
    ['Скорость','м/с',15,'Сколько метров мутант проходит за секунду в этом режиме. Для стойки обычно оставляют 0.'],
    ['Поворот тела','рад/с',10,'Как быстро мутант разворачивается. При 3,14 рад/с поворот на 180° занимает примерно секунду.'],
    ['Поворот на маршруте','рад/с',10,'Скорость поворота, которую движок учитывает при расчёте пути. Обычно её согласуют с поворотом тела.'],
    ['Нижний множитель','×',3,'Умножьте скорость на это число, чтобы получить нижнюю границу подбора анимации. Например, при 5 м/с и 0,2 получится 1 м/с.'],
    ['Верхний множитель','×',3,'Верхняя граница подбора анимации равна скорости, умноженной на это число. Значение 1 соответствует указанной скорости.']
  ]
  function velocityCard(label,f) {
    const initial=MutantLtx.velocity(f.value)
    const parts=MutantLtx.velocity(value(f))
    if (!parts || !initial) return false
    label.classList.add('mutMotion')
    const details=el(label,'details')
    el(details,'summary','Повороты и анимация')
    const summary=el(details,'small')
    const format=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:4})
    function refresh() {
      const [speed,,,min,max]=parts.map(Number)
      summary.textContent=speed===0?'При нулевой скорости множители не влияют на диапазон.':
        'Диапазон · '+format.format(speed*min)+'–'+format.format(speed*max)+' м/с'
    }
    velocityParts.forEach(([name,unit,limit,hint],i)=>{
      const holder=i?el(details,'div'):label
      const caption=i?el(holder,'strong',name):label.firstChild
      help(caption,f.id,i?name:f.label,hint)
      const row=el(holder,'div')
      row.className='mutAdjust'
      if (!i) label.insertBefore(row,details)
      const slider=el(row,'input')
      slider.type='range'
      slider.min=Math.min(0,Number(initial[i]),Number(parts[i]))
      slider.max=Math.max(limit,Number(initial[i]),Number(parts[i]))
      slider.step='0.01'
      slider.disabled=!writable(current)
      slider.setAttribute('aria-label',f.label+' · '+name)
      const output=el(caption,'output')
      function display() {
        const n=Number(parts[i])
        slider.value=n
        slider.style.setProperty('--fill',100*(n-slider.min)/(slider.max-slider.min)+'%')
        output.textContent=format.format(n)+' '+unit
        slider.setAttribute('aria-valuetext',output.textContent)
      }
      slider.oninput=()=>{
        const next=i===3 ? Math.min(slider.valueAsNumber,Number(parts[4])) :
          i===4 ? Math.max(slider.valueAsNumber,Number(parts[3])) : slider.valueAsNumber
        parts[i]=next===Number(initial[i])?initial[i]:parts[i].replace(/\S+/,String(next))
        const result=parts.join(',')
        if (result===f.value) current.edits.delete(f.index)
        else current.edits.set(f.index,result)
        label.classList.toggle('changed',current.edits.has(f.index))
        status.textContent=''
        display()
        refresh()
        controls()
      }
      display()
    })
    refresh()
    return true
  }
  // Display ranges only. Preserve out-of-range mod values and source precision.
  const behavior = {
    satiety_v:['Скорость голода','Как быстро расходуется сытость. Чем выше значение, тем раньше мутант проголодается.',0.001],
    satiety_power_v:['Сытость и силы','Влияние сытости на изменение запаса сил.',0.01],
    satiety_health_v:['Сытость и здоровье','Скорость изменения здоровья в зависимости от сытости. Направление изменения зависит от критического порога.',0.01],
    satiety_critical:['Критическая сытость','Ниже этого уровня голод начинает влиять на здоровье. При −1 порог ниже обычного диапазона сытости от 0 до 1.',1,'%',-1],
    satiety_threshold:['Порог голода','При снижении сытости ниже этого порога мутант начинает ощущать голод.',1,'%'],
    min_satiety:['Голоден ниже','Нижняя граница нормы сытости. Более высокий порог означает, что мутант раньше считается голодным.',1,'%'],
    max_satiety:['Сыт выше','Верхняя граница нормы сытости. Сопоставьте её с нижним порогом голода.',1,'%'],
    eat_freq:['Пауза между укусами','Сколько секунд проходит между укусами во время еды.',30,'с'],
    eat_slice:['Сытость за укус','Доля сытости, восстанавливаемая за один укус.',1,'%'],
    eat_slice_weight:['Расход пищи за укус','Насколько уменьшается запас пищи у трупа после каждого укуса.',50],
    panic_threshold:['Порог паники',tips.panic_threshold,1,'%'],
    morale_v:['Восстановление морали','Базовая скорость восстановления морали со временем.',0.1],
    morale_hit_quant:['Потеря морали при ударе','Насколько меняется мораль при получении удара.',1],
    morale_attack_success_quant:['Мораль за успешную атаку','Сколько морали добавляет успешная атака.',1],
    morale_take_heart_speed:['Рост боевого духа','Как быстро мутант набирает уверенность в благоприятной ситуации.',1],
    morale_despondent_speed:['Падение боевого духа','Как быстро мутант теряет уверенность в неблагоприятной ситуации.',1],
    morale_stable_speed:['Возврат к норме','Как быстро мораль возвращается к устойчивому уровню.',1],
    morale_despondent_threashold:['Порог подавленности','Граница, ниже которой мутант считается подавленным.',1],
    eye_range:['Дальность зрения',tips.eye_range,150,'м'],
    eye_fov:['Поле зрения',tips.eye_fov,360,'°'],
    max_hear_dist:['Дальность слуха','Предельное расстояние, на котором мутант может услышать источник звука.',200,'м'],
    min_view_distance:['Зрение на периферии','Нижний множитель дальности зрения. При дальности 30 м и множителе 0,5 получается 15 м.',2,'×'],
    max_view_distance:['Зрение по центру','Верхний множитель дальности зрения для объектов по направлению взгляда.',2,'×'],
    visibility_threshold:['Порог обнаружения','Сколько заметности должен накопить объект, чтобы мутант его заметил.',250],
    always_visible_distance:['Обнаружение вблизи','Дистанция, на которой объект в поле зрения считается видимым без накопления заметности.',10,'м'],
    time_quant:['Шаг расчёта зрения','Временной шаг, используемый при накоплении заметности цели.',0.01,'с'],
    decrease_value:['Потеря заметности','На сколько снижается накопленная заметность при неудачной проверке видимости.',0.1],
    velocity_factor:['Влияние движения','Вклад скорости цели в её заметность для мутанта.',2],
    luminocity_factor:['Влияние освещения','Вклад освещённости игрока в его заметность.',2],
    transparency_threshold:['Порог прозрачности','Порог прозрачности препятствий при проверке видимости.',1,'%'],
    scan_velocity_threshold:['Порог движения цели','Движение игрока медленнее этого порога игнорируется при сканировании.',15,'м/с'],
    smart_terrain_choose_interval:['Выбор нового лагеря','Интервал между попытками выбрать смарт-террейн. Задаётся в часах, минутах и секундах.'],
    terrain:['Доступные территории','Секция с правилами выбора территории для перемещения. Доступны секции из подключённых конфигов мутантов.']
  }
  behavior.morale_despondent_threshold=behavior.morale_despondent_threashold
  for (const [id,name] of Object.entries({health:'Здоровье',power:'Силы',satiety:'Сытость',radiation:'Радиация',psy_health:'Пси-здоровье'}))
    behavior['sleep_'+id]=[name+' во сне','Множитель скорости изменения показателя «'+name+'» во сне. При 1 скорость обычная, при 0,5 — вдвое ниже, при 2 — вдвое выше.',3,'×']
  for (const [key,[name]] of Object.entries(behavior)) names[key]=name

  const battle = {
    time_attack:['Нарастание эффекта','За сколько секунд эффект атаки достигает полной силы.',3,'с'],
    as_step:['Шаг атаки','Шаг, используемый при расчёте атаки.',2],
    health_hit_part:['Потеря здоровья','Какая доля удара отнимает здоровье.',1,'%'],
    power_hit_part:['Потеря сил','Какая доля удара отнимает запас сил.',1,'%'],
    radiation_health_v:['Урон от радиации','Скорость потери здоровья при облучении.',0.1],
    psy_health_v:['Восстановление психики','Скорость восстановления пси-здоровья.',1],
    wound_incarnation_v:['Заживление ран','Коэффициент изменения размера раны за игровую секунду.',1],
    min_wound_size:['Минимальная рана','Раны меньше этого размера перестают учитываться.',1],
    damagedthreshold:['Порог ранения','При каком остатке здоровья мутант переходит к движению раненого.',1,'%'],
    critical_wound_threshold:['Критическое ранение','Порог накопленного урона для реакции на критическое ранение.',2],
    critical_wound_decrease_quant:['Спад урона','На сколько уменьшается накопленный показатель критического ранения за шаг.',1],
    gravi_speed:['Скорость волны','Как быстро волна движется к цели.',100,'м/с'],
    gravi_step:['Шаг волны','Расстояние между соседними точками расчёта волны.',10,'м'],
    gravi_time_to_hold:['Подготовка волны','Время удержания перед выпуском волны.',10000,'мс'],
    gravi_radius:['Радиус волны','Как далеко от волны действует импульс.',30,'м'],
    gravi_impulse_to_objects:['Импульс предметам','Сила отбрасывания предметов волной.',1000],
    gravi_impulse_to_enemy:['Импульс противнику','Сила отбрасывания цели волной.',1000],
    gravi_hit_power:['Урон волны','Сила попадания гравитационной волны.',5],
    attack_effector:['Эффект атаки','Секция с настройками эффекта при атаке.'],
    attack_params:['Набор атак','Какие удары доступны мутанту, как далеко он достаёт и сколько урона наносит.'],
    damage:['Урон по частям тела','Секция с коэффициентами урона для костей модели.'],
    immunities_sect:['Профиль защиты','Секция сопротивлений. Коэффициенты меняются на основной вкладке «Бой и защита».'],
    squad_attack_algorithm:['Тактика стаи','Номер алгоритма групповой атаки. Допустимые значения зависят от движка.']
  }
  for (const [id,part] of Object.entries({head:'голова',torso:'корпус',legs:'ноги'})) {
    battle['critical_wound_anim_'+id]=['Анимация · '+part,'Название анимации при критическом попадании в эту область.']
    battle['critical_wound_bones_'+id]=['Зоны попадания · '+part,'Определяет, куда нужно попасть для этой реакции. Если список пуст, попадания в эту группу не засчитываются.']
  }
  for (const [key,[name]] of Object.entries(battle)) names[key]=name

  const combatRefs={
    attack_effector:['Эффект атаки',/attack_effector/],
    attack_params:['Набор атак',/attack_params/],
    damage:['Урон по зонам',/(^|_)damage(_|$)/],
    immunities_sect:['Защита',/immunities/],
    bones:['Кости',/critical_wound_bones_/],
    anim:['Реакция',null]
  }
  function combatReference(card,f,type) {
    const [title,pattern]=combatRefs[type]
    const selected=value(f).trim()
    const region={head:'Голова',torso:'Корпус',legs:'Ноги'}
    function describe(key) {
      if (!key) return 'Не задано'
      const words=key.toLowerCase().split('_')
      const part=words.find(w=>Object.hasOwn(region,w))
      if (part && (type==='anim'||type==='bones')) {
        const n=words.at(-1)
        return region[part]+(type==='anim' && /^\d+$/.test(n)?' · вариант '+(+n+1):'')
      }
      const labels={weak:'Слабый',normal:'Обычный',strong:'Сильный',arena:'Арена'}
      const kind=words.find(w=>Object.hasOwn(labels,w))
      return kind?title+' · '+labels[kind]:title
    }
    const bones=new Map()
    let list
    if (type==='bones') for (const line of current.lines) {
      const header=line.match(/^\s*\[([^\]]+)\]/)
      if (header) {
        const key=header[1].trim()
        list=[]
        bones.set(key.toLowerCase(),list)
      } else if (list && /^\s*[\w.-]+\s*(;.*)?$/.test(line)) list.push(line.split(';')[0].trim())
    }
    const emptyZone=bones.get(selected.toLowerCase())?.length===0
    const trigger=el(card,'button',emptyZone?'Без реакции':describe(selected))
    trigger.className='mutRef'
    trigger.setAttribute('aria-haspopup','dialog')
    trigger.setAttribute('aria-label',f.label+' · '+describe(selected))
    trigger.title=selected
    if (type==='attack_params' && selected) trigger.firstChild.textContent='Посмотреть и настроить удары'
    trigger.onclick=()=>{
      const d=popup(f.label)
      d.classList.add('mutChoices','mutRefDialog')
      const ids=new Set([selected,f.value])
      for (const item of current.fields)
        if (item.id===f.id || item.id.startsWith('critical_wound_'+type+'_')) ids.add(value(item))
      if (pattern) for (const key of type==='bones'?bones.keys():current.sections.keys())
        if (pattern.test(key.toLowerCase())) ids.add(key)
      function boneSummary(key) {
        const parts=bones.get(key.toLowerCase())
        if (!parts) return 'Зоны не удалось определить по этому файлу.'
        if (!parts.length) return 'Ни одна часть тела не привязана к этой реакции.'
        const groups=[
          [/head|neck|jaw|ponytail|eye|ear/i,'голова и шея'],
          [/pelvis|spine|chest/i,'корпус'],
          [/thigh|calf|foot|toe|leg|horselink/i,'ноги'],
          [/arm|hand|finger|clavicle/i,'передние конечности'],
          [/tail/i,'хвост']
        ]
        const zones=new Set()
        let unknown=0
        for (const part of parts) {
          const group=groups.find(([pattern])=>pattern.test(part))
          if (group) zones.add(group[1])
          else unknown++
        }
        if (!zones.size) return 'Части тела не удалось распознать по названиям.'
        return 'Учитываются: '+[...zones].join(', ')+(unknown?' и другие участки модели.':'.')
      }
      function parameterRows(entries) {
        const areas={default:'Обычное попадание',bip01_head:'Голова',bip01_neck:'Шея',bip01_spine:'Корпус',bip01_spine1:'Спина',bip01_spine2:'Грудь',bip01_pelvis:'Таз'}
        const durations={time_attack:'Нарастание',time_release:'Затухание',time:'Длительность'}
        const rows=[]
        for (const item of entries) {
          const raw=value(item).split(',')[0].trim()
          if (!raw || !Number.isFinite(+raw)) continue
          if (type==='attack_effector' && Object.hasOwn(durations,item.id))
            rows.push([durations[item.id],Number(raw).toLocaleString('ru-RU')+' с'])
          if (type==='damage' && Object.hasOwn(areas,item.id) ||
              type==='immunities_sect' && item.id.endsWith('_immunity')) {
            const n=+raw*100
            const effect=n===0?'Полная защита':n<100?'Меньше урона':n>100?'Больше урона':'Обычный урон'
            rows.push([areas[item.id] || item.label,n.toLocaleString('ru-RU')+' %',effect])
          }
        }
        return rows
      }
      const unique=new Map()
      for (const id of ids) {
        const key=id.trim()
        if (key && !unique.has(key.toLowerCase())) unique.set(key.toLowerCase(),key)
      }
      const keys=[...unique.values()]
      const zone=region[f.id.split('_').at(-1)] || f.label
      const injury={head:'головы',torso:'корпуса',legs:'ног'}[f.id.split('_').at(-1)] || zone
      const hints={
        bones:'Выберите, какие попадания могут вызвать реакцию на ранение '+injury+'. Ориентируйтесь на перечисленные части тела. Название списка в игре может отличаться от его содержимого.',
        anim:'Как мутант двигается при критическом ранении '+injury+'? Например, для ног можно использовать ту же реакцию, что для корпуса.',
        attack_params:keys.length===1?'У мутанта один набор ударов. Можно изменить силу удара и расстояние, с которого он достаёт до цели.':'Выберите набор ударов. Чем выше сила, тем больше урон. Дальность показывает, на каком расстоянии удар достанет до цели.',
        damage:'От места попадания зависит урон. Например, при 200 % попадание нанесёт вдвое больше обычного урона.',
        immunities_sect:'Сколько урона получает мутант? 0 % — полная защита, 50 % — половина урона, 100 % — весь урон.',
        attack_effector:'Как меняется изображение при атаке мутанта? Выберите эффект по его длительности. Сила удара останется прежней.'
      }
      el(d,'div',hints[type]).className='mutRefIntro'
      const search=keys.length>5?el(d,'input'):null
      const grid=el(d,'div')
      grid.className='mutRefList'
      const apply=key=>{
        const top=body.scrollTop
        choose(f,key,d)
        body.scrollTop=top
      }
      for (const [index,key] of keys.entries()) {
        const active=key===selected
        const entries=[...resolve(key).values()]
        const parts=bones.get(key.toLowerCase())
        const empty=type==='bones' && parts?.length===0
        const attack=type==='attack_params'
        const wrap=el(grid,'div')
        const b=el(wrap,active?'div':'button')
        b.className='mutOption'
        const name=attack && describe(key)===title?'Основные удары':describe(key)
        const label=empty?'Без реакции · '+describe(key):name===title && keys.length>1?name+' №'+(index+1):name
        el(b,'strong',(active?'✓ Сейчас выбрано · ':'')+label)
        if (attack && entries.length) {
          for (const item of entries) {
            const line=el(b,'span')
            line.className='mutStrikeLine'
            el(line,'b',strikeName(item))
            const values=value(item).split(',').map(Number)
            if (values.length===11 && [values[1],values[10]].every(Number.isFinite)) {
              el(line,'span','Сила '+values[1].toLocaleString('ru-RU'))
              el(line,'span','До '+values[10].toLocaleString('ru-RU')+' м')
            }
          }
        } else {
          if (type==='bones') el(b,'span',boneSummary(key))
          else if (type==='anim') {
            const used=current.fields.filter(i=>i.id.startsWith('critical_wound_anim_') && value(i)===key)
              .map(i=>region[i.id.split('_').at(-1)]).filter(Boolean)
            for (const part of new Set(used)) el(b,'span','Используется для реакции «'+part+'»')
          } else {
            const rows=parameterRows(entries)
            if (!rows.length) el(b,'span','Нет данных в этом файле')
            for (const [label,amount,note] of rows) {
              const line=el(b,'span')
              line.className='mutStrikeLine mutStatLine'
              el(line,'b',label)
              el(line,'span',amount)
              if (note) el(line,'span',note)
            }
          }
        }
        if (!active) {
          b.disabled=!writable(current)
          b.onclick=()=>apply(key)
        }
        if (active && attack) {
          const target=entries.map(i=>body.querySelector('[data-strike="'+i.index+'"]')).find(Boolean)
          if (target) {
            const edit=el(wrap,'button','Настроить удары')
            edit.className='primary mutJump'
            edit.onclick=()=>{
              d.close()
              target.querySelector('input')?.focus({preventScroll:true})
              target.scrollIntoView({block:'center'})
            }
          }
        }
        if (active && type==='immunities_sect' && current.variants.includes(f.section) && entries.length) {
          const edit=el(wrap,'button','Настроить защиту')
          edit.className='primary mutJump'
          edit.onclick=()=>{
            d.close()
            current.variant=f.section
            page=1
            render()
            const target=body.querySelector('.mutProtection')
            target?.querySelector('input')?.focus({preventScroll:true})
            target?.scrollIntoView({block:'center'})
          }
        }
        wrap.dataset.key=key.toLowerCase()
      }
      if (search) {
        search.placeholder='Найти вариант'
        search.oninput=()=>{
          const query=search.value.trim().toLowerCase()
          for (const row of grid.children) row.hidden=!row.textContent.toLowerCase().includes(query) && !row.dataset.key.includes(query)
        }
      }
    }
  }

  function extraBattle(fields) {
    if (!current.variants.length) return fields
    const profiles=new Set(current.variants.map(v=>resolve(v).get('immunities_sect')).filter(Boolean).map(f=>value(f).trim().toLowerCase()))
    return fields.filter(f=>{
      if (/^(ph_mass|visual|spawn_inventory_item_section|spawn_inventory_item_probability|health|maxhealthvalue|minattackdist|maxattackdist|hit_type)$/.test(f.id) && current.variants.includes(f.section)) return false
      return !f.id.endsWith('_immunity') || !profiles.has(f.section.toLowerCase())
    })
  }

  const strikes=[
    ['Момент удара','Доля анимации до попадания.',1,'%'],
    ['Сила удара','Базовый урон при попадании.',2],
    ['Импульс','Сила отбрасывания цели.',500],
    ...['X','Y','Z'].map(axis=>['Направление '+axis,'Компонента направления импульса по оси '+axis+'.',1,'',-1]),
    ...['Слева','Справа','Сверху','Снизу'].map(side=>[side,'Граница области проверки попадания относительно направления атаки.',5,'',-5]),
    ['Дальность','Предельная дистанция проверки попадания.',10,'м']
  ]
  function strikeName(item) {
    const kind=/stand/i.test(item.id)?'Удар с места':/jump/i.test(item.id)?'В прыжке':/run/i.test(item.id)?'На бегу':'Удар'
    const n=item.id.match(/(\d+)$/)
    return kind+(n?' №'+(+n[1]+1):'')
  }
  function strikeCard(card,caption,f) {
    const parts=value(f).split(','), original=f.value.split(',')
    if (parts.length!==strikes.length || original.length!==parts.length || parts.some(s=>!s.trim() || !Number.isFinite(+s))) return false
    card.dataset.strike=f.index
    caption.textContent=strikeName(f)
    help(caption,f.id,f.key,'Параметры одной анимации. Изменения затронут все разновидности с этим набором атак.')
    card.classList.add('vector')
    const grid=el(card,'div')
    grid.className='mutGrid'
    strikes.forEach((spec,i)=>{
      const cell=el(grid,'div')
      cell.className='mutField'
      parameterControl(cell,el(cell,'strong',spec[0]),f,spec,parts[i],original[i],next=>{
        parts[i]=+next===+original[i]?original[i]:parts[i].replace(/\S+/,next)
        return parts.join(',')
      },card)
    })
    return true
  }

  const extraOptions={
    tele_max_handled_objects:['Лимит предметов','Сколько предметов мутант может одновременно поднять телекинезом.',20,'шт.'],
    tele_time_to_hold:['Время удержания','Как долго мутант держит поднятый предмет перед броском. 1000 мс — одна секунда.',5000,'мс'],
    tele_object_min_mass:['Минимальная масса','Более лёгкие предметы мутант пропускает. Уменьшите значение, чтобы он мог поднимать мелкие предметы.',200,'кг'],
    tele_object_max_mass:['Максимальная масса','Самый тяжёлый предмет, который мутант может поднять. Увеличьте значение, чтобы разрешить бросать более тяжёлые объекты.',3000,'кг'],
    tele_find_radius:['Радиус поиска предметов','На каком расстоянии от себя мутант ищет предметы для броска.',50,'м'],
    scan_radius:['Радиус поиска игрока','В пределах этого расстояния мутант проверяет движение игрока.',200,'м'],
    scan_critical_value:['Порог обнаружения','Сколько признаков движения нужно накопить для обнаружения игрока. Чем ниже порог, тем легче заметить цель.',100],
    scan_decrease_value:['Спад подозрения','Сколько накопленных очков обнаружения теряется за секунду. При большем значении легче скрыться, остановившись.',10,'очк./с'],
    scan_trace_time_freq:['Частота проверок','Параметр частоты проверок движения игрока. Это внутреннее значение движка, а не число секунд.',20,'',1],
    scan_effector_section:['Эффект сканирования','Какой набор экранных эффектов используется, когда мутант ищет игрока. На дальность поиска не влияет.'],
    particle_tele_object:['Поднятый предмет','Визуальный эффект на предмете, который мутант удерживает в воздухе.'],
    particle_gravi_wave:['Гравитационная волна','Как выглядит летящая волна. Урон и скорость задаются в разделе «Бой и защита».'],
    particle_gravi_prepare:['Подготовка волны','Какой эффект предупреждает игрока о подготовке гравитационной атаки.'],
    particle_shield:['Защитный щит','Как выглядит щит мутанта. Смена эффекта не меняет защиту от урона.'],
    monster_type:['Среда обитания','Тип окружения для поведения мутанта. Место появления на карте задаётся отдельно.'],
    selector_free_hunting:['Свободная охота','Как мутант выбирает следующую точку во время поиска добычи, пока не преследует конкретную цель.'],
    selector_cover:['Поиск укрытия','Как мутант выбирает позицию, когда пытается укрыться от противника.'],
    selector_getaway:['Путь отступления','Как мутант выбирает, куда бежать при отступлении. Скорость бега задаётся в «Движении».'],
    selector_approach:['Сближение с целью','Как мутант выбирает позицию на пути к противнику. Дальность удара задаётся в «Бой и защита».'],
    ph_crash_speed_min:['Начало урона','При столкновении медленнее этого порога мутант не получает урон от скорости.',50,'м/с'],
    ph_crash_speed_max:['Максимальный урон','Скорость, при которой урон от столкновения достигает максимума.',100,'м/с'],
    ph_collision_damage_factor:['Урон от столкновений','Доля урона от удара о препятствие. При 50 % мутант получает половину.',2,'%'],
    ph_skeleton_airr_lin_factor:['Сопротивление движению','Влияет на то, как быстро тело замедляется в воздухе.',5,'',-2],
    ph_skeleton_airr_ang_factor:['Сопротивление вращению','Влияет на замедление вращения тела в воздухе.',5,'',-2],
    ph_skeleton_hinger_factor1:['Трение в суставах','Чем выше значение, тем труднее сгибаются суставы тела.',5],
    ph_skeleton_ddelay:['Время изменения трения','За какое время после включения физики тела меняется трение в суставах.',60,'с'],
    ph_skel_fatal_impulse_factor:['Толчок при гибели','Множитель импульса от смертельного попадания.',30,'×'],
    ph_after_death_velocity_factor:['Сохранение скорости','Какую часть скорости движения сохраняет тело после смерти.',2,'%'],
    ph_skel_shot_up_factor:['Подброс при попадании','Влияние направленной вверх составляющей импульса выстрела.',2],
    bone_torso:['Центр корпуса','Точка скелета, за которой движется центр корпуса.'],
    bone_head:['Положение головы','Точка модели, которую игра считает головой.'],
    bone_fire:['Источник выстрела','Точка модели, из которой начинается выстрел, если мутант умеет стрелять.'],
    actor_restrictor:['Столкновение с игроком','Какое ограничение используется при сближении игрока с мутантом.'],
    material:['Материал тела','Влияет на физическое взаимодействие поверхности тела с окружением.'],
    cform:['Форма столкновений','Способ определения формы модели при проверке столкновений.'],
    groupcontrolsection:['Управление группой','Правила, по которым игра управляет группой мутантов.'],
    spacerestrictionsection:['Запретные зоны','Какие типы ограничителей и аномалий учитываются при перемещении.'],
    $npc:['Показывать как НПС','Отметка для редактора уровней. Не меняет поведение в игре.'],
    $prefetch:['Предзагрузка','Сколько экземпляров подготовить заранее для ускорения появления.',128,'шт.'],
    $spawn:['Путь в редакторе уровней','Где искать эту разновидность в списке объектов редактора уровней.'],
    scheduled:['Симуляция жизни','Участвует ли объект в плановых обновлениях симуляции мира.'],
    human:['Считать человеком','Признак человека для симуляции мира. Обычно у мутантов выключен.'],
    dynamicobjectscount:['Динамические объекты','Число динамических объектов в настройках симуляции.',128,'шт.'],
    corpse_visual:['Модель после гибели','Как выглядит тело мёртвого мутанта. Выберите модель с совместимым скелетом.'],
    destroyed_vis_name:['Останки','Модель, которая появляется после разрушения тела.'],
    icon:['Портрет','Изображение этой разновидности в интерфейсе игры. Смена портрета не влияет на модель.'],
    as_min_dist:['Минимальная дистанция','Минимальное расстояние для расчёта атаки.',10,'м'],
    melee_rotation_factor:['Поворот в ближнем бою','Насколько быстро мутант разворачивается во время ближнего боя.',5,'×'],
    radiation_v:['Выведение радиации','Скорость снижения накопленного облучения.',0.001],
    bleeding_v:['Кровотечение','Скорость потери крови при ране стандартного размера.',1],
    daytime_begin:['Начало дня','С какого часа мутант использует дневной распорядок.',24,'ч'],
    daytime_end:['Конец дня','В каком часу мутант переходит к ночному распорядку.',24,'ч'],
    distance_to_corpse:['Расстояние до пищи','Как близко нужно подойти к телу, чтобы начать есть.',10,'м'],
    weapon_usage:['Использование оружия','Разрешает использование оружия, если это поддерживает данный мутант.'],
    killer_clsids:['Смертельные опасности','Список классов опасных для мутанта объектов и аномалий.'],
    rank:['Ранг','Числовой ранг этой разновидности.',1500,'очк.'],
    spec_rank:['Сила разновидности','Категория силы. Её смена сама по себе не меняет здоровье или наносимый урон.'],
    species:['Вид','К какому виду относится существо в логике игры.'],
    community:['Группа','Группа мутанта, используемая при определении отношений.'],
    class:['Класс движка','Определяет реализацию существа в движке. Изменяйте только при наличии совместимого класса.'],
    script_binding:['Скрипт поведения','Функция подключения игровой логики при создании мутанта.'],
    ef_creature_type:['Тип существа','Код типа существа в системе оценки ситуации.'],
    ef_weapon_type:['Тип оружия','Код оружия для оценки боевых возможностей.'],
    ef_detector_type:['Тип детектора','Код детектора для системы оценки ситуации.'],
    step_params:['Схема шагов','Набор параметров, связывающий шаги с анимациями.'],
    legscount:['Количество ног','Сколько ног учитывает схема шагов. Должно соответствовать модели.',12,'шт.',1],
    duality_h:['Двоение по горизонтали','Насколько смещается второе изображение вбок.',1],
    duality_v:['Двоение по вертикали','Насколько смещается второе изображение по вертикали.',1],
    blur:['Размытие','Насколько размывается изображение при атаке.',1,'%'],
    gray:['Обесцвечивание','При 100 % изображение становится чёрно-белым.',1,'%'],
    noise_intensity:['Сила помех','Насколько заметны помехи на экране.',1,'%'],
    noise_grain:['Размер зерна','Размер отдельных пятен экранного шума.',5],
    noise_fps:['Частота помех','Как часто меняется рисунок шума.',120,'кадр/с'],
    time:['Длительность эффекта','Сколько длится эффект атаки.',10,'с'],
    time_release:['Затухание','За какое время эффект исчезает.',5,'с'],
    ce_time:['Длительность тряски','Сколько времени камера дрожит после удара.',5,'с'],
    ce_amplitude:['Размах камеры','Насколько сильно отклоняется камера.',20],
    ce_period_number:['Колебания','Количество колебаний камеры за время эффекта.',10],
    ce_power:['Сила тряски','Коэффициент силы движения камеры.',5]
  }
  for (const [id,[title]] of Object.entries(extraOptions)) names[id]=title
  const physicsGroups=[
    ['Столкновения',/crash|collision|restrictor|^material$|^cform$/],
    ['Размеры и положение тела',/^ph_box/],
    ['Движение тела после гибели',/^ph_/],
    ['Точки на модели',/bone/],
    ['Другие параметры',/.*/]
  ]
  const miscGroups=[
    ['Телекинез',/^tele_/],
    ['Поиск игрока',/^scan_/],
    ['Внешний вид способностей',/^particle_/],
    ['Окружение и выбор пути',/^monster_type$|^selector_/],
    ['Внешний вид',/visual|vis_name|icon/],
    ['Распорядок и состояние',/^daytime|corpse|radiation|bleeding|killer/],
    ['Ближний бой',/^as_|melee|weapon_usage/],
    ['Жизнь в игровом мире',/scheduled|human|groupcontrol|spacerestriction|dynamicobjects|species|community|rank/],
    ['Эффекты на экране',/^(duality_|color_|noise_|ce_|time$|time_release|blur|gray)/],
    ['Ритм шагов',/step_params|legscount|^stand_/],
    ['Урон по частям тела',/^(bip|default$)/],
    ['Редактор уровней и движок',/^\$|^ef_|class|script_binding/],
    ['Другие параметры',/.*/]
  ]
  function detailedVector(card,caption,f) {
    const gait=f.id.match(/^stand_(walk_fwd|walk_dmg|run_dmg|run_fwd|run|steal|drag)_(\d+)$/)
    const damage=/^(default$|bip\d+_)/.test(f.id) && /damage/i.test(f.section)
    if (!gait && !damage) return false
    const parts=value(f).split(','), initial=f.value.split(',')
    const count=parts.length-Number(!parts.at(-1).trim())
    if (parts.length!==initial.length || parts.slice(0,count).some(s=>!s.trim() || !Number.isFinite(+s))) return false
    function component(parent,index,spec) {
      const cell=el(parent,'div')
      cell.className='mutVectorValue'
      parameterControl(cell,el(cell,'strong',spec[0]),f,spec,parts[index],initial[index],next=>{
        parts[index]=+next===+initial[index]?initial[index]:parts[index].replace(/\S+/,next)
        return parts.join(',')
      },card)
    }
    if (damage && parts.length>=3) {
      const areas={default:'Остальные зоны',bip01_head:'Голова',bip01_spine:'Корпус',bip01_spine1:'Спина',bip01_spine2:'Грудь',bip01_neck:'Шея',bip01_pelvis:'Таз'}
      caption.textContent=areas[f.id] || f.key
      help(caption,f.id,caption.textContent,'При 100 % попадание наносит обычный урон. Размер раны влияет на кровотечение. Эти параметры действуют на все разновидности с этой схемой повреждений.')
      component(card,0,['Потеря здоровья','',3,'%'])
      component(card,2,['Размер раны','',3,'%'])
      return true
    }
    if (!gait || count<3 || count%2!==1) return false
    const title={walk_fwd:'Ходьба',walk_dmg:'Ходьба при ранении',run_fwd:'Бег вперёд',run:'Бег',run_dmg:'Бег при ранении',steal:'Подкрадывание',drag:'Перетаскивание'}[gait[1]]+(+gait[2]?' №'+(+gait[2]+1):'')
    caption.textContent=title
    help(caption,f.id,title,'Моменты и сила шагов во время этой анимации. Скорость перемещения меняется во вкладке «Движение».')
    const button=el(card,'button','Настроить шаги')
    button.onclick=()=>{
      const d=popup(title)
      d.classList.add('mutChoices','mutRefDialog')
      el(d,'small','Момент шага отсчитывается от начала движения. 50 % — середина цикла. Сила определяет интенсивность шага.')
      const grid=el(d,'div')
      grid.className='mutStepGrid'
      component(grid,0,['Циклов','',8,'шт.',1])
      for (let i=1;i<count;i+=2) {
        const row=el(grid,'div')
        el(row,'strong','Шаг '+((i+1)/2))
        component(row,i,['Момент','',1,'%'])
        component(row,i+1,['Сила','',2,'%'])
      }
    }
    return true
  }
  function components(card,caption,f) {
    const box=f.id.match(/^ph_box(\d+)_(center|size)$/)
    const colors={color_base:'Основной цвет',color_gray:'Цвет при обесцвечивании',color_add:'Добавочный цвет'}
    const color=Object.hasOwn(colors,f.id) && colors[f.id]
    if (!box && !color) return false
    const parts=value(f).split(','), initial=f.value.split(',')
    if (parts.length!==3 || initial.length!==3 || parts.some(s=>!s.trim() || !Number.isFinite(+s))) return false
    const size=box?.[2]==='size'
    caption.textContent=color || 'Область '+(+box[1]+1)+' · '+(size?'размер':'смещение')
    help(caption,f.id,caption.textContent,color?'Вклад каждого цвета в экранный эффект.':
      size?'Расстояние от центра до каждой грани области столкновений. Полная ширина равна удвоенному значению по X.':
      'Положение центра области столкновений относительно модели. Меняет границы столкновений, сама модель остаётся на месте.')
    const axes=color?['Красный','Зелёный','Синий']:size?['Полуширина','Полувысота','Полуглубина']:['Вбок · X','Вверх · Y','Вперёд · Z']
    axes.forEach((axis,i)=>{
      const cell=el(card,'div')
      parameterControl(cell,el(cell,'strong',axis),f,[axis,'',color?1:3,color?'':'м',size?0.001:color?0:-3],
        parts[i],initial[i],next=>{
          parts[i]=+next===+initial[i]?initial[i]:parts[i].replace(/\S+/,next)
          return parts.join(',')
        },card)
    })
    return true
  }
  const zoneNames={
    z_mincer:'Мясорубка',zs_mince:'Мясорубка',
    z_galant:'Электра',zs_galan:'Электра',zs_bfuzz:'Жгучий пух',zs_mbald:'Трамплин',
    zone_mosquito_bald:'Трамплин',zone_mincer:'Мясорубка',zone_burning_fuzz:'Жгучий пух',
    zone_witches_galantine:'Электра',zone_gravi_zone:'Воронка',zone_zharka_static:'Жарка',
    zone_buzz:'Газировка',space_restrictor:'Ограничители на карте'
  }
  const zoneName=id=>Object.hasOwn(zoneNames,id.toLowerCase())?zoneNames[id.toLowerCase()]:id
  function zonePicker(card,f,update) {
    const split=s=>s.split(',').map(i=>i.trim()).filter(Boolean)
    const button=el(card,'button')
    button.textContent='Выбрать'
    button.onclick=()=>{
      const d=popup(f.label)
      d.classList.add('mutChoices','mutRefDialog')
      el(d,'div',f.id==='killer_clsids'?'Какие аномалии мутант считает смертельно опасными? Урон от аномалий настраивается отдельно в профиле защиты.':'Какие зоны мутант учитывает при выборе пути?').className='mutRefIntro'
      const list=el(d,'div')
      list.className='mutRefList mutZones'
      const original=split(f.value), selected=new Set(split(value(f)))
      const ids=new Set([...original,...selected])
      for (const doc of docs) for (const item of doc.fields)
        if (item.id===f.id) for (const id of split(item.value)) ids.add(id)
      const groups=new Map()
      for (const id of ids) {
        const title=zoneName(id)
        if (!groups.has(title)) groups.set(title,[])
        groups.get(title).push(id)
      }
      for (const [title,keys] of groups) {
        const row=el(list,'label')
        row.className='mutZone'
        const check=el(row,'input')
        check.type='checkbox'
        check.checked=keys.some(key=>selected.has(key))
        check.disabled=!writable(current)
        el(row,'span',title)
        row.title=keys.join(', ')
        check.onchange=()=>{
          const own=keys.filter(key=>original.includes(key))
          for (const key of keys) selected.delete(key)
          if (check.checked) for (const key of own.length?own:keys) selected.add(key)
        }
      }
      const save=el(d,'button','Применить')
      save.className='primary'
      save.disabled=!writable(current)
      save.onclick=()=>{
        const unchanged=selected.size===new Set(original).size && original.every(id=>selected.has(id))
        update(unchanged?f.value:[...ids].filter(id=>selected.has(id)).join(f.value.match(/,\s*/)?.[0] || ', '))
        d.close()
      }
    }
  }
  function presetButton(card,f,name,hint,update) {
    const selector=f.id.startsWith('selector_')
    const numeric=s=>s.replace(/,\s*$/,'').split(',').map(v=>v.trim()?Number(v):NaN)
    const original=numeric(f.value)
    const choices=new Map([[f.value,'Исходные настройки']])
    if (selector) for (const doc of docs) for (const item of doc.fields) {
      if (item.id!==f.id) continue
      const numbers=numeric(item.value)
      if (numbers.length!==original.length || !numbers.every(Number.isFinite)) continue
      if ([...choices.keys()].some(key=>numeric(key).every((n,i)=>n===numbers[i]))) continue
      const label=doc.title+(item.section===doc.variants[0]?'':' · '+item.section)
      choices.set(item.value,'Как у мутанта «'+label+'»')
    }
    const button=el(card,'button')
    const refresh=()=>{
      button.textContent=selector?(choices.get(value(f)) || 'Свои настройки'):value(f)===f.value?'Посмотреть настройку':'Изменено'
    }
    refresh()
    button.onclick=()=>{
      const d=popup(name)
      d.classList.add('mutChoices','mutRefDialog')
      el(d,'div',hint).className='mutRefIntro'
      const commit=next=>{update(next);refresh();d.close()}
      if (selector) {
        if (choices.size===1) el(d,'small','В файлах есть только один вариант для этого действия.')
        else el(d,'small','Выберите готовую схему. Изменится только выбранное действие этого мутанта.')
        const list=el(d,'div')
        list.className='mutRefList'
        for (const [key,label] of choices) {
          const option=el(list,'button',label)
          option.disabled=!writable(current)
          option.classList.toggle('on',key===value(f))
          option.onclick=()=>commit(key)
        }
      }
      const edit=selector?el(d,'details'):d
      if (selector) el(edit,'summary','Изменить коэффициенты вручную')
      el(edit,'small',selector?'Сохраните порядок и количество чисел из файла.':f.key)
      const input=el(edit,'input')
      input.className='mutConfigValue'
      input.setAttribute('aria-label',name)
      input.value=value(f)
      input.readOnly=!writable(current)
      if (!writable(current)) return
      const apply=el(edit,'button','Применить')
      apply.className='primary'
      input.oninput=()=>{
        const next=input.value.trim(), parts=numeric(next)
        apply.disabled=/[;\r\n]/.test(next) || !next || (selector && (parts.length!==original.length || !parts.every(Number.isFinite)))
      }
      input.oninput()
      apply.onclick=()=>commit(input.value.trim())
    }
  }
  function modelButton(card,f) {
    const source=current.src
    const path=modelKey(value(f)).replace(/\.ogf$/,'')
    const b=el(card,'button')
    b.className='mutModelButton'
    b.disabled=!writable(current)
    b.title=value(f)
    const stage=el(b,'span','Загрузка…')
    el(b,'span','Сменить модель')
    b.onclick=()=>chooseModel(f)
    const cache=source.mutThumbs ??= new Map()
    if (!cache.has(path)) {
      const images=Object.create(source)
      images.images=new Map()
      cache.set(path,npcModelParts(source,path,images).then(modelThumbnail).catch(()=>null))
    }
    cache.get(path).then(canvas=>{
      if (!stage.isConnected) return
      if (canvas) copyPortrait(stage,canvas)
      else stage.textContent=path?'Модель недоступна':'Нет модели'
    })
  }
  function parameterControl(card,caption,f,spec,raw=value(f),initial=f.value,combine=null,owner=card) {
    const [name,hint,limit,unit='',low=0]=spec
    if (hint) help(caption,f.id,name,hint)
    function update(next) {
      if (combine) next=combine(next)
      if (next===f.value || (!combine && limit && f.value.trim() && Number(next)===Number(f.value))) current.edits.delete(f.index)
      else current.edits.set(f.index,next)
      owner.classList.toggle('changed',current.edits.has(f.index))
      status.textContent=''
      controls()
    }
    if (f.id==='icon') { monsterPortrait(card,f,update); return true }
    if (f.id==='monster_type') {
      const choices=new Map([['indoor','В помещении'],['outdoor','На открытом воздухе']])
      const select=el(card,'select')
      select.disabled=!writable(current)
      select.setAttribute('aria-label',name)
      if (!choices.has(f.value)) choices.set(f.value,f.value)
      for (const [key,title] of choices) select.add(new Option(title,key))
      select.value=raw
      select.onchange=()=>update(select.value)
      return true
    }
    if (f.id.startsWith('particle_') || f.id==='scan_effector_section') {
      const visuals={
        fire_distort:'Искажение воздуха',burer_wave:'Волна бюрера',
        burer_prepare:'Заряд волны',burer_shield_01:'Щит бюрера'
      }
      const path=f.id.startsWith('particle_')
      const title=key=>{
        const base=key.split(/[\\/]/).pop()
        if (!path && key===f.value) return 'По умолчанию'
        return Object.hasOwn(visuals,base)?visuals[base]:base.replaceAll('_',' ')
      }
      const b=el(card,'button',title(raw))
      b.title=raw
      b.onclick=()=>{
        const d=popup(name)
        d.classList.add('mutChoices','mutRefDialog')
        el(d,'div',hint).className='mutRefIntro'
        const options=new Set([f.value,raw])
        if (path) for (const field of current.fields) {
          if (field.id.startsWith('particle_') && field.value) options.add(field.value)
        }
        const list=el(d,'div')
        list.className='mutRefList'
        for (const key of options) {
          const option=el(list,'button',key===f.value && path?'По умолчанию · '+title(key):title(key))
          option.classList.toggle('on',key===value(f))
          option.disabled=!writable(current)
          if (path) el(option,'small',key)
          option.onclick=()=>{update(key);b.textContent=title(key);b.title=key;d.close()}
        }
        if (!writable(current)) return
        const input=el(d,'input')
        input.setAttribute('aria-label',path?'Путь к эффекту':name)
        input.value=value(f)
        const save=el(d,'button','Применить')
        save.className='primary'
        input.oninput=()=>{
          const next=input.value.trim()
          save.disabled=!next || /[;\r\n]/.test(next)
        }
        input.oninput()
        save.onclick=()=>{
          const key=input.value.trim()
          update(key)
          b.textContent=title(key)
          b.title=key
          d.close()
        }
      }
      return true
    }
    if (f.id==='corpse_visual' || f.id==='destroyed_vis_name') { modelButton(card,f); return true }
    if (f.id==='killer_clsids' || f.id==='spacerestrictionsection') { zonePicker(card,f,update); return true }
    const binary=[['yes','no'],['on','off'],['true','false'],...(f.id==='weapon_usage'?[['1','0']]:[])]
      .find(pair=>pair.includes(raw.toLowerCase()))
    if (binary && Object.hasOwn(extraOptions,f.id)) {
      const row=el(card,'div')
      row.className='mutBinary'
      binary.forEach((v,i)=>{
        const button=el(row,'button',i?'Нет':'Да')
        button.disabled=!writable(current)
        button.setAttribute('aria-pressed',String(raw.toLowerCase()===v))
        button.onclick=()=>{
          update(v===f.value.toLowerCase()?f.value:v)
          for (const b of row.children) b.setAttribute('aria-pressed',String(b===button))
        }
      })
      return true
    }
    const bone=/^bone_(head|torso|fire)$/.test(f.id)
    if (bone || f.id==='actor_restrictor' || f.id==='spec_rank') {
      const options=bone?{bip01_head:'Голова',bip01_neck:'Шея',bip01_spine:'Спина',bip01_spine1:'Корпус',bip01_spine2:'Грудь',bip01_pelvis:'Таз'}:
        f.id==='spec_rank'?{weak:'Слабый',normal:'Обычный',strong:'Сильный'}:
        {medium_monster:'Средний мутант',stalker:'Как у сталкера',none:'Без ограничения'}
      const keys=new Set([f.value,raw])
      if (bone) {
        for (const item of current.fields) {
          if (/^bone_(torso|head|fire)$/.test(item.id)) keys.add(item.value)
          if (/^bip\d+_/i.test(item.id)) keys.add(item.key)
        }
        for (const line of current.lines) {
          const match=line.match(/^\s*(bip\d+_[\w.-]+)\s*(?:;.*)?$/i)
          if (match) keys.add(match[1])
        }
      } else for (const key of Object.keys(options)) keys.add(key)
      const describe=k=>Object.hasOwn(options,k.toLowerCase())?options[k.toLowerCase()]:k
      const pick=el(card,'button',describe(raw))
      pick.disabled=!writable(current)
      pick.onclick=()=>{
        const d=popup(name)
        d.classList.add('mutChoices','mutRefDialog')
        el(d,'small',hint)
        const grid=el(d,'div')
        grid.className='mutRefList'
        for (const key of keys) {
          const option=el(grid,'button',describe(key))
          option.classList.toggle('on',key===value(f))
          if (bone && key!==describe(key)) el(option,'small',key)
          option.onclick=()=>{update(key);pick.textContent=describe(key);d.close()}
        }
      }
      return true
    }
    if (f.id==='terrain') {
      const b=el(card,'button',raw || 'Выбрать территорию')
      b.disabled=!writable(current)
      b.onclick=()=>{
        const d=popup(name)
        d.classList.add('mutChoices')
        const grid=el(d,'div')
        grid.className='mutTiles'
        const options=new Set([raw])
        for (const doc of docs) for (const item of doc.fields)
          if (item.id==='terrain' && item.value) options.add(item.value)
        for (const option of options) {
          const tile=el(grid,'button',option || 'Не задано')
          tile.classList.toggle('on',option===raw)
          tile.onclick=()=>{update(option);b.textContent=option;d.close()}
        }
      }
      return true
    }
    if (f.id==='smart_terrain_choose_interval' && /^\d+:[0-5]\d:[0-5]\d$/.test(raw)) {
      const row=el(card,'div')
      row.className='mutClock'
      const parts=raw.split(':')
      for (const [i,title] of ['ч','мин','с'].entries()) {
        const label=el(row,'label')
        const input=el(label,'input')
        input.type='number'
        input.min=0
        input.max=i?59:Math.max(99,+parts[i])
        input.value=parts[i]
        input.disabled=!writable(current)
        el(label,'span',title)
        input.onchange=()=>{
          if (input.value && input.validity.valid) parts[i]=input.value.padStart(2,'0')
          input.value=parts[i]
          update(parts.join(':'))
        }
      }
      return true
    }
    if (group==='Прочее' && (!limit || !raw.trim() || !Number.isFinite(Number(raw)))) {
      presetButton(card,f,name,hint,update)
      return true
    }
    if (!limit || !raw.trim() || !Number.isFinite(Number(raw))) return false
    const row=el(card,'div')
    row.className='mutAdjust'
    const slider=el(row,'input')
    slider.type='range'
    const switchable=f.id==='satiety_critical' && (+raw===-1 || +raw>=0)
    slider.min=switchable ? -0.001 : Math.min(low,+raw,+initial)
    slider.max=Math.max(limit,+raw,+initial)
    slider.step=f.id==='scan_trace_time_freq'?1:['шт.','ч','очк.','кадр/с'].includes(unit)?1:limit<1?limit/1000:unit==='%' || limit<=3?0.001:unit==='мс'?1:limit>=100?0.1:0.01
    slider.disabled=!writable(current)
    slider.setAttribute('aria-label',name)
    const output=el(caption,'output')
    const format=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:12})
    function show(n) {
      slider.value=switchable && n===-1 ? slider.min : n
      slider.style.setProperty('--fill',100*(slider.valueAsNumber-slider.min)/(slider.max-slider.min)+'%')
      output.textContent=switchable && n===-1?'Выкл.':format.format(unit==='%'?n*100:n)+(unit?' '+unit:'')
      slider.setAttribute('aria-valuetext',output.textContent)
    }
    slider.oninput=()=>{
      const next=switchable && slider.valueAsNumber<0 ? '-1' : slider.value
      update(next)
      show(Number(next))
    }
    show(+raw)
    return true
  }

  function groupedPanel(fields,combat=false) {
    const groups=group==='Физика'?physicsGroups:group==='Прочее'?miscGroups:combat ? [
      ['Урон и восстановление',/^(health_hit_part|power_hit_part|radiation_health_v|psy_health_v|wound_|min_wound|damagedthreshold)/],
      ['Критические ранения',/^critical_wound/],
      ['Гравитационная волна',/^gravi_/],
      ['Настройки атаки и защиты',/^(as_step|attack_params|attack_effector|damage|immunities_sect|squad_attack_algorithm)$/],
      ['Удары по анимациям',/attack_?\d+$/],
      ['Другие параметры',/.*/]
    ] : [
      ['Голод и питание',/satiety|eat_/],
      ['Мораль и паника',/morale|panic|aggress/],
      ['Зрение и слух',/vision|eye_|view|hear|visibility|visible|scan_|velocity_factor|luminocity|transparency|time_quant|decrease_value/],
      ['Сон',/^sleep_/],
      ['Территория',/terrain/],
      ['Другие параметры',/.*/]
    ]
    for (const [title,re] of groups) {
      const items=fields.filter(f=>re.test(f.id) && (title==='Сон' || !f.id.startsWith('sleep_')))
      if (!items.length) continue
      fields=fields.filter(f=>!items.includes(f))
      const box=el(body,'div')
      box.className='mutBehavior'
      el(box,'h3',title).className='mutGroupHeading'
      const grid=el(box,'div')
      grid.className=items.every(f=>/^ph_box/.test(f.id))?'mutGrid mutBoxes':'mutGrid'
      for (const f of items) {
        field(grid,f,true)
        if (f.section!==current.variants[0]) {
          const variants={arena:'Арена',indoor:'В помещении',outdoor:'На открытом воздухе',normal:'Обычный',black:'Чёрный',strong:'Сильный',weak:'Слабый',red:'Рыжий',white:'Белый'}
          const words=f.section.toLowerCase().split('_').filter(w=>Object.hasOwn(variants,w))
          const label=current.variants.includes(f.section) && words.length ? 'Разновидность · '+words.map(w=>variants[w]).join(' · ') : f.section
          el(grid.lastChild,'small',label).title=f.section
        }
      }
    }
    if (!body.children.length) el(body,'p','Нет подходящих параметров')
  }
  function field(grid,f,advanced=false) {
    const label = el(grid,'div')
    label.className='mutField'
    if (!features.mutantLoot && (f.id===lootKey || f.id===chanceKey)) {
      el(label,'strong',f.id===lootKey?'Предмет':'Шанс выпадения')
      const button=el(label,'button','Недоступно')
      button.disabled=true
      label.title='В игре «'+gameProfiles[gameId].title+'» нет обыска мутантов.'
      return
    }
    const chance = !advanced && f.id==='spawn_inventory_item_probability' && Number.isFinite(Number(value(f)))
    const caption=el(label,'strong',chance?'Шанс выпадения':f.label)
    if (!advanced && (tips[f.id] || page===1)) help(caption,f.id,f.label)
    label.classList.toggle('changed',current.edits.has(f.index))
    if (!advanced && page===1 && (f.id==='hit_type' || Number.isFinite(Number(value(f))))) return combatField(label,f)
    if (!advanced && f.id==='spawn_inventory_item_section') return partButton(label,f)
    const note = f.suffix.replace(/^\s*;+/,'').trim()
    if (advanced) label.title = [f.key,note].filter(Boolean).join(' · ')
    if (advanced && f.id.startsWith('velocity_') && velocityCard(label,f)) return
    if (advanced && /attack_?\d+$/.test(f.id) && strikeCard(label,caption,f)) return
    if (advanced && (components(label,caption,f) || detailedVector(label,caption,f))) return
    const spec=Object.hasOwn(extraOptions,f.id)?extraOptions[f.id]:Object.hasOwn(behavior,f.id)?behavior[f.id]:Object.hasOwn(battle,f.id)?battle[f.id]:null
    if (advanced && spec && /^ph_/.test(f.id)) {
      const n=value(f).match(/^([-+]?\d+(?:\.\d*)?)\s+\(/)
      if (n && parameterControl(label,caption,f,spec,n[1],f.value.split(/\s/)[0],next=>f.value.replace(/^\S+/,next))) return
    }
    if (advanced && spec && parameterControl(label,caption,f,spec)) return
    const ref=f.id.match(/^critical_wound_(anim|bones)_/)?.[1] || (spec && f.id)
    if (advanced && Object.hasOwn(combatRefs,ref)) return combatReference(label,f,ref)
    if (advanced && !spec && tips[f.id]) help(caption,f.id,f.label)
    if (advanced && isSound(f)) return soundField(label,f)
    if (advanced && (f.id==='hit_type' || (value(f).trim() && Number.isFinite(Number(value(f))) &&
        /^distant_idle_sound_range$|^accel_|^jump_(factor|max_angle)$|_immunity$|_delay$|speed$|_probability$|^panic_threshold$|^eye_fov$|^eye_range$|^ph_mass$|^maxhealthvalue$|^health$|attackdist$|^jump_.*_dist$|^soundthreshold$/.test(f.id))))
      return combatField(label,f,true)
    const pair = [['true','false'],['on','off'],['yes','no']].find(p=>p.includes(f.value.toLowerCase()))
    if (advanced && group==='Прочее' && !spec && !pair) {
      const hint=note || 'Дополнительный параметр из файла '+current.file+'. Значение зависит от мода. Если сомневаетесь, сохраните исходную настройку.'
      if (!tips[f.id]) help(caption,f.id,f.label,hint)
      presetButton(label,f,f.label,hint,next=>{
        if (next===f.value) current.edits.delete(f.index)
        else current.edits.set(f.index,next)
        label.classList.toggle('changed',current.edits.has(f.index))
        controls()
      })
      return
    }
    if (advanced && !spec && note) el(label,'small',note)
    if (f.value.split(',').length>4) label.classList.add('vector')
    const input = el(label,pair?'select':'input')
    if (pair) pair.forEach((k,i)=>input.add(new Option(i?'Нет':'Да',k===f.value.toLowerCase()?f.value:k)))
    input.setAttribute('aria-label',f.label)
    if (input.tagName==='INPUT') input.placeholder='Не задано'
    const percent=chance && el(caption,'output')
    if (chance) { input.type='range';input.min=0;input.max=100;input.step=0.1 }
    input.value = chance ? +(Number(value(f))*100).toFixed(8) : value(f)
    if (chance) percent.textContent=value(f)===''?'—':input.value+' %'
    input.oninput = () => {
      if (chance) percent.textContent=input.value+' %'
      const next = chance ? (input.value && input.validity.valid ? String(Number(input.value)/100) : '') : input.value
      if (next===f.value || (chance && next && f.value && Number(next)===Number(f.value))) current.edits.delete(f.index)
      else current.edits.set(f.index,next)
      label.classList.toggle('changed',current.edits.has(f.index))
      status.textContent = ''
      controls()
    }
    input.disabled = !writable(current)
    if (chance) {
      const part=resolve(current.variant).get(lootKey)
      if (!part || !value(part)) {input.disabled=true;percent.textContent='0 %'}
      input.onchange=render
    }
  }
  async function preview(parent,path) {
    const stage = el(parent,'div')
    stage.className = 'mutStage'
    const note = el(stage,'span','Загрузка модели…')
    if (!path) { note.textContent='Модель не указана';return }
    try {
      const source = current.src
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
  const categories = [
    ['Звуки',/sound|voice/],['Движение',/^(?:velocity_(?!factor$)|accel_|jump_|(?:minspeed|maxspeed|going_speed|current_level_going_speed|search_speed)$)/],
    ['Поведение',/scan_velocity|velocity_factor|morale|panic|satiety|eat_|sleep|aggress|terrain|vision|eye_|view|hear/],
    ['Бой и защита',/^gravi_|^as_step|attack|immun|damage|wound|hit_|health/],
    ['Физика',/^ph_|bone|collision|restrictor/],['Прочее',/.*/]
  ]
  let group=''
  function render() {
    if (!current) return
    dispose()
    tabs.forEach((b,i)=>{b.classList.toggle('on',page===i); b.disabled=!current.variant && i!==2})
    const bar=$('mutCategories')
    bar.hidden = page!==2
    bar.replaceChildren()
    body.replaceChildren()
    body.scrollTop = 0
    if (page===2) {
      const available=[...current.fields,...[...current.overrides.values()].filter(f=>current.edits.has(f.index))]
      const fields=extraBattle(available)
      const category=f=>f.id.startsWith('ph_')?'Физика':Object.hasOwn(behavior,f.id)?'Поведение':categories.find(([,re])=>re.test(f.id))[0]
      const counts=new Map()
      for (const f of fields) counts.set(category(f),(counts.get(category(f))||0)+1)
      if (!group) group=categories.find(([k])=>counts.has(k))?.[0] || 'Звуки'
      for (const [key] of categories) {
        const button=el(bar,'button',key)
        button.classList.toggle('on',group===key)
        button.disabled=!counts.has(key)
        button.onclick=()=>{group=key;render()}
      }
      if (group==='Бой и защита') return groupedPanel(fields.filter(f=>category(f)===group),true)
      if (['Поведение','Физика','Прочее'].includes(group)) return groupedPanel(fields.filter(f=>category(f)===group))
      if (group==='Движение') return movementPanel(fields.filter(f=>category(f)===group))
      let last,grid
      for (const f of fields) {
        if (category(f)!==group) continue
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
      const items=keys.split(' ')
      if (!items.length) return
      el(info,'h3',title)
      const grid=el(info,'div')
      grid.className='mutGrid'
      for (const key of items) field(grid,localField(params.get(key) || missing(key)))
    }
    if (page===0) {
      block('Характеристики','health maxhealthvalue ph_mass panic_threshold')
      block('Восприятие','eye_range eye_fov')
      block('Добыча','spawn_inventory_item_section spawn_inventory_item_probability')
      if (!features.mutantLoot) el(info,'small','В игре «'+gameProfiles[gameId].title+'» нельзя обыскивать мутантов.')
    } else {
      block('Атака','minattackdist maxattackdist hit_type')
      block('Прыжок','jump_min_dist jump_max_dist jump_delay')
      block('Передвижение','minspeed maxspeed going_speed search_speed')
      const immunity=params.get('immunities_sect')
      const linked=immunity && value(immunity).trim()
      const pending=linked && [...current.overrides.values()].some(f=>f.section===linked && current.edits.has(f.index))
      const target=linked && ([...current.sections.keys()].find(k=>k.toLowerCase()===linked.toLowerCase()) || (pending && linked))
      const values=target ? resolve(target) : new Map()
      const ids=new Set([...Object.keys(names),...values.keys()].filter(k=>k.endsWith('_immunity')))
      el(info,'h3','Получаемый урон')
      const external=linked && !target
      el(info,'small',external ? 'Защита задана во внешней секции '+linked+'. Для неё доступен только просмотр.' :
        '100 % — полный урон. Прочерк — параметр не задан.'+(target?' Изменения общие для секции '+target+'.':''))
      const grid=el(info,'div')
      grid.className='mutGrid mutProtection'
      let dest=target || current.variant+'_editor_immunities'
      if (!target) while (current.sections.has(dest)) dest+='_new'
      for (const id of ids) {
        const f=localField(values.get(id) || missing(id),dest)
        field(grid,f)
        if (external) grid.lastChild.querySelector('input').disabled=true
      }
      if (!linked) grid.oninput=()=>{
        const link=localField(immunity || missing('immunities_sect'))
        current.edits.set(link.index,dest)
        // X-Ray reads the full set of immunity coefficients from a new section.
        for (const id of ids) {
          const key=dest+'|'+id
          if (!current.edits.has(key)) current.edits.set(key,'1')
        }
        for (const input of grid.querySelectorAll('input')) {
          if (input.getAttribute('aria-valuetext')!=='Не задано') continue
          input.value=1
          input.dispatchEvent(new Event('input'))
        }
        controls()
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
        if (((f.value.trim() && Number.isFinite(Number(f.value))) || (f.missing && !['hit_type','visual',lootKey,'immunities_sect'].includes(f.id))) && (!n || !Number.isFinite(Number(n))))
          throw Error('Введите число в поле «'+f.label+'»')
      }
      const text=MutantLtx.build(doc,doc.edits)
      const bytes=NpcXml.encode(text,doc.encoding)
      await allow(doc.src.root,'readwrite')
      const dir=await child(await child(doc.src.root,'config',true),'creatures',true)
      const handle=await child(dir,doc.file)
      await verify(handle,doc.bytes,'Файл изменился на диске. Запись отменена. Перечитайте конфигурации.')
      await writeChecked(handle,bytes,dir,doc.bytes)
      const variant=doc.variant
      Object.assign(doc,MutantLtx.parse(text),{bytes})
      doc.edits.clear()
      index(doc)
      if (doc.variants.includes(variant)) doc.variant=variant
      status.textContent='Сохранено'
      render()
    } catch(e) {status.textContent=e.message}
    finally {
      busy=false
      panel.querySelector('.npcLayout').inert=false
      controls()
    }
  }
})()
