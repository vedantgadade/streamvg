import express from 'express';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,access,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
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
app.post('/api/play',async(req,res)=>{
 let dir;
 try{
  const input=String(req.body?.url||'').trim();if(!input||input.length>8192)return res.status(400).json({error:'Paste a media URL first.'});
  if(sessions.size>=MAX_SESSIONS)return res.status(429).json({error:'The player is busy. Stop another session and try again.'});
  await validateUrl(input);
  const resolved=await resolveInput(input);await validateUrl(resolved.url);
  dir=await mkdtemp(path.join(os.tmpdir(),'streamvg-'));const id=randomUUID();
  const args=['-hide_banner','-nostdin','-y','-loglevel','warning','-rw_timeout','20000000',...headerArgs(resolved.headers),'-i',resolved.url,'-map','0:v:0?','-map','0:a:0?','-sn','-dn','-c:v','libx264','-preset','veryfast','-tune','zerolatency','-crf','23','-pix_fmt','yuv420p','-profile:v','main','-g','48','-keyint_min','48','-sc_threshold','0','-c:a','aac','-profile:a','aac_low','-b:a','160k','-ac','2','-ar','48000','-f','hls','-hls_time','4','-hls_list_size','0','-hls_flags','independent_segments+temp_file','-hls_segment_filename',path.join(dir,'segment_%06d.ts'),path.join(dir,'index.m3u8')];
  const proc=spawn('ffmpeg',args,{stdio:['ignore','ignore','pipe']});const session={id,dir,proc,title:resolved.title||'Media',input,started:Date.now(),expires:Date.now()+TTL,stderr:''};sessions.set(id,session);
  proc.stderr.on('data',b=>{session.stderr=(session.stderr+b.toString()).slice(-12000)});
  proc.on('error',e=>{session.error=e.message;log('ffmpeg-spawn-error',{id,error:e.message})});
  proc.on('close',code=>{session.exitCode=code;log('ffmpeg-exit',{id,code,stderr:session.stderr.slice(-1800)})});
  let ready=false;for(let i=0;i<80;i++){try{const text=await readFile(path.join(dir,'index.m3u8'),'utf8');if(/segment_\d+\.ts/.test(text)){ready=true;break}}catch{}if(proc.exitCode!==null||proc.signalCode!==null)break;await new Promise(r=>setTimeout(r,250))}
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
 const s=sessions.get(req.params.id);if(!s)return res.status(404).send('Session expired.');const file=path.basename(req.params.file);if(!/^segment_\d+\.ts$/.test(file))return res.sendStatus(400);
 try{const full=path.join(s.dir,file);const info=await stat(full);res.setHeader('Content-Type','video/mp2t');res.setHeader('Content-Length',info.size);res.setHeader('Cache-Control','no-store');res.sendFile(full)}catch{res.status(404).send('Segment is not ready yet.')}
});
app.delete('/api/session/:id',(req,res)=>{killSession(req.params.id);res.json({ok:true})});
app.use(express.static(DIST,{etag:true,maxAge:'1h'}));app.use((req,res,next)=>{if(req.method==='GET'&&req.accepts('html'))return res.sendFile(path.join(DIST,'index.html'));next()});
setInterval(()=>{const now=Date.now();for(const[id,s]of sessions)if(s.expires<now)killSession(id)},60000).unref();
app.listen(PORT,()=>log('server-started',{port:PORT,maxSessions:MAX_SESSIONS}));
