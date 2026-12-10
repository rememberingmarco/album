import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {emptyMemorial,renderMemorial} from '../src/memorial.js';
import {publishMarcosPlaylist,publishMartinsPlaylist} from '../scripts/publish-marcos-playlist.mjs';

test('publish one credited playlist while preserving live and draft content',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE archive_migrations (name TEXT PRIMARY KEY);
    CREATE TABLE memorial_versions (id TEXT PRIMARY KEY,content TEXT NOT NULL,created INTEGER NOT NULL);
    CREATE TABLE memorial_live (id INTEGER PRIMARY KEY,version_id TEXT NOT NULL);
    CREATE TABLE memorial_draft (id INTEGER PRIMARY KEY,content TEXT NOT NULL,revision INTEGER NOT NULL,updated INTEGER NOT NULL)`);
  const spotify={label:'Family playlist',url:'https://open.spotify.com/playlist/0123456789abcdefghijkl'};
  const live={...emptyMemorial(),music:[spotify],youtube:'https://youtu.be/abcdefghijk'};
  const draft={...emptyMemorial(),title:'Unpublished family title',music:[spotify]};
  db.prepare('INSERT INTO memorial_versions VALUES(?,?,0)').run('original',JSON.stringify(live));
  db.exec("INSERT INTO memorial_live VALUES (1,'original')");
  db.prepare('INSERT INTO memorial_draft VALUES(1,?,4,0)').run(JSON.stringify(draft));
  const api=async(_path,_method,{sql,params})=>{
    const query=db.prepare(sql);
    return [{success:true,...(query.columns().length?{results:query.all(...params)}:{meta:query.run(...params)})}];
  };
  assert.equal(await publishMarcosPlaylist(api,'fixture'),true);
  const latest=()=>JSON.parse(db.prepare('SELECT content FROM memorial_versions JOIN memorial_live ON version_id=memorial_versions.id').get().content);
  const result=latest(),{content,revision}=db.prepare('SELECT * FROM memorial_draft').get();
  const published=result.music.at(-1);
  assert.equal(published.label,'Corrdos jamine');
  assert.equal(published.credit,'Made by Marco · Shared by James Long');
  assert.deepEqual(result,{...live,music:[spotify,published]});
  assert.deepEqual(JSON.parse(content),{...draft,music:[spotify,published]});
  assert.equal(revision,5);
  const html=renderMemorial('<!-- playlist -->',result,new Set());
  assert.match(html,/Corrdos jamine/);
  assert.match(html,/Made by Marco · Shared by James Long/);
  assert.match(html,/youtube-nocookie\.com.*referrerpolicy="strict-origin"/);
  assert.match(html,/Open in YouTube Music/);
  assert.equal(await publishMarcosPlaylist(api,'fixture'),false);
  assert.equal(db.prepare('SELECT count(*) AS n FROM memorial_versions').get().n,2);
  assert.equal(await publishMartinsPlaylist(api,'fixture'),true);
  const after=latest(),martins=after.music.at(-1);
  assert.deepEqual(after,{...result,music:[...result.music,martins]});
  assert.deepEqual(JSON.parse(db.prepare('SELECT content FROM memorial_draft').get().content),
    {...draft,music:[spotify,published,martins]});
  assert.deepEqual(martins,{
    label:'Tupacanaso',
    url:'https://open.spotify.com/playlist/00FPrrye8EgRYng0kHERSU',
    credit:'Made for Marco by his brother, Martin Arango'
  });
  const withBoth=renderMemorial('<!-- playlist -->',after,new Set());
  assert.match(withBoth,/<summary><span class="playlist-name">Tupacanaso<\/span>/);
  assert.match(withBoth,/Made for Marco by his brother, Martin Arango/);
  assert.match(withBoth,/open\.spotify\.com\/embed\/playlist\/00FPrrye8EgRYng0kHERSU/);
  assert.match(withBoth,/Corrdos jamine/);
  assert.equal(await publishMartinsPlaylist(api,'fixture'),false);
});

test('show the lead playlist and collapse subsequent playlists',()=>{
  const draft={...emptyMemorial(),music:[
    {label:'Marco’s playlist',url:'https://music.youtube.com/playlist?list=PLcQi3aqJ2TIdRGigCJ4oHZa8fngxbQ0C-',credit:'Shared by James'},
    {label:'Martin’s playlist',url:'https://open.spotify.com/playlist/00FPrrye8EgRYng0kHERSU',credit:'Made by Martin'}
  ]};
  const html=renderMemorial('<!-- playlist -->',draft,new Set(),{communityPlaylist:'PLsynthetic123456789'});
  assert.ok(html.indexOf('community-playlist')<html.indexOf('playlist-disclosure'));
  assert.match(html,/<article class="memorial-playlist community-playlist">/);
  assert.equal((html.match(/<details class="memorial-playlist playlist-disclosure">/g)||[]).length,2);
  assert.match(html,/<summary><span class="playlist-name">Marco’s playlist<\/span><span class="playlist-credit">Shared by James<\/span><\/summary>/);
  assert.match(html,/data-playlist-track=/);
  assert.match(html,/open\.spotify\.com\/embed\/playlist\/00FPrrye8EgRYng0kHERSU/);
  const withoutCommunity=renderMemorial('<!-- playlist -->',draft,new Set());
  assert.match(withoutCommunity,/<details class="memorial-playlist playlist-disclosure" open><summary><span class="playlist-name">Marco’s playlist/);
  assert.match(withoutCommunity,/<details class="memorial-playlist playlist-disclosure"><summary><span class="playlist-name">Martin’s playlist/);
});
