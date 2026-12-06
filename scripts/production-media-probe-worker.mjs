import {media} from '../src/worker.js';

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
    const {results} = await env.DB.prepare(
      "SELECT id, object_key, size FROM files WHERE name IN (?, ?, ?, ?) AND state='complete' AND mime='image/jpeg' ORDER BY id LIMIT 4"
    ).bind('IMG_1715.jpeg','IMG_1714.jpeg','IMG_1712.jpeg','IMG_1716.jpeg').all();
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
    return Response.json({checks});
  }
};
