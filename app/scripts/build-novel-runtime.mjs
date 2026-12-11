import {build} from 'esbuild';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
const result=await build({entryPoints:['server/novel-runtime/libraries.mjs'],platform:'browser',bundle:true,format:'iife',minify:true,inject:['server/novel-runtime/buffer.mjs'],outfile:'server/novel-runtime/libraries.js',metafile:true});
const roots=new Set(Object.keys(result.metafile.inputs).filter(p=>p.startsWith('node_modules/')).map(p=>p.split('/').slice(0,p.split('/')[1].startsWith('@')?3:2).join('/')));
const notices=[];for(const root of roots){const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));const license=(await readdir(root)).find(p=>/^licen[cs]e(?:\.|$)/i.test(p));if(license)notices.push(`${pkg.name} ${pkg.version}\n${await readFile(join(root,license),'utf8')}`);}
await writeFile('server/novel-runtime/THIRD-PARTY-NOTICES.txt',notices.join('\n\n---\n\n').replace(/\r\n/g,'\n').replace(/[ \t]+$/gm,''));
