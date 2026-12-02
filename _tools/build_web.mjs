import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {transform} from 'esbuild';
const order=JSON.parse(await readFile('web/src/order.json','utf8'));
await mkdir('web/assets',{recursive:true});
const files=[];
for(const name of order){
 const source=await readFile(`web/src/${name}.js`,'utf8');
 // Separate classic scripts share existing top-level names; never rename those names.
 const {code}=await transform(source,{loader:'js',minifyWhitespace:true,minifySyntax:true,minifyIdentifiers:false,legalComments:'none',target:'es2020',sourcemap:false});
 const hash=createHash('sha256').update(code).digest('hex').slice(0,12);
 const path=`assets/${name}.${hash}.js`;
 await writeFile('web/'+path,code);files.push(path);
}
let html=await readFile('web/index.html','utf8');
const adminModules = new Set(['ingest','report','checkin']);
const tags='<!-- app-bundle:start -->\n'+files.map((f,i)=>adminModules.has(order[i])
 ? `<script type="application/json" data-admin-src="./${f}"></script>`
 : `<script defer src="./${f}"></script>`).join('\n')+'\n<!-- app-bundle:end -->';
if(html.includes('<!-- app-bundle:start -->'))html=html.replace(/<!-- app-bundle:start -->[\s\S]*?<!-- app-bundle:end -->/,tags);
else html=html.replace(/<script src="\.\/app\.js[^"\s]*"><\/script>/,tags);
await writeFile('web/index.html',html);
await writeFile('web/assets-manifest.json',JSON.stringify(files,null,2));
console.log(`Built ${files.length} frontend modules; no source maps.`);
