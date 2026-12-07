import assert from 'node:assert/strict';
import test from 'node:test';
import {printGeometry} from '../public/family-photo-tools.js';
import {sharpenPixels} from '../public/photo-unsharp-mask.js';

test('straightening maps each corner of a skewed print and rejects crossing handles',()=>{
  const corners=[[.05,.2],[.9,.1],[.95,.95],[.15,.8]];
  const transform=printGeometry(corners,1200,800);
  assert.ok(transform.width>900&&transform.height>500);
  assert.ok(transform.width*transform.height<=1200*800);
  const [a,b,c,d,e,f,g,h]=transform.map;
  for(const [index,[u,v]] of [[0,0],[1,0],[1,1],[0,1]].entries()){
    const divisor=g*u+h*v+1;
    assert.ok(Math.abs((a*u+b*v+c)/divisor-corners[index][0]*1200)<1e-8);
    assert.ok(Math.abs((d*u+e*v+f)/divisor-corners[index][1]*800)<1e-8);
  }
  assert.equal(printGeometry([corners[0],corners[2],corners[1],corners[3]],1200,800),null);
});

test('sharpen strengthens an edge and keeps flat areas and alpha intact',async()=>{
  const width=6,height=4,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,value=x<3?80:160;
    data.set([value,value,value,255],i);
  }
  const nearDark=(width+2)*4,nearLight=nearDark+4,flat=nearLight+8;
  await sharpenPixels({width,height,data},.8);
  assert.ok(data[nearDark]<80);
  assert.ok(data[nearLight]>160);
  assert.equal(data[flat],160);
  assert.equal(data[nearDark+3],255);
});
