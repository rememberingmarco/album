import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {emptyMemorial,renderMemorial} from '../src/memorial.js';
import worker from '../src/worker.js';
import {communityPlayerUrl,shuffledTracks} from '../public/community-playback.js';
import {makeD1,makeMedia} from '../test/fixtures/worker-storage.mjs';

test('community playlist leads Playlists and is omitted until credentials are available',()=>{
  const draft={...emptyMemorial(),music:[{label:'Original playlist',url:'https://open.spotify.com/playlist/00FPrrye8EgRYng0kHERSU'}]};
  const html=renderMemorial('<!-- playlist -->',draft,new Set(),{communityPlaylist:'PLsynthetic123456789'});
  assert.ok(html.indexOf('Songs We Remember Marco By')<html.indexOf('Original playlist'));
  assert.match(html,/data-community-songs/);
  assert.match(html,/data-community-tracks/);
  assert.match(html,/src="https:\/\/www\.youtube-nocookie\.com\/embed\/videoseries\?list=PLsynthetic123456789&amp;playsinline=1" data-community-player/);
  assert.doesNotMatch(html,/data-community-player[^>]*\bhidden\b/);
  assert.doesNotMatch(renderMemorial('<!-- playlist -->',draft,new Set()),/data-community-songs/);
});

test('approved search results append directly to the designated YouTube playlist and never duplicate',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const origin='https://community-fixture.test',playlist='PLsynthetic123456789',video='abcdefghijk';
  const env={DB:makeD1(db),MEDIA:makeMedia(),TURNSTILE_SECRET:'fixture-secret',FAMILY_PASSWORD:'fixture-only-family-password',
    ASSETS:{fetch:()=>new Response(readFileSync(new URL('../public/index.html',import.meta.url)))},
    YOUTUBE_CLIENT_ID:'fixture-id',YOUTUBE_CLIENT_SECRET:'fixture-client-secret',YOUTUBE_REFRESH_TOKEN:'fixture-refresh',
    YOUTUBE_COMMUNITY_PLAYLIST_ID:playlist};
  const added=[];
  let playlistReads=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const address=new URL(url);
    if(address.hostname==='oauth2.googleapis.com'){
      assert.equal(options.body.get('grant_type'),'refresh_token');
      return Response.json({access_token:'fixture-access',expires_in:3600});
    }
    assert.equal(address.hostname,'www.googleapis.com');
    assert.equal(options.headers.Authorization,'Bearer fixture-access');
    if(address.pathname.endsWith('/search')){
      assert.equal(address.searchParams.get('videoEmbeddable'),'true');
      assert.equal(address.searchParams.get('q'),'A song title');
      return Response.json({items:[{id:{videoId:video},snippet:{title:'Fixture song &amp; friends&#39; mix',channelTitle:'Fixture artist'}}]});
    }
    if(address.pathname.endsWith('/playlists')){
      assert.equal(address.searchParams.get('id'),playlist);
      return Response.json({items:[{status:{privacyStatus:'public'}}]});
    }
    if(options.method==='GET'&&!address.searchParams.has('videoId')){
      assert.equal(address.searchParams.get('playlistId'),playlist);
      playlistReads++;
      const makeTrack=(id,title)=>({snippet:{resourceId:{videoId:id},title,videoOwnerChannelTitle:'Fixture artist'}});
      if(address.searchParams.get('pageToken')==='second'){
        return Response.json({items:[makeTrack('othertrack1','Second track'),...(added.length?[makeTrack(video,'Fixture song &amp; friends&#39; mix')]:[])]});
      }
      return Response.json({nextPageToken:'second',items:[
        makeTrack('firsttrack1','First track'),
        {...makeTrack('privatetrk1','Private song'),status:{privacyStatus:'private'}}
      ]});
    }
    if(options.method==='GET'){
      assert.equal(address.searchParams.get('playlistId'),playlist);
      assert.equal(address.searchParams.get('videoId'),video);
      return Response.json({items:added.length?[{id:'existing-entry'}]:[]});
    }
    const {snippet}=JSON.parse(options.body);
    assert.equal(snippet.playlistId,playlist);
    assert.equal(snippet.resourceId.videoId,video);
    added.push(snippet);
    return Response.json({id:'fixture-entry'});
  });
  const post=(path,body,source=origin)=>worker.fetch(new Request(origin+path,{
    method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)
  }),env);
  const ticket=async()=> (await (await post('/api/ticket',{})).json()).ticket;
  const list=async()=> (await worker.fetch(new Request(origin+'/api/community-songs/tracks'),env)).json();
  const [initial,concurrent]=await Promise.all([list(),list()]);
  assert.equal(initial.playlist,playlist);
  assert.deepEqual(initial.tracks.map(track=>track.title),['First track','Second track']);
  assert.deepEqual(concurrent,initial);
  assert.equal(playlistReads,2);
  const search=await post('/api/community-songs/search',{query:'A song title',challenge:await ticket(),privacyAccepted:true});
  assert.equal(search.status,200);
  const [song]=(await search.json()).items;
  assert.equal(song.title,"Fixture song & friends' mix");
  const selection={video:song.id,proof:song.proof,expires:song.expires,privacyAccepted:true};
  assert.equal((await post('/api/community-songs/add',{...selection,challenge:await ticket()},'https://other.test')).status,403);
  assert.equal((await post('/api/community-songs/add',{...selection,privacyAccepted:false,challenge:await ticket()})).status,400);
  assert.equal((await post('/api/community-songs/add',{...selection,video:'zzzzzzzzzzz',challenge:await ticket()})).status,409);
  assert.equal(added.length,0);
  const result=await post('/api/community-songs/add',{...selection,playlistId:'PLother123456789',challenge:await ticket()});
  assert.deepEqual(await result.json(),{duplicate:false});
  const duplicate=await post('/api/community-songs/add',{...selection,challenge:await ticket()});
  assert.deepEqual(await duplicate.json(),{duplicate:true});
  assert.equal(added.length,1);
  assert.deepEqual((await list()).tracks.map(track=>track.title),['First track','Second track',"Fixture song & friends' mix"]);
  assert.equal(playlistReads,4);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM admission').get().count,0);
});

test('shuffle starts with a different track and keeps every song in the queue',()=>{
  const ids=['abcdefghijk','firsttrack1','othertrack1'];
  const order=shuffledTracks(ids,ids[0],()=>0.999);
  assert.notEqual(order[0],ids[0]);
  assert.deepEqual([...order].sort(),[...ids].sort());
  assert.deepEqual(shuffledTracks([ids[0]],ids[0]),[ids[0]]);
  const cue=new URL(communityPlayerUrl(order));
  assert.equal(cue.pathname,'/embed/videoseries');
  assert.equal(cue.searchParams.get('playlist'),order.join(','));
  assert.equal(cue.searchParams.has('autoplay'),false);
  assert.equal(new URL(communityPlayerUrl(order,true)).searchParams.get('autoplay'),'1');
});
