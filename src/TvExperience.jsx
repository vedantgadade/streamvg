import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';

const VERSION='1.0.0';
const VERSION_KEY='streamvg-tv-version';
const HISTORY_KEY='streamvg-history';
const posKey=url=>'streamvg-pos-'+url;
const durationKey=url=>'streamvg-duration-'+url;
const stamp=value=>{const d=new Date(value||Date.now());return d.toLocaleDateString(undefined,{month:'short',day:'numeric'})};
const formatMovieTitle=item=>{
 const raw=String(item?.title||item?.url||'').trim();
 if(!raw)return 'Untitled Video';
 let candidate='';
 try{
  const parsed=new URL(raw,location.origin);
  candidate=parsed.searchParams.get('filename')||parsed.pathname.split('/').filter(Boolean).pop()||'';
 }catch{
  const filename=raw.match(/[?&]filename=([^&#]+)/i);
  candidate=filename?filename[1]:raw.split(/[?#]/,1)[0].split('/').filter(Boolean).pop()||'';
 }
 try{candidate=decodeURIComponent(candidate.replace(/\+/g,' '))}catch{}
 candidate=String(candidate).split(/[?#]/,1)[0].replace(/\.(?:mkv|mp4|m4v|mov|webm|avi|wmv|flv|ts|m2ts|mts|mpeg|mpg|3gp|ogv|ogm|vob|rm|rmvb|m3u8|mpd)$/i,'').replace(/[._]+/g,' ').replace(/\s+/g,' ').trim();
 return candidate||'Untitled Video';
};

export default function TvExperience({
 videoRef,audioARef,audioBRef,source,setSource,url,setUrl,load,playing,time,duration,history,setHistory,
 audioTracks,audioTrack,changeAudio,captionTracks,captionTrack,changeCaption,
 soundMode,setSoundMode,updateAudioDelay,audioDelay,subStyle,setSubStyle,
 speed,setSpeed,videoFit,setVideoFit,cinema,setCinema,ambient,setAmbient,adjustSubtitleDelay,
 remoteSession,setRemoteSession,remoteMessage,setRemoteMessage,startRemote,
 sourceQuality,engine,remoteSubTrackRef,VlcSubtitleOverlay,subtitle,embedSrc
}){
 const rootRef=useRef(null),urlRef=useRef(null),hideTimer=useRef(null),seekTimer=useRef(null),focusTimer=useRef(null);
 const [drawer,setDrawer]=useState(''),[controls,setControls]=useState(true),[exitOpen,setExitOpen]=useState(false),[seekHud,setSeekHud]=useState(''),[update,setUpdate]=useState(null),[version,setVersion]=useState(()=>localStorage.getItem(VERSION_KEY)||VERSION),[qrBusy,setQrBusy]=useState(false);
 const [clock,setClock]=useState(0),[subtitleDelay,setSubtitleDelay]=useState(0);
 const isPlayer=Boolean(source);
 const title=useMemo(()=>formatMovieTitle({title:source||url}),[source,url]);
 const focusables=()=>Array.from(rootRef.current?.querySelectorAll('[data-tv-focus]:not([disabled])')||[]).filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');
 const focusFirst=useCallback((selector)=>{clearTimeout(focusTimer.current);focusTimer.current=setTimeout(()=>{const root=rootRef.current;const target=(selector&&root?.querySelector(selector))||root?.querySelector('[data-tv-start]')||focusables()[0];target?.focus?.({preventScroll:true});target?.scrollIntoView?.({block:'nearest',inline:'nearest'})},80)},[]);
 const showControls=useCallback((focus=false)=>{setControls(true);clearTimeout(hideTimer.current);if(focus)focusFirst('[data-tv-play]');if(!drawer&&videoRef.current&&!videoRef.current.paused)hideTimer.current=setTimeout(()=>setControls(false),4500)},[drawer,focusFirst,videoRef]);
 const goHome=useCallback(()=>{const v=videoRef.current;if(v){try{localStorage.setItem(posKey(source),String(v.currentTime||0));localStorage.setItem(durationKey(source),String(v.duration||0));v.pause()}catch{}}setDrawer('');setControls(true);setExitOpen(false);try{if(document.fullscreenElement)document.exitFullscreen?.()}catch{}setSource('');focusFirst('[data-tv-home-url]')},[focusFirst,source,videoRef,setSource]);
 const doSeek=useCallback((delta,reveal=true)=>{const v=videoRef.current;if(!v)return;const max=Number.isFinite(v.duration)?v.duration:Infinity;v.currentTime=Math.max(0,Math.min(max,(v.currentTime||0)+delta));setSeekHud((delta<0?'−10s':'+10s'));clearTimeout(seekTimer.current);seekTimer.current=setTimeout(()=>setSeekHud(''),900);if(reveal)showControls(false)},[showControls,videoRef]);
 const togglePlayback=useCallback(()=>{const v=videoRef.current;if(!v)return;if(v.paused)v.play().catch(()=>{});else v.pause();showControls(false)},[showControls,videoRef]);
 const openDrawer=name=>{setDrawer(name);setControls(true);clearTimeout(hideTimer.current);focusFirst('[data-tv-drawer-start]')};
 const closeDrawer=()=>{setDrawer('');showControls(true);focusFirst('[data-tv-play]')};
 const checkUpdates=useCallback(async()=>{try{const r=await fetch('/tv-version.json?_='+Date.now(),{cache:'no-store'});if(!r.ok)throw new Error('Update check failed');const d=await r.json();const latest=String(d.version||VERSION);const newer=latest.split('.').map(Number),current=version.split('.').map(Number);const isNewer=(()=>{for(let i=0;i<Math.max(newer.length,current.length);i++){const a=newer[i]||0,b=current[i]||0;if(a!==b)return a>b}return false})();setUpdate(isNewer?{version:latest,notes:d.notes||''}:null);if(!isNewer)setRemoteMessage('StreamVG TV is up to date.')}catch{setRemoteMessage('Could not check for updates right now.')}},[version,setRemoteMessage]);
 useEffect(()=>{try{if(!localStorage.getItem(VERSION_KEY))localStorage.setItem(VERSION_KEY,VERSION)}catch{}checkUpdates();},[checkUpdates]);
 useEffect(()=>{const html=document.documentElement,body=document.body,root=document.getElementById('root');const nodes=[html,body,root].filter(Boolean);const old=nodes.map(n=>({n,width:n.style.width,height:n.style.height,overflow:n.style.overflow,margin:n.style.margin,background:n.style.background}));nodes.forEach(n=>{n.style.width='100vw';n.style.height='100vh';n.style.overflow='hidden';n.style.margin='0';n.style.background='#000'});return()=>old.forEach(x=>{x.n.style.width=x.width;x.n.style.height=x.height;x.n.style.overflow=x.overflow;x.n.style.margin=x.margin;x.n.style.background=x.background})},[]);
 useEffect(()=>{if(!source)return;if(playing){showControls(false)}else{setControls(true);clearTimeout(hideTimer.current)}},[source,playing,drawer,showControls]);
 useEffect(()=>{const v=videoRef.current;if(!v)return;const tick=()=>setClock(v.currentTime||0);v.addEventListener('timeupdate',tick);v.addEventListener('loadedmetadata',tick);return()=>{v.removeEventListener('timeupdate',tick);v.removeEventListener('loadedmetadata',tick)}},[source,videoRef]);
 useEffect(()=>{if(!source)return;const v=videoRef.current;if(!v)return;const saved=Number(localStorage.getItem(posKey(source))||0);if(saved>10){const apply=()=>{if(!Number.isFinite(v.duration)||saved<v.duration-30)v.currentTime=saved;v.removeEventListener('loadedmetadata',apply)};if(v.readyState>=1)apply();else{v.addEventListener('loadedmetadata',apply);return()=>v.removeEventListener('loadedmetadata',apply)}}},[source,videoRef]);
 useEffect(()=>{const v=videoRef.current;if(!v)return;let last=0;const save=(force=false)=>{if(source&&(force||Date.now()-last>10000)){try{localStorage.setItem(posKey(source),String(v.currentTime||0));localStorage.setItem(durationKey(source),String(v.duration||0));last=Date.now()}catch{}}};const tick=()=>save(false),leave=()=>save(true);v.addEventListener('timeupdate',tick);window.addEventListener('pagehide',leave);return()=>{leave();v.removeEventListener('timeupdate',tick);window.removeEventListener('pagehide',leave)}},[source,videoRef]);
 useEffect(()=>{focusFirst(isPlayer?'[data-tv-play]':'[data-tv-home-url]')},[isPlayer,focusFirst]);
 useEffect(()=>{if(!remoteSession)return;setQrBusy(true);},[remoteSession]);
 const remoteStartedRef=useRef(false);
 useEffect(()=>{if(!remoteSession&&!remoteStartedRef.current){remoteStartedRef.current=true;startRemote?.()}},[remoteSession,startRemote]);
 useEffect(()=>{if(!source||!String(remoteMessage||'').startsWith('Link received'))return;const v=videoRef.current;if(!v)return;const start=()=>{v.play().catch(()=>{});const box=rootRef.current;try{if(box&&!document.fullscreenElement)box.requestFullscreen?.()}catch{}};if(v.readyState>=1)start();else v.addEventListener('loadedmetadata',start,{once:true});return()=>v.removeEventListener('loadedmetadata',start)},[source,remoteMessage,videoRef]);

 useEffect(()=>{const onKey=e=>{
  const active=document.activeElement,typing=active?.tagName==='INPUT'||active?.tagName==='TEXTAREA'||active?.isContentEditable;
  const code=e.keyCode||e.which,key=e.key;
  const back=code===10009||code===10182||key==='Escape'||key==='Backspace';
  const left=key==='ArrowLeft'||code===37,right=key==='ArrowRight'||code===39,up=key==='ArrowUp'||code===38,down=key==='ArrowDown'||code===40,enter=key==='Enter'||key===' '||code===13;
  const mediaPlayPause=code===10252||key==='MediaPlayPause',mediaPlay=code===415||key==='MediaPlay',mediaPause=code===19||key==='MediaPause',mediaStop=code===413||key==='MediaStop',rewind=code===412||key==='MediaRewind',forward=code===417||key==='MediaFastForward',caption=code===10221||key==='Caption',info=code===457||key==='Info',exit=code===10182||key==='Exit';
  if(mediaPlayPause||mediaPlay||mediaPause||mediaStop||rewind||forward||caption||info||exit){e.stopPropagation();if(mediaPlayPause){e.preventDefault();togglePlayback();return}if(mediaPlay){e.preventDefault();videoRef.current?.play?.().catch(()=>{});showControls(false);return}if(mediaPause){e.preventDefault();videoRef.current?.pause?.();showControls(true);return}if(mediaStop){e.preventDefault();goHome();return}if(rewind||forward){e.preventDefault();doSeek(rewind?-10:10);return}if(caption){e.preventDefault();openDrawer('subtitles');return}if(info){e.preventDefault();showControls(true);return}if(exit){e.preventDefault();setExitOpen(true);focusFirst('[data-tv-exit-stay]');return}}
  if(back){e.stopPropagation();if(typing&&key==='Backspace')return;e.preventDefault();if(exitOpen){setExitOpen(false);focusFirst('[data-tv-home-url]');return}if(drawer){closeDrawer();return}if(isPlayer&&controls){setControls(false);clearTimeout(hideTimer.current);return}if(isPlayer){goHome();return}setExitOpen(true);focusFirst('[data-tv-exit-stay]');return}
  if(typing){if(up||down){e.preventDefault();e.stopPropagation();active.blur();const all=focusables(),idx=all.indexOf(active),next=all[idx+(down?1:-1)];next?.focus?.({preventScroll:true});return}if(left||right)return;return}
  if(isPlayer&&!drawer&&!controls){if(left||right){e.preventDefault();e.stopPropagation();doSeek(left?-10:10,false);return}if(enter){e.preventDefault();e.stopPropagation();togglePlayback();return}if(up||down){e.preventDefault();e.stopPropagation();showControls(true);return}}
  if(active?.tagName==='INPUT'&&active.type==='range'&&(left||right))return;
  if(left||right||up||down){e.preventDefault();e.stopPropagation();const current=active?.matches?.('[data-tv-focus]')?active:null;const candidates=focusables().filter(el=>exitOpen?el.closest('.tvExitModal'):drawer?el.closest('.tvDrawer'):true);if(!candidates.length)return;if(!current||!candidates.includes(current)){candidates[0].focus({preventScroll:true});return}const a=current.getBoundingClientRect(),cx=a.left+a.width/2,cy=a.top+a.height/2;let best=null,bestScore=Infinity;for(const el of candidates){if(el===current)continue;const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2,dx=x-cx,dy=y-cy;if((left&&dx>=-2)||(right&&dx<=2)||(up&&dy>=-2)||(down&&dy<=2))continue;const primary=left||right?Math.abs(dx):Math.abs(dy),secondary=left||right?Math.abs(dy):Math.abs(dx);const score=primary+secondary*1.8+(secondary>primary?secondary*1.5:0);if(score<bestScore){bestScore=score;best=el}}if(best){best.focus({preventScroll:true});best.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'smooth'})}return}
  if(enter){e.preventDefault();e.stopPropagation();const target=active?.closest?.('[data-tv-focus]')||active;if(target?.matches?.('button,[role=button]')){e.preventDefault();target.click();}}
 };window.addEventListener('keydown',onKey,true);return()=>window.removeEventListener('keydown',onKey,true)},[controls,drawer,exitOpen,isPlayer,doSeek,togglePlayback,showControls,goHome,focusFirst,load,videoRef]);
 useEffect(()=>()=>{clearTimeout(hideTimer.current);clearTimeout(seekTimer.current);clearTimeout(focusTimer.current)},[]);
 const enterPlay=async()=>{const v=videoRef.current;try{await v?.play?.()}catch{}showControls(false);try{const el=document.querySelector('.tvPlayer');if(el&&!document.fullscreenElement)await el.requestFullscreen?.()}catch{}};
 const recent=(history||[]).slice(0,10).map(item=>{const p=Number(localStorage.getItem(posKey(item.url))||0),d=Number(localStorage.getItem(durationKey(item.url))||0);return {...item,_pos:p,_duration:d,_pct:d?Math.max(0,Math.min(100,p/d*100)):0}});
 const activeAudio=audioTracks.find(t=>t.i===audioTrack);
 const resolution=sourceQuality?.resolution&&sourceQuality.resolution!=='—'?sourceQuality.resolution:(videoRef.current?.videoWidth?videoRef.current.videoWidth+'×'+videoRef.current.videoHeight:'—');
 const quality=videoRef.current?.videoWidth>=3800?'4K':videoRef.current?.videoWidth>=1900?'1080p':videoRef.current?.videoWidth?videoRef.current.videoWidth+'p':'—';
 const buffer=(()=>{const v=videoRef.current;if(!v||!v.duration)return 0;let end=0;for(let i=0;i<v.buffered.length;i++)if(v.buffered.start(i)<=v.currentTime+.5)end=Math.max(end,v.buffered.end(i));return Math.max(0,Math.min(100,(end-v.currentTime)/Math.max(1,v.duration-v.currentTime)*100))})();
 const fmt=s=>{s=Number(s)||0;const h=Math.floor(s/3600),m=Math.floor(s%3600/60),z=Math.floor(s%60);return h?String(h)+':'+String(m).padStart(2,'0')+':'+String(z).padStart(2,'0'):m+':'+String(z).padStart(2,'0')};
 const playUrl=value=>{try{rootRef.current?.requestFullscreen?.().catch(()=>{})}catch{}return load(value)};
 const historyPlay=item=>{setUrl(item.url);playUrl(item.url)};
 const bumpSubtitleDelay=delta=>{setSubtitleDelay(v=>Math.round((v+delta)*10)/10);adjustSubtitleDelay?.(delta)};
 const saveAndUpdate=()=>{localStorage.setItem(VERSION_KEY,update.version);setVersion(update.version);location.href='/tv?v='+encodeURIComponent(update.version)};
 return <div className="tvApp" ref={rootRef}>
  <video ref={videoRef} className={'tvVideo tvFit-'+(videoFit||'fit')} style={{display:isPlayer&&!embedSrc?'block':'none'}} playsInline preload="auto" referrerPolicy="no-referrer">{subtitle&&<track key={subtitle} kind="subtitles" src={subtitle} default={captionTrack>=0}/>}</video>
  <audio ref={audioARef} crossOrigin="anonymous" preload="auto" aria-hidden="true" tabIndex={-1} style={{display:'none'}}/>
  <audio ref={audioBRef} crossOrigin="anonymous" preload="auto" aria-hidden="true" tabIndex={-1} style={{display:'none'}}/>
  <div className="tvHome" hidden={isPlayer}>
   <header className="tvHeader"><div className="tvBrand"><span>SV</span><b>StreamVG</b><strong>TV</strong></div><div className="tvHeaderActions"><span>App Version {version}</span>{remoteMessage==='StreamVG TV is up to date.'&&<span className="tvHeaderStatus">StreamVG TV is up to date.</span>}<button data-tv-focus onClick={checkUpdates}>Check for Updates</button><button data-tv-focus onClick={()=>{localStorage.removeItem(HISTORY_KEY);setHistory([]);setRemoteMessage('History cleared.')}}>Clear History</button></div></header>
   {update&&<button className="tvUpdate" data-tv-focus data-tv-start onClick={saveAndUpdate}>Update Available (v{update.version}) — Update Now</button>}
   <main className="tvHomeMain"><div className="tvHeroCards">
    <section className="tvCard tvRemoteCard"><div className="tvCardEyebrow">PHONE REMOTE</div><h1>Pair your phone</h1><p>Scan the code and send a video link to this TV.</p><div className="tvRemotePairing"><div className="tvRemoteQr">{remoteSession?<img className="tvQr" src={'https://api.qrserver.com/v1/create-qr-code/?size=250x250&margin=10&data='+encodeURIComponent(location.origin+'/?remote='+remoteSession)} alt="Phone remote QR"/>:<div className="tvQrPlaceholder">TV</div>}</div><div className="tvRemoteDetails">{remoteSession&&<b className="tvPairCode">{remoteSession.slice(0, 8).toUpperCase()}</b>}<p>{remoteSession?(remoteMessage.startsWith('Ready.')||remoteMessage.startsWith('Creating')?remoteMessage:'Waiting for your phone…'):(remoteMessage.startsWith('Creating')||remoteMessage.startsWith('Could not create')?remoteMessage:'Creating your phone remote…')}</p><button className="tvRefreshQr" data-tv-focus onClick={startRemote}>Refresh QR</button></div></div></section>
    <section className="tvCard tvUrlCard"><div className="tvCardEyebrow">WATCH ANYTHING</div><h1>Play a Video URL</h1><p>Paste a video or stream link.</p><input ref={urlRef} data-tv-focus data-tv-home-url value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://example.com/movie.mp4" inputMode="url"/><div className="tvUrlActions"><button className="tvPrimary" data-tv-focus onClick={()=>playUrl(url)}>Play</button><button data-tv-focus onClick={()=>setUrl('')}>Clear</button></div><p className="tvHint">{engine||'Ready for MP4, MKV, HLS and DASH links'}</p></section>
   </div>
   <section className="tvShelf"><div className="tvShelfHeading"><h2>Continue Watching / Recent Movies</h2><span>{recent.length}/10</span></div><div className="tvShelfRow">{recent.length?recent.map(item=><button className="tvRecent" data-tv-focus key={item.url} onFocus={e=>e.currentTarget.scrollIntoView({behavior:'smooth',inline:'center',block:'nearest'})} onClick={()=>historyPlay(item)}><b>{formatMovieTitle(item)}</b><small>{stamp(item.at)} · {item._pos? 'Resume '+fmt(item._pos):'Start movie'}</small><span className="tvProgress"><i style={{width:item._pct+'%'}}/></span></button>):<div className="tvEmpty">Your recent movies will appear here.</div>}</div></section>
   </main>
  </div>
  {isPlayer&&<div className="tvPlayer">
   {embedSrc&&<iframe className="tvEmbed" src={embedSrc} title="StreamVG video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen/>}
   {VlcSubtitleOverlay&&<div className="tvSubtitleLayer" style={{'--vlc-sub-scale':subStyle?.scale||1,'--vlc-sub-bottom':(subStyle?.bottom||3.5)+'%'}}><VlcSubtitleOverlay videoRef={videoRef} trackRef={remoteSubTrackRef} captionTrack={captionTrack} lifted={controls||Boolean(drawer)} embedSrc={embedSrc}/></div>}
   {seekHud&&<div className="tvSeekHud">{seekHud}</div>}
   {controls&&<><div className="tvPlayerTop"><div><b>{title}</b><button data-tv-focus onClick={goHome}>Back to Home</button></div><span>{quality} · {activeAudio?.label||'Audio'} {activeAudio?.codec?'('+activeAudio.codec+')':''} · Buffer {Math.round(buffer)}%</span></div>
    <div className="tvControlBar"><div className="tvTimeline"><span>{fmt(clock)}</span><input aria-label="Seek" data-tv-focus type="range" min="0" max={Math.max(1,duration||videoRef.current?.duration||1)} value={Math.min(clock,duration||videoRef.current?.duration||1)} onChange={e=>{if(videoRef.current)videoRef.current.currentTime=Number(e.target.value)}}/><span>{fmt(duration||videoRef.current?.duration||0)}</span></div><div className="tvButtons"><button data-tv-focus data-tv-play onClick={togglePlayback}>{videoRef.current?.paused?'Play':'Pause'}</button><button data-tv-focus onClick={()=>openDrawer('audio')}>Audio</button><button data-tv-focus onClick={()=>openDrawer('subtitles')}>Subtitles</button><button data-tv-focus onClick={()=>openDrawer('aspect')}>Aspect</button><button data-tv-focus onClick={()=>openDrawer('speed')}>Speed</button><button data-tv-focus onClick={()=>openDrawer('view')}>Cinema / Ambient</button><button data-tv-focus onClick={goHome}>Home</button></div></div></>}
   {drawer&&<><div className="tvDrawerShade" onClick={closeDrawer}/><aside className="tvDrawer"><div className="tvDrawerHeader"><h2>{drawer==='view'?'Viewing Mode':drawer[0].toUpperCase()+drawer.slice(1)}</h2><button data-tv-focus data-tv-drawer-start onClick={closeDrawer}>Close</button></div>
    {drawer==='audio'&&<><h3>Audio Tracks</h3>{audioTracks.map(t=><button className={audioTrack===t.i?'selected':''} data-tv-focus onClick={()=>changeAudio(t.i)} key={t.i}>{t.label}{t.lang?' · '+t.lang:''}{t.channels?' · '+t.channels+' ch':''}</button>)}<h3>Sound Presets</h3>{['normal','vocal','cinema'].map(s=><button className={soundMode===s?'selected':''} data-tv-focus onClick={()=>setSoundMode(s)} key={s}>{s==='normal'?'Normal':s==='vocal'?'Vocal Boost':'Cinema'}</button>)}</>}
    {drawer==='subtitles'&&<><h3>Subtitle Tracks</h3><button className={captionTrack<0?'selected':''} data-tv-focus onClick={()=>changeCaption(-1)}>Off</button>{captionTracks.map(t=><button className={captionTrack===t.i?'selected':''} data-tv-focus onClick={()=>changeCaption(t.i)} key={t.i}>{t.label}{t.lang?' · '+t.lang:''}</button>)}<h3>Text Size</h3><div className="tvAdjust"><button data-tv-focus onClick={()=>setSubStyle(s=>({...s,scale:Math.max(.7,s.scale-.1)}))}>−</button><b>{Math.round((subStyle?.scale||1)*100)}%</b><button data-tv-focus onClick={()=>setSubStyle(s=>({...s,scale:Math.min(2,s.scale+.1)}))}>+</button></div><h3>Bottom Height</h3><div className="tvAdjust"><button data-tv-focus onClick={()=>setSubStyle(s=>({...s,bottom:Math.max(0,s.bottom-1)}))}>−</button><b>{Math.round(subStyle?.bottom||3.5)}%</b><button data-tv-focus onClick={()=>setSubStyle(s=>({...s,bottom:Math.min(20,s.bottom+1)}))}>+</button></div><h3>Subtitle Delay</h3><div className="tvAdjust"><button data-tv-focus onClick={()=>bumpSubtitleDelay(-.5)}>−0.5s</button><b>{subtitleDelay>0?'+':''}{subtitleDelay.toFixed(1)}s</b><button data-tv-focus onClick={()=>bumpSubtitleDelay(.5)}>+0.5s</button></div></>}
    {drawer==='aspect'&&<>{[['fit','Original'],['fill','Fill'],['zoom','Zoom']].map(([v,l])=><button className={videoFit===v?'selected':''} data-tv-focus onClick={()=>setVideoFit(v)} key={v}>{l}</button>)}</>}
    {drawer==='speed'&&[0.5,0.75,1,1.25,1.5,2].map(v=><button className={speed===v?'selected':''} data-tv-focus onClick={()=>{setSpeed(v);if(videoRef.current)videoRef.current.playbackRate=v}} key={v}>{v}x</button>)}
    {drawer==='view'&&<>{[['normal','Normal'],['cinema','Cinema'],['ambient','Ambient']].map(([v,l])=><button className={(v==='normal'&&!cinema&&!ambient)||(v==='cinema'&&cinema)||(v==='ambient'&&ambient)?'selected':''} data-tv-focus onClick={()=>{setCinema(v==='cinema');setAmbient(v==='ambient')}} key={v}>{l}</button>)}</>}
   </aside></>}
  </div>}
  {exitOpen&&<div className="tvExitShade"><section className="tvExitModal"><h2>Exit StreamVG TV?</h2><div><button data-tv-focus data-tv-exit-stay onClick={()=>{setExitOpen(false);focusFirst(isPlayer?'[data-tv-play]':'[data-tv-home-url]')}}>Stay</button><button data-tv-focus className="tvPrimary" onClick={()=>window.tizen?.application?.getCurrentApplication?.()?.exit?.()}>Exit</button></div></section></div>}
 </div>;
}
