import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {emptyMemorial,normalizeMemorial,playlistEmbed} from '../src/memorial.js';

const marcosPlaylist={
  label:'Corrdos jamine',
  url:'https://music.youtube.com/playlist?list=PLcQi3aqJ2TIdRGigCJ4oHZa8fngxbQ0C-',
  credit:'Made by Marco · Shared by James Long'
};
const martinsPlaylist={
  label:'Tupacanaso',
  url:'https://open.spotify.com/playlist/00FPrrye8EgRYng0kHERSU',
  credit:'Made for Marco by his brother, Martin Arango'
};

function withPlaylist(raw,item){
  const player=playlistEmbed(item.url);
  const content=normalizeMemorial(raw);
  const music=[...content.music];
  const index=music.findIndex(entry=>playlistEmbed(entry.url)===player);
  if(index<0)music.push(item);
  else music[index]=item;
  return music;
}

async function publishPlaylist(api,databaseId,migration,item){
  async function query(sql,params=[]){
    const [result]=await api('/d1/database/'+databaseId+'/query','POST',{sql,params});
    assert.ok(result.success,'The playlist update could not be read or saved');
    return result;
  }
  const first=async(sql,params)=> (await query(sql,params)).results[0];
  if(await first('SELECT name FROM archive_migrations WHERE name=?',[migration]))return false;

  // The draft can contain unpublished family edits. Change only the playlist list.
  let draftSaved=false;
  for(let attempt=0;attempt<4;attempt++){
    const row=await first('SELECT content,revision FROM memorial_draft WHERE id=1');
    if(!row){draftSaved=true;break;}
    const content=JSON.parse(row.content),music=withPlaylist(content,item);
    if(JSON.stringify(content.music)===JSON.stringify(music)){draftSaved=true;break;}
    const result=await query('UPDATE memorial_draft SET content=?,revision=revision+1,updated=? WHERE id=1 AND revision=?',
      [JSON.stringify({...content,music}),Date.now(),row.revision]);
    if(result.meta.changes){draftSaved=true;break;}
  }
  assert.ok(draftSaved,'The family draft changed while adding the playlist');

  let published=false;
  for(let attempt=0;attempt<4;attempt++){
    const row=await first('SELECT v.id,v.content FROM memorial_live l JOIN memorial_versions v ON v.id=l.version_id WHERE l.id=1');
    const content=row?JSON.parse(row.content):emptyMemorial(),music=withPlaylist(content,item);
    if(JSON.stringify(content.music)===JSON.stringify(music)){published=true;break;}
    const version=randomUUID();
    await query('INSERT INTO memorial_versions(id,content,created) VALUES(?,?,?)',
      [version,JSON.stringify({...content,music}),Date.now()]);
    const result=await query(`INSERT INTO memorial_live(id,version_id)
      SELECT 1,? WHERE COALESCE((SELECT version_id FROM memorial_live WHERE id=1),'')=?
      ON CONFLICT(id) DO UPDATE SET version_id=excluded.version_id WHERE memorial_live.version_id=?`,
      [version,row?.id||'',row?.id||'']);
    if(result.meta.changes){published=true;break;}
  }
  assert.ok(published,'The public version changed while adding the playlist');
  await query('INSERT OR IGNORE INTO archive_migrations(name) VALUES(?)',[migration]);
  console.log(item.label+' was added to the versioned memorial settings.');
  return true;
}

export const publishMarcosPlaylist=(api,databaseId)=>publishPlaylist(api,databaseId,'2026-12-10-marcos-playlist',marcosPlaylist);
export const publishMartinsPlaylist=(api,databaseId)=>publishPlaylist(api,databaseId,'2026-12-10-martins-playlist',martinsPlaylist);
