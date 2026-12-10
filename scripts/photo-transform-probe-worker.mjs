import {captureDateImages} from '../test/fixtures/capture-date-images.mjs';
import {stripJpegMetadata} from '../src/display-jpeg.js';

export default {
  async fetch(request,env){
    const format=new URL(request.url).searchParams.get('format');
    if(!['png','heic'].includes(format))return new Response(null,{status:404});
    const image=Uint8Array.from(atob(captureDateImages[format]),byte=>byte.charCodeAt(0));
    const resized=await env.IMAGES.input(new Response(image).body).transform({width:8,height:8,fit:'scale-down'})
      .output({format:'image/jpeg',quality:78,anim:false});
    const jpeg=stripJpegMetadata(new Uint8Array(await resized.response().arrayBuffer()));
    return jpeg?new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}}):new Response(null,{status:502});
  }
};
