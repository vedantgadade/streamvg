import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { lookup } from 'node:dns/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, readdir, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';

const execFileAsync=promisify(execFile);
const app=express();
const rate=new Map();
const relayStore=new Map();
const remoteSessions=new Map();
const REMOTE_TTL=15*60*1000;
const remoteGet=code=>{const item=remoteSessions.get(code);if(!item||item.expires<Date.now()){remoteSessions.delete(code);return null}return item};
const relay=(url,headers={})=>{const token=randomUUID();relayStore.set(token,{url,headers,expires:Date.now()+10*60*1000});return token};
const relayGet=token=>{const x=relayStore.get(token);if(!x||x.expires<Date.now()){relayStore.delete(token);return null}return x};
const allowedOrigin=req=>{const o=String(req.headers.origin||'');return o==='https://streamvg.pages.dev'||/^https:\/\/[a-z0-9-]+\.streamvg\.pages\.dev$/i.test(o)?o:'https://streamvg.pages.dev'};
const RATE_WINDOW=60000;
const RATE_LIMIT=300;
const clientIp=req=>(req.headers['x-forwarded-for']||req.socket.remoteAddress||'unknown').toString().split(',')[0].trim();

const allowApi=(req,res,next)=>{
 const now=Date.now(),ip=clientIp(req),x=rate.get(ip)||{at:now,count:0};
 if(now-x.at>RATE_WINDOW){x.at=now;x.count=0}
 x.count++;rate.set(ip,x);
 if(x.count>RATE_LIMIT)return res.status(429).json({error:'Too many requests. Try again shortly.'});
 res.setHeader('Access-Control-Allow-Origin',allowedOrigin(req));res.setHeader('Vary','Origin');
 res.setHeader('Access-Control-Allow-Methods','GET,OPTIONS');
 res.setHeader('Access-Control-Allow-Headers','Range,Content-Type');
 next();
};
app.use('/api',express.json({limit:'16kb'}));
app.options('/api/*splat',(req,res)=>{res.setHeader('Access-Control-Allow-Origin',allowedOrigin(req));res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type,Range,X-StreamVG-File-Name');res.sendStatus(204)});

const remoteCors=(req,res)=>{res.setHeader('Access-Control-Allow-Origin',allowedOrigin(req));res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Cache-Control','no-store')};
app.post('/api/remote/create',(req,res)=>{remoteCors(req,res);if(remoteSessions.size>500)for(const[k,v]of remoteSessions)if(v.expires<Date.now())remoteSessions.delete(k);const code=randomUUID().replace(/-/g,'');remoteSessions.set(code,{expires:Date.now()+REMOTE_TTL,url:null,pendingUrl:'',status:'waiting',received:false,receivedAt:null,createdAt:Date.now()});res.json({code,expiresIn:REMOTE_TTL/1000})});
app.get('/api/remote/:code/poll',(req,res)=>{remoteCors(req,res);const item=remoteGet(req.params.code);if(!item)return res.status(410).json({error:'This TV connection has expired. Create a new QR code.'});const url=item.url||item.pendingUrl||null;if(url){item.url=null;item.pendingUrl='';item.status='received';item.received=true;item.receivedAt=Date.now()}res.json({url,expiresIn:Math.max(0,Math.floor((item.expires-Date.now())/1000))})});
app.post('/api/remote/:code/play',(req,res)=>{remoteCors(req,res);const item=remoteGet(req.params.code);if(!item)return res.status(410).json({error:'This TV connection has expired. Scan a new QR code.'});const value=String(req.body?.url||'').trim();if(value.length>8192)return res.status(413).json({error:'The video URL is too long.'});try{const parsed=new URL(value);if(!['http:','https:'].includes(parsed.protocol))throw new Error()}catch{return res.status(400).json({error:'Please send a valid http or https video URL.'})}item.url=value;item.pendingUrl='';item.status='sent';item.received=false;item.receivedAt=null;res.json({ok:true,status:'sent'})});
app.get('/api/remote/:code/status',(req,res)=>{remoteCors(req,res);const item=remoteGet(req.params.code);if(!item)return res.status(404).json({error:'TV connection not found or expired.'});res.json({ok:true,status:item.status||'waiting',received:Boolean(item.received),receivedAt:item.receivedAt||null})});


const remoteMediaStore=new Map();
const audioMuxGroups=new Map();
const remoteThumbCache=new Map();
const REMOTE_THUMB_CACHE_MAX=200;
const remoteThumbInFlight=new Map();
let remoteThumbActive=0;
const REMOTE_MEDIA_TTL=30*60*1000;
const isIndexedContainer=name=>/matroska|webm|mp4|mov|m4a|3gp/.test(String(name||''));
const remoteMediaGet=token=>{const item=remoteMediaStore.get(token);if(!item||item.expires<Date.now()){remoteMediaStore.delete(token);return null}item.expires=Date.now()+REMOTE_MEDIA_TTL;return item};
const safeMediaHeaders=input=>{const allowed=new Set(['authorization','cookie','referer','origin','user-agent']);const out={};if(input&&typeof input==='object'&&!Array.isArray(input))for(const[k,v]of Object.entries(input)){if(allowed.has(k.toLowerCase())&&typeof v==='string'&&v.length<=4096&&!/[\r\n]/.test(v))out[k]=v}return out};
const ffmpegHeaderArg=headers=>{const safe=safeMediaHeaders(headers);return Object.entries(safe).map(([k,v])=>k+': '+v+'\r\n').join('')};
const audioFilterFor=channels=>Number(channels)>2?'aresample=async=1:first_pts=0,volume=1.35,alimiter=limit=0.95':'aresample=async=1:first_pts=0';
const logAudioRouteRequest=(req)=>console.log('[AUDIO ROUTE REQUEST]',{method:req.method,path:req.path,query:{track:req.query.track??null,start:req.query.start??null},token:req.params?.token??null});
const blockedHost=async hostname=>{
 const h=hostname.toLowerCase();
 if(h==='localhost'||h.endsWith('.localhost')||h.endsWith('.local')||h.endsWith('.internal'))return true;
 try{
  const addrs=await lookup(h,{all:true});
  return addrs.some(x=>{const ip=x.address;return /^127\./.test(ip)||/^10\./.test(ip)||/^192\.168\./.test(ip)||/^169\.254\./.test(ip)||/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(ip)||ip==='::1'||ip.startsWith('fc')||ip.startsWith('fd')||ip.startsWith('fe80:')});
 }catch{return true}
};

const inspectRemoteMedia=async(target,headers={})=>{
 const u=new URL(target);
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||await blockedHost(u.hostname))throw new Error('This media URL is not allowed.');
 const headerText=ffmpegHeaderArg(headers);
 const runProbe=async(probesize,analyzeduration,timeout)=>{const args=['-v','error','-rw_timeout','15000000','-probesize',probesize,'-analyzeduration',analyzeduration];if(headerText)args.push('-headers',headerText);args.push('-show_streams','-show_format','-show_chapters','-of','json',target);const{stdout}=await execFileAsync('ffprobe',args,{timeout,maxBuffer:20*1024*1024});const data=JSON.parse(stdout||'{}');const chapters=(Array.isArray(data.chapters)?data.chapters:[]).map((c,i)=>({id:c.id??i,start:Number(c.start_time??c.start??0),end:Number(c.end_time??c.end??0),title:String(c.tags?.title||c.title||'')})).filter(c=>Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.end>c.start);return {streams:Array.isArray(data.streams)?data.streams:[],format:data.format||{},chapters}};
 let probe=await runProbe('1M','1000000',20000);
 const hasVideo=probe.streams.some(x=>x.codec_type==='video'),hasAudio=probe.streams.some(x=>x.codec_type==='audio');
 if(!hasVideo||!hasAudio)probe=await runProbe('20M','20000000',60000);
 return probe;
};
app.post('/api/remote-media-session',async(req,res)=>{
 logAudioRouteRequest(req);
 remoteCors(req,res);
 try{
  const target=String(req.body?.url||'').trim();
  if(!target||target.length>8192)return res.status(400).json({error:'A valid media URL is required.'});
  const headers=safeMediaHeaders(req.body?.headers);const probe=await inspectRemoteMedia(target,headers);const streams=probe.streams;
  if(!streams.length)return res.status(422).json({error:'No media streams were found.'});
  const token=randomUUID();
  remoteMediaStore.set(token,{url:target,headers,streams,formatName:String(probe.format?.format_name||'').toLowerCase(),expires:Date.now()+REMOTE_MEDIA_TTL});
  const publicStreams=streams.filter(x=>['video','audio','subtitle'].includes(x.codec_type)).map(x=>({index:x.index,codec_type:x.codec_type,codec_name:x.codec_name||'',width:x.width||0,height:x.height||0,bit_rate:x.bit_rate||'',profile:x.profile||'',language:x.tags?.language||x.tags?.language_ietf||'',title:x.tags?.title||x.tags?.handler_name||'',channels:x.channels||0,channel_layout:x.channel_layout||'',sample_rate:x.sample_rate||'',bitrate:x.bit_rate||'',codec_long_name:x.codec_long_name||''}));
  res.json({token,expiresIn:REMOTE_MEDIA_TTL/1000,streams:publicStreams,chapters:probe.chapters||[],format:{duration:probe.format.duration||'',bit_rate:probe.format.bit_rate||'',format_name:probe.format.format_name||''}});
 }catch(err){
  const message=String(err?.message||'Could not inspect this media URL');
  console.error('[REMOTE MEDIA SESSION ERROR]',err?.stack||String(err));
  res.status(422).json({error:message.includes('not allowed')?message:'Could not read tracks from this URL. The link may have expired or the server may not support this source.'});
 }
});
app.get('/api/remote-thumb',async(req,res)=>{
 remoteCors(req,res);
 const target=String(req.query.url||'').trim();
 if(!target||target.length>8192)return res.status(400).json({error:'A valid media URL is required.'});
 let parsed;try{parsed=new URL(target)}catch{return res.status(400).json({error:'Invalid media URL.'})}
 if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password||await blockedHost(parsed.hostname))return res.status(400).json({error:'This media URL is not allowed.'});
 const rawTime=Number(req.query.t??0);
 if(!Number.isFinite(rawTime)||rawTime<0||rawTime>86400)return res.status(400).json({error:'Invalid thumbnail time.'});
 const clampedSec=Math.max(0,Math.min(rawTime,86400)),key=target+'|'+Math.round(clampedSec);
 const sendJpeg=buf=>{if(res.destroyed||res.writableEnded)return;res.status(200);res.setHeader('Content-Type','image/jpeg');res.setHeader('Cache-Control','public, max-age=3600');res.end(buf)};
 const cached=remoteThumbCache.get(key);
 if(cached){remoteThumbCache.delete(key);remoteThumbCache.set(key,cached);return sendJpeg(cached)}
 let extraction=remoteThumbInFlight.get(key);
 if(!extraction){
  if(remoteThumbActive>=5)return res.status(503).json({error:'Thumbnail workers are busy. Try again shortly.'});
  remoteThumbActive++;
  const args=['-hide_banner','-loglevel','error','-reconnect','1','-reconnect_streamed','1','-reconnect_delay_max','2','-fflags','+fastseek+nobuffer','-probesize','1000000','-analyzeduration','1000000','-noaccurate_seek','-skip_frame','nokey','-ss',String(clampedSec),'-i',target,'-map','0:v:0','-an','-sn','-dn','-frames:v','1','-vf','scale=220:-2:flags=fast_bilinear','-q:v','9','-threads','2','-f','image2pipe','-vcodec','mjpeg','pipe:1'];
  extraction=new Promise((resolve,reject)=>{
   const ff=spawn('ffmpeg',args,{stdio:['ignore','pipe','ignore']});
   const chunks=[];let total=0,settled=false;
   const finish=(error,buf)=>{if(settled)return;settled=true;clearTimeout(timeout);remoteThumbActive=Math.max(0,remoteThumbActive-1);if(error)reject(error);else resolve(buf)};
   const timeout=setTimeout(()=>{if(ff.exitCode===null&&!ff.killed)ff.kill('SIGKILL');finish(Object.assign(new Error('Thumbnail extraction timed out.'),{status:504}))},10000);
   ff.stdout.on('data',chunk=>{if(settled)return;total+=chunk.length;if(total>2*1024*1024){if(ff.exitCode===null&&!ff.killed)ff.kill('SIGKILL');finish(Object.assign(new Error('Thumbnail is too large.'),{status:502}));return}chunks.push(chunk)});
   ff.once('error',()=>finish(Object.assign(new Error('Thumbnail extraction failed.'),{status:502})));
   ff.once('close',code=>{if(settled)return;const buf=Buffer.concat(chunks);if(code!==0||buf.length<=500){finish(Object.assign(new Error('Could not extract a valid scene thumbnail.'),{status:502}));return}finish(null,buf)});
  });
  remoteThumbInFlight.set(key,extraction);
  extraction.then(buf=>{
   remoteThumbCache.set(key,buf);
   while(remoteThumbCache.size>REMOTE_THUMB_CACHE_MAX)remoteThumbCache.delete(remoteThumbCache.keys().next().value);
  }).catch(()=>{}).finally(()=>{if(remoteThumbInFlight.get(key)===extraction)remoteThumbInFlight.delete(key)});
 }
 try{const buf=await extraction;sendJpeg(buf)}catch(error){if(!res.headersSent&&!res.destroyed)res.status(error?.status||502).json({error:error?.message||'Thumbnail extraction failed.'})}
});
app.get('/api/remote-audio-quick',async(req,res)=>{
 remoteCors(req,res);
 const now=Date.now(),ip=clientIp(req),entry=rate.get(ip)||{at:now,count:0};
 if(now-entry.at>RATE_WINDOW){entry.at=now;entry.count=0}
 entry.count++;rate.set(ip,entry);
 if(entry.count>RATE_LIMIT)return res.status(429).json({error:'Too many requests. Try again shortly.'});
 const target=String(req.query.url||'').trim();
 if(!target||target.length>8192)return res.status(400).json({error:'A valid media URL is required.'});
 let u;try{u=new URL(target)}catch{return res.status(400).json({error:'Invalid media URL.'})}
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||await blockedHost(u.hostname))return res.status(400).json({error:'This media URL is not allowed.'});
 const trackRaw=req.query.track===undefined?0:Number(req.query.track),startRaw=req.query.start===undefined?0:Number(req.query.start);
 if(!Number.isInteger(trackRaw)||trackRaw<0||trackRaw>15||!Number.isFinite(startRaw)||startRaw<0||startRaw>86400)return res.status(400).json({error:'Invalid audio track or start time.'});
 const track=trackRaw,start=startRaw;
 const args=['-hide_banner','-loglevel','warning','-rw_timeout','20000000','-reconnect','1','-reconnect_streamed','1','-reconnect_delay_max','5','-fflags','+nobuffer+discardcorrupt+genpts','-flags','+low_delay','-max_delay','0','-probesize','512k','-analyzeduration','500000'];
 if(start>0)args.push('-accurate_seek','-ss',start.toFixed(3));
 args.push('-i',target,'-map','0:a:'+track,'-vn','-sn','-dn','-af','aresample=async=1:first_pts=0,volume=1.25,alimiter=limit=0.95','-c:a','aac','-aac_coder','fast','-profile:a','aac_low','-ac','2','-ar','48000','-b:a','192k','-flush_packets','1','-f','adts','pipe:1');
 const ff=spawn('ffmpeg',args,{stdio:['ignore','pipe','pipe']});
 ff.stderr.on('data',chunk=>{for(const line of chunk.toString().split(/\r?\n/)){const value=line.trim();if(value)console.error('[FFMPEG QUICK]',value)}});
 ff.on('error',err=>{console.error('[FFMPEG QUICK] spawn error',err.stack||String(err));if(!res.headersSent)res.status(502).end('Audio extraction failed');else res.destroy(err)});
 res.status(200);res.setHeader('Content-Type','audio/aac');res.setHeader('Cache-Control','no-store');res.setHeader('X-Accel-Buffering','no');res.setHeader('X-StreamVG-Audio-Track',String(track));res.setHeader('X-StreamVG-Audio-Start',String(start));res.flushHeaders();ff.stdout.pipe(res);
 const stop=()=>{if(ff.exitCode===null&&!ff.killed)ff.kill('SIGKILL')};req.once('aborted',stop);res.once('close',()=>{if(!res.writableEnded)stop()});
});
app.get('/api/remote-audio/:token',async(req,res)=>{
 logAudioRouteRequest(req);remoteCors(req,res);
 const item=remoteMediaGet(req.params.token);
 if(!item)return res.status(410).json({error:'Remote media session expired. Load the video again.'});
 const track=Number(req.query.track??-1),audio=item.streams.filter(x=>x.codec_type==='audio');
 if(!Number.isInteger(track)||track<0||track>=audio.length)return res.status(400).json({error:'Invalid audio track.'});
 const startRaw=Number(req.query.start??0),start=Number.isFinite(startRaw)?Math.max(0,Math.min(startRaw,86400)):0;
 const groupId=String(req.query.g||''),pairRaw=String(req.query.pair||'');
 const pair=pairRaw.split(',').map(x=>Number(x));
 const shared=/^[a-zA-Z0-9-]{1,64}$/.test(groupId)&&pair.length===2&&pair.every(x=>Number.isInteger(x)&&x>=0&&x<audio.length)&&pair[0]!==pair[1]&&pair.includes(track);
 const sendHeaders=()=>{res.status(200);res.setHeader('Content-Type','audio/aac');res.setHeader('Cache-Control','no-store');res.setHeader('X-Accel-Buffering','no');res.setHeader('X-StreamVG-Audio-Track',String(track));res.setHeader('X-StreamVG-Audio-Start',String(start));res.flushHeaders()};
 if(shared){
  const key=req.params.token+':'+groupId;let group=audioMuxGroups.get(key);
  if(!group){
   const [t0,t1]=pair,headerText=ffmpegHeaderArg(item.headers);
   const args=['-hide_banner','-loglevel','warning','-rw_timeout','20000000','-reconnect','1','-reconnect_streamed','1','-reconnect_delay_max','5','-fflags','+nobuffer+discardcorrupt+genpts','-flags','+low_delay','-max_delay','0'];
   const indexed=isIndexedContainer(item.formatName);if(indexed)args.push('-probesize','128k','-analyzeduration','200000');else args.push('-probesize','5M','-analyzeduration','5000000');
   if(headerText)args.push('-headers',headerText);if(start>0)args.push('-accurate_seek','-ss',start.toFixed(3));if(indexed)args.push('-seekable','1');
   args.push('-i',item.url,'-map','0:'+String(audio[t0].index),'-vn','-sn','-dn','-af',audioFilterFor(audio[t0].channels),'-c:a','aac','-aac_coder','fast','-profile:a','aac_low','-ac','2','-ar','48000','-b:a','192k','-flush_packets','1','-f','adts','pipe:1','-map','0:'+String(audio[t1].index),'-vn','-sn','-dn','-af',audioFilterFor(audio[t1].channels),'-c:a','aac','-aac_coder','fast','-profile:a','aac_low','-ac','2','-ar','48000','-b:a','192k','-flush_packets','1','-f','adts','pipe:3');
   const ff=spawn('ffmpeg',args,{stdio:['ignore','pipe','pipe','pipe']});
   group={ff,slots:new Map(),activeClients:0,attachTimer:null,timerElapsed:false,visited:new Set(),closed:false};
   const cleanup=()=>{if(group.closed)return;group.closed=true;clearTimeout(group.attachTimer);for(const slot of group.slots.values())clearTimeout(slot.drainTimer);if(audioMuxGroups.get(key)===group)audioMuxGroups.delete(key)};
   group.maybeKill=()=>{if(group.activeClients===0&&(group.timerElapsed||group.visited.size===2)){if(ff.exitCode===null&&!ff.killed)ff.kill('SIGKILL');cleanup()}};
   for(const [idx,pipe] of [[t0,ff.stdout],[t1,ff.stdio[3]]]){
    const slot={res:null,buffer:[],bufferedBytes:0,ended:false,discarded:false,draining:false,drainTimer:null};group.slots.set(idx,slot);
    pipe.on('data',chunk=>{
     if(slot.res&&!slot.res.writableEnded){
      const response=slot.res;
      if(!response.write(chunk)){
       slot.draining=true;
       pipe.pause();
       response.once('drain',()=>{
        if(slot.res===response){
         clearTimeout(slot.drainTimer);slot.drainTimer=null;slot.draining=false;pipe.resume();
        }
       });
       if(idx===t1){
        clearTimeout(slot.drainTimer);
        slot.drainTimer=setTimeout(()=>{
         if(slot.res===response&&slot.draining&&!group.slots.get(t0)?.draining){
          try{response.end()}catch{}
          slot.res=null;slot.discarded=true;slot.draining=false;slot.drainTimer=null;
          pipe.resume();
         }
        },2500);
       }
      }
     }else if(!slot.discarded){
      slot.buffer.push(chunk);slot.bufferedBytes+=chunk.length;
      if(slot.bufferedBytes>512*1024){slot.buffer=[];slot.bufferedBytes=0;slot.discarded=true}
     }
    });
    pipe.on('end',()=>{slot.ended=true;if(slot.res&&!slot.res.writableEnded)slot.res.end()});
   }
   ff.stderr.on('data',chunk=>{for(const line of chunk.toString().split(/\r?\n/)){const v=line.trim();if(v)console.error('[FFMPEG MUX]',v)}});
   ff.on('close',(code,signal)=>{console.log('[FFMPEG MUX EXIT]',{key,code,signal});cleanup()});
   ff.on('error',err=>{console.error('[FFMPEG MUX ERROR]',err.stack||String(err));cleanup();for(const slot of group.slots.values())if(slot.res&&!slot.res.writableEnded)slot.res.destroy(err)});
   group.attachTimer=setTimeout(()=>{group.timerElapsed=true;for(const slot of group.slots.values())if(!slot.res){slot.buffer=[];slot.bufferedBytes=0;slot.discarded=true}group.maybeKill()},4500);
   audioMuxGroups.set(key,group);
  }
  const slot=group.slots.get(track);if(!slot)return res.status(400).json({error:'Invalid audio track for shared group.'});
  if(slot.res&&!slot.res.writableEnded)slot.res.end();
  sendHeaders();slot.res=res;slot.draining=false;group.visited.add(track);group.activeClients++;
  for(const chunk of slot.buffer)if(!res.writableEnded)res.write(chunk);slot.buffer=[];slot.bufferedBytes=0;slot.discarded=false;if(slot.ended)res.end();
  let detached=false;const detach=()=>{if(detached)return;detached=true;clearTimeout(slot.drainTimer);slot.drainTimer=null;if(slot.res===res)slot.res=null;slot.discarded=true;group.activeClients=Math.max(0,group.activeClients-1);group.maybeKill()};
  req.once('aborted',detach);res.once('close',detach);return;
 }
 const stream=audio[track],indexed=isIndexedContainer(item.formatName),ffArgs=['-hide_banner','-loglevel','warning','-rw_timeout','20000000','-reconnect','1','-reconnect_streamed','1','-reconnect_delay_max','5','-fflags','+nobuffer+discardcorrupt+genpts','-flags','+low_delay','-max_delay','0','-probesize',indexed?'128k':'512k','-analyzeduration',indexed?'200000':'500000'];
 const headerText=ffmpegHeaderArg(item.headers);if(headerText)ffArgs.push('-headers',headerText);if(start>0)ffArgs.push('-accurate_seek','-ss',start.toFixed(3));if(indexed)ffArgs.push('-seekable','1');
 ffArgs.push('-i',item.url,'-map','0:'+String(stream.index),'-vn','-sn','-dn','-af',audioFilterFor(stream.channels),'-c:a','aac','-aac_coder','fast','-profile:a','aac_low','-ac','2','-ar','48000','-b:a','192k','-flush_packets','1','-f','adts','pipe:1');
 const ff=spawn('ffmpeg',ffArgs,{stdio:['ignore','pipe','pipe']});
 ff.stderr.on('data',chunk=>{for(const line of chunk.toString().split(/\r?\n/)){const v=line.trim();if(v)console.error('[FFMPEG]',v)}});
 ff.on('error',err=>{console.error('[FFMPEG SPAWN ERROR]',err.stack||err);if(!res.headersSent)res.status(502).end('Audio extraction failed');else res.destroy(err)});
 ff.on('close',(code,signal)=>console.log('[FFMPEG EXIT]',{code,signal}));sendHeaders();ff.stdout.pipe(res);
 const stop=()=>{if(ff.exitCode===null&&!ff.killed)ff.kill('SIGKILL')};req.once('aborted',stop);res.once('close',()=>{if(!res.writableEnded)stop()});
});
app.get('/api/remote-remux/:token',async(req,res)=>{
 remoteCors(req,res);
 const item=remoteMediaGet(req.params.token);
 if(!item)return res.status(410).json({error:'Remote media session expired. Load the video again.'});
 const videos=item.streams.filter(x=>x.codec_type==='video'),audio=item.streams.filter(x=>x.codec_type==='audio');
 const vStream=videos[0];
 if(!vStream)return res.status(422).send('No video stream was found.');
 const requestedTrack=Number(req.query.track??0),track=Number.isInteger(requestedTrack)&&requestedTrack>=0&&requestedTrack<audio.length?requestedTrack:0;
 const start=Math.max(0,Math.min(Number(req.query.start??0)||0,86400));
 const indexed=isIndexedContainer(item.formatName),headerText=ffmpegHeaderArg(item.headers);
 const ffArgs=['-hide_banner','-loglevel','warning','-rw_timeout','20000000','-reconnect','1','-reconnect_streamed','1','-reconnect_delay_max','5','-fflags','+genpts+discardcorrupt','-seekable','1'];
 if(indexed)ffArgs.push('-probesize','256k','-analyzeduration','500000');else ffArgs.push('-probesize','5M','-analyzeduration','5000000');
 if(headerText)ffArgs.push('-headers',headerText);
 if(start>0)ffArgs.push('-ss',start.toFixed(3));
 ffArgs.push('-i',item.url,'-map','0:'+String(vStream.index),'-c:v','copy');
 if(['hevc','h265'].includes(String(vStream.codec_name||'').toLowerCase()))ffArgs.push('-tag:v','hvc1');
 if(audio.length){
  const stream=audio[track];
  ffArgs.push('-map','0:'+String(stream.index),'-af',audioFilterFor(stream.channels),'-c:a','aac','-aac_coder','fast','-profile:a','aac_low','-ac','2','-ar','48000','-b:a','192k');
 }
 ffArgs.push('-sn','-dn','-movflags','frag_keyframe+empty_moov+default_base_moof','-f','mp4','pipe:1');
 const ff=spawn('ffmpeg',ffArgs,{stdio:['ignore','pipe','pipe']});
 ff.stderr.on('data',chunk=>{for(const line of chunk.toString().split(/\r?\n/)){const value=line.trim();if(value)console.error('[FFMPEG TV REMUX]',value)}});
 ff.on('error',err=>{console.error('[FFMPEG TV REMUX ERROR]',err.stack||String(err));if(!res.headersSent)res.status(502).end('TV remux could not start.');else res.destroy(err)});
 ff.on('close',(code,signal)=>console.log('[FFMPEG TV REMUX EXIT]',{code,signal,token:req.params.token}));
 res.status(200);res.setHeader('Content-Type','video/mp4');res.setHeader('Cache-Control','no-store');res.setHeader('X-Accel-Buffering','no');res.flushHeaders();
 ff.stdout.pipe(res);
 const stop=()=>{if(ff.exitCode===null&&!ff.killed)ff.kill('SIGKILL')};
 req.once('aborted',stop);res.once('close',()=>{if(!res.writableEnded)stop()});
});
app.get('/api/remote-subtitle/:token/:track',(req,res)=>{
 remoteCors(req,res);
 const item=remoteMediaGet(req.params.token);
 if(!item)return res.status(410).send('Remote media session expired.');
 const track=Number(req.params.track),subs=item.streams.filter(x=>x.codec_type==='subtitle');
 if(!Number.isInteger(track)||track<0||track>=subs.length)return res.status(400).send('Invalid subtitle track.');
 const stream=subs[track],codec=String(stream.codec_name||'').toLowerCase();
 const textCodecs=new Set(['subrip','ass','ssa','mov_text','webvtt','text','ttml','srt']);
 if(!textCodecs.has(codec))return res.status(415).send('This subtitle is image-based and cannot be shown as text.');
 const startRaw=Number(req.query.start??0);
 const start=Number.isFinite(startRaw)?Math.max(0,Math.min(startRaw,24*60*60)):0;
 const headerText=ffmpegHeaderArg(item.headers);
 const ffArgs=['-hide_banner','-loglevel','warning','-rw_timeout','30000000','-reconnect','1','-reconnect_streamed','1','-reconnect_delay_max','5','-fflags','+nobuffer+discardcorrupt+genpts','-err_detect','ignore_err'];
 if(isIndexedContainer(item.formatName))ffArgs.push('-probesize','128k','-analyzeduration','200000');else ffArgs.push('-probesize','20M','-analyzeduration','20000000');
 if(start>0)ffArgs.push('-copyts');
 if(headerText)ffArgs.push('-headers',headerText);
 if(start>0)ffArgs.push('-ss',start.toFixed(3));
 if(isIndexedContainer(item.formatName))ffArgs.push('-seekable','1');
 const durRaw=Number(req.query.duration??0),dur=Number.isFinite(durRaw)&&durRaw>0?Math.min(durRaw,600):0;
 ffArgs.push('-i',item.url);if(dur>0){if(start>0)ffArgs.push('-to',(start+dur).toFixed(3));else ffArgs.push('-t',dur.toFixed(3));}
 ffArgs.push('-map','0:'+String(stream.index),'-vn','-an','-dn','-c:s','webvtt','-f','webvtt','-flush_packets','1','pipe:1');
 const ff=spawn('ffmpeg',ffArgs,{stdio:['ignore','pipe','pipe']});
 let started=false,pending='',stderrBuf='',sentHeader=false;
 const keepalive=setInterval(()=>{if(sentHeader&&pending===''&&!res.writableEnded)res.write('NOTE keepalive\n\n')},15000);
 const cleanup=()=>clearInterval(keepalive);
 const stop=()=>{cleanup();if(ff.exitCode===null&&!ff.killed)ff.kill('SIGKILL')};
 const flushComplete=()=>{const boundary=pending.lastIndexOf('\n\n');if(boundary<0)return;const ready=pending.slice(0,boundary+2);pending=pending.slice(boundary+2);if(ready){if(ready.includes('WEBVTT'))sentHeader=true;res.write(ready)}};
 ff.stdout.on('data',chunk=>{
  if(!started){started=true;res.status(200);res.setHeader('Content-Type','text/vtt; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Accel-Buffering','no');res.flushHeaders()}
  pending+=chunk.toString('utf8').replace(/\r\n/g,'\n');flushComplete();
 });
 ff.stderr.on('data',chunk=>{const value=chunk.toString();stderrBuf=(stderrBuf+value).slice(-4000);for(const line of value.split(/\r?\n/)){const trimmed=line.trim();if(trimmed)console.error('[FFMPEG SUB]',trimmed)}});
 ff.on('error',err=>{console.error('[FFMPEG SUB] spawn error',err.stack||err);stop();if(!res.headersSent)res.status(502).send('Could not start subtitle conversion.');else if(!res.writableEnded)res.destroy(err)});
 ff.on('close',code=>{
  cleanup();
  if(!started){
   console.error(JSON.stringify({event:'remote-subtitle-error',token:req.params.token,track,codec,code,stderr:stderrBuf.slice(-1200)}));
   if(!res.headersSent){let message='Could not convert this subtitle track.';if(/403|forbidden/i.test(stderrBuf))message='Source link expired or denied subtitle access (403).';else if(/matches no streams/i.test(stderrBuf))message='Subtitle stream index was not found in the file.';else if(/timed out|timeout/i.test(stderrBuf))message='Timed out reading subtitles from the source URL.';res.status(422).send(message)}
   return;
  }
  if(pending){res.write(pending);pending=''}if(!res.writableEnded)res.end();
 });
 req.once('aborted',stop);res.once('close',()=>{if(!res.writableEnded)stop()});
});

const localMediaStore=new Map();
const LOCAL_MEDIA_TTL=8*60*60*1000;
const LOCAL_MEDIA_DIR='/tmp/streamvg-local';
const LOCAL_MEDIA_MAX=8*1024*1024*1024;

const localMediaCleanup=async token=>{
 const item=localMediaStore.get(token);
 if(!item)return;
 localMediaStore.delete(token);
 try{await unlink(item.path)}catch{}
};

app.post('/api/local-session',async(req,res)=>{
 logAudioRouteRequest(req);
 res.setHeader('Access-Control-Allow-Origin',allowedOrigin(req));res.setHeader('Vary','Origin');
 res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
 res.setHeader('Access-Control-Allow-Headers','Content-Type');
 const declared=Number(req.headers['content-length']||0);
 if(declared>LOCAL_MEDIA_MAX)return res.status(413).json({error:'Local file is too large for the server media engine.'});
 const token=randomUUID(),filePath=path.join(LOCAL_MEDIA_DIR,token+'.media');
 let bytes=0,tooLarge=false;
 const onData=chunk=>{bytes+=chunk.length;if(bytes>LOCAL_MEDIA_MAX){tooLarge=true;req.destroy(new Error('Local file exceeds the 8 GB server limit.'))}};
 req.on('data',onData);
 try{
  await mkdir(LOCAL_MEDIA_DIR,{recursive:true});
  await pipeline(req,createWriteStream(filePath));
  req.off('data',onData);
  if(tooLarge)throw new Error('Local file exceeds the 8 GB server limit.');
  console.log(JSON.stringify({event:'local-media-upload-complete',token,size:bytes}));
  const{stdout,stderr}=await execFileAsync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',filePath],{timeout:120000,maxBuffer:20*1024*1024});
  if(stderr)console.log(JSON.stringify({event:'local-media-probe-stderr',token,stderr:String(stderr).slice(-4000)}));
  const probe=JSON.parse(stdout||'{}');
  const streams=Array.isArray(probe.streams)?probe.streams:[];
  const audio=streams.filter(x=>x.codec_type==='audio').map((x,i)=>({i,index:x.index,codec:x.codec_name||'',codecLong:x.codec_long_name||'',language:x.tags?.language||x.tags?.language_ietf||'',title:x.tags?.title||x.tags?.handler_name||('Audio '+(i+1)),channels:x.channels||0,channelLayout:x.channel_layout||'',sampleRate:x.sample_rate||'',bitrate:x.bit_rate||''}));
  console.log(JSON.stringify({event:'local-media-audio-codecs',token,size:bytes,audio}));
  if(!audio.length){await unlink(filePath).catch(()=>{});return res.status(422).json({error:'No audio stream found in local media.',streams})}
  localMediaStore.set(token,{path:filePath,streams,expires:Date.now()+LOCAL_MEDIA_TTL});
  res.json({token,size:bytes,streams});
 }catch(err){
  req.off('data',onData);
  await unlink(filePath).catch(()=>{});
  console.error('[LOCAL MEDIA SESSION ERROR]',err?.stack||String(err));
  if(!res.headersSent)res.status(500).json({error:String(err?.message||'Local media session failed')});
 }
});

app.get('/api/local-subtitle/:token/:track',async(req,res)=>{
 res.setHeader('Access-Control-Allow-Origin',allowedOrigin(req));res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','GET,OPTIONS');res.setHeader('Cache-Control','no-store');
 const item=localMediaStore.get(req.params.token);
 if(!item||item.expires<Date.now()){if(item)await localMediaCleanup(req.params.token);return res.status(410).send('Local media session expired.')}
 item.expires=Date.now()+LOCAL_MEDIA_TTL;
 const track=Number(req.params.track),subs=item.streams.filter(x=>x.codec_type==='subtitle');
 if(!Number.isInteger(track)||track<0||track>=subs.length)return res.status(400).send('Invalid subtitle track.');
 const stream=subs[track],codec=String(stream.codec_name||'').toLowerCase();
 const textCodecs=new Set(['subrip','ass','ssa','mov_text','webvtt','text','ttml','srt']);
 if(!textCodecs.has(codec))return res.status(415).send('This subtitle is image-based (PGS/VobSub) or unsupported; text conversion is not available.');
 try{
  const{stdout}=await execFileAsync('ffmpeg',['-hide_banner','-loglevel','warning','-i',item.path,'-map','0:'+String(stream.index),'-c:s','webvtt','-f','webvtt','pipe:1'],{timeout:120000,maxBuffer:12*1024*1024,encoding:'buffer'});
  res.status(200);res.setHeader('Content-Type','text/vtt; charset=utf-8');res.send(stdout);
 }catch(err){console.error(JSON.stringify({event:'local-subtitle-error',token:req.params.token,track,codec,error:String(err?.message||err).slice(0,1200)}));res.status(422).send('Could not convert this subtitle track.')}
});
app.get('/api/local-audio/:token',async(req,res)=>{
 logAudioRouteRequest(req);
 res.setHeader('Access-Control-Allow-Origin',allowedOrigin(req));res.setHeader('Vary','Origin');
 res.setHeader('Access-Control-Allow-Methods','GET,OPTIONS');
 const item=localMediaStore.get(req.params.token);
 if(!item||item.expires<Date.now()){if(item)await localMediaCleanup(req.params.token);return res.status(410).json({error:'Local media session expired.'})}
 item.expires=Date.now()+LOCAL_MEDIA_TTL;
 const track=Number(req.query.track??0);
 const audio=item.streams.filter(x=>x.codec_type==='audio');
 if(!Number.isInteger(track)||track<0||track>=audio.length)return res.status(400).json({error:'Invalid audio track.'});
 const stream=audio[track],codec=String(stream.codec_name||'');
 const startRaw=Number(req.query.start??0),start=Number.isFinite(startRaw)?Math.max(0,Math.min(startRaw,24*60*60)):0;
 console.log(JSON.stringify({event:'local-audio-extraction-start',token:req.params.token,track,codec,start}));
 const ffArgs=['-hide_banner','-loglevel','warning'];
 if(start>0)ffArgs.push('-accurate_seek','-ss',start.toFixed(3));
 ffArgs.push('-i',item.path,'-map','0:a:'+track,'-vn','-sn','-dn','-af',audioFilterFor(stream.channels),'-c:a','aac','-profile:a','aac_low','-ac','2','-ar','48000','-b:a','192k','-f','adts','pipe:1');
 console.log('[FFMPEG ARGS]',ffArgs);
 const ff=spawn('ffmpeg',ffArgs,{stdio:['ignore','pipe','pipe']});
 ff.stderr.on('data',chunk=>{for(const line of chunk.toString().split(/\r?\n/)){const trimmed=line.trim();if(trimmed)console.error('[FFMPEG]',trimmed)}});
 ff.on('close',(code,signal)=>console.log('[FFMPEG EXIT]',{code,signal}));
 ff.on('error',err=>{console.error('[FFMPEG SPAWN ERROR]',err.stack||err);if(!res.headersSent)res.status(500).json({error:String(err?.message||'FFmpeg could not start')});else res.destroy(err)});
 res.statusCode=200;
 res.setHeader('Content-Type','audio/aac');
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-StreamVG-Audio-Codec',codec);
 res.setHeader('X-StreamVG-Audio-Track',String(track));
 res.flushHeaders();ff.stdout.pipe(res);
 const stopFfmpeg=()=>{if(ff.exitCode===null&&!ff.killed)ff.kill('SIGKILL')};req.once('aborted',stopFfmpeg);res.once('close',()=>{if(!res.writableEnded)stopFfmpeg()});
});

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','dist');

const teraHosts=['terabox.com','terabox.app','teraboxshare.com','teraboxlink.com','teraboxurl.com','teraboxapp.com','terabox.club','terabox.link','teraboxfree.com','terafileshare.com','terasharefile.com','terasharelink.com','terashareus.com','1024terabox.com','1024tera.com','1024-terabox.com','tera1024box.com','momerybox.com','bestclouddrive.com','4funbox.in','4funbox.com','mirrobox.com','nephobox.com','pebibox.com','fancybox.in','gibibox.com','tibibox.com'];
const isTeraHost=h=>{const x=String(h||'').toLowerCase().replace(/^www\./,'');return teraHosts.includes(x)||x.includes('terabox')||x.includes('terafileshare')||x.includes('terashare')};
const TERABOX_NDUS=String(process.env.TERABOX_NDUS||'').trim();
const teraAuthHeaders=()=>TERABOX_NDUS?{cookie:'ndus='+TERABOX_NDUS}:{};

const runUniversalExtractor=async target=>{
 try{
  const ytArgs=['--dump-single-json','--no-playlist','--no-warnings','--skip-download','--no-js-runtimes','--js-runtimes','node','--remote-components','ejs:github','-f','best[ext=mp4][acodec!=none][vcodec!=none]/best[acodec!=none][vcodec!=none]/best',target];
  const{stdout}=await execFileAsync('yt-dlp',ytArgs,{timeout:25000,maxBuffer:20*1024*1024});
  const d=JSON.parse(stdout),formats=Array.isArray(d.formats)?d.formats:[];
  const usable=formats.filter(x=>x?.url&&x.vcodec&&x.vcodec!=='none').sort((a,b)=>(b.height||0)-(a.height||0)||(b.tbr||0)-(a.tbr||0));
  const best=usable[0];
  if(best?.url)return{kind:'media',url:best.url,headers:{...(d.http_headers||{}),...(best.http_headers||{})},candidates:usable.slice(0,20).map(x=>({url:x.url,width:x.width,height:x.height,bitrate:x.tbr,codec:x.vcodec})),title:d.title||'',width:best.width,height:best.height,codec:best.vcodec,source:'universal-extractor'};
  if(d.url)return{kind:'media',url:d.url,headers:d.http_headers||{},title:d.title||'',width:d.width,height:d.height,codec:d.vcodec||'',source:'universal-extractor'};
  return null;
 }catch{return null}
};

const resolveTeraExternal=async target=>{
 const auth=teraAuthHeaders();
 const log=(stage,extra={})=>console.log(JSON.stringify({event:'terabox-resolve',stage,target:target.replace(/([?&](?:ndus|cookie|token|key)=)[^&]*/gi,'$1[redacted]'),hasNduCookie:Boolean(TERABOX_NDUS),...extra}));
 const candidates=[target];
 try{
  const page=await fetch(target,{redirect:'follow',headers:{'user-agent':'Mozilla/5.0 StreamVG Resolver',...auth},signal:AbortSignal.timeout(8000)});
   log('share-page',{status:page.status,finalUrl:page.url,ok:page.ok});
  if(page.ok){
   if(page.url&&page.url!==target)candidates.push(page.url);
   const html=(await page.text()).slice(0,1000000);
   for(const m of html.matchAll(/<(?:link|meta)[^>]+(?:rel|property)\s*=\s*["'](?:canonical|og:url)["'][^>]+(?:href|content)\s*=\s*["']([^"']+)["']/gi)){
    try{candidates.push(new URL(m[1],page.url).href)}catch{}
   }
  }
 }catch{}
 try{
  const u=new URL(target),parts=u.pathname.split('/').filter(Boolean),raw=parts[parts.length-1]||u.searchParams.get('surl');
  if(raw){
   const code=raw.startsWith('1')?raw.slice(1):raw;
   candidates.push('https://www.terabox.app/sharing/link?surl='+encodeURIComponent(code));
   candidates.push('https://terabox.com/sharing/link?surl='+encodeURIComponent(code));
   candidates.push('https://1024terabox.com/sharing/link?surl='+encodeURIComponent(code));
  }
 }catch{}
 const seen=new Set();
 for(const candidate of candidates){
  if(!candidate||seen.has(candidate))continue;seen.add(candidate);
  try{
   const form=new FormData();
   form.append('url',candidate);
   form.append('key','iTeraPlay2025');
   const r=await fetch('https://iteraplay.com/api/play.php',{method:'POST',body:form,headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/154 Safari/537.36'},signal:AbortSignal.timeout(30000)});
   log('iteraplay',{candidate,status:r.status,ok:r.ok});
   if(r.ok){
    const d=await r.json(),v=d?.data||d;
    if(d?.error||d?.success===false)log('iteraplay-error',{candidate,error:String(d?.error||d?.message||d?.errmsg||'unknown').slice(0,300)});
    if(!v?.error&&d?.success!==false){
     const streams=v?.fast_stream_url||v?.stream_url||{};
     const urls=[streams.q_1080,streams.q_720,streams.q_480,streams.q_360,streams['1080'],streams['720'],streams['480'],streams['360'],v?.url,v?.streaming_url].filter(Boolean);
     if(urls[0])return{kind:'media',url:urls[0],headers:{'user-agent':'Mozilla/5.0 StreamVG Resolver','referer':'https://iteraplay.com/'},title:v?.title||v?.name||'TeraBox video',width:v?.width,height:v?.height,source:'iteraplay-resolver'};
    }
   }
  }catch{}
 }
 const headers={'user-agent':'Mozilla/5.0 StreamVG Resolver','accept':'application/json',...auth};
 for(const candidate of candidates){
  try{
   const r=await fetch('https://terabox-worker.robinkumarshakya103.workers.dev/api?url='+encodeURIComponent(candidate),{headers:{...headers,...auth},redirect:'follow',signal:AbortSignal.timeout(12000)});
   log('terabox-worker',{candidate,status:r.status,ok:r.ok});
   if(r.ok){
    const d=await r.json();
    if(d?.success===false||d?.error)log('terabox-worker-error',{candidate,error:String(d?.error||d?.message||d?.errmsg||'unknown').slice(0,300)});
    const f=d?.files?.find(x=>x?.streaming_url||x?.download_url)||d?.files?.[0],stream=f?.streaming_url||f?.download_url;
    if(stream)return{kind:'media',url:stream,headers:{...headers,referer:candidate},title:f?.file_name||f?.name||d?.title||'',width:f?.width,height:f?.height,source:'terabox-resolver'};
   }
  }catch{}
 }
 try{
  const u=new URL(target),parts=u.pathname.split('/').filter(Boolean),raw=parts[parts.length-1]||u.searchParams.get('surl');if(!raw)return null;
  const surl=raw.startsWith('1')?raw.slice(1):raw,base='https://tbx-proxy.shakir-ansarii075.workers.dev/';
  const rr=await fetch(base+'?mode=resolve&surl='+encodeURIComponent(surl)+'&refresh=1',{headers,redirect:'follow',signal:AbortSignal.timeout(12000)});
  log('tbx-resolve',{status:rr.status,ok:rr.ok});
  if(rr.ok){
   const sr=await fetch(base+'?mode=stream&surl='+encodeURIComponent(surl)+'&type=M3U8_AUTO_720',{headers:{...headers,accept:'application/vnd.apple.mpegurl,*/*'},redirect:'follow',signal:AbortSignal.timeout(12000)});
   log('tbx-stream',{status:sr.status,ok:sr.ok,contentType:sr.headers.get('content-type')||''});
   const type=sr.headers.get('content-type')||'';
   if(sr.ok&&(type.includes('mpegurl')||type.includes('m3u8')||type.includes('text/plain')))return{kind:'media',url:sr.url,headers:{...headers,referer:target},title:'TeraBox video',source:'terabox-hls-gateway'};
  }
 }catch{}
 log('failed',{reason:'all-resolvers-exhausted'});
 return null;
};

app.get('/api/health',(req,res)=>res.json({ok:true,service:'StreamVG',time:new Date().toISOString()}));

app.get('/api/resolve',allowApi,async(req,res)=>{
 res.setHeader('Cache-Control','no-store, no-cache, max-age=0, must-revalidate');
 try{
  const target=req.query.url;if(!target)return res.status(400).json({error:'Missing url'});
  const u=new URL(target);
  if(!['http:','https:'].includes(u.protocol)||await blockedHost(u.hostname))return res.status(400).json({error:'URL not allowed'});
  if(isTeraHost(u.hostname)){const tera=await resolveTeraExternal(target);if(tera?.url){const token=relay(tera.url,tera.headers);return res.json({...tera,url:API_PUBLIC+'/api/stream/'+token,originalUrl:tera.url,source:tera.source+'-relay'})}}
  try{
   const head=await fetch(u,{method:'HEAD',redirect:'follow',headers:{'user-agent':'Mozilla/5.0 StreamVG Resolver'},signal:AbortSignal.timeout(3000)});
   const finalUrl=head.url||u.href,final=new URL(finalUrl);
   if(await blockedHost(final.hostname))return res.status(400).json({error:'Redirect target not allowed'});
   const type=(head.headers.get('content-type')||'').toLowerCase(),disposition=head.headers.get('content-disposition')||'';
   const mediaFilename=/filename\*?=[^;]*\.(?:mkv|mp4|m4v|mov|webm|avi|flv|wmv|ts|m2ts|mp3|m4a|aac|flac|wav|ogg|opus|m3u8|mpd)(?:["';]|$)/i.test(disposition);
   const mediaPath=/\.(?:mkv|mp4|m4v|mov|webm|avi|flv|wmv|ts|m2ts|mp3|m4a|aac|flac|wav|ogg|opus|m3u8|mpd)(?:[?#]|$)/i.test(final.pathname);
   const mediaType=type.startsWith('video/')||type.startsWith('audio/')||type.includes('mpegurl')||type.includes('dash')||type.includes('matroska')||(type.includes('octet-stream')&&(mediaFilename||mediaPath));
   if((head.status===200||head.status===206)&&mediaType)return res.json({kind:'media',url:finalUrl,contentType:type});
  }catch{}
  const extracted=await runUniversalExtractor(target);
  if(extracted?.url){const token=relay(extracted.url,extracted.headers);return res.json({...extracted,url:API_PUBLIC+'/api/stream/'+token,originalUrl:extracted.url,source:extracted.source+'-relay'})}
  const r=await fetch(u,{redirect:'follow',headers:{'user-agent':'Mozilla/5.0 StreamVG Resolver','accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'}});
  const final=new URL(r.url);if(await blockedHost(final.hostname))return res.status(400).json({error:'Redirect target not allowed'});
  const type=r.headers.get('content-type')||'';
  if(type.startsWith('video/')||type.includes('mpegurl')||type.includes('dash'))return res.json({kind:'media',url:r.url,contentType:type});
  if(!type.includes('html')&&!type.includes('xml'))return res.status(415).json({error:'URL did not return a web page or supported media'});
  const html=(await r.text()).slice(0,5000000);
  const media=extractMedia(html,r.url);if(media.length){const token=relay(media[0],{'user-agent':'Mozilla/5.0 StreamVG Resolver','referer':r.url});return res.json({kind:'media',url:API_PUBLIC+'/api/stream/'+token,originalUrl:media[0],candidates:media,contentType:'detected',source:'page-detected-relay'})}
  const iframes=[...html.matchAll(/<iframe[^>]+src\s*=\s*["']([^"']+)["']/gi)].map(m=>abs(m[1],r.url)).filter(Boolean).slice(0,8);
  const links=[...html.matchAll(/<a[^>]+href\s*=\s*["']([^"']+)["']/gi)].map(m=>abs(m[1],r.url)).filter(x=>{try{return x&&isTeraHost(new URL(x).hostname)}catch{return false}}).slice(0,12);
  return res.json({kind:'page',url:r.url,candidates:[],iframes,links});
 }catch{res.status(502).json({error:'Could not inspect this URL'})}
});

app.get('/api/stream/:token',allowApi,async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 try{
  const item=relayGet(req.params.token);if(!item)return res.status(410).send('Stream session expired. Resolve the URL again.');
  const target=req.query.url?new URL(req.query.url):new URL(item.url);
  if(!['http:','https:'].includes(target.protocol)||await blockedHost(target.hostname))return res.status(400).send('URL not allowed');
  const headers={...item.headers};delete headers.referer;delete headers.Referer;delete headers.referrer;delete headers.Referrer;for(const h of ['range','accept','accept-language']){const v=req.headers[h];if(v)headers[h]=v}if(!headers['user-agent']&&!headers['User-Agent'])headers['user-agent']='Mozilla/5.0 StreamVG Relay';
  const r=await fetch(target,{redirect:'follow',headers});const final=new URL(r.url);if(await blockedHost(final.hostname))return res.status(400).send('Redirect target not allowed');
  const type=r.headers.get('content-type')||'';
  if(type.includes('mpegurl')||target.pathname.toLowerCase().endsWith('.m3u8')){
   let text=await r.text();const base=new URL('.',r.url);text=text.split(/\r?\n/).map(line=>{if(!line||line.startsWith('#'))return line;try{return '/api/stream/'+req.params.token+'?url='+encodeURIComponent(new URL(line,base).href)}catch{return line}}).join('\n');
   res.status(r.status).setHeader('Content-Type','application/vnd.apple.mpegurl');res.setHeader('Access-Control-Allow-Origin','*');return res.send(text);
  }
  res.status(r.status);for(const h of ['content-type','content-length','content-range','accept-ranges','cache-control']){const v=r.headers.get(h);if(v)res.setHeader(h,v)}res.setHeader('Access-Control-Allow-Origin','*');if(r.body){for await(const chunk of r.body)res.write(chunk)}res.end();
 }catch(err){res.status(502).send('Relay error: '+(err?.message||'upstream failure'))}
});

app.get('/api/proxy',allowApi,async(req,res)=>{
 try{
  const target=req.query.url;if(!target)return res.status(400).send('Missing url');
  const u=new URL(target);if(!['http:','https:'].includes(u.protocol)||await blockedHost(u.hostname))return res.status(400).send('URL not allowed');
  const headers={};for(const h of ['range','accept','accept-language','user-agent']){const v=req.headers[h];if(v)headers[h]=v}
  const r=await fetch(u,{redirect:'follow',headers});const final=new URL(r.url);if(await blockedHost(final.hostname))return res.status(400).send('Redirect target not allowed');
  const type=r.headers.get('content-type')||'';
  if(type.includes('mpegurl')||u.pathname.toLowerCase().endsWith('.m3u8')){
   let text=await r.text();const base=new URL('.',r.url);
   text=text.split(/\r?\n/).map(line=>{if(!line||line.startsWith('#'))return line;try{return '/api/proxy?url='+encodeURIComponent(new URL(line,base).href)}catch{return line}}).join('\n');
   res.setHeader('Content-Type','application/vnd.apple.mpegurl');res.setHeader('Access-Control-Allow-Origin','*');return res.send(text);
  }
  res.status(r.status);for(const h of ['content-type','content-length','content-range','accept-ranges']){const v=r.headers.get(h);if(v)res.setHeader(h,v)}
  res.setHeader('Access-Control-Allow-Origin','*');if(r.body){for await(const chunk of r.body)res.write(chunk)}res.end();
 }catch{res.status(502).send('Proxy error')}
});



// Isolated direct-stream proxy for Gofile and MEGA userstorage links only.
let gofileGuestToken = '', gofileGuestTokenAt = 0, gofileGuestTokenPromise = null;
const GOFILE_TOKEN_TTL = 30 * 60 * 1000;
const chromeStreamUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const getGofileGuestToken = async (forceRefresh = false) => {
 if (!forceRefresh && gofileGuestToken && Date.now() - gofileGuestTokenAt < GOFILE_TOKEN_TTL) return gofileGuestToken;
 if (gofileGuestTokenPromise) return gofileGuestTokenPromise;
 gofileGuestTokenPromise = (async () => {
  const response = await fetch('https://api.gofile.io/accounts', { method: 'POST', headers: { 'User-Agent': chromeStreamUserAgent, Accept: 'application/json' } });
  if (!response.ok) throw new Error('Could not get a Gofile guest token.');
  const token = (await response.json())?.data?.token;
  if (!token || typeof token !== 'string') throw new Error('Gofile did not return a guest token.');
  gofileGuestToken = token; gofileGuestTokenAt = Date.now(); return token;
 })();
 try { return await gofileGuestTokenPromise; } finally { gofileGuestTokenPromise = null; }
};
const sendRemoteHostResponse = (upstream, target, req, res) => {
 if (upstream.status !== 200 && upstream.status !== 206) { if (upstream.body) upstream.body.cancel().catch(() => {}); return res.sendStatus(upstream.status || 502); }
 const extension = target.pathname.toLowerCase().match(/\.(mkv|mp4|webm|mov)$/)?.[1];
 const types = { mkv: 'video/x-matroska', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };
 const upstreamType = upstream.headers.get('content-type') || '';
 const contentType = (extension && types[extension]) || (upstreamType.toLowerCase().startsWith('video/') ? upstreamType : '');
 res.status(upstream.status);
 for (const name of ['content-length', 'content-range']) { const value = upstream.headers.get(name); if (value) res.setHeader(name, value); }
 res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
 if (contentType) res.setHeader('Content-Type', contentType);
 res.removeHeader('Content-Disposition');
 if (req.method === 'HEAD') { if (upstream.body) upstream.body.cancel().catch(() => {}); return res.end(); }
 if (!upstream.body) return res.end();
 Readable.fromWeb(upstream.body).on('error', error => { if (!res.destroyed) res.destroy(error); }).pipe(res);
};
const remoteHostStream = async (req, res) => {
 const raw = String(req.query.url || '').trim();
 if (!raw || raw.length > 8192) return res.status(400).send('A valid host URL is required.');
 let target;
 try { target = new URL(raw.replace(/^(https?):\/\//i, scheme => scheme.toLowerCase())); } catch { return res.status(400).send('Invalid URL.'); }
 if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) return res.status(400).send('URL not allowed.');
 const hostname = target.hostname.toLowerCase();
 const isGofile = hostname === 'gofile.io' || hostname.endsWith('.gofile.io');
 const isMega = hostname === 'userstorage.mega.co.nz' || hostname.endsWith('.userstorage.mega.co.nz');
 if (!isGofile && !isMega) return res.status(400).send('Host not allowed.');
 res.setHeader('Access-Control-Allow-Origin', '*');
 res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
 res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
 res.setHeader('Cache-Control', 'no-store');
 const controller = new AbortController();
 req.on('close', () => { if (!req.complete && !controller.signal.aborted) controller.abort(); });
 res.on('close', () => { if (!res.writableEnded && !controller.signal.aborted) controller.abort(); });
 try {
  const headers = { 'User-Agent': chromeStreamUserAgent };
  if (req.headers.range) headers.Range = req.headers.range;
  if (isGofile) {
   headers.Cookie = 'accountToken=' + await getGofileGuestToken();
   headers.Referer = 'https://gofile.io/'; headers.Origin = 'https://gofile.io';
   let upstream = await fetch(target, { method: req.method, headers, redirect: 'follow', signal: controller.signal });
   if (upstream.status === 401 || upstream.status === 403) {
    headers.Cookie = 'accountToken=' + await getGofileGuestToken(true);
    upstream = await fetch(target, { method: req.method, headers, redirect: 'follow', signal: controller.signal });
   }
   return sendRemoteHostResponse(upstream, target, req, res);
  }
  headers.Accept = '*/*';
  const upstream = await fetch(target, { method: req.method, headers, redirect: 'follow', signal: controller.signal });
  return sendRemoteHostResponse(upstream, target, req, res);
 } catch (error) {
  if (controller.signal.aborted || res.destroyed) return;
  if (!res.headersSent) res.status(502).send('Host stream request failed.'); else res.destroy(error);
 }
};
app.get('/api/remote-host-stream', remoteHostStream);
app.head('/api/remote-host-stream', remoteHostStream);

app.use(express.static(root));
app.use((req,res,next)=>{if(req.method==='GET')return res.sendFile(path.join(root,'index.html'));next()});

const abs=(x,base)=>{try{return new URL(x,base).href}catch{return null}};
const extractMedia=(html,base)=>{
 const out=new Set(),add=x=>{if(!x)return;const u=abs(x,base);if(!u)return;const l=u.toLowerCase();if(/\.(m3u8|mpd|mp4|webm|m4v|mov|ogv|ogg|mkv|ts)(?:[?#]|$)/i.test(l))out.add(u)};
 for(const m of html.matchAll(/<(?:video|source)[^>]+(?:src|data-src)\s*=\s*["']([^"']+)["']/gi))add(m[1]);
 for(const m of html.matchAll(/(?:og:video(?::secure_url)?|twitter:player:stream|contentUrl|contentURL)[^>]*?(?:content|contentUrl|contentURL)\s*=\s*["']([^"']+)["']/gi))add(m[1]);
 for(const m of html.matchAll(/["']((?:https?:)?\/\/[^"']+\.(?:m3u8|mpd|mp4|webm|m4v|mov|mkv|ts)(?:\?[^"']*)?)["']/gi))add(m[1]);
 return[...out];
};

setInterval(()=>{const now=Date.now();for(const[token,item]of localMediaStore)if(item.expires<now)localMediaCleanup(token)},60000).unref();
setInterval(()=>{const now=Date.now();for(const[token,item]of remoteMediaStore)if(item.expires<now)remoteMediaStore.delete(token)},60000).unref();
setInterval(()=>{const now=Date.now();for(const[k,v]of rate)if(now-v.at>RATE_WINDOW*2)rate.delete(k)},RATE_WINDOW*2).unref();
const API_PUBLIC=(process.env.PUBLIC_API_URL||'https://streamvg-web-production-22879f12.up.railway.app').replace(/\/$/,'');
setInterval(()=>{const now=Date.now();for(const[k,v]of relayStore)if(v.expires<now)relayStore.delete(k)},60000).unref();
const verifyAudioCodecs=async()=>{
 try{
  const[{stdout:decoders},{stdout:encoders}]=await Promise.all([
   execFileAsync('ffmpeg',['-hide_banner','-decoders'],{timeout:15000,maxBuffer:4*1024*1024}),
   execFileAsync('ffmpeg',['-hide_banner','-encoders'],{timeout:15000,maxBuffer:4*1024*1024})
  ]);
  const eac3=/\beac3\b/i.test(decoders),aac=/\baac\b/i.test(encoders);
  console.log(JSON.stringify({event:'ffmpeg-audio-capabilities',eac3Decoder:eac3,aacEncoder:aac,ready:eac3&&aac}));
  if(!eac3||!aac)console.error('[StreamVG] Required E-AC-3 decoder or AAC encoder is missing from this FFmpeg build.');
 }catch(err){console.error(JSON.stringify({event:'ffmpeg-capability-check-failed',error:String(err?.message||err)}))}
};
const port=process.env.PORT||3000;createServer(app).listen(port,()=>{console.log('StreamVG listening on '+port);verifyAudioCodecs()});