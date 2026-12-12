import React,{useEffect,useRef,useState}from'react';
import Hls from'hls.js';
import dashjs from'dashjs';
import{FFmpeg}from'@ffmpeg/ffmpeg';
import{fetchFile,toBlobURL}from'@ffmpeg/util';
import{Play,Pause,Upload,Maximize,PictureInPicture,Settings,Activity,Repeat2,Camera,History,Trash2,Link2,Code2,Info,Subtitles,Sun,Moon,Volume2,Film,Sparkles,Download,Languages,QrCode,Smartphone,Send,X}from'lucide-react';
import SitePage from './pages.jsx';

const API_BASE=(import.meta.env.VITE_API_BASE_URL||'https://streamvg-web-production-22879f12.up.railway.app').replace(/\/$/,'');
const HIST='streamvg-history';
const clock=s=>{if(!Number.isFinite(s))return'0:00';const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=Math.floor(s%60);return(h?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(x).padStart(2,'0')};
const isYouTube=u=>{try{const h=new URL(u).hostname.toLowerCase();return ['youtube.com','www.youtube.com','m.youtube.com','youtu.be','www.youtu.be'].includes(h)}catch{return false}};const youtubeEmbed=u=>{try{const x=new URL(u);let id=x.hostname.includes('youtu.be')?x.pathname.slice(1):x.searchParams.get('v');if(!id&&x.pathname.startsWith('/shorts/'))id=x.pathname.split('/')[2];return id?'https://www.youtube.com/embed/'+id+'?autoplay=1&rel=0&playsinline=1':''}catch{return ''}};const escUrl=u=>API_BASE+'/api/proxy?url='+encodeURIComponent(u);const teraHosts=['terabox.com','terabox.app','teraboxshare.com','teraboxlink.com','teraboxurl.com','teraboxapp.com','terabox.club','terabox.link','teraboxfree.com','terafileshare.com','terasharefile.com','terasharelink.com','terashareus.com','1024terabox.com','1024tera.com','1024-terabox.com','tera1024box.com','momerybox.com','bestclouddrive.com','4funbox.in','4funbox.com','mirrobox.com','nephobox.com','pebibox.com','fancybox.in','gibibox.com','tibibox.com'];const isTeraBox=u=>{try{const h=new URL(u).hostname.toLowerCase().replace(/^www\\./,'');return teraHosts.includes(h)||h.includes('terabox')||h.includes('terashare')}catch{return false}};const resolveTeraBox=async u=>{const api='https://terabox-worker.robinkumarshakya103.workers.dev/api?url='+encodeURIComponent(u);const r=await fetch(api);if(!r.ok)throw new Error('TeraBox resolver unavailable');const d=await r.json();const f=(d.files||[]).find(x=>x.streaming_url||x.download_url||x.original_download_url);if(!f)throw new Error('No TeraBox video found');return f.streaming_url||f.download_url||f.original_download_url};

export default function App(){
 const video=useRef(null),audio=useRef(null),file=useRef(null),subFile=useRef(null),hls=useRef(null),dash=useRef(null),sleepTimer=useRef(null),playerShell=useRef(null),hideControlsTimer=useRef(null);
 const [url,setUrl]=useState(new URLSearchParams(location.search).get('url')||'');
 const [source,setSource]=useState(''),[engine,setEngine]=useState(''),[playing,setPlaying]=useState(false),[resolving,setResolving]=useState(false);
 const [time,setTime]=useState(0),[duration,setDuration]=useState(0),[levels,setLevels]=useState([]),[level,setLevel]=useState(-1);
 const [proxy,setProxy]=useState(false),[speed,setSpeed]=useState(1),[loop,setLoop]=useState({a:null,b:null}),[embedSrc,setEmbedSrc]=useState('');
 const [sleep,setSleep]=useState('Off'),[subtitle,setSubtitle]=useState(''),[tab,setTab]=useState('share'),[codeType,setCodeType]=useState('iframe'),[theater,setTheater]=useState(false),[cinema,setCinema]=useState(false),[ambient,setAmbient]=useState(false),[theaterRatio,setTheaterRatio]=useState('16/9'),[showControls,setShowControls]=useState(true),[isShellFullscreen,setShellFullscreen]=useState(false),[houseLights,setHouseLights]=useState(false),[theaterFill,setTheaterFill]=useState(false),[theaterDark,setTheaterDark]=useState(false),[dark,setDark]=useState(true),[audioTracks,setAudioTracks]=useState([]),[audioTrack,setAudioTrack]=useState(-1),[captionTracks,setCaptionTracks]=useState([]),[captionTrack,setCaptionTrack]=useState(-1);
 const [volume,setVolume]=useState(1),[muted,setMuted]=useState(false),[brightness,setBrightness]=useState(1.1),[soundMode,setSoundMode]=useState('normal'),[bassLevel,setBassLevel]=useState(0);
 const [audioDelay,setAudioDelay]=useState(0),[tvPanel,setTvPanel]=useState('');
 const [seekHud,setSeekHud]=useState(null);
 const [history,setHistory]=useState(()=>{try{return JSON.parse(localStorage.getItem(HIST)||'[]')}catch{return[]}});
 const [stats,setStats]=useState({resolution:'—',bitrate:'—',bandwidth:'—',buffer:'0.0s',dropped:0,codec:'—'});const [sourceQuality,setSourceQuality]=useState({resolution:'—',codec:'—',bitrate:'—'});
 const [resume,setResume]=useState(null);
 const ffmpegRef=useRef(null),ffmpegLoadRef=useRef(null),localFileRef=useRef(null),localInputNameRef=useRef('input.bin'),localStreamsRef=useRef([]),localAudioCache=useRef(new Map()),localSubtitleCache=useRef(new Map()),audioContextRef=useRef(null),audioMediaNodeRef=useRef(null),soundBassRef=useRef(null),soundVoiceRef=useRef(null),soundCompressorRef=useRef(null),soundGraphsRef=useRef(new WeakMap()),localServerSessionRef=useRef(null),remoteMediaRef=useRef(null),remoteSeekRef=useRef(null),remoteSeekKeyRef=useRef(''),seekHudTimerRef=useRef(null),seekHudDataRef=useRef({dir:0,seconds:0,at:0}),audioOffsetRef=useRef(0),audioSeekBusyRef=useRef(false),internalSeekRef=useRef(false),audioDelayRef=useRef(0),remoteAudioSwitchRef=useRef(0);
 const [mkvBusy,setMkvBusy]=useState(false),[mkvStatus,setMkvStatus]=useState(''),[localAudioSource,setLocalAudioSource]=useState('');
 const [remoteSession,setRemoteSession]=useState(''),[remoteMessage,setRemoteMessage]=useState('');
 const sourceRef=useRef('');
 const remoteCode=new URLSearchParams(location.search).get('remote')||'';
 const [remoteInput,setRemoteInput]=useState('');

 useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light'},[dark]);
 const revealControls=()=>{setShowControls(true);clearTimeout(hideControlsTimer.current);if(theater||cinema||isShellFullscreen)hideControlsTimer.current=setTimeout(()=>setShowControls(false),2800)};
 const fullscreenTheatre=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await playerShell.current?.requestFullscreen?.()}catch(e){console.warn('Fullscreen unavailable',e)}};
 useEffect(()=>{const sync=()=>setShellFullscreen(document.fullscreenElement===playerShell.current);document.addEventListener('fullscreenchange',sync);return()=>document.removeEventListener('fullscreenchange',sync)},[]);
 useEffect(()=>{clearTimeout(hideControlsTimer.current);setShowControls(true);if(theater||cinema||isShellFullscreen)hideControlsTimer.current=setTimeout(()=>setShowControls(false),2800);return()=>clearTimeout(hideControlsTimer.current)},[theater,cinema,isShellFullscreen,embedSrc,playing]);
 useEffect(()=>{const key=e=>{if(e.key==='Escape'&&theater&&!document.fullscreenElement)setTheater(false);if((theater||cinema)&&e.key.toLowerCase()==='f'&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)){e.preventDefault();fullscreenTheatre()}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[theater,cinema]);
 useEffect(()=>{const down=e=>{const v=video.current;if(!v||!source||embedSrc||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName))return;const k=e.key,code=e.keyCode;const backward=k==='ArrowLeft'||k==='Left'||k==='MediaRewind'||k==='MediaTrackPrevious'||code===37||code===412||code===227;const forward=k==='ArrowRight'||k==='Right'||k==='MediaFastForward'||k==='MediaTrackNext'||code===39||code===417||code===228;if(!backward&&!forward)return;e.preventDefault();e.stopPropagation();const dir=backward?-1:1;const next=Math.max(0,Math.min(Number.isFinite(v.duration)?v.duration:Infinity,v.currentTime+dir*10));v.currentTime=next;const now=Date.now(),prev=seekHudDataRef.current,seconds=prev.dir===dir&&now-prev.at<=900?prev.seconds+10:10;seekHudDataRef.current={dir,seconds,at:now};setSeekHud({dir,seconds});clearTimeout(seekHudTimerRef.current);seekHudTimerRef.current=setTimeout(()=>{setSeekHud(null);seekHudDataRef.current={dir:0,seconds:0,at:0}},900)};window.addEventListener('keydown',down,true);return()=>{window.removeEventListener('keydown',down,true);clearTimeout(seekHudTimerRef.current)}},[source,embedSrc]);
 useEffect(()=>{const onKeyDown=e=>{
  const target=e.target,tag=target?.tagName;
  if(['INPUT','TEXTAREA','SELECT','BUTTON'].includes(tag)||target?.isContentEditable)return;
  if(!video.current||!source||embedSrc)return;
  const v=video.current,k=e.key.toLowerCase();
  let handled=true;
  if(k===' '||k==='k'){e.preventDefault();if(v.paused)v.play().catch(()=>{});else v.pause()}
  else if(k==='j'||k==='l'){v.currentTime=Math.max(0,Math.min(v.duration||Infinity,v.currentTime+(k==='j'?-10:10)))}
  else if(k==='arrowleft'||k==='arrowright'){handled=false}
  else if(k==='arrowup'||k==='arrowdown'){e.preventDefault();setPlayerVolume(Math.max(0,Math.min(1,(muted?0:volume)+(k==='arrowup' ? 0.05 : -0.05))))}
  else if(k==='m'){setPlayerVolume(muted?(volume>0?volume:1):0)}
  else if(k==='f'){e.preventDefault();fullscreenTheatre()}
  else if(k==='home'||k==='0'){v.currentTime=0}
  else if(k==='end'){if(Number.isFinite(v.duration))v.currentTime=v.duration}
  else if(/^[1-9]$/.test(k)){if(Number.isFinite(v.duration))v.currentTime=v.duration*(Number(k)/10)}
  else if(k==='c'){if(captionTrack>=0)changeCaption(-1);else if(captionTracks.length)changeCaption(0);else if(v.textTracks?.length){const tracks=Array.from(v.textTracks);const next=tracks.findIndex(t=>t.mode!=='showing');tracks.forEach((t,i)=>t.mode=i===Math.max(0,next)?'showing':'hidden')}}
  else if(k==='>'|| (e.shiftKey&&k==='.' )){const next=Math.min(2,Math.round((speed+.25)*100)/100);setSpeed(next);v.playbackRate=next;if(audio.current)audio.current.playbackRate=next}
  else if(k==='<'|| (e.shiftKey&&k===',' )){const next=Math.max(.25,Math.round((speed-.25)*100)/100);setSpeed(next);v.playbackRate=next;if(audio.current)audio.current.playbackRate=next}
  else handled=false;
  if(handled){e.preventDefault();e.stopPropagation()}
 };window.addEventListener('keydown',onKeyDown);return()=>window.removeEventListener('keydown',onKeyDown)},[source,embedSrc,captionTrack,captionTracks,muted,volume,speed]);
 useEffect(()=>{const v=video.current;if(!v)return;
  const timeUpdate=()=>{setTime(v.currentTime);if(source)localStorage.setItem('streamvg-pos-'+source,String(v.currentTime));if(loop.a!=null&&loop.b!=null&&v.currentTime>=loop.b)v.currentTime=loop.a};
  const volumeChange=()=>{if(localAudioSource&&audio.current){setVolume(audio.current.volume);setMuted(audio.current.muted||audio.current.volume===0)}else{setVolume(v.volume);setMuted(v.muted||v.volume===0)}};
  const meta=()=>{setDuration(v.duration||0);if(source.startsWith('blob:')){setLevels([{i:0,height:v.videoHeight,width:v.videoWidth,bitrate:0,codec:'Original local file'}]);setLevel(0)}syncNativeTracks()};const play=()=>{setPlaying(true);setRemoteSession('')};const pause=()=>setPlaying(false);
  v.addEventListener('timeupdate',timeUpdate);v.addEventListener('loadedmetadata',meta);v.addEventListener('play',play);v.addEventListener('pause',pause);v.addEventListener('volumechange',volumeChange);volumeChange();
  return()=>{v.removeEventListener('timeupdate',timeUpdate);v.removeEventListener('loadedmetadata',meta);v.removeEventListener('play',play);v.removeEventListener('pause',pause);v.removeEventListener('volumechange',volumeChange)}
 },[source,loop,subtitle,localAudioSource]);
 useEffect(()=>{const id=setInterval(()=>{const v=video.current;if(!v)return;let b=0;if(v.buffered.length)b=Math.max(0,v.buffered.end(v.buffered.length-1)-v.currentTime);const q=v.getVideoPlaybackQuality?.();setStats(s=>({...s,buffer:b.toFixed(1)+'s',dropped:q?.droppedVideoFrames??s.dropped,resolution:v.videoWidth?(v.videoWidth+'×'+v.videoHeight):s.resolution}))},1000);return()=>clearInterval(id)},[]);

 useEffect(() => {
  const v = video.current, a = audio.current;
  if (!v || !a || !localAudioSource) return;

  let disposed = false;
  let lastSnapAt = 0;
  let seekVersion = 0;
  let seekTimer = null;
  let syncHoldUntil = 0;
  let cleanupListeners = null;

  const abortAudioStream = (force = false) => {
    clearTimeout(seekTimer);
    cleanupListeners?.();
    cleanupListeners = null;
    // A track switch may already have placed the new URL on this element.
    // Only clear this effect's own source during cleanup; seek restarts force-clear it.
    const ownSource = localAudioSource && a.src === new URL(localAudioSource, location.href).href;
    if (force || ownSource) {
      a.pause();
      a.removeAttribute('src');
      a.load(); // Forces Chrome to immediately close the old HTTP stream to Railway
    }
  };

  const startAudio = () => {
    if (disposed || v.paused || audioSeekBusyRef.current) return;
    if (!a.getAttribute('src')) return;
    a.playbackRate = v.playbackRate;
    a.play().catch(e => console.warn('[StreamVG][audio] Relay play skipped', e));
  };

  const onPlay = () => startAudio();
  const onPause = () => a.pause();
  const onWaiting = () => a.pause();
  const onPlaying = () => startAudio();
  const onRate = () => { a.playbackRate = v.playbackRate; };

  const onSeeking = () => {
    if (disposed || internalSeekRef.current) return;
    // Keep the user's seek position in control while the matching audio relay restarts.
    syncHoldUntil = Date.now() + 3000;
    clearTimeout(seekTimer);
    a.pause();
  };

  const onSeek = () => {
    if (disposed) return;
    if (internalSeekRef.current) {
      internalSeekRef.current = false;
      return;
    }

    const version = ++seekVersion;
    audioSeekBusyRef.current = true;
    abortAudioStream(true);

    // Wait 350ms after the user finishes tapping forward/backward
    seekTimer = setTimeout(() => {
      if (disposed || version !== seekVersion) return;

      const target = Math.max(0, v.currentTime);
      audioOffsetRef.current = target;

      const next = new URL(localAudioSource, location.href);
      next.searchParams.set('start', target.toFixed(3));
      next.searchParams.set('_s', String(version));

      const done = () => {
        if (disposed || version !== seekVersion) return;
        cleanup();
        audioSeekBusyRef.current = false;

        // The video already owns the user's seek position. Never move it to
        // match a newly opened relay; anchor the audio clock to that position.
        audioOffsetRef.current = target;
        syncHoldUntil = Date.now() + 3000;

        a.playbackRate = v.playbackRate;
        v.muted = true;
        if (!v.paused) {
          a.play().catch(e => console.warn('[StreamVG][audio] Resume after seek failed', e));
        }
      };

      const failed = () => {
        if (disposed || version !== seekVersion) return;
        cleanup();
        audioSeekBusyRef.current = false;
        console.error('[StreamVG][audio] Seek relay failed at', target);
      };

      const cleanup = () => {
        a.removeEventListener('canplay', done);
        a.removeEventListener('error', failed);
        if (cleanupListeners === cleanup) cleanupListeners = null;
      };

      cleanupListeners = cleanup;
      a.addEventListener('canplay', done, { once: true });
      a.addEventListener('error', failed, { once: true });

      a.src = next.href;
      a.load();
    }, 350);
  };

  const sync = () => {
    if (disposed || v.paused || v.seeking || audioSeekBusyRef.current || Date.now() < syncHoldUntil || a.paused || !Number.isFinite(a.currentTime) || !Number.isFinite(v.currentTime)) return;
    const targetVideoTime = audioOffsetRef.current + a.currentTime - audioDelayRef.current;
    const drift = targetVideoTime - v.currentTime;
    if (Math.abs(drift) > 1.5 && Date.now() - lastSnapAt > 2500) {
      lastSnapAt = Date.now();
      internalSeekRef.current = true;
      v.currentTime = targetVideoTime;
    } else if (Math.abs(drift) > 0.08) {
      const factor = Math.abs(drift) > 0.4 ? (drift > 0 ? 0.90 : 1.10) : (drift > 0 ? 0.97 : 1.03);
      a.playbackRate = v.playbackRate * factor;
    } else {
      a.playbackRate = v.playbackRate;
    }
  };

  v.addEventListener('play', onPlay);
  v.addEventListener('pause', onPause);
  v.addEventListener('seeking', onSeeking);
  v.addEventListener('seeked', onSeek);
  v.addEventListener('ratechange', onRate);
  v.addEventListener('waiting', onWaiting);
  v.addEventListener('playing', onPlaying);
  v.addEventListener('timeupdate', sync);
  a.addEventListener('canplay', startAudio);

  v.muted = true;
  a.volume = muted ? 0 : volume;
  a.muted = muted;
  a.playbackRate = v.playbackRate;
  if (!v.paused) startAudio();

  return () => {
    disposed = true;
    seekVersion++;
    audioSeekBusyRef.current = false;
    abortAudioStream();
    v.removeEventListener('play', onPlay);
    v.removeEventListener('pause', onPause);
    v.removeEventListener('seeking', onSeeking);
    v.removeEventListener('seeked', onSeek);
    v.removeEventListener('ratechange', onRate);
    v.removeEventListener('waiting', onWaiting);
    v.removeEventListener('playing', onPlaying);
    v.removeEventListener('timeupdate', sync);
    a.removeEventListener('canplay', startAudio);
  };
}, [localAudioSource]);
 useEffect(()=>{audioDelayRef.current=audioDelay},[audioDelay]);
 useEffect(()=>{const a=audio.current,v=video.current;if(!a||!v||!localAudioSource)return;a.volume=muted?0:volume;a.muted=muted;a.playbackRate=speed;if(!v.paused)a.play().then(()=>{v.muted=true}).catch(e=>{if(e?.name==='NotAllowedError'){v.muted=true;setMkvStatus('Click the Volume / Unmute button to start audio');console.warn('[StreamVG][audio] Browser blocked automatic relay playback; waiting for user gesture',e)}else{v.muted=false;console.warn('[StreamVG][audio] extracted audio could not start; keeping native audio active',e)}})},[volume,muted,speed,localAudioSource]);

 const destroy=()=>{remoteMediaRef.current=null;hls.current?.destroy();hls.current=null;if(dash.current){try{dash.current.reset()}catch{}}dash.current=null;try{audio.current?.pause();audio.current&&(audio.current.src='')}catch{}if(video.current){video.current.muted=muted;video.current.defaultMuted=muted}setLocalAudioSource('');localServerSessionRef.current=null;setLevels([]);setAudioTracks([]);setAudioTrack(-1);setCaptionTracks([]);setCaptionTrack(-1)};

 const prepareRemoteMedia=async target=>{
  const current=target;
  try{
   setMkvStatus('Checking remote audio and subtitle tracks…');
   const r=await fetch(API_BASE+'/api/remote-media-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:target})});
   const d=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(d.error||'Remote track scan unavailable');
   if(current!==sourceRef.current)return;
   remoteMediaRef.current={token:d.token,streams:d.streams||[]};
   const sourceVideo=(d.streams||[]).find(x=>x.codec_type==='video');
   setSourceQuality(sourceVideo?{resolution:sourceVideo.width&&sourceVideo.height?sourceVideo.width+'×'+sourceVideo.height:'Unknown',codec:sourceVideo.codec_name||'Unknown',bitrate:sourceVideo.bit_rate?((Number(sourceVideo.bit_rate)/1000000).toFixed(2)+' Mbps'):'Unknown'}:{resolution:'Not detected',codec:'—',bitrate:'—'});
   const audios=(d.streams||[]).filter(x=>x.codec_type==='audio');
   const subs=(d.streams||[]).filter(x=>x.codec_type==='subtitle');
   setAudioTracks(audios.map((x,i)=>({i,label:x.title||x.language||('Audio '+(i+1)),lang:x.language||'',codec:x.codec_name||'',channels:x.channels||0})));
   setAudioTrack(-1);
   const audioProbe=document.createElement('audio');const needsServerRelay=audios.some(x=>{const c=String(x.codec_name||'').toLowerCase(),profile=String(x.profile||'').toLowerCase();if(['eac3','ac3','dts','dca','truehd','mlp','flac','alac','pcm_s16le','pcm_s24le','pcm_s32le','pcm_bluray','wmav1','wmav2','wmapro','amr_nb','amr_wb','vorbis'].includes(c)||c.startsWith('pcm_'))return true;if(c==='opus')return !audioProbe.canPlayType('audio/webm; codecs="opus"')&&!audioProbe.canPlayType('audio/ogg; codecs="opus"');if(c==='mp3')return !audioProbe.canPlayType('audio/mpeg');if(c==='aac')return /he-aac|high efficiency/.test(profile)&&!audioProbe.canPlayType('audio/mp4; codecs="mp4a.40.5"');return false});
   if(needsServerRelay&&audios.length){setMkvStatus('Unsupported browser audio codec detected — starting AAC-LC relay…');setTimeout(()=>changeAudio(0),0)}
   setCaptionTracks(subs.map((x,i)=>({i,label:x.title||x.language||('Subtitle '+(i+1)),lang:x.language||'',codec:x.codec_name||''})));
   setCaptionTrack(-1);
   setMkvStatus(audios.length+' audio track(s), '+subs.length+' subtitle track(s) found');
  }catch(e){console.warn('[StreamVG][remote-media] Track scan failed:',e?.message||e);setSourceQuality({resolution:'Not detected',codec:'—',bitrate:'—'});setMkvStatus('Original playback is active. Source details could not be read.')}
 };

 const addHistory=u=>{let h=[{url:u,host:new URL(u).host,title:u.split('/').pop()||u,at:Date.now()},...history.filter(x=>x.url!==u)].slice(0,15);setHistory(h);localStorage.setItem(HIST,JSON.stringify(h))};

 const resolveUrl=async input=>{const direct=/\.(m3u8|mpd|mp4|webm|m4v|mov|ogv|ogg|mkv|ts)(?:[?#]|$)/i.test(input);if(direct)return input;setResolving(true);try{let current=input;const seen=new Set();for(let depth=0;depth<6;depth++){if(seen.has(current))break;seen.add(current);const r=await fetch(API_BASE+'/api/resolve?url='+encodeURIComponent(current));const d=await r.json();if(d.kind==='media'&&d.url)return d.url;const next=[...(d.links||[]),...(d.iframes||[])].find(x=>x&&!seen.has(x));if(!next)break;current=next}throw new Error('No playable media found')}finally{setResolving(false)}};
 const load=async(input=url,fromHistory=false)=>{
  if(!input)return;try{new URL(input)}catch{alert('Please enter a valid video URL.');return}
  unlockAudio();audio.current?.load();
  const original=input;let playable=input;setEmbedSrc('');sourceRef.current=original;
  if(isYouTube(input)){const e=youtubeEmbed(input);if(e){destroy();setRemoteSession('');setSource(original);setLevels([]);setLevel(-1);setResume(null);setEmbedSrc(e);setEngine('YouTube Player');if(!fromHistory)addHistory(original);window.history.pushState({},'', '?url='+encodeURIComponent(original));return}}
  if(isTeraBox(input)){try{playable=await resolveUrl(input)}catch{setEngine('TeraBox • No playable media found');alert('StreamVG could not resolve this TeraBox video.');return}}else{try{playable=await resolveUrl(input)}catch{setEngine('Resolver • No playable media found');alert('StreamVG could not find a playable video from this URL.');return}}
  destroy();setSourceQuality({resolution:'—',codec:'—',bitrate:'—'});localFileRef.current=null;localStreamsRef.current=[];localAudioCache.current.clear();localSubtitleCache.current.clear();setMkvStatus('');setSource(original);setLevels([]);setLevel(-1);setResume(null);
  const v=video.current;const actual=proxy?escUrl(playable):playable;const low=playable.toLowerCase();
  if(low.includes('.m3u8')){
   setEngine('HLS.js');sourceRef.current=playable;prepareRemoteMedia(playable);
   if(Hls.isSupported()){const x=new Hls({enableWorker:true});hls.current=x;
    const syncHlsTracks=()=>{const ats=x.audioTracks||[];setAudioTracks(ats.map((t,i)=>({i,label:t.name||t.lang||t.language||t.groupId||('Audio '+(i+1)),lang:t.lang||t.language||'',codec:t.audioCodec||t.codecSet||''})));if(Number.isInteger(x.audioTrack))setAudioTrack(x.audioTrack);const sts=x.subtitleTracks||[];setCaptionTracks(sts.map((t,i)=>({i,label:t.name||t.lang||('Subtitle '+(i+1)),lang:t.lang||''})))};
    x.on(Hls.Events.MANIFEST_PARSED,(_,d)=>{setLevels(d.levels.map((l,i)=>({i,height:l.height,width:l.width,bitrate:l.bitrate,codec:l.videoCodec||l.codecs||'—'})));syncHlsTracks()});
    x.on(Hls.Events.AUDIO_TRACKS_UPDATED,syncHlsTracks);x.on(Hls.Events.AUDIO_TRACK_SWITCHED,(_,d)=>setAudioTrack(d.id));x.on(Hls.Events.SUBTITLE_TRACKS_UPDATED,syncHlsTracks);
    x.on(Hls.Events.LEVEL_SWITCHED,(_,d)=>{const l=x.levels[d.level];setLevel(d.level);setStats(s=>({...s,resolution:l?.width?(l.width+'×'+l.height):s.resolution,bitrate:l?.bitrate?((l.bitrate/1000000).toFixed(2)+' Mbps'):s.bitrate,bandwidth:x.bandwidthEstimate?((x.bandwidthEstimate/1000000).toFixed(2)+' Mbps'):s.bandwidth,codec:l?.videoCodec||l?.codecs||s.codec}))});
    x.loadSource(actual);x.attachMedia(v);
   }else if(v.canPlayType('application/vnd.apple.mpegurl'))v.src=actual;else{alert('HLS is not supported by this browser.');return}
  }else if(low.includes('.mpd')){
   setEngine('DASH.js');sourceRef.current=playable;prepareRemoteMedia(playable);
   const d=dashjs.MediaPlayer().create();dash.current=d;
   const readDash=()=>{try{
    const reps=d.getRepresentationsByTypeUnfiltered?.('video')||d.getRepresentationsByType('video')||[];
    setLevels(reps.map((r,i)=>({i,height:r.height,width:r.width,bitrate:r.bitrateInKbit?Math.round(r.bitrateInKbit*1000):(r.bandwidth||0),codec:r.codecs||r.codec||'—'})));
    const cur=d.getCurrentRepresentationForType('video');
    if(cur){const i=reps.findIndex(r=>r.id===cur.id);setLevel(i>=0?i:-1);setStats(s=>({...s,resolution:cur.width&&cur.height?(cur.width+'×'+cur.height):s.resolution,bitrate:cur.bitrateInKbit?((cur.bitrateInKbit/1000).toFixed(2)+' Mbps'):cur.bandwidth?((cur.bandwidth/1000000).toFixed(2)+' Mbps'):s.bitrate,codec:cur.codecs||cur.codec||s.codec}))}
   }catch(err){console.error('DASH representation read error',err)}};
   const syncDashTracks=()=>{try{const ats=d.getTracksFor?.('audio')||[];const cur=d.getCurrentTrackFor?.('audio');setAudioTracks(ats.map((t,i)=>({i,label:t.labels?.map(x=>x.text).filter(Boolean).join(' / ')||t.lang||t.roles?.join(', ')||t.id||('Audio '+(i+1)),lang:t.lang||'',codec:t.codec||t.codecString||''})));const active=ats.findIndex(t=>t.id===cur?.id);if(active>=0)setAudioTrack(active)}catch(err){console.warn('DASH audio track list update failed',err)}try{const sts=d.getTracksFor?.('text')||[];setCaptionTracks(sts.map((t,i)=>({i,label:t.lang||t.id||('Subtitle '+(i+1)),lang:t.lang||''})))}catch{}};
   const onDashReady=()=>{readDash();syncDashTracks();setTimeout(()=>{readDash();syncDashTracks()},500);setTimeout(()=>v.play().catch(()=>{}),0)};
   d.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED,onDashReady);d.on(dashjs.MediaPlayer.events.TRACKS_ADDED,syncDashTracks);d.on(dashjs.MediaPlayer.events.CURRENT_TRACK_CHANGED,syncDashTracks);
   d.on(dashjs.MediaPlayer.events.QUALITY_CHANGE_RENDERED,()=>{readDash()});
   d.on(dashjs.MediaPlayer.events.ERROR,e=>{console.error('DASH error',e);setEngine('DASH.js • Error')});
   try{d.initialize(v,actual,false)}catch(err){console.error(err);setEngine('DASH.js • Error');alert('DASH could not be loaded. The stream may be unsupported or unavailable.')}
  }else{setEngine(input.startsWith('blob:')?'HTML5 Local':'HTML5 Native');v.src=actual;v.play().catch(()=>{});if(!input.startsWith('blob:')){sourceRef.current=playable;prepareRemoteMedia(playable)}}
  if(!original.startsWith('blob:'))addHistory(original);
  if(!fromHistory){const p=Number(localStorage.getItem('streamvg-pos-'+input)||0);if(p>5)setResume(p)}
  window.history.pushState({},'',original.startsWith('blob:')?location.pathname:'?url='+encodeURIComponent(original));
 };

 const getLocalFfmpeg=async()=>{if(ffmpegRef.current?.loaded)return ffmpegRef.current;if(ffmpegLoadRef.current)return ffmpegLoadRef.current;ffmpegLoadRef.current=(async()=>{const f=new FFmpeg();const base='https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';const [coreURL,wasmURL,workerURL]=await Promise.all([toBlobURL(base+'/ffmpeg-core.js','text/javascript'),toBlobURL(base+'/ffmpeg-core.wasm','application/wasm'),toBlobURL(base+'/ffmpeg-core.worker.js','text/javascript')]);await f.load({coreURL,wasmURL,workerURL,classWorkerURL:workerURL});f.on('log',({message})=>{if(message)setMkvStatus(String(message).slice(-140))});ffmpegRef.current=f;return f})().catch(e=>{ffmpegLoadRef.current=null;throw e});return ffmpegLoadRef.current};
 const localExt=f=>{const m=String(f?.name||'').toLowerCase().match(/\.([a-z0-9]+)$/);return m?m[1]:'bin'};
 const readLocalProbe=async(f)=>{const ff=await getLocalFfmpeg();const input='input.'+localExt(f);localInputNameRef.current=input;setMkvStatus('Reading media tracks…');await ff.writeFile(input,await fetchFile(f));const code=await ff.ffprobe(['-v','error','-show_streams','-show_format','-of','json',input,'-o','probe.json']);if(code!==0)throw new Error('Could not inspect this media file');const raw=await ff.readFile('probe.json','utf8');return typeof raw==='string'?JSON.parse(raw):JSON.parse(new TextDecoder().decode(raw))};
 
 const localSubtitleUrl=async(index)=>{const cached=localSubtitleCache.current.get(index);if(cached)return cached;const session=localServerSessionRef.current;if(session?.token){const r=await fetch(API_BASE+'/api/local-subtitle/'+session.token+'/'+index);if(!r.ok)throw new Error(await r.text()||'Subtitle conversion failed');const blob=await r.blob();const u=URL.createObjectURL(new Blob([blob],{type:'text/vtt'}));localSubtitleCache.current.set(index,u);return u}const ff=await getLocalFfmpeg();const input=localInputNameRef.current;setMkvStatus('Extracting subtitle '+(index+1)+'…');const out='local-sub-'+index+'.vtt';const code=await ff.exec(['-i',input,'-map','0:s:'+index,'-c:s','webvtt',out]);if(code!==0)throw new Error('This subtitle track is image-based or cannot be converted to WebVTT');const data=await ff.readFile(out);const u=URL.createObjectURL(new Blob([data.buffer],{type:'text/vtt'}));localSubtitleCache.current.set(index,u);return u};
 const switchLocalAudio=async(index)=>{if(!localFileRef.current)return;const v=video.current,a=audio.current;if(!v||!a)return;setMkvBusy(true);try{unlockAudio();const stream=localStreamsRef.current.filter(x=>x.codec_type==='audio')[index];console.log('[StreamVG][audio] switching track',{index,codec:stream?.codec_name});const pos=v.currentTime;const wasPlaying=!v.paused;if(wasPlaying)v.pause();const u=await localAudioUrl(index,stream,pos);a.pause();a.src=u;a.load();await new Promise((resolve,reject)=>{const done=()=>{cleanup();resolve()};const fail=()=>{cleanup();reject(a.error||new Error('Audio track failed to load'))};const cleanup=()=>{a.removeEventListener('canplay',done);a.removeEventListener('error',fail)};a.addEventListener('canplay',done,{once:true});a.addEventListener('error',fail,{once:true})});a.playbackRate=v.playbackRate;a.volume=muted?0:volume;a.muted=muted;v.currentTime=audioOffsetRef.current+(a.currentTime||0);if(wasPlaying){await Promise.all([a.play(),v.play()]);v.muted=true}else v.muted=true;setLocalAudioSource(u);setAudioTrack(index);setMkvStatus('Audio track '+(index+1)+' active')}catch(e){console.error('[StreamVG][audio] Audio track switch failed',e);setMkvStatus(e?.message||'Audio track conversion failed')}finally{setMkvBusy(false)}};
 const prepareLocal=async(f)=>{if(!f)return;destroy();localFileRef.current=f;setLocalAudioSource('');localAudioCache.current.clear();localSubtitleCache.current.clear();setMkvBusy(true);setMkvStatus('Loading local media engine…');setSource('');setEngine('Local • FFmpeg compatibility engine');setLevels([]);setLevel(-1);setAudioTracks([]);setAudioTrack(-1);setCaptionTracks([]);setCaptionTrack(-1);try{const probe=await readLocalProbe(f);const streams=Array.isArray(probe.streams)?probe.streams:[];localStreamsRef.current=streams;const videoStream=streams.find(x=>x.codec_type==='video');const audios=streams.filter(x=>x.codec_type==='audio');const subs=streams.filter(x=>x.codec_type==='subtitle');if(!videoStream)throw new Error('No video stream found');const aTracks=audios.map((x,i)=>({i,label:x.tags?.title||x.tags?.language||x.metadata?.title||('Audio '+(i+1)),lang:x.tags?.language||x.tags?.language_ietf||'',codec:x.codec_name||''}));const sTracks=subs.map((x,i)=>({i,label:x.tags?.title||x.tags?.language||x.metadata?.title||('Subtitle '+(i+1)),lang:x.tags?.language||x.tags?.language_ietf||'',codec:x.codec_name||''}));setAudioTracks(aTracks);setCaptionTracks(sTracks);if(!audios.length)throw new Error('No audio track found in this media');const u=await localAudioUrl(0,audios[0]);setSource(u);setEngine('Local • FFmpeg compatibility engine');setAudioTrack(0);setLevels([{i:0,height:videoStream.height,width:videoStream.width,bitrate:Number(videoStream.bit_rate)||0,codec:videoStream.codec_name||'Original video'}]);const el=video.current;el.muted=false;el.defaultMuted=false;el.volume=1;el.src=u;el.load();await el.play().catch(()=>{});if(sTracks.length){try{const sub=await localSubtitleUrl(0);setSubtitle(sub);setCaptionTrack(0);setMkvStatus('Video, audio and subtitle ready')}catch{setMkvStatus('Video + audio ready; one or more subtitles use an unsupported image format')}}else setMkvStatus('Video + audio ready')}catch(e){console.error('Local media engine error',e);setEngine('Local • Unsupported');setMkvStatus(e?.message||'Could not process this media file');alert('StreamVG could not process this local media file. '+(e?.message||'The browser may not support this codec, or the file may be too large for browser memory.'))}finally{setMkvBusy(false)}};
 const syncNativeTracks=()=>{const v=video.current;if(!v||remoteMediaRef.current)return;try{const ats=v.audioTracks;if(ats&&ats.length){setAudioTracks(Array.from({length:ats.length},(_,i)=>({i,label:ats[i].label||ats[i].language||('Audio '+(i+1)),lang:ats[i].language||''})));setAudioTrack(0)}else{setAudioTracks([]);setAudioTrack(-1)}}catch{setAudioTracks([]);setAudioTrack(-1)}try{const ts=v.textTracks;if(ts&&ts.length)setCaptionTracks(Array.from({length:ts.length},(_,i)=>({i,label:ts[i].label||ts[i].language||('Subtitle '+(i+1)),lang:ts[i].language||''})))}catch{}}
 const unlockAudio=()=>{try{const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return null;const ctx=audioContextRef.current||new Ctx();audioContextRef.current=ctx;if(ctx.state==='suspended')ctx.resume().catch(e=>console.error('[StreamVG][audio] AudioContext resume failed',e));return ctx}catch(e){console.error('[StreamVG][audio] AudioContext setup failed',e);return null}};
 const applySoundProfile=()=>{const target=localAudioSource?audio.current:null;if(!target)return;let graph=soundGraphsRef.current.get(target);if(soundMode==='normal'&&bassLevel===0){if(graph){graph.bass.gain.value=0;graph.voice.gain.value=0;graph.comp.threshold.value=-26}return}const ctx=unlockAudio();if(!ctx)return;try{if(!graph){const src=ctx.createMediaElementSource(target),bass=ctx.createBiquadFilter(),voice=ctx.createBiquadFilter(),comp=ctx.createDynamicsCompressor();bass.type='lowshelf';bass.frequency.value=120;voice.type='peaking';voice.frequency.value=2200;voice.Q.value=.9;comp.threshold.value=-26;comp.knee.value=18;comp.ratio.value=3.2;comp.attack.value=.004;comp.release.value=.22;src.connect(bass);bass.connect(voice);voice.connect(comp);comp.connect(ctx.destination);graph={bass,voice,comp};soundGraphsRef.current.set(target,graph);audioMediaNodeRef.current=src;soundBassRef.current=bass;soundVoiceRef.current=voice;soundCompressorRef.current=comp}graph.bass.gain.value=bassLevel+(soundMode==='bass'?5:(soundMode==='vocal'?-3:0));graph.voice.gain.value=soundMode==='vocal'?4:(soundMode==='overall'?1.5:0);graph.comp.threshold.value=soundMode==='vocal'?-30:-26}catch(e){console.warn('[StreamVG][sound] Processing not available for this stream (the source may block audio processing)',e)}};
 useEffect(()=>{applySoundProfile()},[localAudioSource,engine,soundMode,bassLevel]);
const enableAudio=()=>{const v=video.current,a=audio.current;unlockAudio();if(!v)return;const n=volume>0?volume:1;if(localAudioSource){v.muted=true;v.defaultMuted=true;if(a){a.muted=false;a.volume=n;a.play().catch(e=>console.error('[StreamVG][audio] manual extracted audio play failed',e))}}else{v.muted=false;v.defaultMuted=false;v.volume=n;if(a)a.muted=true}setMuted(false);setVolume(n);v.play().catch(e=>console.error('[StreamVG][audio] video play failed',e))};
 const setPlayerVolume=x=>{const v=video.current,a=audio.current;const n=Math.max(0,Math.min(1,Number(x)));setVolume(n);setMuted(n===0);if(localAudioSource){if(v)v.muted=true;if(a){a.volume=n;a.muted=n===0}}else if(v){v.volume=n;v.muted=n===0}};
 const ensureLocalServerSession=async(f)=>{const key=f?.name+'|'+f?.size+'|'+f?.lastModified;const old=localServerSessionRef.current;if(old?.key===key)return old;console.log('[StreamVG][audio] uploading local media to native FFmpeg server engine',{name:f?.name,size:f?.size});setMkvStatus('Preparing local audio engine…');const r=await fetch(API_BASE+'/api/local-session',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-StreamVG-File-Name':encodeURIComponent(f?.name||'local-media')},body:f});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d?.error||('Local server engine returned HTTP '+r.status));console.log('[StreamVG][audio] server probe complete',{bytes:d.size,audio:d.streams?.filter(x=>x.codec_type==='audio')});const session={key,token:d.token,streams:Array.isArray(d.streams)?d.streams:[]};localServerSessionRef.current=session;return session};
const localAudioUrl=async(index,stream,start=0)=>{const session=localServerSessionRef.current;if(!session)throw new Error('Local media session is not ready');const audioStreams=session.streams.filter(x=>x.codec_type==='audio');const meta=audioStreams[index];console.log('[StreamVG][audio] requesting extracted track',{track:index,codec:meta?.codec_name||meta?.codec||stream?.codec_name||'unknown',start});setMkvStatus('Extracting audio track '+(index+1)+'…');audioOffsetRef.current=Math.max(0,Number(start)||0);return API_BASE+'/api/local-audio/'+session.token+'?track='+index+'&start='+encodeURIComponent(audioOffsetRef.current)};
const prepareNativeLocalAudio=async(f)=>{try{const session=await ensureLocalServerSession(f);const streams=session.streams;localStreamsRef.current=streams;const audios=streams.filter(x=>x.codec_type==='audio');const subs=streams.filter(x=>x.codec_type==='subtitle');setAudioTracks(audios.map((x,i)=>({i,label:x.tags?.title||x.tags?.language||x.metadata?.title||('Audio '+(i+1)),lang:x.tags?.language||x.tags?.language_ietf||'',codec:x.codec_name||''})));setCaptionTracks(subs.map((x,i)=>({i,label:x.tags?.title||x.tags?.language||x.metadata?.title||('Subtitle '+(i+1)),lang:x.tags?.language||x.tags?.language_ietf||'',codec:x.codec_name||''})));audios.forEach((x,i)=>console.log('[StreamVG][audio] detected track '+i,{codec:x.codec_name,language:x.tags?.language,title:x.tags?.title,channels:x.channels,sampleRate:x.sample_rate}));if(audios.length){unlockAudio();const u=await localAudioUrl(0,audios[0],video.current?.currentTime||0);const a=audio.current;if(a){a.onerror=e=>console.error('[StreamVG][audio] HTMLAudioElement error',e?.target?.error);a.oncanplay=()=>console.log('[StreamVG][audio] extracted audio canplay',{readyState:a.readyState,duration:a.duration});a.onplaying=()=>console.log('[StreamVG][audio] extracted audio playing');a.onstalled=()=>console.warn('[StreamVG][audio] extracted audio stalled');a.src=u;a.load();a.volume=volume;a.muted=muted;const p=a.play();p?.then(()=>{if(video.current)video.current.muted=true;setLocalAudioSource(u);setAudioTrack(0);setMuted(false);console.log('[StreamVG][audio] extracted audio play OK')}).catch(e=>console.error('[StreamVG][audio] extracted audio autoplay/play failed',e))}}if(subs.length){try{const su=await localSubtitleUrl(0);setSubtitle(su);setCaptionTrack(0)}catch(e){console.warn('[StreamVG][audio] subtitle extraction failed',e)}}setMkvStatus(audios.length?'Video + server-converted audio ready':'Video ready; no audio track found')}catch(e){console.error('[StreamVG][audio] Local audio engine error',e);setMkvStatus('Video is playing; audio engine failed: '+(e?.message||'unknown error'))}};
 const localPlay=f=>{if(!f)return;setUrl('');setEmbedSrc('');setLocalAudioSource('');localFileRef.current=f;localAudioCache.current.clear();localSubtitleCache.current.clear();localStreamsRef.current=[];setMkvStatus('');localServerSessionRef.current=null;const ext=localExt(f);const needsEngine=['mkv','avi','flv','ts','m2ts','mts','mpeg','mpg','wmv','asf','vob','ogm','ogv','rm','rmvb','3gp','3g2','divx','xvid'].includes(ext);destroy();const u=URL.createObjectURL(f);setSource(u);setEngine(needsEngine?'HTML5 Local • Native':'HTML5 Local');setLevels([]);setLevel(-1);setAudioTracks([]);setAudioTrack(-1);setCaptionTracks([]);setCaptionTrack(-1);setVolume(1);setMuted(false);const v=video.current;v.muted=false;v.defaultMuted=false;v.volume=1;let fallbackStarted=false;const fallback=()=>{if(fallbackStarted)return;fallbackStarted=true;v.removeEventListener('error',fallback);URL.revokeObjectURL(u);if(needsEngine){setMkvStatus('Native playback failed — switching to compatibility engine…');prepareLocal(f)}else{setEngine('Local • Unsupported');setMkvStatus('This local format is not supported by the browser')}};v.addEventListener('error',fallback,{once:true});v.src=u;v.load();v.play().catch(()=>{if(needsEngine)fallback()});setMkvStatus('Video playing — preparing multi-track audio compatibility…');prepareNativeLocalAudio(f);};
 const addSubtitle=f=>{if(!f)return;const r=new FileReader();r.onload=()=>{let t=String(r.result).replace(/\r/g,'');if(f.name.toLowerCase().endsWith('.srt')){t='WEBVTT\\n\\n'+t.replace(/(\\d{2}:\\d{2}:\\d{2}),(\\d{3})/g,'$1.$2').replace(/^\\d+\\s*\\n/gm,'')}const b=new Blob([t],{type:'text/vtt'});setSubtitle(URL.createObjectURL(b));setCaptionTracks([{i:0,label:f.name.replace(/\.(srt|vtt)$/i,''),lang:''}]);setCaptionTrack(0)};r.readAsText(f)};
 const screenshot=()=>{const v=video.current;if(!v.videoWidth)return;const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);const a=document.createElement('a');a.href=c.toDataURL('image/png');a.download='streamvg-screenshot.png';a.click()};
 const sleepChange=x=>{setSleep(x);clearTimeout(sleepTimer.current);if(x==='Custom'){const m=Number(prompt('Sleep timer minutes:', '90'));if(Number.isFinite(m)&&m>0)sleepTimer.current=setTimeout(()=>video.current?.pause(),m*60000);return}if(x!=='Off')sleepTimer.current=setTimeout(()=>video.current?.pause(),Number(x)*60000)};
 const changeAudio=i=>{let x=Number(i);if(!Number.isFinite(x))return;if(remoteMediaRef.current){const tracks=remoteMediaRef.current.streams.filter(t=>t.codec_type==='audio');const switchId=++remoteAudioSwitchRef.current;if(x<0){setAudioTrack(-1);setLocalAudioSource('');audioOffsetRef.current=0;if(video.current)video.current.muted=muted;return}if(!tracks[x])return;const token=remoteMediaRef.current.token;setMkvBusy(true);const v=video.current,el=audio.current,pos=v?.currentTime||0,wasPlaying=!!v&&!v.paused;audioOffsetRef.current=pos;const url=API_BASE+'/api/remote-audio/'+token+'?track='+x+'&start='+encodeURIComponent(pos.toFixed(3));el.pause();el.oncanplay=null;el.onerror=null;el.removeAttribute('src');el.load();el.oncanplay=async()=>{el.oncanplay=null;if(switchId!==remoteAudioSwitchRef.current)return;if(v&&Math.abs(v.currentTime-pos)>1.5){setMkvBusy(false);changeAudio(x);return}try{el.playbackRate=v?.playbackRate||1;el.volume=muted?0:volume;el.muted=muted;if(v){internalSeekRef.current=true;v.currentTime=audioOffsetRef.current+(el.currentTime||0)}let autoplayBlocked=false;if(wasPlaying){try{await Promise.all([el.play(),v.play()])}catch(err){if(err?.name==='NotAllowedError'){autoplayBlocked=true;console.warn('[StreamVG][audio] Browser blocked automatic relay playback; waiting for user gesture')}else throw err}}if(switchId!==remoteAudioSwitchRef.current)return;if(v)v.muted=true;setLocalAudioSource(url);setAudioTrack(x);setMkvStatus(autoplayBlocked?'Click the Volume / Unmute button to start audio':'Remote audio track '+(x+1)+' active')}catch(err){if(switchId!==remoteAudioSwitchRef.current)return;if(v){v.muted=false;if(wasPlaying)v.play().catch(()=>{})}setMkvStatus('Could not start this audio track: '+(err?.message||'unknown error'))}finally{if(switchId===remoteAudioSwitchRef.current)setMkvBusy(false)}};el.onerror=()=>{if(switchId!==remoteAudioSwitchRef.current)return;el.onerror=null;if(v)v.muted=false;setLocalAudioSource('');setMkvStatus('Could not load this audio track; original audio restored');setMkvBusy(false)};el.src=url;el.load();return}if(localFileRef.current&&localStreamsRef.current.some(s=>s.codec_type==='audio')){if(x<0)x=0;switchLocalAudio(x);return}if(hls.current){const ts=hls.current.audioTracks||[];if(x<0){hls.current.audioTrack=-1;setAudioTrack(-1)}else if(ts[x]){hls.current.audioTrack=x;setAudioTrack(x)}return}if(dash.current){try{const ts=dash.current.getTracksFor?.('audio')||[];if(!ts.length)return;if(x<0)x=0;if(ts[x]){dash.current.setCurrentTrack(ts[x]);setAudioTrack(x)}return}catch(err){console.error('DASH audio switch failed',err);return}}if(video.current?.audioTracks){try{if(x<0)x=0;Array.from(video.current.audioTracks).forEach((t,j)=>{t.enabled=j===x});setAudioTrack(x)}catch(err){console.error('Native audio switch failed',err)}}};
 const changeCaption=i=>{const x=Number(i);if(remoteMediaRef.current){if(x<0){setCaptionTrack(-1);setSubtitle('');return}const token=remoteMediaRef.current.token;setMkvBusy(true);fetch(API_BASE+'/api/remote-subtitle/'+token+'/'+x).then(async r=>{if(!r.ok)throw new Error(await r.text()||'Subtitle conversion failed');return r.blob()}).then(blob=>{const u=URL.createObjectURL(new Blob([blob],{type:'text/vtt'}));setSubtitle(u);setCaptionTrack(x);setMkvStatus('Remote subtitle '+(x+1)+' active')}).catch(e=>setMkvStatus(e?.message||'This subtitle format is not supported')).finally(()=>setMkvBusy(false));return}if(localFileRef.current&&localStreamsRef.current.some(s=>s.codec_type==='subtitle')){if(x<0){setCaptionTrack(-1);setSubtitle('');return}setMkvBusy(true);localSubtitleUrl(x).then(u=>{setSubtitle(u);setCaptionTrack(x);setMkvStatus('MKV subtitle '+(x+1)+' active')}).catch(e=>setMkvStatus(e?.message||'Subtitle conversion failed')).finally(()=>setMkvBusy(false));return}setCaptionTrack(x);if(hls.current){hls.current.subtitleTrack=x}else if(dash.current){try{const ts=dash.current.getTracksFor?.('text')||[];if(ts[x])dash.current.setCurrentTrack?.(ts[x])}catch{}}else if(video.current?.textTracks){try{Array.from(video.current.textTracks).forEach((t,j)=>{t.mode=j===x?'showing':'hidden'})}catch{}}};
 const downloadVideo=()=>{if(!source)return;window.location.href='https://vgsave.pages.dev/?url='+encodeURIComponent(source)};
 const codeSnippet=()=>{if(!source)return'Play a stream first.';if(codeType==='iframe')return '<iframe src="'+share+'" width="100%" height="500" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>';if(codeType==='hls')return "const video = document.querySelector('video');\\nconst hls = new Hls();\\nhls.loadSource('"+source.replace(/'/g,"\\\\'")+"');\\nhls.attachMedia(video);";if(codeType==='videojs')return "const player = videojs('streamvg-video');\\nplayer.src({src: '"+source.replace(/'/g,"\\\\'")+"', type: '"+(source.toLowerCase().includes('.m3u8')?'application/x-mpegURL':source.toLowerCase().includes('.mpd')?'application/dash+xml':'video/mp4')+"'});";return 'ffprobe -hide_banner "'+source+'"\\nffmpeg -i "'+source+'" -c copy output.mp4'};
 const share=location.origin+'/?url='+encodeURIComponent(source);
 const soundSupported=!!localAudioSource;
 const qualityHeights=[2160,1440,1080,720,480,360,240,144];
 const canChangeQuality=!!hls.current||!!dash.current;
 const qualityOptions=qualityHeights.map(height=>({height,level:levels.filter(l=>Number(l.height)===height).sort((a,b)=>(b.bitrate||0)-(a.bitrate||0))[0]?.i??null})).filter(q=>q.level!==null);
 const startRemote=async()=>{try{setRemoteMessage('Creating secure TV connection…');const r=await fetch(location.origin+'/api/remote/create',{method:'POST'});const d=await r.json();if(!r.ok||!d.code)throw new Error(d.error||'Could not create remote connection');setRemoteSession(d.code);setRemoteMessage('Ready. Scan this QR code with your phone.')}catch(e){setRemoteMessage(e.message||'Could not create remote connection')}};
 const sendRemote=async()=>{const value=remoteInput.trim();if(!value)return;try{new URL(value)}catch{setRemoteMessage('Please enter a valid video URL.');return}try{setRemoteMessage('Sending link to your TV…');const r=await fetch(location.origin+'/api/remote/'+encodeURIComponent(remoteCode)+'/play',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:value})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Could not send the link');setRemoteMessage('Sent! Your TV should start playing now.')}catch(e){setRemoteMessage(e.message||'Could not send the link')}};
 useEffect(()=>{if(!remoteSession)return;let active=true,busy=false;const poll=async()=>{if(busy)return;busy=true;try{const r=await fetch(location.origin+'/api/remote/'+encodeURIComponent(remoteSession)+'/poll');const d=await r.json();if(!r.ok)throw new Error(d.error||'TV connection expired');if(active&&d.url){setUrl(d.url);setRemoteMessage('Link received. Starting playback…');setRemoteSession('');await load(d.url)}}catch(e){if(active)setRemoteMessage(e.message||'TV connection lost')}finally{busy=false}};poll();const id=setInterval(poll,1600);return()=>{active=false;clearInterval(id)}},[remoteSession]);

 if(remoteCode)return <div className="app remotePage"><main className="remoteCard"><div className="brand"><span>SV</span><div><b>StreamVG</b><small>PHONE REMOTE</small></div></div><h1>Send video to your TV</h1><p>Paste your video link below. Your Samsung TV will receive it and start playback.</p><form onSubmit={e=>{e.preventDefault();sendRemote()}}><input autoComplete="url" inputMode="url" value={remoteInput} onChange={e=>setRemoteInput(e.target.value)} placeholder="Paste video URL here"/><button className="primary" type="submit"><Send/> Play on TV</button></form><div className="remoteStatus">{remoteMessage||'Keep this page open while your TV is connected.'}</div><small className="remoteTip">Both devices need an internet connection. The TV connection expires after 15 minutes.</small></main></div>;

 return <div className="app">
  <header><div className="brand"><span>SV</span><div><b>StreamVG</b><small>PLAY • ANALYZE • EXPERIENCE</small></div></div><div className="headerPulse"><i/> LIVE ENGINE <b>READY</b></div><div className="headerActions"><button className="headerChip" onClick={startRemote}><QrCode/> Phone remote</button><button className="headerChip" onClick={()=>setAmbient(!ambient)}><Sparkles/> Ambient</button><button className="icon" onClick={()=>setDark(!dark)}>{dark?<Sun/>:<Moon/>}</button></div></header>{remoteSession&&<div className="remoteOverlay"><div className="remoteModal"><button className="remoteClose" onClick={()=>setRemoteSession('')} aria-label="Close"><X/></button><span className="eyebrow"><i/> STREAMVG PHONE REMOTE</span><h2>Scan to control this TV</h2><p>Open your phone camera and scan this QR code. Paste a video link on your phone and tap Play on TV.</p><img className="remoteQr" src={'https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=12&data='+encodeURIComponent(location.origin+'/?remote='+remoteSession)} alt="Scan to open StreamVG phone remote"/><div className="remoteStatus">{remoteMessage}</div><button className="secondary" onClick={()=>navigator.clipboard?.writeText(location.origin+'/?remote='+remoteSession)}>Copy phone remote link</button><small>This one-time connection expires after 15 minutes.</small></div></div>}
  <main>
   <section className="hero"><div className="heroGrid" aria-hidden="true"><span/><span/><span/></div><div className="eyebrow"><i/> THE WEB'S CINEMA <b>v2.0</b></div><h1>Turn any URL into<br/><em>a cinema.</em></h1><p>Paste a video page, stream, TeraBox link or direct media URL. StreamVG resolves what the source exposes and gives you a full control room around it.</p>
    <div className="inputRow"><input value={url} onChange={e=>setUrl(e.target.value)} onKeyDown={e=>e.key==='Enter'&&load()} placeholder="Paste any video URL — page, Telegram, TeraBox, MP4, HLS or DASH"/><button className="primary" onClick={()=>load()} disabled={resolving}><Play/> {resolving?'Finding video…':'Play'}</button><button className="secondary" onClick={()=>{unlockAudio();file.current?.click()}}><Upload/> Local</button><input ref={file} hidden type="file" accept="video/*,audio/*,.mkv,.mp4,.webm,.mov,.avi,.flv,.ts,.m2ts,.mts,.mpeg,.mpg,.wmv,.asf,.vob,.ogm,.ogv,.rm,.rmvb,.3gp,.3g2" onChange={e=>localPlay(e.target.files[0])}/></div>
    <div className="heroMeta"><label className="toggle"><input type="checkbox" checked={proxy} onChange={e=>setProxy(e.target.checked)}/><span/>Use CORS proxy</label><span>↵ Enter to play</span><span>16× speed</span><span>HLS + DASH</span></div><div className="quickLaunch"><button onClick={()=>setUrl('')}><span>⌘</span> New stream</button><button onClick={()=>setTab('history')}><History/> Recent streams</button><button onClick={()=>setCinema(true)}><Film/> Cinema instantly</button><button onClick={()=>setTheater(true)}><Activity/> Enter theatre</button></div>
   </section>
   <section ref={playerShell} onPointerMove={revealControls} onPointerDown={revealControls} onFocusCapture={revealControls} onKeyDownCapture={revealControls} className={'playerCard'+(theater?' theater':'')+(cinema?' cinemaMode':'')+(ambient?' ambientOn':'')+((theater||cinema||isShellFullscreen)&&!showControls?' controlsHidden':'')+(houseLights?' houseLightsOn':'')+(theaterFill?' theaterFill':'')+(theaterDark?' theaterDark':'')}><div className="playerTopbar"><span className="nowDot"/><b>{engine||'STREAMVG PLAYER'}</b><span>{source?'SOURCE CONNECTED':'WAITING FOR A URL'}</span><div className="playerTopActions"><button onClick={e=>{e.currentTarget.blur();setCinema(!cinema)}}>{cinema?'Exit cinema':'Cinema'}</button><button onClick={e=>{e.currentTarget.blur();setTheater(!theater);if(!theater)setCinema(false)}}>{theater?'Exit theatre':'Theatre'}</button>{(theater||cinema)?<><button onClick={e=>{e.currentTarget.blur();fullscreenTheatre()}} title="Fullscreen auditorium (F)">{isShellFullscreen?'Exit full screen':'Full screen'}</button>{theater?<button onClick={()=>setTheaterFill(x=>!x)} title="Remove black bars around video">{theaterFill?'Fit video':'Fill video'}</button>:null}<button onClick={()=>setHouseLights(x=>!x)} title="Toggle auditorium lights">{houseLights?'Lights off':'Lights on'}</button>{theater?<button onClick={()=>setTheaterDark(x=>!x)} title="Blackout theatre">{theaterDark?'Theatre mode':'Blackout'}</button>:null}<button onClick={()=>setDark(x=>!x)} title="Toggle dark mode">{dark?'Light theme':'Dark theme'}</button></>:null}{theater?<label className="theatreRatio">Screen <select value={theaterRatio} onChange={e=>setTheaterRatio(e.target.value)}><option value="16/9">16:9</option><option value="21/9">21:9</option><option value="2.39/1">2.39:1</option><option value="4/3">4:3</option><option value="1/1">1:1</option></select></label>:null}</div></div><div className="ambientGlow" aria-hidden="true"/>{theater&&<div className="theatreAtmosphere" aria-hidden="true"><div className="theatreHeader"><span>LIVE THEATRE</span><b>SCREEN 01</b><span>● HOUSE LIGHTS</span></div><div className="curtain curtainLeft"/><div className="curtain curtainRight"/><div className="stageGlow"/><div className="seatRows">{[0,1,2,3,4].map(r=><div className="seatRow" key={r}>{Array.from({length:9}).map((_,i)=><i key={i}/>)}</div>)}</div><div className="aisle"/></div>}<audio ref={audio} crossOrigin="anonymous" preload="auto" aria-hidden="true" tabIndex={-1} style={{position:'absolute',width:1,height:1,opacity:0.01,pointerEvents:'none'}} onError={e=>console.error('[StreamVG][audio] HTMLAudioElement error event',e.currentTarget.error)} onPlay={()=>console.log('[StreamVG][audio] HTMLAudioElement play event')} onPause={()=>console.log('[StreamVG][audio] HTMLAudioElement pause event')} onEnded={()=>{if(video.current?.ended)return}}/><div className="videoWrap" style={theater?{"--theatre-ratio":theaterRatio}:undefined}>{seekHud&&<div className="seekHud" style={{position:"absolute",zIndex:20,top:"50%",left:seekHud.dir<0?"25%":"auto",right:seekHud.dir>0?"25%":"auto",transform:"translateY(-50%)",padding:"14px 22px",borderRadius:14,background:"rgba(0,0,0,.68)",color:"#fff",fontSize:24,fontWeight:700,backdropFilter:"blur(8px)",pointerEvents:"none",display:"flex",alignItems:"center",gap:8}}>{seekHud.dir<0?"«":" "}{seekHud.seconds}s{seekHud.dir>0?" »":""}</div>}{embedSrc?<iframe src={embedSrc} title="StreamVG video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen style={{width:'100%',height:'100%',border:0,filter:'brightness('+brightness+')'}}/>:<video ref={video} controls={!theater&&!cinema&&!isShellFullscreen} playsInline referrerPolicy="no-referrer" style={{filter:'brightness('+brightness+')'}}>{subtitle&&<track kind="subtitles" src={subtitle} default={captionTrack>=0}/>}</video>}</div>
    <div className="controls"><button onClick={e=>{e.currentTarget.blur();playing?video.current.pause():video.current.play()}}>{playing?<Pause/>:<Play/>}</button><button onClick={enableAudio} title="Enable audio / unmute"><Volume2/></button><input aria-label="Volume" title="Volume" className="volume" type="range" min="0" max="1" step=".01" value={muted?0:volume} onChange={e=>setPlayerVolume(e.target.value)}/><span>{clock(time)} / {clock(duration)}</span><input className="seek" type="range" min="0" max={duration||0} step=".1" value={time} onChange={e=>video.current.currentTime=Number(e.target.value)}/><select value={speed} onChange={e=>{let x=Number(e.target.value);setSpeed(x);video.current.playbackRate=x}}>{[.25,.5,.75,1,1.25,1.5,2,4,8,16].map(x=><option key={x} value={x}>{x}×</option>)}</select><button onClick={screenshot}><Camera/></button><button onClick={()=>video.current.requestPictureInPicture?.()}><PictureInPicture/></button><button onClick={e=>{e.currentTarget.blur();fullscreenTheatre()}} title="Full screen theatre / cinema"><Maximize/></button><button className={cinema?"modeActive":""} onClick={e=>{e.currentTarget.blur();setCinema(!cinema);if(!cinema)setTheater(false)}} title="Cinema Mode — clean immersive"><Film/></button><button className={theater?"modeActive":""} onClick={e=>{e.currentTarget.blur();setTheater(!theater);if(!theater)setCinema(false)}} title="Theatre Mode — virtual auditorium"><Activity/></button><button className={ambient?"modeActive":""} onClick={()=>setAmbient(!ambient)} title="Ambient Mode — live color glow"><Sparkles/></button></div>
    {<div className="svFullscreenTools" style={{position:'absolute',zIndex:30,left:12,right:12,bottom:12,display:'flex',flexWrap:'wrap',alignItems:'center',gap:8,padding:10,borderRadius:12,background:'rgba(8,10,18,.92)',color:'#fff'}} onPointerDown={e=>e.stopPropagation()}><label>Quality <select value={level} disabled={!canChangeQuality} onChange={e=>{const x=Number(e.target.value);setLevel(x);if(hls.current)hls.current.currentLevel=x;else if(dash.current){try{dash.current.updateSettings({streaming:{abr:{autoSwitchBitrate:{video:x<0}}}});if(x>=0)dash.current.setRepresentationForTypeByIndex('video',x,true)}catch(err){console.warn(err)}}}}>{canChangeQuality?<><option value={-1}>Auto</option>{qualityOptions.map(q=><option key={q.height} value={q.level}>{q.height}p</option>)}{levels.filter(l=>!qualityHeights.includes(Number(l.height))).map(l=><option key={'other-'+l.i} value={l.i}>{l.height?l.height+'p':'Source'}</option>)}</>:<option value={level}>Single source • no quality switch</option>}</select></label><label>Audio <select value={audioTrack} onChange={e=>changeAudio(e.target.value)} disabled={!audioTracks.length}><option value={-1}>Original / Auto</option>{audioTracks.map(t=><option key={t.i} value={t.i}>{t.label}</option>)}</select></label><label>Subtitles <select value={captionTrack} onChange={e=>changeCaption(e.target.value)}><option value={-1}>Off</option>{captionTracks.map(t=><option key={t.i} value={t.i}>{t.label}</option>)}</select></label><label>Sound <select value={soundMode} onChange={e=>{unlockAudio();setSoundMode(e.target.value)}} disabled={!soundSupported}><option value="normal">Normal</option><option value="overall">Overall</option><option value="vocal">Vocal clarity</option><option value="bass">Bass boost</option></select></label><label>Bass <input type="range" min="-12" max="12" value={bassLevel} onChange={e=>{unlockAudio();setBassLevel(Number(e.target.value))}} disabled={!soundSupported}/></label><label>Brightness <input type="range" min=".7" max="2" step=".05" value={brightness} onChange={e=>setBrightness(Number(e.target.value))}/></label><label>Volume <input type="range" min="0" max="1" step=".01" value={muted?0:volume} onChange={e=>setPlayerVolume(e.target.value)}/></label><button onClick={()=>{if(video.current)video.current.currentTime=Math.max(0,video.current.currentTime-10)}}>↶ 10 sec</button><button onClick={()=>{if(video.current)video.current.currentTime=Math.min(duration||Infinity,video.current.currentTime+10)}}>10 sec ↷</button></div>}
    <div className="svTvControls" onPointerDown={e=>e.stopPropagation()}>
      {tvPanel&&<div className="svTvPopover">
        <button className="svTvClose" onClick={()=>setTvPanel('')} aria-label="Close menu"><X/></button>
        {tvPanel==='quality'&&<><b>QUALITY</b><label>Video quality <select value={level} disabled={!canChangeQuality} onChange={e=>{const x=Number(e.target.value);setLevel(x);if(hls.current)hls.current.currentLevel=x;else if(dash.current){try{dash.current.updateSettings({streaming:{abr:{autoSwitchBitrate:{video:x<0}}}});if(x>=0)dash.current.setRepresentationForTypeByIndex('video',x,true)}catch(err){console.warn(err)}}}}>{canChangeQuality?<><option value={-1}>Auto</option>{qualityOptions.map(q=><option key={q.height} value={q.level}>{q.height}p</option>)}</>:<option value={level}>Single source</option>}</select></label><label>Playback speed <select value={speed} onChange={e=>{const x=Number(e.target.value);setSpeed(x);if(video.current)video.current.playbackRate=x}}>{[.5,.75,1,1.25,1.5,2].map(x=><option key={x} value={x}>{x}×</option>)}</select></label></>}
        {tvPanel==='audio'&&<><b>AUDIO TRACK</b><label>Audio track <select value={audioTrack} onChange={e=>changeAudio(e.target.value)} disabled={!audioTracks.length}><option value={-1}>Original / Auto</option>{audioTracks.map(t=><option key={t.i} value={t.i}>{t.label}{t.lang?' · '+t.lang:''}</option>)}</select></label><label>Volume <input type="range" min="0" max="1" step=".01" value={muted?0:volume} onChange={e=>setPlayerVolume(e.target.value)}/></label></>}
        {tvPanel==='subtitles'&&<><b>SUBTITLES</b><label>Subtitle track <select value={captionTrack} onChange={e=>changeCaption(e.target.value)}><option value={-1}>Off</option>{captionTracks.map(t=><option key={t.i} value={t.i}>{t.label}{t.lang?' · '+t.lang:''}</option>)}</select></label><button className="svTvAction" onClick={()=>subFile.current?.click()}>＋ Add subtitle file</button></>}
        {tvPanel==='settings'&&<><b>PICTURE & SOUND</b><label>Sound mode <select value={soundMode} onChange={e=>{unlockAudio();setSoundMode(e.target.value)}} disabled={!soundSupported}><option value="normal">Normal</option><option value="overall">Overall</option><option value="vocal">Vocal clarity</option><option value="bass">Bass boost</option></select></label><label>Bass <input type="range" min="-12" max="12" value={bassLevel} onChange={e=>{unlockAudio();setBassLevel(Number(e.target.value))}} disabled={!soundSupported}/></label><label>Brightness <input type="range" min=".7" max="2" step=".05" value={brightness} onChange={e=>setBrightness(Number(e.target.value))}/></label></>}
      </div>}
      <div className="svTvDock">
        <button onClick={()=>setTvPanel(tvPanel==='quality'?'':'quality')} title="Quality and speed"><Activity/></button>
        <button onClick={()=>setTvPanel(tvPanel==='audio'?'':'audio')} title="Audio track"><Volume2/></button>
        <button onClick={()=>setTvPanel(tvPanel==='subtitles'?'':'subtitles')} title="Subtitles"><Subtitles/></button>
        <button onClick={()=>setTvPanel(tvPanel==='settings'?'':'settings')} title="Picture and sound settings"><Settings/></button>
        <span className="svTvTime">{clock(time)} / {clock(duration)}</span>
        <button onClick={()=>{if(video.current)video.current.currentTime=Math.max(0,video.current.currentTime-10)}} title="Back 10 seconds">↶</button>
        <button onClick={()=>{if(video.current)video.current.currentTime=Math.min(duration||Infinity,video.current.currentTime+10)}} title="Forward 10 seconds">↷</button>
        <button onClick={e=>{e.currentTarget.blur();fullscreenTheatre()}} title="Exit fullscreen"><Maximize/></button>
      </div>
    </div>
   </section>
   {resume!=null&&<div className="resume">Resume from {clock(resume)}? <button onClick={()=>{video.current.currentTime=resume;setResume(null)}}>Resume</button><button onClick={()=>setResume(null)}>Dismiss</button></div>}
   <section className="grid">
    <div className="panel"><div className="panelHead"><h2><Settings/> Quality & Tools</h2><span>{levels.length?'Adaptive quality available':'Source-dependent controls'}</span><span>{engine||'Waiting'}</span></div>
     <select value={level} disabled={!canChangeQuality} onChange={e=>{let x=Number(e.target.value);setLevel(x);if(hls.current)hls.current.currentLevel=x;else if(dash.current){try{if(x<0)dash.current.updateSettings({streaming:{abr:{autoSwitchBitrate:{video:true}}}});else{dash.current.updateSettings({streaming:{abr:{autoSwitchBitrate:{video:false}}}});dash.current.setRepresentationForTypeByIndex('video',x,true)}}catch(err){console.error(err)}}}}>{canChangeQuality?<><option value="-1">Auto (ABR)</option>{qualityOptions.map(q=><option key={q.height} value={q.level}>{q.height}p</option>)}{levels.filter(l=>!qualityHeights.includes(Number(l.height))).map(l=><option key={'other-'+l.i} value={l.i}>{l.height?l.height+'p':'Unknown'}{l.bitrate?' — '+(l.bitrate/1000000).toFixed(2)+' Mbps':''}</option>)}</>:<option value={level}>Single source • no quality switch</option>}</select>
     <div className="tools"><button className="downloadBtn" onClick={downloadVideo}><Download/> Download</button><button onClick={()=>setLoop({...loop,a:time})}><Repeat2/> Set A</button><button onClick={()=>setLoop({...loop,b:time})}>Set B</button><button onClick={()=>setLoop({a:null,b:null})}>Clear Loop</button></div>
     <div className="tools"><label className="playerSetting">Brightness <input type="range" min=".7" max="2" step=".05" value={brightness} onChange={e=>setBrightness(Number(e.target.value))}/></label><label className="playerSetting">Sync <input type="range" min="-2" max="2" step="0.05" value={audioDelay} onChange={e=>setAudioDelay(Number(e.target.value))}/><span>{audioDelay>0?"+":""}{audioDelay.toFixed(2)}s</span></label><label className="playerSetting">Sound <select value={soundMode} onChange={e=>{unlockAudio();setSoundMode(e.target.value)}} disabled={!soundSupported}><option value="normal">Normal</option><option value="overall">Overall</option><option value="vocal">Vocal clarity</option><option value="bass">Bass boost</option></select></label><label className="playerSetting">Bass <input type="range" min="-12" max="12" value={bassLevel} onChange={e=>{unlockAudio();setBassLevel(Number(e.target.value))}} disabled={!soundSupported}/></label></div>
     <div className="tools">{mkvBusy&&<span className="mkvStatus">{mkvStatus||"Processing MKV…"}</span>}<select value={audioTrack} onChange={e=>changeAudio(e.target.value)} disabled={!audioTracks.length}><option value="-1">{audioTracks.length?"Audio: Auto":"Audio: Original"}</option>{audioTracks.map(t=><option key={t.i} value={t.i}>{t.label}{t.lang?' · '+t.lang:''}</option>)}</select><select value={captionTrack} onChange={e=>changeCaption(e.target.value)} disabled={!captionTracks.length}><option value="-1">Subtitles: Off</option>{captionTracks.map(t=><option key={t.i} value={t.i}>{t.label}{t.lang?' · '+t.lang:''}</option>)}</select><select value={sleep} onChange={e=>sleepChange(e.target.value)}><option>Off</option><option value="15">Sleep 15m</option><option value="30">Sleep 30m</option><option value="60">Sleep 60m</option><option value="Custom">Custom…</option></select><button onClick={()=>subFile.current?.click()}><Subtitles/> Add subtitles</button><input ref={subFile} hidden type="file" accept=".srt,.vtt" onChange={e=>addSubtitle(e.target.files[0])}/></div>
    </div>
    <div className="panel"><div className="panelHead"><h2><Activity/> Live Diagnostics</h2></div><div className="stats"><div><b>{sourceQuality.resolution}</b><small>Original source resolution</small></div><div><b>{sourceQuality.codec}</b><small>Original video codec</small></div><div><b>{sourceQuality.bitrate}</b><small>Original video bitrate</small></div>{[['resolution','Playback resolution'],['bitrate','Playback bitrate'],['bandwidth','Bandwidth'],['buffer','Buffer'],['dropped','Dropped frames'],['codec','Playback codec']].map(a=><div key={a[0]}><b>{stats[a[0]]}</b><small>{a[1]}</small></div>)}</div></div>
   </section>
   <section className="panel wide"><div className="tabs"><button className={tab==='share'?'active':''} onClick={()=>setTab('share')}><Link2/> Share</button><button className={tab==='code'?'active':''} onClick={()=>setTab('code')}><Code2/> Embed</button><button className={tab==='history'?'active':''} onClick={()=>setTab('history')}><History/> History</button></div>
    {tab==='share'&&<div className="shareBox"><input readOnly value={source?share:''}/><button onClick={()=>source&&navigator.clipboard?.writeText(share)}>Copy</button></div>}
    {tab==='code'&&<div className="codeTools"><div className="codeTabs"><button className={codeType==='iframe'?'active':''} onClick={()=>setCodeType('iframe')}>iFrame</button><button className={codeType==='hls'?'active':''} onClick={()=>setCodeType('hls')}>HLS.js</button><button className={codeType==='videojs'?'active':''} onClick={()=>setCodeType('videojs')}>Video.js</button><button className={codeType==='ffmpeg'?'active':''} onClick={()=>setCodeType('ffmpeg')}>FFmpeg</button></div><div className="codeActions"><button onClick={()=>navigator.clipboard?.writeText(codeSnippet())}>Copy code</button></div><pre>{codeSnippet()}</pre></div>}
    {tab==='history'&&<div className="history">{history.length?history.map(x=><button className="historyItem" key={x.url} onClick={()=>{setUrl(x.url);load(x.url,true)}}><b>{x.host}</b><small>{x.url}</small></button>):<p>No recent streams.</p>}<button className="danger" onClick={()=>{setHistory([]);localStorage.removeItem(HIST)}}><Trash2/> Clear history</button></div>}
   </section>
   <section className="featureBento"><div className="bentoIntro"><span className="eyebrow"><i/> CONTROL ROOM</span><h2>More than a player.</h2><p>Built for people who actually care about the way a video feels.</p></div><button className="bentoCard glowCard" onClick={()=>setAmbient(!ambient)}><Sparkles/><b>Ambient Flow</b><small>Living color around the screen</small><span className="cardArrow">↗</span></button><button className="bentoCard" onClick={()=>setCinema(true)}><Film/><b>Cinema Mode</b><small>Ultra-wide, distraction-free viewing</small><span className="cardArrow">↗</span></button><button className="bentoCard theatreCard" onClick={()=>setTheater(true)}><Activity/><b>Live Theatre</b><small>Screen, curtains, seats & house atmosphere</small><span className="cardArrow">↗</span></button><button className="bentoCard" onClick={()=>setTab('share')}><Link2/><b>Instant Share</b><small>Send a ready-to-play StreamVG link</small><span className="cardArrow">↗</span></button></section><div className="featureStrip"><span><Sparkles/> Ambient</span><span><Film/> Cinema Mode</span><span><Activity/> Live Theatre</span><span><Volume2/> Multi-audio</span><span><Languages/> Subtitles</span><span><Download/> VGSAVE download</span></div><div className="info"><Info/><div><b>About StreamVG</b><p>StreamVG accepts URLs without requiring them to be labeled public. It can only play media that the supplied URL and its available access actually expose; DRM or missing authentication cannot be unlocked by the player.</p></div></div>
  </main><footer>StreamVG • Free web video player • Use media you have permission to access.<nav><a href="/about/">About</a><a href="/faq/">FAQ</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a><a href="/copyright/">Copyright</a><a href="/contact/">Contact</a></nav></footer>
 </div>
}