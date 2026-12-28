// Matrix indices follow the communities list, not team IDs.
;(() => {
  const panel=$('fac'), body=$('facBody'), status=$('facStatus')
  const labels=new Map([...communityLabels,['actor_dolg','Герой · Долг'],['actor_freedom','Герой · Свобода'],
    ['arena_enemy','Противники на арене'],['stranger','Чужаки']])
  let data, saved, root, bytes, encoding, text, busy=false, selected=0
  const dirty=()=>!!data && JSON.stringify(data)!==saved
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

  function parse(text) {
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
      groups.push({id,team,name:custom.get(id)||labels.get(id)||id,sympathy:Number(sympathy[id]||0)})
      scores.push(row)
    }
    const neutral=Number(cfg.attitude_neutal_threshold??cfg.attitude_neutral_threshold??-400)
    const friend=Number(cfg.attitude_friend_threshold??500)
    if (!Number.isInteger(neutral)||!Number.isInteger(friend)||neutral>=friend) throw Error()
    return {groups,scores,neutral,friend}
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
      data=parse(text)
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
    status.textContent=message || (writable?'game_relations.ltx'+(dirty()?' · Есть несохранённые изменения':''):'Только просмотр. Для записи подключите папку gamedata.')
  }

  // Keep the original section order, comments, unrelated rows and line endings.
  function build() {
    const before=JSON.parse(saved)
    const {groups,scores}=data
    const nl=text.includes('\r\n')?'\r\n':'\n'
    const lines=text.split(nl)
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
      if (prev?.name!==name) {
        const prefix='; COMPASS name '+id+' = '
        const pos=lines.findIndex(line=>line.startsWith(prefix))
        if (pos>=0) lines[pos]=prefix+name
        else lines.splice(lines.findIndex(line=>line.trim().toLowerCase().startsWith('[communities_relations]'))+1,0,prefix+name)
      }
    })
    const result=lines.join(nl)
    if (JSON.stringify(parse(result))!==JSON.stringify(data)) throw Error('Не удалось проверить новую таблицу. Запись отменена.')
    return result
  }
  $('facSave').onclick=async()=>{
    if (busy||!dirty()) return
    busy=true
    body.inert=true
    controls('Запись game_relations.ltx…')
    let message
    try {
      const next=build(), encoded=NpcXml.encode(next,encoding)
      await allow(root,'readwrite')
      const dir=await child(await child(root,'config',true),'creatures',true)
      const handle=await child(dir,'game_relations.ltx')
      await verify(handle,bytes,'Файл изменился на диске. Закройте редактор и откройте заново.')
      await writeChecked(handle,encoded)
      bytes=encoded
      text=next
      saved=JSON.stringify(data)
      message='Сохранено в config/creatures/game_relations.ltx'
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
  function dialog(title,build) {
    const d=add(panel,'dialog'), form=add(d,'form')
    add(form,'h3',title)
    const submit=build(form)
    const actions=add(form,'div',null,'facBtns')
    button(actions,'Отмена',()=>d.close())
    add(actions,'button','Применить','primary').type='submit'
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
    dialog(group?'Изменить группировку':'Новая группировка',form=>{
      const name=field(form,'Название',group?.name||'')
      name.maxLength=48
      add(form,'small','Название для редактора. В игре имя берётся из локализации.')
      const sympathy=field(form,'Симпатия к игроку',group?.sympathy??0,'number')
      sympathy.step='any'
      add(form,'small','Какая доля изменения отношения одного персонажа к игроку передаётся группировке. 0 — не передаётся.')
      name.pattern='.*\\S.*'
      const id=field(form,'Код в игре',group?.id||'')
      id.readOnly=!!group
      id.pattern='[a-z][a-z0-9_]*'
      add(form,'small','Латинские буквы в нижнем регистре, цифры и подчёркивание. Например, ranger.')
      const team=field(form,'Номер команды',group?.team??Math.max(...groups.map(g=>g.team))+1,'number')
      team.min=0
      team.max=255
      if (!group) add(form,'small','С другими группировками отношения будут нейтральными.')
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
        groups[selected]={id:id.value,team:Number(team.value),name:name.value.trim(),sympathy:Number(sympathy.value)}
      }
    })
  }
  $('facEdit').onclick=()=>edit(selected)
  $('facAdd').onclick=()=>edit()
  const kind=n=>n<data.neutral?'enemy':n>=data.friend?'friend':'neutral'
  const titles={enemy:'Враг',neutral:'Нейтрал',friend:'Друг'}
  function relation(i,j) {
    const {groups,scores,neutral,friend}=data
    dialog(groups[i].name+' → '+groups[j].name,form=>{
      const bar=add(form,'div',null,'facBtns')
      const score=field(form,'Очки отношения',scores[i][j],'number')
      score.min=-2147483648
      score.max=2147483647
      const caption=add(form,'small')
      const show=()=>caption.textContent=titles[kind(Number(score.value))]+' · Враг ниже '+neutral+', друг от '+friend
      score.oninput=show
      show()
      for (const n of [Math.min(-1000,neutral-1),Math.min(friend-1,Math.max(0,neutral)),Math.max(1000,friend)])
        button(bar,titles[kind(n)],()=>{score.value=n;show()},kind(n))
      let mirror
      if (i!==j) {
        const label=add(form,'label',null,'mirror')
        mirror=add(label,'input')
        mirror.type='checkbox'
        add(label,'span','Изменить взаимно (обратно сейчас '+scores[j][i]+')')
      }
      return ()=>{
        scores[i][j]=Number(score.value)
        if (mirror?.checked) scores[j][i]=scores[i][j]
      }
    })
  }
  function render() {
    const prior=body.querySelector('tr.current')?.sectionRowIndex
    const old=body.querySelector('.facScroll')
    const left=old?.scrollLeft, top=old?.scrollTop
    const {groups,scores}=data
    controls()
    body.replaceChildren()
    const card=add(body,'div',null,'facCard')
    add(card,'h3','Группировка')
    const list=add(card,'select')
    list.setAttribute('aria-label','Группировка')
    groups.forEach((g,i)=>list.add(new Option(g.name,i,false,i===selected)))
    list.onchange=()=>{selected=Number(list.value);render()}

    add(card,'small',groups[selected].id+' · Команда '+groups[selected].team)
    add(body,'h3','Отношения между группировками')
    add(body,'small','Строка показывает, как группировка относится к другим. Нажмите на число, чтобы изменить отношение. Красный — враг, зелёный — друг.')
    const scroll=add(body,'div',null,'facScroll')
    const table=add(scroll,'table'), head=add(add(table,'thead'),'tr')
    add(head,'th','Кто → к кому')
    groups.forEach(g=>add(head,'th',g.name).title=g.id)
    const rows=add(table,'tbody')
    groups.forEach((g,i)=>{
      const tr=add(rows,'tr',null,i===selected?'current':'')
      add(tr,'th',g.name).title=g.id
      scores[i].forEach((n,j)=>{
        const b=button(add(tr,'td'),n>0?'+'+n:n,()=>relation(i,j),kind(n))
        b.disabled=root.kind!=='directory'
        b.title=g.name+' → '+groups[j].name+' · '+titles[kind(n)]
        b.setAttribute('aria-label',b.title+' '+n)
      })
    })
    if (old) scroll.scrollTo(left,top)
    if (prior!==undefined && prior!==selected) {
      const row=rows.rows[selected]
      scroll.scrollTop=row.offsetTop-rows.rows[0].offsetTop-(scroll.clientHeight-head.offsetHeight-row.offsetHeight)/2
    }
  }
})()
