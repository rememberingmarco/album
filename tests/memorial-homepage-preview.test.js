import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {emptyMemorial,renderMemorial} from '../src/memorial.js';

test('featured photo rows stay in pin order and lower rows shuffle without duplicates',t=>{
  const media=Array.from({length:24},(_,index)=>({
    id:String(index),album:'memories',mime:'image/jpeg',pin:index<8?index+1:null
  }));
  media.splice(1,0,{id:'video',album:'memories',mime:'video/mp4',pin:1});
  const render=()=>renderMemorial('<!-- memories -->',emptyMemorial(),new Set(),{memories:media});
  const tiles=(html,variant)=>[...html.match(new RegExp('memory-preview-'+variant+'">([^]*?)</div>'))[1]
    .matchAll(/href="\/memorial-media\/memories\/([^"]+)"/g)].map(match=>match[1]);
  const random=t.mock.method(Math,'random',()=>0.5);
  const first=render();
  random.mock.mockImplementation(()=>0.999);
  const second=render();
  for(const [variant,featured,total] of [['mobile',6,12],['desktop',8,16]]){
    const a=tiles(first,variant),b=tiles(second,variant);
    assert.equal(a.length,total);
    assert.equal(new Set(a).size,total);
    assert.deepEqual(a.slice(0,featured),Array.from({length:featured},(_,i)=>String(i)));
    assert.deepEqual(a.slice(0,featured),b.slice(0,featured));
    assert.notDeepEqual(a.slice(featured),b.slice(featured));
    assert.ok(a.slice(featured).every(id=>Number(id)>=8));
  }
  assert.equal(first.split('<template data-gallery-items>')[1].match(/data-view=/g).length,25);
});

test('homepage limits story previews and preserves text and attribution for expansion',()=>{
  const stories=Array.from({length:6},(_,index)=>({name:'Author & '+index,story:'Story <'+index+'>'}));
  const html=renderMemorial('<!-- stories -->',emptyMemorial(),new Set(),{stories});
  const [preview,archive]=html.split('<details class="story-archive">');
  assert.equal((preview.match(/class="memorial-story"/g)||[]).length,4);
  assert.equal((archive.match(/class="memorial-story"/g)||[]).length,2);
  assert.match(preview,/Story &lt;0&gt;/);
  assert.match(preview,/<cite>Author &amp; 0<\/cite>/);
  assert.match(archive,/aria-controls="memorial-story-5"/);
});

test('the hero embeds the official GoFundMe widget and the tribute remains independent of community songs',()=>{
  const template=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  assert.doesNotMatch(renderMemorial(template,emptyMemorial(),new Set(),{communityPlaylist:'PLsynthetic123456789'}),/id="montage"/);
  const draft={...emptyMemorial(),youtube:'https://youtu.be/abcdefghijk'};
  const html=renderMemorial(template,draft,new Set(),{communityPlaylist:'PLsynthetic123456789'});
  const hero=html.match(/<header class="hero" id="hero">([^]*?)<\/header>/)[1];
  assert.ok(hero.includes('class="support-widget-frame" title="Remembering Marco Arango on GoFundMe" src="https://www.gofundme.com/f/remembering-my-uncle-marco-arango/widget/large"'));
  assert.ok(hero.includes('href="https://www.gofundme.com/f/remembering-my-uncle-marco-arango" data-t="supportFundraiser"'));
  assert.match(hero,/sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"/);
  assert.doesNotMatch(hero,/static\/js\/embed\.js/);
  assert.match(html,/<section class="memorial-section" id="montage"><iframe [^>]*referrerpolicy="strict-origin" [^>]*embed\/abcdefghijk\?playsinline=1/);
  assert.ok(html.indexOf('id="montage"')<html.indexOf('class="memorial-playlist community-playlist"'));
  assert.match(html,/data-community-tracks/);
});
