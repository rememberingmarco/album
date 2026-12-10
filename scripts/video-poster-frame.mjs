import {execFile} from 'node:child_process';
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {promisify} from 'node:util';
import {MAX_VIDEO_THUMBNAIL_BYTES} from '../public/photo-preview-policy.js';
import {stripJpegMetadata} from '../src/display-jpeg.js';

const execute=promisify(execFile);

// FFmpeg seeks through the one selected object on loopback. Only the upstream
// request callback sees the storage credentials, and large videos can be sampled
// without downloading the entire original.
export async function videoPoster(read){
  const server=createServer(async(req,res)=>{
    if(req.url!=='/video'||!['GET','HEAD'].includes(req.method)){
      res.writeHead(404).end();
      return;
    }
    const controller=new AbortController();
    res.on('close',()=>controller.abort());
    try{
      const upstream=await read(req.method,req.headers.range,controller.signal);
      res.statusCode=upstream.status;
      for(const name of ['accept-ranges','content-range','content-length','content-type']){
        const value=upstream.headers.get(name);
        if(value)res.setHeader(name,value);
      }
      if(upstream.body)await pipeline(Readable.fromWeb(upstream.body),res);
      else res.end();
    }catch{
      if(!res.headersSent&&!res.destroyed)res.writeHead(502).end();
      else res.destroy();
    }
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  try{
    const url='http://127.0.0.1:'+server.address().port+'/video';
    for(const second of ['1','0']){
      try{
        const {stdout}=await execute('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','http,tcp',
          '-format_whitelist','mov,matroska,webm,avi,mpeg,mpegts','-ss',second,'-i',url,'-map','0:v:0','-frames:v','1','-an','-map_metadata','-1',
          '-vf',"scale='min(480,iw)':'min(480,ih)':force_original_aspect_ratio=decrease",
          '-q:v','5','-f','image2pipe','-c:v','mjpeg','pipe:1'],
        {encoding:'buffer',timeout:20000,maxBuffer:MAX_VIDEO_THUMBNAIL_BYTES,windowsHide:true});
        const jpeg=stripJpegMetadata(stdout);
        if(jpeg)return Buffer.from(jpeg);
      }catch{/* Retry at the beginning for short or difficult-to-seek clips. */}
    }
    return null;
  }finally{
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  }
}
