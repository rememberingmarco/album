const api='https://www.googleapis.com/youtube/v3/';
const tokens=new WeakMap();
const searches=new Map();
const searchTtl=15*60*1000;

export function communityPlaylistId(env){
  const id=env.YOUTUBE_COMMUNITY_PLAYLIST_ID||'';
  return /^PL[A-Za-z0-9_-]{10,78}$/.test(id)&&
    env.YOUTUBE_CLIENT_ID&&env.YOUTUBE_CLIENT_SECRET&&env.YOUTUBE_REFRESH_TOKEN?id:'';
}

class YouTubeError extends Error{
  constructor(status,reason){
    super('YouTube request failed');
    this.code=status===429||['quotaExceeded','dailyLimitExceeded','rateLimitExceeded'].includes(reason)
      ?'youtube_quota':'youtube_unavailable';
  }
}

async function token(env,http){
  const current=tokens.get(env);
  if(current?.expires>Date.now())return current.value;
  const response=await http('https://oauth2.googleapis.com/token',{
    method:'POST',body:new URLSearchParams({grant_type:'refresh_token',client_id:env.YOUTUBE_CLIENT_ID,
      client_secret:env.YOUTUBE_CLIENT_SECRET,refresh_token:env.YOUTUBE_REFRESH_TOKEN}),
    signal:AbortSignal.timeout(10000)
  });
  if(!response.ok)throw new YouTubeError(response.status);
  const result=await response.json();
  if(!result.access_token)throw new YouTubeError(503);
  tokens.set(env,{value:result.access_token,expires:Date.now()+Math.max(0,(Number(result.expires_in)-60)*1000)});
  return result.access_token;
}

async function request(env,http,path,params,body,retry=true){
  const access=await token(env,http);
  const response=await http(api+path+'?'+new URLSearchParams(params),{
    headers:{Authorization:'Bearer '+access,...(body?{'Content-Type':'application/json'}:{})},
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)
  });
  if(response.status===401&&retry){
    tokens.delete(env);
    return request(env,http,path,params,body,false);
  }
  const result=await response.json();
  if(!response.ok)throw new YouTubeError(response.status,result.error?.errors?.[0]?.reason);
  return result;
}

export async function searchCommunitySongs(env,query,http=fetch){
  const key=env.YOUTUBE_CLIENT_ID+':'+query.toLowerCase();
  const hit=searches.get(key);
  if(hit?.until>Date.now())return hit.items;
  const result=await request(env,http,'search',{
    part:'snippet',type:'video',videoEmbeddable:'true',videoCategoryId:'10',safeSearch:'moderate',
    maxResults:'10',q:query,fields:'items(id/videoId,snippet(title,channelTitle))'
  });
  const items=(result.items||[]).flatMap(item=>{
    const id=item.id?.videoId,title=item.snippet?.title,channel=item.snippet?.channelTitle;
    return /^[A-Za-z0-9_-]{11}$/.test(id||'')&&typeof title==='string'&&typeof channel==='string'
      ?[{id,title,channel}]:[];
  });
  if(searches.size>=128)searches.delete(searches.keys().next().value);
  searches.set(key,{until:Date.now()+searchTtl,items});
  return items;
}

export async function appendCommunitySong(env,playlistId,videoId,http=fetch){
  const existing=await request(env,http,'playlistItems',{
    part:'id',playlistId,videoId,maxResults:'1',fields:'items/id'
  });
  if(existing.items?.length)return {duplicate:true};
  await request(env,http,'playlistItems',{part:'snippet',fields:'id'},{
    snippet:{playlistId,resourceId:{kind:'youtube#video',videoId}}
  });
  return {duplicate:false};
}
