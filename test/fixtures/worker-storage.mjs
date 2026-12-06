export function makeD1(sqlite){
  function prep(sql,args=[]){
    const stmt=()=>sqlite.prepare(sql);
    return {
      bind:(...values)=>prep(sql,values),
      first:async()=>stmt().get(...args)||null,
      all:async()=>({results:stmt().all(...args)}),
      run:async()=>({meta:{changes:Number(stmt().run(...args).changes)}})
    };
  }
  return {prepare:prep,batch:async statements=>{
    sqlite.exec('BEGIN');
    try{const out=[];for(const s of statements)out.push(await s.run());sqlite.exec('COMMIT');return out;}
    catch(e){sqlite.exec('ROLLBACK');throw e;}
  }};
}
export function makeMedia(){
  const uploads=new Map(),objects=new Map();
  function resume(key,id){
    return {uploadId:id,async uploadPart(n,body){
      const bytes=new Uint8Array(body);uploads.get(id).set(n,bytes);return {partNumber:n,etag:'etag-'+n};
    },async complete(parts){
      const chunks=parts.map(p=>uploads.get(id).get(p.partNumber));
      const size=chunks.reduce((n,b)=>n+b.length,0),bytes=new Uint8Array(size);
      let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      objects.set(key,bytes);uploads.delete(id);return {size};
    },async abort(){uploads.delete(id);}};
  }
  return {async createMultipartUpload(key){const id=crypto.randomUUID();uploads.set(id,new Map());return resume(key,id);},resumeMultipartUpload:resume,async put(key,bytes){objects.set(key,new Uint8Array(bytes));},async delete(key){objects.delete(key);},async head(key){return objects.has(key)?{size:objects.get(key).length}:null;},async get(key){const b=objects.get(key);return b?{size:b.length,body:new Response(b).body}:null;}};
}
