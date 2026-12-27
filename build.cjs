const fs = require('node:fs'), path = require('node:path')
const esbuild = require('esbuild'), {zipSync} = require('fflate')
const manifest = require('./mod.json')
// Folium accepts prerelease suffixes on the host, but only x.y.z on mods.
if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) throw Error('Folia 模组版本必须为三段数字')
const files = {}
for (const name of ['client','terminal']) {
  const js = esbuild.buildSync({
    entryPoints: ['src/'+name+'.mjs'], bundle:true, format:'esm', platform:'browser',
    target:'chrome120', nodePaths:[path.dirname(path.dirname(require.resolve('three')))+ '/..'],
    minify:name==='terminal', write:false, legalComments:'inline',
    external: name==='client'?['./terminal.mjs']:[],
    loader:{'.glb':'dataurl','.css':'text'}
  }).outputFiles[0].contents
  files[name+'.mjs'] = js
}
for (const file of ['mod.json','LICENSE','THIRD_PARTY_NOTICES.md',...fs.readdirSync('licenses').sort().map(x=>'licenses/'+x)]) {
  files[file]=Buffer.from(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n'))
}
if(manifest.preview) files[manifest.preview]=fs.readFileSync(manifest.preview)
// Chromium caches imports by URL. Give each changed scene a fresh module URL.
const bundle = files['terminal.mjs']
const name = 'terminal-'+require('node:crypto').createHash('sha256').update(bundle).digest('hex').slice(0,12)+'.mjs'
files[name] = bundle
delete files['terminal.mjs']
files['client.mjs'] = Buffer.from(Buffer.from(files['client.mjs']).toString().replace('./terminal.mjs','./'+name))
const size = Object.values(files).reduce((a,b)=>a+b.length,0)
if(size>16*1024*1024 || Object.keys(files).length>300) throw Error('超过市场限制')
if(process.argv.includes('--sync-mod') || process.argv.includes('--check-mod')) {
  require('./scripts/mod-snapshot.cjs')('mod', files, process.argv.includes('--sync-mod'))
}
const out=process.env.RHINE_OUT || 'dist'
fs.mkdirSync(out,{recursive:true})
const zip=zipSync(files,{level:6,mtime:new Date(2026,11,12)})
fs.writeFileSync(path.join(out,manifest.id+'-'+manifest.version+'.zip'),zip)
console.log({files:Object.keys(files).length,size,zip:zip.length})
