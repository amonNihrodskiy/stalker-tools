const { test } = require('node:test')
const assert = require('node:assert/strict')
const src = require('node:fs').readFileSync(__dirname + '/../js/map.js', 'utf8')
const part = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)))
const setup = Function(`
  const canvas={clientWidth:800,clientHeight:600,setPointerCapture(){}}
  const bounds=[-500,-500,500,500],terrainRect=null,graphical=true,placing=false
  const it={xyz:[0,8,0],v:{'upd:position':'0,8,0'},r:{}}
  let squadPin=null,drag,selected,cx=0,cz=0,scale,modeTool='move',frame,time=0,edits=0
  const performance={now:()=>time},requestAnimationFrame=f=>{frame=f;return 1}
  const cancelAnimationFrame=()=>frame=null
  const dragGround=()=>null
  const noop=()=>{},draw=noop,scheduleDraw=noop,hit=()=>it,resizeHandle=noop,routeMode=()=>false
  const $=()=>({}),content=noop,markSelected=noop,showXYZ=noop,objectVertices=noop
  const updateRow=noop,recordEdit=()=>edits++,refreshItem=noop
  ${part('function mapView(', 'function wheelPan(')}
  ${part('function panMap(', 'function fitMap(')}
  ${part('const px =', 'function zoneAxis(')}
  ${part('canvas.onpointerdown =', 'canvas.ondblclick =')}
  constrainMap()
  return {
    down:(offsetX,offsetY)=>canvas.onpointerdown({offsetX,offsetY}),
    move:(offsetX,offsetY)=>canvas.onpointermove({offsetX,offsetY}),
    release:()=>canvas.onpointerup(),
    tick:()=>{const f=frame;frame=null;time+=20;f?.(time)},
    read:()=>({cx,cz,edits,x:px(it.xyz[0]),y:py(it.xyz[2]),height:it.xyz[1],active:!!frame})
  }
`)
test('corner drag scrolls continuously, retains grab offset, stops inside and commits once', () => {
  const m = setup()
  m.down(405, 304)
  m.move(790, 10)
  for (let i = 0; i < 5; i++) m.tick()
  const a = m.read()
  assert.ok(a.cx > 0 && a.cz > 0)
  assert.ok(Math.abs(a.x - 785) < 0.001 && Math.abs(a.y - 6) < 0.001)
  assert.equal(a.height, 8)
  assert.equal(a.edits, 0)
  m.move(405, 304)
  m.tick()
  assert.equal(m.read().active, false)
  assert.equal(m.read().cx, a.cx)
  m.move(0, 600)
  m.tick()
  assert.ok(m.read().cx < a.cx && m.read().cz < a.cz)
  m.release()
  m.tick()
  assert.equal(m.read().edits, 1)
  assert.equal(m.read().active, false)
})
test('edge click does not pan and captured pointer stops at map boundary', () => {
  const m = setup()
  m.down(798, 300)
  m.move(799, 300)
  m.tick()
  assert.equal(m.read().cx, 0)
  m.release()
  assert.equal(m.read().edits, 0)
  m.down(400, 300)
  m.move(950, 300)
  for (let i = 0; i < 100; i++) m.tick()
  const a = m.read()
  assert.equal(a.active, false)
  assert.ok(Math.abs(a.x - 800) < 0.001)
  assert.ok(Math.abs(a.cx - (500 - 400 / 0.896)) < 0.001)
})
