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
    return lines.join('')
  }
  return {parse,build}
})()
if (typeof module !== 'undefined') module.exports = MutantLtx
if (typeof document !== 'undefined') (() => {
  const panel = $('mut'), list = $('mutList'), body = $('mutBody'), status = $('mutStatus')
  const section = $('mutSection'), filter = $('mutFilter'), search = $('mutSearch')
  let docs = [], current, category = '', ticket = 0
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
    spawn_inventory_item_section:'Добыча',spawn_inventory_item_probability:'Вероятность выпадения',
    eye_range:'Дальность зрения',eye_fov:'Поле зрения',sound_idle:'Звук в покое',sound_die:'Звук смерти',
    fire_wound_immunity:'Пулевой урон',explosion_immunity:'Взрыв',burn_immunity:'Огонь',
    shock_immunity:'Электричество',strike_immunity:'Удар',wound_immunity:'Раны',
    radiation_immunity:'Радиация',chemical_burn_immunity:'Химический ожог',telepatic_immunity:'Пси-воздействие',
    bleeding_v:'Кровотечение',wound_incarnation_v:'Заживление ран',satiety_v:'Сытость',
    script_binding:'Скрипт',class:'Класс',immunities_sect:'Секция иммунитетов'
  }
  const groups = [
    ['Основное',/^(health|maxhealthvalue|visual|corpse_visual|icon|class|ph_mass|spawn_inventory.*|script_binding)$/],
    ['Звуки',/sound|voice/],['Защита',/immun|damage|wound|bone/],
    ['Бой',/attack|jump|hit|melee|weapon|critical/],['Движение',/speed|velocity|accel|step|walk|run/],
    ['Восприятие',/vision|eye|hear|view|visibility|memory|sense/],
    ['Поведение',/morale|panic|eat_|sleep|satiety|terrain|aggress|fear|health|radiation|bleeding/],
    ['Физика',/^ph_|collision|restrictor/],['Прочее',/.*/]
  ]
  function reset() {
    panel.querySelector(".npcLayout").inert = false
    ticket++
    docs = []
    current = undefined
    search.value = filter.value = status.textContent = ''
    for (const node of [section,list,body,$('mutGroups')]) node.replaceChildren()
    controls()
  }
  gamedata.register({name:'Редактор мутантов',dirty,reset})
  window.addEventListener('beforeunload',e => {
    if (dirty()) { e.preventDefault(); e.returnValue = true }
  })
  panel.onkeydown = e => e.stopPropagation()
  for (const id of ['settings','work','npcTool']) $(id).addEventListener('click',() => {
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
  }
  const folder = 'config/creatures/'
  async function load(files) {
    if (dirty() && !await compassPrompt('Сбросить несохранённые изменения во всех файлах мутантов?')) return
    const root = files || gamedata.root
    if (!root) { status.textContent = 'Подключите gamedata в настройках или откройте файлы LTX.'; return }
    const id = ++ticket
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
          if (!doc.fields.length) return
          for (const f of doc.fields) {
            const k = f.key.toLowerCase()
            f.label = names[k] || f.key
            f.group = groups.find(([,re])=>re.test(k))[0]
          }
          src.paths.set(path,path)
          found.push({...doc,src,path,file,title:species || (stem==='monsters'?'Общие настройки':stem),
            encoding,edits:new Map()})
        } catch { failed++ }
      })
      if (id !== ticket) return
      if (!found.length) throw Error('Не удалось найти параметры мутантов. Откройте LTX вручную.')
      reset()
      docs = found.sort((a,b)=>a.title.localeCompare(b.title,'ru'))
      select(docs[0])
      status.textContent = 'Файлов · '+docs.length+'   /   Скачивается копия выбранного файла'+(failed?'   /   Недоступно · '+failed:'')
    } catch(e) { if (id===ticket) status.textContent = e.message }
    finally { if (id===ticket) panel.querySelector('.npcLayout').inert = false }
  }
  $('mutReload').onclick = () => load()
  $('mutOpen').onclick = () => $('mutFiles').click()
  $('mutFiles').onchange = e => {
    const files = new Map(Array.from(e.target.files,f=>[f.name.toLowerCase(),f]))
    if (files.size) load(files)
    e.target.value = ''
  }
  function controls() {
    $('mutReset').disabled = $('mutSave').disabled = !current?.edits.size
    if (current) current.button.classList.toggle('changed',!!current.edits.size)
  }
  function select(doc) {
    current = doc
    for (const d of docs) {
      if (!d.button) {
        d.button = el(list,'button')
        el(d.button,'strong',d.title)
        el(d.button,'small',d.file)
        d.button.onclick = () => select(d)
      }
      d.button.classList.toggle('on',d===doc)
    }
    section.replaceChildren(new Option('Все секции',''))
    for (const key of new Set(doc.fields.map(f=>f.section))) section.add(new Option(key,key))
    filter.value = ''
    category = doc.fields.some(f=>f.group==='Основное') ? 'Основное' : ''
    render()
    controls()
  }
  search.oninput = () => {
    for (const d of docs) d.button.hidden = !(d.title+' '+d.file).toLowerCase().includes(search.value.toLowerCase())
  }
  section.onchange = filter.oninput = () => { category = ''; render() }
  function render() {
    if (!current) return
    const targets = new Set(Array.from(section.options,o=>o.value))
    const query = filter.value.trim().toLowerCase()
    const fields = current.fields.filter(f=>(!section.value || section.value===f.section) &&
      [f.section,f.label,f.key,f.suffix,current.edits.get(f.index)??f.value].join(' ').toLowerCase().includes(query))
    const tabs = $('mutGroups')
    tabs.replaceChildren()
    for (const name of ['',...groups.map(g=>g[0])]) {
      const count = name ? fields.filter(f=>f.group===name).length : fields.length
      if (!count) continue
      const b = el(tabs,'button',(name||'Все')+' · '+count)
      b.classList.toggle('on',category===name)
      b.onclick = () => {category=name;render()}
    }
    body.replaceChildren()
    body.scrollTop = 0
    if (!fields.length) el(body,'p','Нет подходящих параметров')
    let last,grid
    for (const f of fields) {
      if (category && f.group!==category) continue
      if (last!==f.section) {
        last = f.section
        const heading = el(body,'h3',last)
        if (f.parents) el(heading,'small','Наследует от '+f.parents)
        grid = el(body,'div')
      }
      const label = el(grid,'label')
      if (f.value.split(',').length > 4) label.classList.add('vector')
      el(label,'strong',f.label)
      const note = f.suffix.replace(/^\s*;+/,'').trim()
      const tip = [f.key!==f.label?f.key:'',note,/_immunity$/i.test(f.key)?'Множитель получаемого урона. 0 — полная защита, 1 — полный урон.':''].filter(Boolean).join(' · ')
      if (tip) el(label,'small',tip)
      if (/_sect$|_params$/i.test(f.key) && f.value && targets.has(f.value)) {
        const link = el(label,'button','Перейти к секции ↗')
        link.onclick = () => { section.value = f.value; filter.value = ''; section.onchange() }
      }
      const pair = [['true','false'],['on','off'],['yes','no']].find(p=>p.includes(f.value.toLowerCase()))
      const input = el(label,pair?'select':'input')
      if (input.tagName==='SELECT') {
        for (const [key,text] of [[pair[0],'Да'],[pair[1],'Нет']]) input.add(new Option(text,key===f.value.toLowerCase()?f.value:key))
      }
      input.value = current.edits.get(f.index) ?? f.value
      label.classList.toggle('changed',current.edits.has(f.index))
      input.oninput = () => {
        if (input.value===f.value) current.edits.delete(f.index)
        else current.edits.set(f.index,input.value)
        label.classList.toggle('changed',current.edits.has(f.index))
        controls()
      }
    }
  }
  $('mutReset').onclick = async () => {
    const doc = current
    if (await compassPrompt('Сбросить правки в '+doc.file+'?')) {
      doc.edits.clear()
      render()
      controls()
    }
  }
  $('mutSave').onclick = () => {
    try {
      const text = MutantLtx.build(current,current.edits)
      current.src.download(current.path,NpcXml.encode(text,current.encoding),'application/octet-stream')
      current.lines = text.split(/(\r\n|\n|\r)/)
      for (const f of current.fields) f.value = current.edits.get(f.index) ?? f.value
      current.edits.clear()
      status.textContent = 'Копия '+current.file+' отправлена на скачивание. Исходный файл не изменён.'
      controls()
      render()
    } catch(e) { status.textContent = e.message }
  }
})()
