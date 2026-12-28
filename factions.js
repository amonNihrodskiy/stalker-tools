// Matrix indices follow the communities list, not team IDs.
;(() => {
  const panel=$('fac'), body=$('facBody'), status=$('facStatus')
  const labels=new Map([...communityLabels,['actor_dolg','Герой · Долг'],['actor_freedom','Герой · Свобода'],
    ['arena_enemy','Противники на арене'],['stranger','Чужаки']])
  let data, saved, root, bytes, encoding, text, busy=false, selected=0
  const xmlPath='config/text/rus/string_table_general.xml'
  let xml, names, repair=false
  const dirty=()=>!!data && (repair || JSON.stringify(data)!==saved)
  function reset() {
    data=null
    selected=0
    body.replaceChildren()
    status.textContent=''
    $('facIntro').hidden=false
  }
  const editor={name:'Редактор группировок',dirty,reset,busy:()=>busy}
  gamedata.register(editor)
  panel.onkeydown=e=>e.stopPropagation()
  window.addEventListener('beforeunload',e=>{
    if (dirty()) {e.preventDefault();e.returnValue=true}
  })
  for (const id of ['settings','work','npcTool','mutTool']) $(id).addEventListener('click',()=>{
    panel.hidden=true
    $('facTool').classList.remove('on')
  },true)
  $('facTool').onclick=editorLanding('fac',load,editor)

  function parse(text,strings=names) {
    const cat=makeCatalog()
    readLtx(cat,text)
    const cfg=settingsFor(cat,'game_relations'), rows=settingsFor(cat,'communities_relations')
    const sympathy=settingsFor(cat,'communities_sympathy')
    const custom=new Map([...text.matchAll(/^; COMPASS name (\w+) = (.+)$/gm)].map(m=>[m[1],m[2]]))
    if (!cfg.communities) throw Error('Нет списка группировок в game_relations.ltx')
    const pairs=cfg.communities.toLowerCase().split(/\s*,\s*/)
    if (!pairs.length || pairs.length%2) throw Error()
    const groups=[], scores=[]
    for (let i=0;i<pairs.length;i+=2) {
      const id=pairs[i], team=Number(pairs[i+1])
      const row=(rows[id]||"").split(',').map(s=>s.trim()?Number(s):NaN)
      if (!Number.isInteger(team) || row.length!==pairs.length/2 || !row.every(Number.isInteger)) throw Error()
      if (!id || groups.some(g=>g.id===id)) throw Error()
      groups.push({id,team,name:strings.get(id)||custom.get(id)||labels.get(id)||id,sympathy:Number(sympathy[id]||0)})
      scores.push(row)
    }
    const neutral=Number(cfg.attitude_neutal_threshold??cfg.attitude_neutral_threshold??-400)
    const friend=Number(cfg.attitude_friend_threshold??500)
    if (!Number.isInteger(neutral)||!Number.isInteger(friend)||neutral>=friend) throw Error()
    const monsters=settingsFor(cat,'monster_communities').communities||''
    const reserved=monsters.split(',').filter((_,i)=>i%2).map(Number)
    return {groups,scores,neutral,friend,reserved}
  }
  async function load() {
    if (busy || data) return
    busy=true
    $('facAdd').disabled=$('facSave').disabled=$('facEdit').disabled=true
    status.textContent='Чтение game_relations.ltx…'
    try {
      root=gamedata.root
      if (!root) throw Error('Подключите папку gamedata в настройках.')
      bytes=new Uint8Array(await new NpcSource(root).read('config/creatures/game_relations.ltx'))
      encoding='utf-8'
      try { text=new TextDecoder(encoding,{fatal:true,ignoreBOM:true}).decode(bytes) }
      catch { encoding='windows-1251'; text=new TextDecoder(encoding).decode(bytes) }
      const source=new NpcSource(root)
      xml=null
      try { xml=NpcXml.open(await source.read(xmlPath)) }
      catch (e) {
        if (e.name!=='NotFoundError' && root.kind==='directory') throw Error(xmlPath+' · '+e.message)
      }
      names=xml?NpcXml.stringValues(xml):new Map()
      data=parse(text)
      repair=root.kind==='directory' && cleanTable(data.groups)!==text
      saved=JSON.stringify(data)
      render()
    } catch (e) {
      status.textContent=e.message || 'Проверьте список группировок и таблицу отношений в game_relations.ltx.'
    } finally {
      busy=false
      if (data) controls()
    }
  }
  function controls(message) {
    const writable=root.kind==='directory'
    $('facAdd').disabled=$('facEdit').disabled=busy||!writable
    $('facSave').disabled=busy||!writable||!dirty()
    status.textContent=message || (writable?dirty()?'Есть несохранённые изменения':'':'Только просмотр. Для записи подключите папку gamedata.')
  }

  // Keep the original section order, comments, unrelated rows and line endings.
  function cleanTable(groups) {
    const nl=text.includes('\r\n')?'\r\n':'\n'
    const lines=text.split(nl)
    let inside=false, header=false
    const output=[]
    for (let line of lines) {
      if (/^\s*\[/.test(line)) inside=/^\s*\[communities_relations\]/i.test(line)
      if (/^; COMPASS name \w+ = /.test(line)) continue
      if (inside && !header && /^\s*;\s*\|.*\|\s*$/.test(line)) {
        header=true
        const count=line.split('|').length-2
        if (count<groups.length) line=line.trimEnd()+groups.slice(count).map(g=>g.id+'|').join('')
      }
      output.push(line)
    }
    return output.join(nl)
  }
  function build() {
    const before=JSON.parse(saved)
    const {groups,scores}=data
    const nl=text.includes('\r\n')?'\r\n':'\n'
    const lines=cleanTable(groups).split(nl)
    const edits=Object.create(null)
    const legacy=new Set([...text.matchAll(/^; COMPASS name (\w+) = /gm)].map(m=>m[1]))
    function put(section,id,value) {
      const start=lines.findIndex(s=>s.trim().toLowerCase().startsWith('['+section+']'))
      if (start<0) throw Error('Нет секции ['+section+']')
      let i=start+1
      for (;i<lines.length && !lines[i].trim().startsWith('[');i++) {
        const parts=lines[i].match(/^(\s*[^;=]+?\s*=\s*)([^;]*?)(\s*(?:;.*)?)$/)
        if (parts && parts[1].split('=')[0].trim().toLowerCase()===id) {
          lines[i]=parts[1]+value+parts[3]
          return
        }
      }
      while (i>start+1 && /^(\s*;|\s*$)/.test(lines[i-1])) i--
      lines.splice(i,0,id+' = '+value)
    }
    if (groups.some((g,i)=>g.team!==before.groups[i]?.team))
      put('game_relations','communities',groups.map(g=>g.id+', '+g.team).join(', '))
    groups.forEach(({id,name,sympathy},i)=>{
      const prev=before.groups[i]
      if (scores[i].join()!==before.scores[i]?.join()) put('communities_relations',id,scores[i].join(', '))
      if (prev?.sympathy!==sympathy) put('communities_sympathy',id,String(sympathy))
      if (prev?.name!==name || (!names.get(id) && legacy.has(id))) edits[id]=name
    })
    let updated=xml
    if (Object.keys(edits).length) {
      if (!xml) throw Error('Не найден '+xmlPath)
      updated=NpcXml.translations(xml,null,edits).result
    }
    const result=lines.join(nl)
    const strings=updated===xml?names:NpcXml.stringValues(updated)
    if (JSON.stringify(parse(result,strings))!==JSON.stringify(data)) throw Error('Не удалось проверить новую таблицу. Запись отменена.')
    return {next:result,updated,strings}
  }
  $('facSave').onclick=async()=>{
    if (busy||!dirty()) return
    busy=true
    body.inert=true
    controls('Сохранение группировок…')
    let message
    try {
      const {next,updated,strings}=build(), encoded=NpcXml.encode(next,encoding)
      await allow(root,'readwrite')
      const dir=await child(await child(root,'config',true),'creatures',true)
      const handle=await child(dir,'game_relations.ltx')
      await verify(handle,bytes,'Файл изменился на диске. Закройте редактор и откройте заново.')
      let translation
      if (updated!==xml) {
        const rus=await child(await child(await child(root,'config',true),'text',true),'rus',true)
        translation=await child(rus,'string_table_general.xml')
        await verify(translation,xml.bytes,'Изменился '+xmlPath+'. Откройте редактор заново.')
        await writeChecked(translation,updated.bytes)
      }
      try {
        if (next!==text) {
          if (translation) await verify(handle,bytes,'Файл изменился на диске.')
          await writeChecked(handle,encoded)
        }
      } catch(error) {
        if (translation) {
          await verify(translation,updated.bytes,'Не удалось отменить изменения в '+xmlPath)
          await writeChecked(translation,xml.bytes)
        }
        throw error
      }
      message=translation?(next===text?'Сохранено в '+xmlPath:'Сохранены game_relations.ltx и string_table_general.xml'):'Сохранено в config/creatures/game_relations.ltx'
      xml=updated
      names=strings
      repair=false
      bytes=encoded
      text=next
      saved=JSON.stringify(data)
    } catch(e) { message=e.message }
    finally { busy=false; body.inert=false; controls(message) }
  }
  function add(parent,tag,text,cls) {
    const node=document.createElement(tag)
    if (text!=null) node.textContent=text
    if (cls) node.className=cls
    parent.append(node)
    return node
  }
  function button(parent,text,click,cls) {
    const b=add(parent,'button',text,cls)
    b.type='button'
    b.onclick=click
    return b
  }
  function dialog(title,build,action='Применить') {
    const d=add(panel,'dialog'), form=add(d,'form')
    add(form,'h3',title)
    const submit=build(form)
    const actions=add(form,'div',null,'facBtns')
    button(actions,'Отмена',()=>d.close())
    add(actions,'button',action,'primary').type='submit'
    form.onsubmit=e=>{
      e.preventDefault()
      if (submit()===false) return
      d.close()
      render()
    }
    d.onclose=()=>d.remove()
    d.showModal()
  }
  function field(form,title,value,type='text') {
    const input=add(add(form,'label',title),'input')
    input.type=type
    input.value=value
    input.required=true
    input.oninput=()=>input.setCustomValidity('')
    return input
  }
  function edit(index) {
    const {groups,scores}=data, group=groups[index]
    const used=new Set([...data.reserved,...groups.map(g=>g.team)])
    let team=group?.team??0
    if (!group) while (used.has(team)) team++
    if (!group && team>=255) return controls('Нет свободных номеров команд.')
    dialog(group?'Изменить группировку':'Новая группировка',form=>{
      const fields=add(form,'div',null,'facFields')
      const name=field(fields,'Название',group?.name||'')
      name.maxLength=48
      name.placeholder='Следопыты'
      name.pattern='.*\\S.*'
      const id=field(fields,'Код в игре',group?.id||'')
      id.readOnly=!!group
      id.placeholder='rangers'
      id.pattern='[a-z][a-z0-9_]*'
      add(form,'small',group?'Название в русской версии игры.':'Для кода используйте строчные латинские буквы, цифры и подчёркивание. Начните с буквы.')
      const box=add(form,'div',null,'facInset')
      const sympathy=field(box,'Симпатия к игроку',group?.sympathy??0,'number')
      sympathy.step='any'
      add(box,'small','При 0 изменится только отношение персонажа. При 0,5 половина изменения передастся группировке.')
      if (!group) add(form,'small','Начальные отношения с другими группировками — нейтральные.')
      return ()=>{
        if (groups.some((g,i)=>i!==index && g.id===id.value)) {
          id.setCustomValidity('Этот код уже занят')
          return id.reportValidity()
        }
        selected=group?index:groups.length
        if (!group) {
          const middle=Math.min(data.friend-1,Math.max(0,data.neutral))
          scores.forEach(row=>row.push(middle))
          scores.push([...groups.map(()=>middle),Math.max(1000,data.friend)])
        }
        groups[selected]={id:id.value,team,name:name.value.trim(),sympathy:Number(sympathy.value)}
      }
    },group?'Применить':'Создать')
  }
  $('facEdit').onclick=()=>{
    const d=add(panel,'dialog')
    add(d,'h3','Изменить группировку')
    const list=add(d,'div',null,'facPicker')
    data.groups.forEach((g,i)=>button(list,g.name,()=>{d.close();edit(i)}))
    button(d,'Отмена',()=>d.close())
    d.onclose=()=>d.remove()
    d.showModal()
  }
  $('facAdd').onclick=()=>edit()
  const kind=n=>n<data.neutral?'enemy':n>=data.friend?'friend':'neutral'
  const titles={enemy:'Враг',neutral:'Нейтрал',friend:'Друг'}
  const stops=[-5000,-1500,-1000,-600,-500,-100,0,100,500,600,1000,1500,5000]
  const signed=n=>n>0?'+'+n:String(n)
  function relation(i,j) {
    const {groups,scores}=data
    dialog(groups[i].name+' ↔ '+groups[j].name,form=>{
      const bar=add(form,'div',null,'facBtns')
      const box=add(form,'div',null,'facInset')
      const output=add(box,'strong')
      const slider=add(box,'input')
      slider.type='range'
      slider.min=0
      slider.max=stops.length-1
      slider.step=1
      slider.setAttribute('aria-label','Очки отношения')
      const ticks=add(box,'div',null,'facTicks')
      for (const n of [-5000,-1000,0,1000,5000]) {
        const tick=add(ticks,'span',signed(n))
        tick.style.left=100*stops.indexOf(n)/(stops.length-1)+'%'
      }
      const nearest=n=>stops.reduce((a,b)=>Math.abs(b-n)<Math.abs(a-n)?b:a)
      const current=scores[i][j]
      slider.value=stops.indexOf(nearest(current))
      const show=()=>{
        const n=stops[slider.value]
        output.textContent=titles[kind(n)]+' · '+signed(n)
        slider.setAttribute('aria-valuetext',output.textContent)
        for (const b of bar.children) b.setAttribute('aria-pressed',b.classList.contains(kind(n)))
      }
      for (const n of [-1000,0,1000])
        button(bar,titles[kind(n)],()=>{slider.value=stops.indexOf(n);show()},kind(n))
      slider.oninput=show
      show()
      if (!stops.includes(current)||scores[j][i]!==current)
        add(form,'small','Сейчас '+signed(current)+' / '+signed(scores[j][i])+'. Выбранное значение применится в обе стороны.')
      return ()=>{scores[i][j]=scores[j][i]=stops[slider.value]}
    })
  }
  function render() {
    const prior=body.querySelector('tr.current')?.sectionRowIndex
    const old=body.querySelector('.facScroll')
    const left=old?.scrollLeft, top=old?.scrollTop
    const {groups,scores}=data
    controls()
    body.replaceChildren()
    add(body,'h3','Отношения между группировками')
    const scroll=add(body,'div',null,'facScroll')
    const table=add(scroll,'table'), head=add(add(table,'thead'),'tr')
    table.className='facCompact'
    table.style.minWidth=(176+groups.length*58)+'px'
    const corner=add(head,'th','Группировки · '+groups.length)
    corner.scope='col'
    function header(row,g,i) {
      const th=add(row,'th')
      th.scope=row===head?'col':'row'
      const b=button(th,null,()=>edit(i))
      add(b,'span',g.name)
      b.disabled=root.kind!=='directory'
      b.setAttribute('aria-label','Изменить · '+g.name)
      return th
    }
    const columns=groups.map((g,i)=>header(head,g,i))
    let active=[]
    function highlight(...nodes) {
      active.forEach(n=>n.classList.remove('facHot'))
      active=nodes
      active.forEach(n=>n.classList.add('facHot'))
    }
    const rows=add(table,'tbody')
    groups.forEach((g,i)=>{
      const tr=add(rows,'tr',null,i===selected?'current':'')
      const label=header(tr,g,i)
      scores[i].forEach((n,j)=>{
        const b=button(add(tr,'td'),n>0?'+'+n:n,()=>relation(i,j),kind(n))
        b.disabled=root.kind!=='directory'
        b.onpointerenter=b.onfocus=()=>highlight(label,columns[j])
        b.onpointerleave=b.onblur=()=>highlight()
        b.setAttribute('aria-label',g.name+' → '+groups[j].name+' · '+titles[kind(n)]+' '+n)
      })
    })
    function jump(i) {
      const cell=rows.rows[i].cells[i+1]
      const box=cell.getBoundingClientRect(), frame=scroll.getBoundingClientRect()
      scroll.scrollBy(box.left-frame.left-(scroll.clientWidth+corner.offsetWidth-box.width)/2,
        box.top-frame.top-(scroll.clientHeight+head.offsetHeight-box.height)/2)
    }
    if (old) scroll.scrollTo(left,top)
    if (prior!==undefined && prior!==selected) jump(selected)
  }
})()
