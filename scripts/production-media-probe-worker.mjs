import {familyList, media} from '../src/worker.js';

async function r2Read(read) {
  try {
    const object = await read();
    if (!object) return {found:false};
    const bytes = new Uint8Array(await object.arrayBuffer());
    return {found:true, size:object.size, bytes:bytes.length,
      mime:object.httpMetadata?.contentType, jpeg:bytes[0]===255&&bytes[1]===216};
  } catch (error) {
    return {error: error.name, message:String(error.message).replace(/[a-f0-9-]{32,}/gi,'[redacted]').slice(0,200)};
  }
}

export default {
  async fetch(req, env) {
    if (new URL(req.url).pathname !== '/probe') return new Response(null,{status:404});
    const started = Date.now();
    const listing = await familyList(env, new URL('https://marcoforever.com/api/family'));
    const listingBytes = (await listing.arrayBuffer()).byteLength;
    const listingMs = Date.now() - started;
    const {results} = await env.DB.prepare(
      "SELECT f.id,f.object_key,f.size FROM files f JOIN submissions s ON s.id=f.submission_id LEFT JOIN family_memory_details m ON m.file_id=f.id WHERE f.state='complete' AND f.mime='image/jpeg' AND COALESCE(m.trashed,0)=0 ORDER BY s.created DESC,f.id LIMIT 4"
    ).all();
    const checks=[];
    for (const row of results) {
      const check={size:row.size,
        exactBindingCall:await r2Read(()=>env.MEDIA.get(row.object_key,undefined)),
        singleArgument:await r2Read(()=>env.MEDIA.get(row.object_key))};
      for (const [label,suffix] of [['original',''],['viewer','?preview=1'],['thumbnail','?preview=1&only=1&thumbnail=1']]) {
        const target=new URL('https://marcoforever.com/api/family/media/'+encodeURIComponent(row.id)+suffix);
        try {
          const out=await media(new Request(target),env,target);
          const bytes=new Uint8Array(await out.arrayBuffer());
          check[label]={status:out.status,mime:out.headers.get('content-type'),bytes:bytes.length,
            jpeg:bytes[0]===255&&bytes[1]===216};
        } catch (error) {
          check[label]={status:error.status,error:error.name,message:String(error.message).replace(/[a-f0-9-]{32,}/gi,'[redacted]').slice(0,200)};
        }
      }
      checks.push(check);
    }
    return Response.json({listingMs,listingBytes,checks});
  }
};
