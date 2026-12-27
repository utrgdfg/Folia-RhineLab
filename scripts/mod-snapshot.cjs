const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')

// Compare the unpacked mod with the same byte buffers used to build the ZIP.
module.exports = function checkSnapshot(dir, files, sync = false) {
  for (const file of Object.keys(files)) {
    if (file.includes('\\') || file.includes(':') || file.split('/').some(part => !part || part === '.' || part === '..')) {
      throw Error('无效的安装包路径: '+file)
    }
  }
  if (sync) fs.mkdirSync(dir, {recursive:true})
  const actual = new Set()
  if (fs.lstatSync(dir).isSymbolicLink()) throw Error('mod/ 不能是符号链接')
  for (const entry of fs.readdirSync(dir, {recursive:true, withFileTypes:true})) {
    const file = path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')
    if (entry.isDirectory()) continue
    if (!entry.isFile()) throw Error('不支持的文件类型: '+file)
    actual.add(file)
  }
  const extra = [...actual].filter(file => !Object.hasOwn(files, file))
  const changed = Object.keys(files).filter(file =>
    !actual.has(file) || !fs.readFileSync(path.join(dir, file)).equals(files[file]))
  if (!changed.length && !extra.length) return
  if (!sync) {
    throw Error('mod/ 与构建结果不一致，请运行 npm run sync:mod 并检查变更。\n'
      + '缺失或内容不同: '+changed.join(', ')+'\n多余: '+extra.join(', '))
  }

  // Only retire unmodified, content-addressed scene bundles. Keep unknown files.
  for (const file of extra) {
    const match = /^terminal-([a-f0-9]{12})\.mjs$/.exec(file)
    if (!match || createHash('sha256').update(fs.readFileSync(path.join(dir, file))).digest('hex').slice(0,12) !== match[1]) {
      throw Error('请先检查 mod/ 中的额外文件: '+file)
    }
  }
  // Make the new scene available before switching the dynamic import.
  const ordered = changed.filter(file => file !== 'client.mjs')
  if (changed.includes('client.mjs')) ordered.push('client.mjs')
  for (const file of ordered) {
    const target = path.join(dir, file)
    fs.mkdirSync(path.dirname(target), {recursive:true})
    fs.writeFileSync(target, files[file])
  }
  for (const file of extra) fs.unlinkSync(path.join(dir, file))
  checkSnapshot(dir, files)
}
