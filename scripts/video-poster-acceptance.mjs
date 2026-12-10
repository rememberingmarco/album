import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {videoPoster} from './video-poster-frame.mjs';

const ffmpeg=(args,options={})=>execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-threads','1',...args],options);
for(const [format,videoOptions] of [
  ['mp4',['-c:v','libx264','-movflags','empty_moov+frag_keyframe']],
  ['webm',['-c:v','libvpx-vp9']]
]){
  const video=ffmpeg(['-f','lavfi','-i','color=c=blue:s=720x540:r=10:d=0.7',
    ...videoOptions,'-threads','1','-f',format,'pipe:1']);
  const ranges=[];
  const poster=await videoPoster((method,range)=>{
    if(range)ranges.push(range);
    const match=range?.match(/^bytes=(\d+)-(\d*)$/);
    const offset=match?Number(match[1]):0;
    const end=match?.[2]?Number(match[2])+1:video.length;
    const bytes=video.subarray(offset,end);
    return new Response(method==='HEAD'?null:bytes,{status:match?206:200,headers:{
      'Accept-Ranges':'bytes','Content-Type':'application/octet-stream','Content-Length':String(bytes.length),
      ...(match?{'Content-Range':`bytes ${offset}-${end-1}/${video.length}`}:{})
    }});
  });
  assert.ok(ranges.length>0);
  assert.ok(poster?.length>0,format+' video produced no thumbnail');
  const raw=ffmpeg(['-f','mjpeg','-i','pipe:0','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{input:poster});
  assert.equal(raw.length,480*360*3);
  assert.ok(raw[0]<20&&raw[2]>220,format+' poster has the expected decoded pixels');
}
console.log('PASS: MP4 and WebM posters generated from private range reads and decoded as 480×360 JPEGs');
