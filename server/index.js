import express from 'express';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,access,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createReadStream} from 'node:fs';
import {lookup} from 'node:dns/promises';

const exec=promisify(execFile),app=express(),PORT=process.env.PORT||3000;
const ROOT=path.dirname(fileURLToPath(import.meta.url)),DIST=path.resolve(ROOT,'../dist');
const API_ORIGIN=process.env.ALLOWED_ORIGIN||'*',sessions=new Map(),MAX_SESSIONS=Number(process.env.MAX_SESSIONS||2),TTL=6*60*60*1000;
app.use(express.json({limit:'16kb'}));
app.use((req,res,next)=>{res.setHeader('Access-Control-Allow-Origin',API_ORIGIN);res.setHeader('Access-Control-Allow-Methods','GET,POST,DELETE,OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type,Range');res.setHeader('Access-Control-Expose-Headers','Content-Length,Content-Range,Accept-Ranges');if(req.method==='OPTIONS')return res.sendStatus(204);next()});
const log=(event,data={})=>console.log(JSON.stringify({event,at:new Date().toISOString(),...data}));
const isPrivate=ip=>ip==='::1'||ip.startsWith('127.')||ip.startsWith('10.')||ip.startsWith('192.168.')||ip.startsWith('169.254.')||/^172\.(1[6-9]|2\d|3[01])\./.test(ip)||ip.startsWith('fc')||ip.startsWith('fd')||ip.startsWith('fe80:');
async function validateUrl(value){let u;try{u=new URL(value)}catch{throw new Error('Enter a valid full URL beginning with http:// or https://.')};if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw new Error('Only public HTTP and HTTPS links are supported.');const records=await lookup(u.hostname,{all:true}).catch(()=>[]);if(!records.length||records.some(x=>isPrivate(x.address)))throw new Error('This host is not publicly reachable.');return u}
async function resolveInput(input){
 const direct=/\.(mp4|m4v|mov|mkv|webm|mp3|m4a|aac|wav|flac|ogg|opus|ts|m3u8|mpd)(?:$|[?#])/i.test(input);
 if(direct)return{url:input,headers:{},title:new URL(input).pathname.split('/').pop()||'Media'};
 try{
  const {stdout}=await exec('yt-dlp',['--dump-single-json','--no-playlist','--no-warnings','--skip-download','--no-js-runtimes','--js-runtimes','node','-f','best[acodec!=none][vcodec!=none]/best',input],{timeout:30000,maxBuffer:15*1024*1024});
  const info=JSON.parse(stdout),formats=(info.formats||[]).filter(f=>f.url&&f.vcodec!=='none'&&f.acodec!=='none');
  const chosen=formats.sort((a,b)=>(b.height||0)-(a.height||0))[0];
  const selected=chosen||info;
  if(selected.url)return{url:selected.url,headers:{...(info.http_headers||{}),...(selected.http_headers||{})},title:info.title||'Media'};
 }catch(err){log('resolver-fallback',{message:String(err.message||err).slice(0,180)})}
 return{url:input,headers:{},title:new URL(input).pathname.split('/').pop()||'Media'};
}
function headerArgs(headers={}){const clean={};for(const[k,v]of Object.entries(headers)){if(typeof v==='string'&&!/[\r\n]/.test(k+v))clean[k]=v}const lines=Object.entries(clean).map(([k,v])=>k+': '+v+'\r\n').join('');return lines?['-headers',lines]:[]}
function killSession(id){const s=sessions.get(id);if(!s)return;sessions.delete(id);if(s.proc&&!s.proc.killed)s.proc.kill('SIGTERM');rm(s.dir,{recursive:true,force:true}).catch(()=>{})}
app.get('/api/health',(req,res)=>res.json({ok:true,service:'StreamVG Universal Engine',sessions:sessions.size}));

// Seekable VOD sessions: video is remuxed into a complete VOD playlist while
// audio is normalized once into a seekable AAC MP4. The source video is copied
// whenever the browser can decode its codec.
const vodSessions=new Map();
const startFfmpeg=(args)=>{const child=spawn('ffmpeg',args,{stdio:['ignore','ignore','pipe']});let stderr='';child.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-12000)});const done=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>code===0?resolve():reject(new Error(stderr||'FFmpeg exited with code '+code)))});return{child,done,get stderr(){return stderr}}};
const waitForFile=async(file,task,timeoutMs=120000)=>{const until=Date.now()+timeoutMs;while(Date.now()<until){try{const info=await stat(file);if(info.isFile()&&info.size>0)return}catch{}await Promise.race([new Promise(r=>setTimeout(r,250)),task.then(()=>{throw new Error('FFmpeg finished before the first video segment was ready.')})])}throw new Error('Timed out waiting for the first playable video segment.')};
app.post('/api/vod-session',async(req,res)=>{
 let dir,session;
 try{
  const input=String(req.body?.url||'').trim();
  if(!input||input.length>8192)return res.status(400).json({error:'Paste a media URL first.'});
  if(vodSessions.size>=MAX_SESSIONS)return res.status(429).json({error:'The player is busy. Stop another session and try again.'});
  await validateUrl(input);
  const resolved=await resolveInput(input);await validateUrl(resolved.url);
  const{stdout}=await exec('ffprobe',['-v','error','-rw_timeout','30000000','-show_streams','-show_format','-of','json',...headerArgs(resolved.headers),resolved.url],{timeout:90000,maxBuffer:12*1024*1024});
  const probe=JSON.parse(stdout||'{}'),streams=probe.streams||[],video=streams.find(x=>x.codec_type==='video'),audios=streams.filter(x=>x.codec_type==='audio');
  if(!video)throw new Error('No video track was found.');
  const duration=Number(probe.format?.duration||video.duration||0);
  if(!Number.isFinite(duration)||duration<=0)throw new Error('Could not read the real movie duration.');
  dir=await mkdtemp(path.join(os.tmpdir(),'streamvg-vod-'));const id=randomUUID();
  const canCopy=video.codec_name==='h264'||(video.codec_name==='hevc'&&req.body?.copyVideo===true);
  const videoArgs=['-hide_banner','-nostdin','-y','-loglevel','warning','-rw_timeout','30000000',...headerArgs(resolved.headers),'-i',resolved.url,'-map','0:v:0','-an'];
  if(canCopy){videoArgs.push('-c:v','copy');if(video.codec_name==='hevc')videoArgs.push('-tag:v','hvc1')}
  else videoArgs.push('-c:v','libx264','-preset','veryfast','-tune','zerolatency','-crf','23','-pix_fmt','yuv420p','-profile:v','main','-g','48','-keyint_min','48','-sc_threshold','0');
  videoArgs.push('-f','hls','-hls_segment_type','fmp4','-hls_fmp4_init_filename','init.mp4','-hls_time','6','-hls_playlist_type','event','-hls_flags','independent_segments+temp_file','-hls_segment_filename',path.join(dir,'video_%06d.m4s'),path.join(dir,'video.m3u8'));
  session={id,dir,input,title:resolved.title||'Media',duration,streams,format:probe.format||{},video,audios,videoMode:canCopy?'copy':'h264-transcode',outputVideo:canCopy?video.codec_name:'h264',outputAudio:audios.length?'aac':'none',created:Date.now(),expires:Date.now()+TTL,children:[],videoReady:false,audioReady:!audios.length,audioError:null};
  vodSessions.set(id,session);
  const videoJob=startFfmpeg(videoArgs);session.children.push(videoJob.child);session.videoTask=videoJob.done;
  session.videoTask.catch(err=>{session.videoError=String(err.message||err);log('vod-video-failed',{id,error:session.videoError.slice(0,700)})});
  if(audios.length){
   const audioArgs=['-hide_banner','-nostdin','-y','-loglevel','warning','-rw_timeout','30000000',...headerArgs(resolved.headers),'-i',resolved.url,'-map','0:'+String(audios[0].index),'-vn','-sn','-dn','-c:a','aac','-profile:a','aac_low','-b:a','192k','-ac','2','-ar','48000','-movflags','+faststart',path.join(dir,'audio.mp4')];
   const audioJob=startFfmpeg(audioArgs);session.children.push(audioJob.child);session.audioTask=audioJob.done.then(()=>{session.audioReady=true;log('vod-audio-ready',{id})}).catch(err=>{session.audioError=String(err.message||err);log('vod-audio-failed',{id,error:session.audioError.slice(0,700)});throw err});
   session.audioTask.catch(()=>{});
  }else session.audioTask=Promise.resolve();
  log('vod-preparation-start',{id,duration,sourceVideo:video.codec_name,sourceAudio:audios[0]?.codec_name||'none',videoMode:session.videoMode});
  await waitForFile(path.join(dir,'video_000000.m4s'),session.videoTask,120000);
  await access(path.join(dir,'video.m3u8'));
  session.videoReady=true;
  const publicStreams=streams.filter(x=>['audio','subtitle'].includes(x.codec_type)).map(x=>({index:x.index,codec_type:x.codec_type,codec_name:x.codec_name,profile:x.profile||'',channels:x.channels||0,channel_layout:x.channel_layout||'',language:x.tags?.language||'',title:x.tags?.title||''}));
  log('vod-first-segment-ready',{id,duration,videoMode:session.videoMode,audioReady:session.audioReady});
  res.json({sessionId:id,title:session.title,duration,playlist:'/api/vod-session/'+id+'/video.m3u8',audioUrl:audios.length?'/api/vod-session/'+id+'/audio.mp4':null,streams:publicStreams,source:{videoCodec:video.codec_name,videoProfile:video.profile||'',pixelFormat:video.pix_fmt||'',width:video.width||0,height:video.height||0,videoBitrate:Number(video.bit_rate||0),audioCodec:audios[0]?.codec_name||'none',audioProfile:audios[0]?.profile||'',audioChannels:audios[0]?.channels||0,audioLayout:audios[0]?.channel_layout||'',bitrate:Number(probe.format?.bit_rate||0)},output:{videoCodec:session.outputVideo,audioCodec:session.outputAudio,audioChannels:audios.length?2:0}});
  session.videoTask.then(()=>log('vod-video-complete',{id})).catch(()=>{});
 }catch(err){
  if(session){vodSessions.delete(session.id);for(const child of session.children||[])if(!child.killed)child.kill('SIGTERM')}
  if(dir)await rm(dir,{recursive:true,force:true}).catch(()=>{});
  log('vod-preparation-failed',{error:String(err.message||err).slice(0,700)});
  if(!res.headersSent)res.status(422).json({error:String(err.message||'Could not prepare this media.').slice(0,500)});
 }
});
app.get('/api/vod-session/:id/video.m3u8',async(req,res)=>{
 const s=vodSessions.get(req.params.id);if(!s)return res.status(404).send('VOD session expired.');
 try{let body=await readFile(path.join(s.dir,'video.m3u8'),'utf8');body=body.split(/\r?\n/).map(line=>line&&!line.startsWith('#')?'/api/vod-session/'+s.id+'/'+path.basename(line.trim()):line).join('\n');res.setHeader('Content-Type','application/vnd.apple.mpegurl');res.setHeader('Cache-Control','no-store');res.send(body)}catch{res.status(503).send('VOD playlist is not ready.')}
});
app.get('/api/vod-session/:id/:file',async(req,res)=>{
 const s=vodSessions.get(req.params.id);if(!s)return res.status(404).send('VOD session expired.');
 const file=path.basename(req.params.file);if(!/^(?:init\.mp4|video_\d+\.m4s)$/.test(file))return res.sendStatus(400);
 try{const full=path.join(s.dir,file),info=await stat(full);res.setHeader('Content-Type',file==='init.mp4'?'video/mp4':'video/iso.segment');res.setHeader('Content-Length',info.size);res.setHeader('Cache-Control','public, max-age=3600');res.sendFile(full)}catch{res.status(404).send('VOD segment not found.')}
});
app.get('/api/vod-session/:id/audio.mp4',async(req,res)=>{
 const s=vodSessions.get(req.params.id);if(!s||!s.audios.length)return res.status(404).send('AAC audio is not available.');
 try{await s.audioTask;if(!s.audioReady)return res.status(502).send(s.audioError||'AAC audio conversion failed.');const full=path.join(s.dir,'audio.mp4'),info=await stat(full),range=req.headers.range;res.setHeader('Accept-Ranges','bytes');res.setHeader('Content-Type','audio/mp4');res.setHeader('Cache-Control','public, max-age=3600');
  if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m)return res.sendStatus(416);let start=m[1]?Number(m[1]):Math.max(0,info.size-Number(m[2]||0)),end=m[2]?Number(m[2]):info.size-1;if(start>end||start>=info.size)return res.status(416).setHeader('Content-Range','bytes */'+info.size).end();end=Math.min(end,info.size-1);res.status(206).setHeader('Content-Range',`bytes ${start}-${end}/${info.size}`).setHeader('Content-Length',end-start+1);return createReadStream(full,{start,end}).pipe(res)}
  res.setHeader('Content-Length',info.size);res.sendFile(full)
 }catch{res.status(404).send('AAC audio file not ready.')}
});
app.delete('/api/vod-session/:id',(req,res)=>{const s=vodSessions.get(req.params.id);if(s){vodSessions.delete(req.params.id);for(const child of s.children||[])if(!child.killed)child.kill('SIGTERM');rm(s.dir,{recursive:true,force:true}).catch(()=>{})}res.json({ok:true})});

// Seek-aware AAC audio relay (restores the pre-rebuild behaviour).
// The browser plays the ORIGINAL video natively from the source URL (original quality,
// instant start, instant seeking via HTTP range requests). Only the audio track is
// converted to AAC on demand, starting at the requested position via input seeking, so
// jumping to any time needs no pre-conversion and never waits for the whole file.
const remoteMedia=new Map(),REMOTE_MEDIA_TTL=30*60*1000;
const remoteMediaGet=token=>{const item=remoteMedia.get(token);if(!item||item.expires<Date.now()){if(item?.ff&&!item.ff.killed)item.ff.kill('SIGKILL');remoteMedia.delete(token);return null}item.expires=Date.now()+REMOTE_MEDIA_TTL;return item};
app.post('/api/remote-media-session',async(req,res)=>{
 try{
  const target=String(req.body?.url||'').trim();
  if(!target||target.length>8192)return res.status(400).json({error:'A valid media URL is required.'});
  await validateUrl(target);
  if(remoteMedia.size>=200)for(const[k,v]of remoteMedia)if(v.expires<Date.now())remoteMedia.delete(k);
  const{stdout}=await exec('ffprobe',['-v','error','-rw_timeout','30000000','-probesize','16M','-analyzeduration','10M','-show_streams','-show_format','-of','json',target],{timeout:60000,maxBuffer:20*1024*1024});
  const data=JSON.parse(stdout||'{}'),streams=Array.isArray(data.streams)?data.streams:[];
  if(!streams.some(x=>x.codec_type==='audio')&&!streams.some(x=>x.codec_type==='subtitle'))return res.status(422).json({error:'No audio or subtitle tracks were found.'});
  const token=randomUUID();
  remoteMedia.set(token,{url:target,streams,ff:null,expires:Date.now()+REMOTE_MEDIA_TTL});
  const publicStreams=streams.filter(x=>x.codec_type==='audio'||x.codec_type==='subtitle').map(x=>({index:x.index,codec_type:x.codec_type,codec_name:x.codec_name||'',profile:x.profile||'',language:x.tags?.language||x.tags?.language_ietf||'',title:x.tags?.title||x.tags?.handler_name||'',channels:x.channels||0,channel_layout:x.channel_layout||'',sample_rate:x.sample_rate||''}));
  const video=streams.find(x=>x.codec_type==='video');
  res.json({token,expiresIn:REMOTE_MEDIA_TTL/1000,streams:publicStreams,duration:Number(data.format?.duration||0),source:{videoCodec:video?.codec_name||'',videoProfile:video?.profile||'',pixelFormat:video?.pix_fmt||'',width:video?.width||0,height:video?.height||0,videoBitrate:Number(video?.bit_rate||0),bitrate:Number(data.format?.bit_rate||0)}});
 }catch(err){
  const message=String(err?.message||'Could not inspect this media URL');
  log('remote-media-probe-error',{message:message.slice(0,240)});
  res.status(422).json({error:/valid|public|supported|reachable/i.test(message)?message:'Could not read tracks from this URL. The link may have expired or the server may not support this source.'});
 }
});
app.get('/api/remote-audio/:token',(req,res)=>{
 const item=remoteMediaGet(req.params.token);
 if(!item)return res.status(410).json({error:'Remote media session expired. Load the video again.'});
 const track=Number(req.query.track??0),start=Number(req.query.start??0),audio=item.streams.filter(x=>x.codec_type==='audio');
 if(!Number.isInteger(track)||track<0||track>=audio.length)return res.status(400).json({error:'Invalid audio track.'});
 if(!Number.isFinite(start)||start<0||start>86400)return res.status(400).json({error:'Invalid audio start time.'});
 // One live ffmpeg per session: a new request (a seek) replaces the previous one.
 if(item.ff&&!item.ff.killed)item.ff.kill('SIGKILL');
 const ff=spawn('ffmpeg',['-hide_banner','-nostdin','-loglevel','error','-rw_timeout','20000000',...(start>0?['-ss',String(start)]:[]),'-i',item.url,'-map','0:'+String(audio[track].index),'-vn','-sn','-dn','-c:a','aac','-profile:a','aac_low','-b:a','192k','-ac','2','-ar','48000','-movflags','+empty_moov+default_base_moof+frag_keyframe','-frag_duration','1000000','-f','mp4','pipe:1'],{stdio:['ignore','pipe','pipe']});
 // -frag_duration is required: frag_keyframe alone only splits on VIDEO keyframes, so an audio-only
 // stream would be held back as one giant fragment until the whole conversion finished.
 item.ff=ff;let stderr='';
 ff.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-4000)});
 ff.once('error',err=>{log('remote-audio-error',{track,error:String(err?.message||err)});if(!res.headersSent)res.status(502).end('Audio extraction failed');else res.destroy(err)});
 ff.once('close',code=>{if(item.ff===ff)item.ff=null;if(code!==0&&code!==null&&!ff.killed)log('remote-audio-exit',{track,start,code,stderr:stderr.slice(-800)})});
 res.status(200);res.setHeader('Content-Type','audio/mp4');res.setHeader('Cache-Control','no-store');res.setHeader('X-StreamVG-Audio-Track',String(track));
 ff.stdout.pipe(res);
 res.on('close',()=>{if(!ff.killed)ff.kill('SIGKILL')});
});

app.post('/api/play',async(req,res)=>{
 let dir;
 try{
  const input=String(req.body?.url||'').trim();if(!input||input.length>8192)return res.status(400).json({error:'Paste a media URL first.'});
  if(sessions.size>=MAX_SESSIONS)return res.status(429).json({error:'The player is busy. Stop another session and try again.'});
  await validateUrl(input);
  const resolved=await resolveInput(input);await validateUrl(resolved.url);
  let probe={streams:[]};try{const{stdout}=await exec('ffprobe',['-v','error','-rw_timeout','20000000',...headerArgs(resolved.headers),'-show_entries','stream=index,codec_type,codec_name,profile,pix_fmt,width,height,channels:stream_tags=language,title','-of','json',resolved.url],{timeout:30000,maxBuffer:2*1024*1024});probe=JSON.parse(stdout)}catch(e){log('ffprobe-failed',{message:String(e.message||e).slice(0,300)})}
  const video=(probe.streams||[]).find(x=>x.codec_type==='video');if(!video)throw new Error('No video track was found in this source.');
  const audio=(probe.streams||[]).find(x=>x.codec_type==='audio');
  const browserCanHevc=req.body?.copyHevc===true;
  const copyVideo=video.codec_name==='h264'||(video.codec_name==='hevc'&&browserCanHevc);
  dir=await mkdtemp(path.join(os.tmpdir(),'streamvg-'));const id=randomUUID();
  const args=['-hide_banner','-nostdin','-y','-loglevel','warning','-rw_timeout','20000000',...headerArgs(resolved.headers),'-i',resolved.url,'-map','0:v:0','-map','0:a:0?','-sn','-dn'];
  if(copyVideo){args.push('-c:v','copy');if(video.codec_name==='hevc')args.push('-tag:v','hvc1');log('video-copy-mode',{id,codec:video.codec_name,width:video.width,height:video.height,pixFmt:video.pix_fmt})}else{args.push('-c:v','libx264','-preset','veryfast','-tune','zerolatency','-crf','23','-pix_fmt','yuv420p','-profile:v','main','-g','48','-keyint_min','48','-sc_threshold','0');log('video-compatibility-transcode',{id,sourceCodec:video.codec_name,width:video.width,height:video.height})}
  if(audio)args.push('-c:a','aac','-profile:a','aac_low','-b:a','192k','-ac','2','-ar','48000');
  else args.push('-an');
  args.push('-f','hls','-hls_segment_type','fmp4','-hls_fmp4_init_filename','init.mp4','-hls_time','6','-hls_list_size','0','-hls_flags','independent_segments+temp_file','-hls_segment_filename',path.join(dir,'segment_%06d.m4s'),path.join(dir,'index.m3u8'));
  const proc=spawn('ffmpeg',args,{stdio:['ignore','ignore','pipe']});const session={id,dir,proc,title:resolved.title||'Media',input,started:Date.now(),expires:Date.now()+TTL,stderr:''};sessions.set(id,session);
  proc.stderr.on('data',b=>{session.stderr=(session.stderr+b.toString()).slice(-12000)});
  proc.on('error',e=>{session.error=e.message;log('ffmpeg-spawn-error',{id,error:e.message})});
  proc.on('close',code=>{session.exitCode=code;log('ffmpeg-exit',{id,code,stderr:session.stderr.slice(-1800)})});
  let ready=false;for(let i=0;i<80;i++){try{const text=await readFile(path.join(dir,'index.m3u8'),'utf8');if(/segment_\d+\.m4s/.test(text)){ready=true;break}}catch{}if(proc.exitCode!==null||proc.signalCode!==null)break;await new Promise(r=>setTimeout(r,250))}
  if(!ready){const message=session.stderr||'The source did not produce a playable audio or video stream.';killSession(id);throw new Error(message.slice(-500))}
  log('play-session-ready',{id,title:session.title,sourceHost:new URL(resolved.url).hostname});
  res.json({sessionId:id,title:session.title,kind:'video',playlist:'/api/session/'+id+'/index.m3u8'});
 }catch(err){if(dir)await rm(dir,{recursive:true,force:true}).catch(()=>{});log('play-request-failed',{error:String(err.message||err).slice(0,500)});res.status(422).json({error:String(err.message||'Could not prepare this media link.').slice(0,500)})}
});
app.get('/api/session/:id/index.m3u8',async(req,res)=>{
 const s=sessions.get(req.params.id);if(!s)return res.status(404).send('Session expired.');
 try{let body=await readFile(path.join(s.dir,'index.m3u8'),'utf8');body=body.split(/\r?\n/).map(line=>line&&!line.startsWith('#')?'/api/session/'+s.id+'/'+path.basename(line.trim()):line).join('\n');res.setHeader('Content-Type','application/vnd.apple.mpegurl');res.setHeader('Cache-Control','no-store');res.send(body)}catch{res.status(503).send('Playlist is not ready yet.')}
});
app.get('/api/session/:id/:file',async(req,res)=>{
 const s=sessions.get(req.params.id);if(!s)return res.status(404).send('Session expired.');const file=path.basename(req.params.file);if(!/^(?:init\.mp4|segment_\d+\.m4s)$/.test(file))return res.sendStatus(400);
 try{const full=path.join(s.dir,file);const info=await stat(full);res.setHeader('Content-Type',file==='init.mp4'?'video/mp4':'video/iso.segment');res.setHeader('Content-Length',info.size);res.setHeader('Cache-Control','no-store');res.sendFile(full)}catch{res.status(404).send('Segment is not ready yet.')}
});
app.delete('/api/session/:id',(req,res)=>{killSession(req.params.id);res.json({ok:true})});
app.use(express.static(DIST,{etag:true,maxAge:'1h'}));app.use((req,res,next)=>{if(req.method==='GET'&&req.accepts('html'))return res.sendFile(path.join(DIST,'index.html'));next()});
setInterval(()=>{const now=Date.now();for(const[id,s]of sessions)if(s.expires<now)killSession(id);for(const[id,s]of vodSessions)if(s.expires<now){vodSessions.delete(id);rm(s.dir,{recursive:true,force:true}).catch(()=>{})}},60000).unref();
app.listen(PORT,()=>log('server-started',{port:PORT,maxSessions:MAX_SESSIONS}));
