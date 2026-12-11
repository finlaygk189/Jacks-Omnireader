/** Resolve the RSC string references introduced by newer Next.js versions.
 * The official NovelDex plugin expects literal export names in import records. */
export function novelResponseText(site:string,text:string){
  if(new URL(site).hostname!=='noveldex.io')return text;
  const strings=new Map<string,string>();
  for(const line of text.split('\n')){
    const match=line.match(/^([0-9a-f]+):(".*")$/i);
    if(match){try{const value=JSON.parse(match[2]);if(typeof value==='string')strings.set(match[1],value);}catch{/* Other RSC records are left untouched. */}}
  }
  return text.replace(/^([0-9a-f]+):I(\[[^\n]+\])$/gmi,(line,id,value)=>{
    try{const record=JSON.parse(value);const reference=typeof record[2]==='string'&&record[2].match(/^\$([0-9a-f]+)$/i);if(reference&&strings.has(reference[1])){record[2]=strings.get(reference[1]);return `${id}:I${JSON.stringify(record)}`;}}catch{/* Keep an unsupported record unchanged. */}return line;
  });
}
