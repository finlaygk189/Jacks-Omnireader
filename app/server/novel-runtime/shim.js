/* Host access is limited to explicit message bridges inside the QuickJS WASM sandbox. */
globalThis.console={log(){},warn(){},error(){}};
globalThis.TextEncoder=class{encode(value=''){return Uint8Array.from(Buffer.from(String(value),'utf8'));}};
globalThis.TextDecoder=class{decode(value=new Uint8Array()){return Buffer.from(value instanceof ArrayBuffer?new Uint8Array(value):value).toString('utf8');}};
globalThis.URLSearchParams=class{constructor(value=''){this.items=typeof value==='object'?Object.entries(value):String(value).replace(/^\?/,'').split('&').filter(Boolean).map(p=>{const i=p.indexOf('=');return i<0?[decodeURIComponent(p),'']:[decodeURIComponent(p.slice(0,i)),decodeURIComponent(p.slice(i+1).replace(/\+/g,' '))]});}get(key){return this.items.find(p=>p[0]===key)?.[1]??null;}set(key,value){this.delete(key);this.append(key,value);}append(key,value){this.items.push([String(key),String(value)]);}delete(key){this.items=this.items.filter(p=>p[0]!==key);}has(key){return this.items.some(p=>p[0]===key);}toString(){return this.items.map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');}entries(){return this.items[Symbol.iterator]();}[Symbol.iterator](){return this.entries();}};
globalThis.URL=class{constructor(path,base){Object.assign(this,JSON.parse(__url(String(path),base===undefined?'':String(base))));this.searchParams=new URLSearchParams(this.search);}toString(){return this.href;}};
globalThis.fetch=async(url,init={})=>{
 const normalized={...init};
 if(ArrayBuffer.isView(init.body)||init.body instanceof ArrayBuffer){const body=init.body instanceof ArrayBuffer?new Uint8Array(init.body):new Uint8Array(init.body.buffer,init.body.byteOffset,init.body.byteLength);normalized.bodyBase64=Buffer.from(body).toString('base64');delete normalized.body;}
 else if(init.body instanceof URLSearchParams)normalized.body=init.body.toString();
 const r=JSON.parse(await __host(JSON.stringify({op:'fetch',url:String(url),init:normalized})));
 return {...r,text:async()=>r.text,json:async()=>JSON.parse(r.text),arrayBuffer:async()=>Uint8Array.from(Buffer.from(r.bodyBase64||Buffer.from(r.text).toString('base64'),'base64')).buffer,headers:{get:key=>r.headers[String(key).toLowerCase()]||null}};
};
globalThis.setTimeout=(callback,delay)=>{__host(JSON.stringify({op:'sleep',delay:Math.min(10000,Math.max(0,Number(delay)||0))})).then(callback);return 0;};
globalThis.clearTimeout=()=>{};
const values={};
const storage={getItem:key=>values[key]??null,setItem:(key,value)=>{values[key]=String(value);},removeItem:key=>{delete values[key];},clear:()=>{for(const key of Object.keys(values))delete values[key];}};
globalThis.localStorage=storage;globalThis.sessionStorage=storage;
const fetchLib={fetchApi:fetch,fetchText:async(url,init)=>{const r=await fetch(url,init);if(!r.ok)throw Error('Source refused the request (HTTP '+r.status+')');return r.text();}};
fetchLib.fetchProto=async(protoInit,url,init={})=>{
 const root=__libraries.protobufjs.parse(protoInit.proto).root;
 const request=root.lookupType(protoInit.requestType);const error=request.verify(protoInit.requestData||{});if(error)throw Error('Invalid protobuf request: '+error);
 const encoded=request.encode(protoInit.requestData||{}).finish();const framed=Buffer.alloc(encoded.length+5);framed.writeUInt32BE(encoded.length,1);framed.set(encoded,5);
 const response=await fetch(url,{...init,method:'POST',body:framed});if(!response.ok)throw Error('Source API returned HTTP '+response.status);
 const data=Buffer.from(await response.arrayBuffer());let decoded;
 for(let offset=0;offset<data.length;){if(offset+5>data.length)throw Error('Invalid source API frame');const flags=data[offset],size=data.readUInt32BE(offset+1);offset+=5;if(size>data.length-offset)throw Error('Incomplete source API frame');const payload=data.subarray(offset,offset+size);offset+=size;
  if(flags&128){const status=payload.toString().match(/grpc-status:\s*(\d+)/i);if(status&&status[1]!=='0')throw Error('Source API denied the request (gRPC '+status[1]+'). This content may require a source account or purchase.');}
  else{if(flags!==0)throw Error('Unsupported compressed source API frame');decoded=root.lookupType(protoInit.responseType).decode(payload);}
 }
 if(!decoded)throw Error('Source API returned no chapter data');return decoded;
};
const statuses={Ongoing:'Ongoing',Completed:'Completed',Hiatus:'Hiatus',OnHiatus:'Hiatus',Inactive:'Inactive',Cancelled:'Cancelled',Unknown:'Unknown'};
globalThis.require=name=>{
 if(__libraries[name])return __libraries[name];
 if(name==='@libs/filterInputs')return {FilterTypes:{Picker:'Picker',TextInput:'Text',Switch:'Switch',CheckboxGroup:'Checkbox',ExcludableCheckboxGroup:'XCheckbox'}};
 if(name==='@libs/fetch')return fetchLib;
 if(name==='@libs/novelStatus')return {NovelStatus:statuses};
 if(name==='@libs/defaultCover')return {defaultCover:''};
 if(name==='@/types/constants')return {defaultCover:''};
 if(name==='@libs/isAbsoluteUrl')return {isUrlAbsolute:v=>/^https?:/.test(v)};
 if(name==='@libs/storage')return {storage:{get:key=>storage.getItem(key),set:(key,value)=>storage.setItem(key,value)},localStorage:storage,sessionStorage:storage};
 throw Error('This plugin requires an unsupported LNReader library: '+name);
};
globalThis.module={exports:{}};globalThis.exports=module.exports;
