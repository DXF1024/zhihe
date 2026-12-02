// Build the original Quartz UI from synthetic content only. Never read vault/.env.
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const { parse, parseFragment, serialize } = await import(pathToFileURL(path.join(root, 'quartz/node_modules/parse5/dist/index.js')))
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'zhihe-shell-'))
const dest = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'server/kb_ui')
await fs.mkdir(path.join(temp, 'content'))
await fs.writeFile(path.join(temp, 'content/index.md'), '---\ntitle: KB_SHELL_TITLE\n---\n# Template\n\n## Section\n\nSynthetic UI template only.\n')
const build = spawnSync(process.execPath, ['quartz/bootstrap-cli.mjs', 'build', '-d', path.join(temp, 'content'), '-o', path.join(temp, 'output')], {cwd:path.join(root, 'quartz'), stdio:'inherit'})
if (build.status !== 0) throw new Error('Quartz shell build failed')
await fs.mkdir(dest, {recursive:true})
const output = path.join(temp, 'output')
const doc = parse(await fs.readFile(path.join(output, 'index.html'), 'utf8'))
const attr = (n, k) => n.attrs?.find(a=>a.name===k)?.value
const has = (n, cls) => (attr(n,'class')||'').split(' ').includes(cls)
const set = (n,k,v) => {n.attrs=n.attrs||[];const a=n.attrs.find(a=>a.name===k);if(a)a.value=v;else n.attrs.push({name:k,value:v})}
const inner = (n, s) => {n.childNodes=parseFragment(s).childNodes;for(const c of n.childNodes)c.parentNode=n}
const assets = new Set()
function walk(n) {
  if(n.tagName==='footer') return false
  if(n.tagName==='meta' && !attr(n,'charset') && attr(n,'name')!=='viewport') return false
  if(n.tagName==='link' && ['canonical','alternate'].includes(attr(n,'rel'))) return false
  if(n.tagName==='title') inner(n,'@@TITLE@@')
  if(n.tagName==='body') set(n,'data-slug','@@SLUG@@')
  if(has(n,'page-header')) inner(n,'@@HEADER@@')
  if(n.tagName==='article') inner(n,'@@BODY@@')
  if(has(n,'toc')) inner(n,'@@TOC@@')
  if(has(n,'backlinks')) inner(n,'@@BACKLINKS@@')
  if(has(n,'explorer-ul')) inner(n,'<li class="overflow-end"></li>')
  if(has(n,'page-footer')) inner(n,'')
  // Defaults are sufficient; do not compile configurable functions using eval.
  if(n.attrs)n.attrs=n.attrs.filter(a=>!['data-functions','data-data-fns'].includes(a.name))
  if(n.tagName==='script'&&!attr(n,'src')) {
    let code=n.childNodes.map(c=>c.value||'').join('')
    if(code.includes('const fetchData')) code=`const fetchData={then(resolve,reject){return fetch('/kb/static/contentIndex.json',{cache:'no-store',credentials:'same-origin'}).then(r=>{if(!r.ok)throw Error('请重新登录或检查资料权限');return r.json()}).then(resolve,reject)}};window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});`
    const name='inline-'+createHash('sha256').update(code).digest('hex').slice(0,12)+'.js'
    assets.add(name);set(n,'src','/kb/_assets/'+name);n.childNodes=[]
    pending.push(fs.writeFile(path.join(dest,name),code))
  }
  for(const a of n.attrs||[]) {
    if(!['src','href'].includes(a.name)||a.value.startsWith('/kb/_assets/'))continue
    const p=a.value.replace(/^\.\//,'')
    if(p && !p.includes('..') && !p.includes(':') && !p.startsWith('#') && !p.startsWith('/')) {
      if(/\.(css|js|png|ico|woff2?)$/.test(p)){assets.add(p);a.value='/kb/_assets/'+p}
      else if(a.name==='href')a.value='/kb/'+(p==='index'?'':p)
    }
  }
  if(n.childNodes)n.childNodes=n.childNodes.filter(c=>walk(c)!==false)
  if(n.content)walk(n.content)
  return true
}
const pending=[]
walk(doc)
// Quartz emits lazy component chunks as well as entrypoints.
async function collect(dir, prefix='') {
  for (const entry of await fs.readdir(dir,{withFileTypes:true})) {
    const rel=prefix+entry.name
    if(entry.isDirectory()) await collect(path.join(dir,entry.name),rel+'/')
    else if(/\.(js|css)$/.test(rel)) assets.add(rel)
  }
}
await collect(output)
// Replace only the Quartz search module: keep its UI, but never ship a full
// corpus or automatically prefetch result pages to the browser.
const searchCode = await fs.readFile(path.join(root,'server/kb_search.js'),'utf8')
const searchName = 'static/scripts/search-server-'+createHash('sha256').update(searchCode).digest('hex').slice(0,12)+'.js'
const oldSearch = []
for(const p of assets) {
  if(!p.startsWith('static/scripts/') || !p.endsWith('.js')) continue
  const code=await fs.readFile(path.join(output,p),'utf8')
  if(code.includes('Search results') && code.includes('fetchData')) oldSearch.push(p)
}
if(oldSearch.length!==1) throw new Error('Cannot uniquely identify Quartz search; abort to avoid publishing full-text search')
assets.delete(oldSearch[0])
for(const p of assets) {
  if(p.startsWith('inline-'))continue
  await fs.mkdir(path.dirname(path.join(dest,p)),{recursive:true})
  let bytes=await fs.readFile(path.join(output,p))
  if(p.endsWith('.js')) bytes=Buffer.from(bytes.toString().replaceAll('/kb/static/vendor/','/kb/_assets/static/vendor/').replaceAll(oldSearch[0],searchName))
  await fs.writeFile(path.join(dest,p),bytes)
}
await fs.mkdir(path.dirname(path.join(dest,searchName)),{recursive:true})
await fs.writeFile(path.join(dest,searchName),searchCode)
assets.add(searchName)
for(const name of ['d3.min.js','pixi.min.js']) {
  const p='static/vendor/'+name;assets.add(p)
  await fs.mkdir(path.dirname(path.join(dest,p)),{recursive:true})
  await fs.copyFile(path.join(root,'_tools/vendor',name),path.join(dest,p))
  if(name==='pixi.min.js') await fs.appendFile(path.join(dest,p),'\n'+await fs.readFile(path.join(root,'_tools/vendor/pixi-unsafe-eval.js'),'utf8'))
}
await Promise.all(pending)
await fs.writeFile(path.join(dest,'shell.html'),serialize(doc))
await fs.writeFile(path.join(dest,'assets.json'),JSON.stringify([...assets].sort(),null,2)+'\n')
console.log(`Trusted shell: ${assets.size} assets; no vault data included.`)
