const { test } = require('node:test')
const assert = require('node:assert/strict')
const source = require('node:fs').readFileSync(__dirname + '/../js/app.js', 'utf8')
test('location list follows spawn records even if deleted levels retain map textures', () => {
  const project = {
    groups: new Map([
      ['alife_dead_city.ltx', [{}]],
      ['way_lab.ltx', [{}]],
      ['alife_empty.ltx', []],
    ]),
    removedLevels: new Set(),
  }
  const catalog = { maps: new Map([['escape', { texture: 'map_escape' }]]) }
  const options = []
  const select = {
    replaceChildren() {
      options.length = 0
    },
    add(o) {
      options.push(o.value)
    },
  }
  const populate = Function(
    'project',
    'catalog',
    '$',
    `
 const levels=['escape'],serviceLevel=()=>false,levelLabel=(_,k)=>k
 function Option(_,value){this.value=value}
 ${source.slice(source.indexOf('function populateLocations()'), source.indexOf("$('serviceLevels').onchange"))}
 return populateLocations`,
  )(project, catalog, (id) => (id === 'location' ? select : {}))
  populate()
  assert.deepEqual(options, ['dead_city', 'lab'])
  project.removedLevels.add('dead_city')
  populate()
  assert.deepEqual(options, ['lab'])
})
