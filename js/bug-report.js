;(()=>{
  const separator='='.repeat(52)
  function formatReport(log,data,date=new Date()) {
    let number=1
    for (const match of log.matchAll(/^БАГ №(\d+)$/gm)) number=Math.max(number,Number(match[1])+1)
    const lines=[separator,'БАГ №'+number,date.toLocaleString('ru-RU'),data.area+' · '+data.frequency]
    for (const [key,label] of Object.entries({title:'Проблема',steps:'Как повторить',expected:'Ожидаемый результат',actual:'Фактический результат',details:'Версия игры, мод и другие детали'})) {
      if (data[key]?.trim()) lines.push('',label,...data[key].trim().split(/\r\n?|\n|\u2028|\u2029/).map(s=>'  '+s))
    }
    lines.push(separator,'')
    return {number,text:(log?'\n\n':'')+lines.join('\n')}
  }
  async function appendReport(folder,data) {
    const handle=await folder.getFileHandle('bug.txt',{create:true})
    const file=await handle.getFile()
    const before=new Uint8Array(await file.arrayBuffer())
    let log
    try {log=new TextDecoder('utf-8',{fatal:true}).decode(before)}
    catch {throw Error('Файл bug.txt не в UTF-8. Выберите другую папку.')}
    const report=formatReport(log,data)
    const writer=await handle.createWritable({keepExistingData:true,mode:'exclusive'})
    try {
      await verify(handle,before,'Журнал изменился. Повторите сохранение.')
      await writer.seek(file.size)
      await writer.write(report.text)
      await writer.close()
    } catch(e) {
      await writer.abort().catch(()=>{})
      throw e
    }
    return report.number
  }
  if (typeof module!=='undefined') {module.exports={formatReport,appendReport};return}
  const dialog=document.getElementById('bugDialog'),form=dialog.querySelector('form')
  const notice=document.getElementById('bugNotice')
  const locationLabel=form.querySelector('output')
  const submit=form.querySelector('[type=submit]')
  const choose=form.querySelector('#bugFolder')
  const local=!!window.showDirectoryPicker
  let folder,busy=false,timer
  function notify(text) {
    clearTimeout(timer)
    ;(dialog.open?dialog:document.body).append(notice)
    notice.textContent=text
    notice.hidden=false
    timer=setTimeout(()=>notice.hidden=true,4500)
  }
  async function chooseFolder() {
    folder=await window.showDirectoryPicker({id:'compass-bugs',mode:'readwrite'})
    locationLabel.textContent=folder.name+' / bug.txt'
    choose.textContent='Сменить папку'
  }
  choose.hidden=!local
  if (!local) {
    locationLabel.textContent='Браузер поддерживает скачивание отдельных отчётов.'
    submit.textContent='Скачать отчёт'
  }
  choose.onclick=async()=>{
    try {await chooseFolder()} catch(e) {if(e.name!=='AbortError') notify('Не удалось открыть папку.')}
  }
  const areas=form.querySelector('#bugAreas')
  const tools=[...document.querySelectorAll('#toolMenu button[id]')]
  for (const tool of [...tools,null]) {
    const label=document.createElement('label')
    const input=document.createElement('input')
    input.type='radio'
    input.name='area'
    input.required=true
    input.value=tool?tool.lastChild.textContent.trim():'Другое'
    input.id='bugArea-'+(tool?.id||'other')
    label.append(input,document.createTextNode(input.value))
    areas.append(label)
  }
  document.getElementById('bugReport').onclick=()=>{
    const active=tools.find(tool=>tool.classList.contains('on'))
    if (!form.elements.area.value) document.getElementById('bugArea-'+(active?.id||'other')).checked=true
    dialog.showModal()
    form.elements.namedItem('title').focus()
  }
  dialog.onkeydown=e=>e.stopPropagation()
  dialog.oncancel=e=>{if (busy) e.preventDefault()}
  dialog.onclose=()=>{if (dialog.contains(notice)) notice.hidden=true}
  form.querySelector('#bugClose').onclick=()=>dialog.close()
  form.onsubmit=async e=>{
    e.preventDefault()
    if (busy) return
    const data=Object.fromEntries(new FormData(form))
    for (const field of form.querySelectorAll('[required]:not([type=radio])')) {
      if (!field.value.trim()) {field.focus();notify('Заполните поле.');return}
    }
    busy=true
    form.inert=true
    try {
      let message
      if (local) {
        if (!folder) await chooseFolder()
        const save=()=>appendReport(folder,data)
        const n=navigator.locks?await navigator.locks.request('compass-bug-journal',save):await save()
        message='Баг №'+n+' сохранён в bug.txt'
      } else {
        const link=document.createElement('a')
        link.href=URL.createObjectURL(new Blob([formatReport('',data).text],{type:'text/plain;charset=utf-8'}))
        link.download='bug-'+Date.now()+'.txt'
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),30000)
        message='Отчёт подготовлен для скачивания'
      }
      form.reset()
      dialog.close()
      notify(message)
    } catch(e) {
      if (e.name!=='AbortError') notify(e.name==='Error'?e.message:'Не удалось записать bug.txt. Проверьте доступ к папке.')
    } finally {busy=false;form.inert=false}
  }
})()
