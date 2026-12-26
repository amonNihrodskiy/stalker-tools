// Pure binary operations only. Directory handles never leave the UI thread.
const local = false
importScripts('spawn.js', 'catalog.js', 'npc-xml.js', 'level-import.js', 'level-remove.js')
self.onmessage = ({ data }) => {
  try {
    const result = LevelImport.combinePackage(data, (...progress) => self.postMessage({ progress }))
    self.postMessage({ result }, [
      result.merged.bytes.buffer,
      result.subset.spawn.buffer,
      result.graph.bytes.buffer,
    ])
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}
