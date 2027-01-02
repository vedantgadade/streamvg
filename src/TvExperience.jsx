import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {isTizenBridge,postAvplay} from './tizenAvplay.js';
import {QrCode,Upload,X,Menu,RefreshCw,Trash2,Maximize} from 'lucide-react';

const VERSION='1.0.14';
const API_BASE=(import.meta.env.VITE_API_BASE_URL||'https://streamvg-web-production-22879f12.up.railway.app').replace(/\/$/,'');
const normalizeUrlScheme=raw=>String(raw??'').replace(/^(https?):\/\//i,scheme=>scheme.toLowerCase());
const cleanPixeldrainUrl=raw=>{try{const parsed=new URL(String(raw??''));const hostname=parsed.hostname.toLowerCase();if((hostname==='pixeldrain.dev'||hostname==='pixeldrain.com')&&/^\/api\/file\//i.test(parsed.pathname)&&parsed.searchParams.has('download')){parsed.searchParams.delete('download');return parsed.toString()}return raw}catch{return raw}};
const isSpecialDirectHost=raw=>{try{const hostname=new URL(raw).hostname.toLowerCase();return hostname==='gofile.io'||hostname.endsWith('.gofile.io')||hostname==='userstorage.mega.co.nz'||hostname.endsWith('.userstorage.mega.co.nz')||hostname==='datatransfer.to'||hostname.endsWith('.datatransfer.to')}catch{return false}};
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
 videoRef,audioARef,audioBRef,source,setSource,url,setUrl,load,playing,time,duration,history,setHistory,avplayActive=false,avplayTime=0,avplayDuration=0,avplayPlaying=false,avplaySubtitle='',stopAvplay=()=>{},isTizenBridge:bridgeDetected=false,
 audioTracks,audioTrack,changeAudio,captionTracks,captionTrack,changeCaption,
 soundMode,setSoundMode,updateAudioDelay,audioDelay,subStyle,setSubStyle,
 speed,setSpeed,videoFit,setVideoFit,cinema,setCinema,ambient,setAmbient,adjustSubtitleDelay,
 remoteSession,setRemoteSession,remoteMessage,setRemoteMessage,startRemote,
 localPlay,localFileRef,localInputRef,localFileName,unlockAudio,soundSupported,volume,muted,setPlayerVolume,bassLevel,setBassLevel,vocalLevel,setVocalLevel,trebleLevel,setTrebleLevel,soundExtreme,setSoundExtreme,resetSound,theater,setTheater,fullscreenTheatre,cycleVideoFit,levels,level,setLevel,canChangeQuality,qualityOptions,hlsRef,dashRef,chapters,fitHud,pendingAudioTrack,pendingCaptionTrack,statusToast,subFileRef,addSubtitle,onAudioTrackHover,onAudioMenuOpen,onSubtitleMenuOpen,
 sourceQuality,engine,remoteSubTrackRef,VlcSubtitleOverlay,subtitle,embedSrc,setEmbedSrc,AmbientHalo,PlayerControlsOverlay,playerControlsProps
}){
 const rootRef=useRef(null),tvHomeRef=useRef(null),urlRef=useRef(null),tvShellRef=useRef(null),playerSectionRef=useRef(null),seekTimer=useRef(null),focusTimer=useRef(null),focusedElRef=useRef(null),lastPlayerFocusRef=useRef(false),restSeekRef=useRef({dir:0,taps:0,anchor:0,target:0,lastAt:0,timer:null}),restSeekHudTimerRef=useRef(null),thumbCacheRef=useRef(new Map()),thumbAbortRef=useRef(null),thumbDebounceRef=useRef(null),thumbControllersRef=useRef(new Set()),thumbInFlightRef=useRef(new Set()),activeThumbFetchesRef=useRef(0),latestScrubTargetRef=useRef(0),thumbRequestSeqRef=useRef(0),displayedThumbSeqRef=useRef(0),lastMainSeekRef=useRef({at:0,time:-1}),thumbPrefetchRef=useRef({dir:1,step:5,fast:false}),wasPlayingBeforeScrubRef=useRef(false);
 const [drawer,setDrawer]=useState(''),[controls,setControls]=useState(true),[exitOpen,setExitOpen]=useState(false),[seekHud,setSeekHud]=useState(''),[update,setUpdate]=useState(null),[version,setVersion]=useState(()=>localStorage.getItem(VERSION_KEY)||VERSION),[qrBusy,setQrBusy]=useState(false),[isTvFullscreen,setIsTvFullscreen]=useState(false),[updateStatus,setUpdateStatus]=useState('Checking…');
 const [clock,setClock]=useState(0),[timelineScrub,setTimelineScrub]=useState({active:false,time:0}),[subtitleDelay,setSubtitleDelay]=useState(0),[videoRatio,setVideoRatio]=useState(16/9),[urlEditing,setUrlEditing]=useState(false),[playerLaunchAnim,setPlayerLaunchAnim]=useState(false),[streamAccepted,setStreamAccepted]=useState(false),[remotePhase,setRemotePhase]=useState('closed'),[displaySession,setDisplaySession]=useState(''),[scrubThumbUrl,setScrubThumbUrl]=useState(''),[scrubThumbLoading,setScrubThumbLoading]=useState(false);
 const seekAccumRef=useRef({dir:0,seconds:0,at:0}),seekRepeatAtRef=useRef(0),avplayActiveRef=useRef(avplayActive),avplayTimeRef=useRef(avplayTime),avplayDurationRef=useRef(avplayDuration),timelineScrubRef=useRef({active:false,time:0}),timelineStepRef=useRef({dir:0,count:0,at:0}),timelineLiveAtRef=useRef(0),timelineLiveTimerRef=useRef(null),timelineCommitTimerRef=useRef(null),timelineClearTimerRef=useRef(null),tvFullscreenRef=useRef(isTvFullscreen),controlsRef=useRef(controls),launchTimerRef=useRef(null),streamAcceptedTimerRef=useRef(null),remotePhaseTimerRef=useRef(null),remoteCloseDelayRef=useRef(280),remoteReceiveHandledRef=useRef(''),remotePhaseGenerationRef=useRef(0),focusPlayerAfterRemoteRef=useRef(false),remotePhaseRef=useRef(remotePhase),urlEditingRef=useRef(urlEditing),isPlayerRef=useRef(Boolean(source));
 tvFullscreenRef.current=isTvFullscreen;if(isTvFullscreen)lastPlayerFocusRef.current=true;controlsRef.current=controls;remotePhaseRef.current=remotePhase;urlEditingRef.current=urlEditing;avplayActiveRef.current=avplayActive;avplayTimeRef.current=avplayTime;avplayDurationRef.current=avplayDuration;
 const isPlayer=Boolean(source);isPlayerRef.current=isPlayer;
 const title=useMemo(()=>formatMovieTitle({title:source||url}),[source,url]);


 const abortThumbRequests=useCallback(()=>{
  for(const controller of thumbControllersRef.current)controller.abort();
  thumbControllersRef.current.clear();thumbInFlightRef.current.clear();activeThumbFetchesRef.current=0;
 },[]);
 const pumpThumbFetches=useCallback(()=>{
  if(!timelineScrubRef.current.active||!/^https?:/i.test(String(source||'')))return;
  const durationValue=avplayActiveRef.current?Number(avplayDurationRef.current)||0:(Number.isFinite(videoRef.current?.duration)?videoRef.current.duration:0);
  const rawTarget=Math.max(0,Math.min(durationValue||Infinity,Number(latestScrubTargetRef.current)||0));
  const settings=thumbPrefetchRef.current,bucketSize=settings.fast?5:2;
  const bucketFor=value=>Math.max(0,Math.min(durationValue||Infinity,Math.round(value/bucketSize)*bucketSize));
  const current=bucketFor(rawTarget),keys=[current];
  for(let i=1;i<=2;i++)keys.push(bucketFor(Math.max(0,Math.min(durationValue||Infinity,rawTarget+settings.dir*settings.step*i))));
  for(const sec of keys){
   const key=String(sec),cache=thumbCacheRef.current;
   if(cache.has(key)){const value=cache.get(key);cache.delete(key);cache.set(key,value);if(sec===current)setScrubThumbUrl(value);continue}
   if(activeThumbFetchesRef.current>=3)break;
   if(thumbInFlightRef.current.has(key))continue;
   const controller=new AbortController();thumbControllersRef.current.add(controller);thumbInFlightRef.current.add(key);activeThumbFetchesRef.current++;setScrubThumbLoading(true);
   fetch(API_BASE+'/api/remote-thumb?url='+encodeURIComponent(source)+'&t='+sec,{signal:controller.signal}).then(async res=>{
    if(!res.ok||!String(res.headers.get('content-type')||'').toLowerCase().includes('image/jpeg'))throw new Error('Invalid thumbnail response');
    const blob=await res.blob();if(blob.size<=500)throw new Error('Empty thumbnail response');return URL.createObjectURL(blob);
   }).then(objectUrl=>{
    const cache=thumbCacheRef.current;cache.set(key,objectUrl);
    while(cache.size>150){const oldest=cache.keys().next().value,oldUrl=cache.get(oldest);if(oldUrl===scrubThumbUrl){cache.delete(oldest);cache.set(oldest,oldUrl);continue}URL.revokeObjectURL(oldUrl);cache.delete(oldest)}
    if(timelineScrubRef.current.active){
     const activeDuration=avplayActiveRef.current?Number(avplayDurationRef.current)||0:(Number.isFinite(videoRef.current?.duration)?videoRef.current.duration:0);
     const activeRaw=Math.max(0,Math.min(activeDuration||Infinity,Number(latestScrubTargetRef.current)||0));
     const activeSettings=thumbPrefetchRef.current,activeBucket=activeSettings.fast?5:2;
     const exact=Math.max(0,Math.min(activeDuration||Infinity,Math.round(activeRaw/activeBucket)*activeBucket));
     if(sec===exact){setScrubThumbUrl(objectUrl);setScrubThumbLoading(false)}
    }
   }).catch(()=>{}).finally(()=>{
    thumbControllersRef.current.delete(controller);thumbInFlightRef.current.delete(key);activeThumbFetchesRef.current=Math.max(0,activeThumbFetchesRef.current-1);
    if(timelineScrubRef.current.active){
     const latestRaw=Math.max(0,Math.min(durationValue||Infinity,Number(latestScrubTargetRef.current)||0)),latestBucket=thumbPrefetchRef.current.fast?5:2,latestKey=String(Math.max(0,Math.min(durationValue||Infinity,Math.round(latestRaw/latestBucket)*latestBucket)));
     if(!thumbCacheRef.current.has(latestKey))pumpThumbFetches();else setScrubThumbLoading(false);
    }else if(activeThumbFetchesRef.current===0)setScrubThumbLoading(false);
   });
  }
 },[source,scrubThumbUrl,videoRef]);
 useEffect(()=>{
  if(!timelineScrub.active||!/^https?:/i.test(String(source||''))){abortThumbRequests();setScrubThumbLoading(false);return}
  const raw=Number(timelineScrub.time)||0,stepInfo=timelineStepRef.current,fast=Boolean(stepInfo.fast||stepInfo.step>=20),bucketSize=fast?5:2;
  const durationValue=avplayActiveRef.current?Number(avplayDurationRef.current)||0:(Number.isFinite(videoRef.current?.duration)?videoRef.current.duration:0);
  const target=Math.max(0,Math.min(durationValue||Infinity,raw)),seconds=Math.max(0,Math.min(durationValue||Infinity,Math.round(target/bucketSize)*bucketSize));
  latestScrubTargetRef.current=target;thumbPrefetchRef.current={dir:stepInfo.dir||1,step:Math.max(1,Number(stepInfo.step)||5),fast};
  const key=String(seconds),cache=thumbCacheRef.current;
  if(cache.has(key)){const cached=cache.get(key);cache.delete(key);cache.set(key,cached);displayedThumbSeqRef.current=++thumbRequestSeqRef.current;setScrubThumbUrl(cached);setScrubThumbLoading(false);pumpThumbFetches()}
  else{
   let nearest=null,nearestDistance=Infinity;
   for(const [cachedKey,url] of cache){const distance=Math.abs(Number(cachedKey)-target);if(distance<=20&&distance<nearestDistance){nearest={url,key:cachedKey};nearestDistance=distance}}
   if(nearest)setScrubThumbUrl(nearest.url);
   setScrubThumbLoading(true);pumpThumbFetches();
  }
 },[source,timelineScrub.active,timelineScrub.time,abortThumbRequests,pumpThumbFetches]);
 useEffect(()=>{
  setScrubThumbUrl('');setScrubThumbLoading(false);displayedThumbSeqRef.current=0;wasPlayingBeforeScrubRef.current=false;
  return()=>{abortThumbRequests();clearTimeout(thumbDebounceRef.current);thumbAbortRef.current?.abort();clearTimeout(restSeekRef.current.timer);clearTimeout(restSeekHudTimerRef.current);for(const url of thumbCacheRef.current.values())URL.revokeObjectURL(url);thumbCacheRef.current.clear()};
 },[source,abortThumbRequests]);
 useEffect(()=>{
  if(!timelineScrub.active)return;
  const target=Number(timelineScrub.time)||0,now=Date.now(),last=lastMainSeekRef.current;
  if(!String(statusToast||'').startsWith('Buffering')&&now-last.at>=350&&Math.abs(target-last.time)>=2){
   lastMainSeekRef.current={at:now,time:target};
   if(avplayActiveRef.current)postAvplay({type:'avplay:seek',ms:Math.floor(target*1000)});else if(videoRef.current)videoRef.current.currentTime=target;
  }
 },[timelineScrub.active,timelineScrub.time,statusToast]);
 const setTvFocus=useCallback(el=>{
  const previous=focusedElRef.current;
  if(previous&&previous!==el)previous.classList?.remove('tvFocused');
  if(el){
   el.classList?.add('tvFocused');
   try{el.focus({preventScroll:true})}catch{try{el.focus?.()}catch{}}
  }
  focusedElRef.current=el||null;
  if(el?.closest?.('.tvPlayerStage')||tvFullscreenRef.current)lastPlayerFocusRef.current=true;
 },[]);
 const focusables=()=>{
  const root=rootRef.current;if(!root)return[];
  const candidates=Array.from(root.querySelectorAll('[data-tv-focus]'));
  if(isPlayerRef.current)candidates.push(...Array.from(root.querySelectorAll('.svOverlay button,.svOverlay input,.svPopover button,.svPopover input')));
  if(tvFullscreenRef.current&&controlsRef.current)candidates.push(...Array.from(root.querySelectorAll('.tvBackHomeBtn')));
  const focusCandidates=candidates.filter(el=>!(el.matches?.('input[type="range"]')&&el.closest?.('.svBar')));
  const visible=focusCandidates.filter(el=>{
   if(!el||el.disabled||!el.getClientRects?.().length)return false;
   if(el.closest('.svOverlay.svHidden .svBottomScrim,.svOverlay.svHidden .svTitle,[hidden]'))return false;
   let node=el;
   while(node&&node.nodeType===1){
    const style=window.getComputedStyle(node);
    if(style.display==='none'||style.visibility==='hidden'||node.hidden)return false;
    if(style.pointerEvents==='none')return false;
    if(node.classList?.contains('tvPlayerStage'))break;
    if(node===root)break;
    node=node.parentElement;
   }
   return true;
  });
  return visible;
 };
 const focusFirst=useCallback((selector)=>{
  clearTimeout(focusTimer.current);
  focusTimer.current=setTimeout(()=>{
   const root=rootRef.current;
   const target=(selector?root?.querySelector(selector):null)||root?.querySelector('[data-tv-start]')||focusables()[0];
   if(target&&!target.disabled&&focusables().includes(target)){
    setTvFocus(target);
    if(target.closest?.('.tvRecent'))target.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'smooth'});
   }
  },80)
 },[setTvFocus]);
 const syncMouseFocus=useCallback(e=>{
  const target=e.target?.closest?.('[data-tv-focus],.svOverlay button,.svOverlay input,.svPopover button,.svPopover input');
  if(target&&rootRef.current?.contains(target)&&!target.disabled){if(target.closest?.('.tvPlayerStage')||tvFullscreenRef.current)lastPlayerFocusRef.current=true;setTvFocus(target)}
 },[setTvFocus]);
 const scrollToPlayer=useCallback(()=>{requestAnimationFrame(()=>playerSectionRef.current?.scrollIntoView?.({behavior:'smooth',block:'center',inline:'nearest'}))},[]);
 const beginPlayerLaunch=useCallback((accepted=false)=>{clearTimeout(launchTimerRef.current);clearTimeout(streamAcceptedTimerRef.current);setPlayerLaunchAnim(true);setStreamAccepted(Boolean(accepted));if(accepted)streamAcceptedTimerRef.current=setTimeout(()=>setStreamAccepted(false),450);scrollToPlayer();launchTimerRef.current=setTimeout(()=>setPlayerLaunchAnim(false),650)},[scrollToPlayer]);
 const playScannerReceiveSound=useCallback(()=>{try{const AudioContextClass=window.AudioContext||window.webkitAudioContext;if(!AudioContextClass)return;const context=new AudioContextClass();const now=context.currentTime;const makeTone=(type,start,end,gain)=>{const oscillator=context.createOscillator(),envelope=context.createGain();oscillator.type=type;oscillator.frequency.setValueAtTime(start,now);oscillator.frequency.linearRampToValueAtTime(end,now+.32);envelope.gain.setValueAtTime(.0001,now);envelope.gain.exponentialRampToValueAtTime(gain,now+.035);envelope.gain.exponentialRampToValueAtTime(.0001,now+.37);oscillator.connect(envelope);envelope.connect(context.destination);oscillator.start(now);oscillator.stop(now+.39);oscillator.onended=()=>{try{const closing=context.close();closing?.catch?.(()=>{})}catch{}}};makeTone('sine',587.33,880,.13);makeTone('triangle',1174.66,1760,.025);context.resume?.().catch?.(()=>{})}catch{}},[]);
 const closeRemoteModal=useCallback(()=>{if(remotePhase==='closed'||remotePhase==='closing')return;remotePhaseGenerationRef.current++;clearTimeout(remotePhaseTimerRef.current);remoteCloseDelayRef.current=280;setRemotePhase('closing')},[remotePhase]);
 const openRemoteModal=useCallback(()=>{try{unlockAudio?.()}catch{}remotePhaseGenerationRef.current++;clearTimeout(remotePhaseTimerRef.current);remoteCloseDelayRef.current=280;remoteReceiveHandledRef.current='';focusPlayerAfterRemoteRef.current=false;setRemoteSession('');setDisplaySession('');setRemoteMessage('Creating secure TV connection…');setQrBusy(true);setRemotePhase('opening');requestAnimationFrame(()=>focusFirst('.tvRemoteModal .remoteClose'));Promise.resolve().then(()=>startRemote?.()).then(code=>{if(!code)setQrBusy(false)}).catch(error=>{setQrBusy(false);setRemoteMessage(error?.message||'Could not create remote connection')})},[unlockAudio,startRemote,setRemoteSession,setRemoteMessage,focusFirst]);
 const toggleTvFullscreen=useCallback(()=>{if(isTvFullscreen){setIsTvFullscreen(false);const nativeFullscreen=document.fullscreenElement||document.webkitFullscreenElement;if(nativeFullscreen){try{if(document.exitFullscreen)document.exitFullscreen();else document.webkitExitFullscreen?.()}catch{}}scrollToPlayer();return}setIsTvFullscreen(true);setControls(true);const el=tvShellRef.current;if(el?.requestFullscreen){try{const request=el.requestFullscreen();request?.catch?.(()=>{})}catch{}}else if(el?.webkitRequestFullscreen){try{el.webkitRequestFullscreen()}catch{}}requestAnimationFrame(()=>{const overlay=rootRef.current?.querySelector('.svOverlay');overlay?.dispatchEvent(new Event('pointermove',{bubbles:true}));focusFirst('[data-tv-play]')})},[isTvFullscreen,scrollToPlayer,focusFirst]);
 useEffect(()=>{if(!source||isTvFullscreen||remotePhase!=='closed')return;urlRef.current?.blur?.();let timeoutId=0;const frameId=requestAnimationFrame(()=>{timeoutId=setTimeout(()=>playerSectionRef.current?.scrollIntoView?.({behavior:'smooth',block:'center',inline:'nearest'}),60)});return()=>{cancelAnimationFrame(frameId);clearTimeout(timeoutId)}},[source,isTvFullscreen]);
 useEffect(()=>{let wasNative=Boolean(document.fullscreenElement||document.webkitFullscreenElement);const sync=()=>{const now=Boolean(document.fullscreenElement||document.webkitFullscreenElement);if(wasNative&&!now){setIsTvFullscreen(false);scrollToPlayer()}wasNative=now};document.addEventListener('fullscreenchange',sync);document.addEventListener('webkitfullscreenchange',sync);return()=>{document.removeEventListener('fullscreenchange',sync);document.removeEventListener('webkitfullscreenchange',sync)}},[scrollToPlayer]);
 const showControls=useCallback((focus=false)=>{const overlay=rootRef.current?.querySelector('.tvVideoWrap .svOverlay');if(overlay){overlay.style.opacity='';overlay.style.pointerEvents='';overlay.dispatchEvent(new Event('pointermove',{bubbles:true}))}setControls(true);if(focus){focusFirst('[data-tv-play]');clearTimeout(focusTimer.current);focusTimer.current=setTimeout(()=>{const root=rootRef.current;const target=root?.querySelector('[data-tv-play]:not([disabled])')||root?.querySelector('.tvPlayerStage .svBar button:not([disabled])');if(target)setTvFocus(target)},120)}},[focusFirst,setTvFocus]);
 const hideControls=useCallback(()=>{const overlay=rootRef.current?.querySelector('.svOverlay');if(overlay){overlay.style.opacity='0';overlay.style.pointerEvents='none'}setControls(false);document.activeElement?.blur?.()},[]);
 const goHome=useCallback(()=>{wasPlayingBeforeScrubRef.current=false;clearTimeout(timelineCommitTimerRef.current);clearTimeout(timelineLiveTimerRef.current);if(avplayActive){try{localStorage.setItem(posKey(source),String(avplayTime||0));localStorage.setItem(durationKey(source),String(avplayDuration||0))}catch{}stopAvplay()}const v=videoRef.current;if(v){try{if(source&&!avplayActive){localStorage.setItem(posKey(source),String(v.currentTime||0));localStorage.setItem(durationKey(source),String(v.duration||0))}v.pause()}catch{}}for(const audio of [audioARef.current,audioBRef.current]){if(!audio)continue;try{audio.pause();audio.removeAttribute('src');audio.load()}catch{}}setIsTvFullscreen(false);const nativeFullscreen=document.fullscreenElement||document.webkitFullscreenElement;if(nativeFullscreen){try{if(document.exitFullscreen)document.exitFullscreen();else document.webkitExitFullscreen?.()}catch{}}setDrawer('');setExitOpen(false);setEmbedSrc?.('');setSource('');try{window.history.replaceState({},'',bridgeDetected&&isTizenBridge()?'/tv?tizenBridge=1':'/tv')}catch{}requestAnimationFrame(()=>tvHomeRef.current?.scrollTo?.({top:0,behavior:'smooth'}));focusFirst('[data-tv-start]')},[audioARef,audioBRef,focusFirst,source,videoRef,setEmbedSrc,setSource,avplayActive,avplayTime,avplayDuration,stopAvplay,bridgeDetected]);
 const doSeek=useCallback((delta,reveal=true)=>{const v=videoRef.current;if(avplayActive){postAvplay({type:'avplay:jump',deltaMs:delta*1000})}else{if(!v)return;const max=Number.isFinite(v.duration)?v.duration:Infinity;v.currentTime=Math.max(0,Math.min(max,(v.currentTime||0)+delta));}const dir=delta<0?-1:1,now=Date.now(),prev=seekAccumRef.current,seconds=prev.dir===dir&&now-prev.at<=900?prev.seconds+Math.abs(delta):Math.abs(delta);seekAccumRef.current={dir,seconds,at:now};setSeekHud({dir,seconds,target:avplayActive?Math.max(0,avplayTime+delta):v.currentTime});clearTimeout(seekTimer.current);seekTimer.current=setTimeout(()=>{setSeekHud('');seekAccumRef.current={dir:0,seconds:0,at:0}},850);if(reveal)showControls(false)},[showControls,videoRef,avplayActive,avplayTime,avplayDuration]);
 const togglePlayback=useCallback(()=>{if(avplayActive){postAvplay({type:avplayPlaying?'avplay:pause':'avplay:play'});return}const v=videoRef.current;if(!v)return;if(v.paused)v.play().catch(()=>{});else v.pause()},[videoRef,avplayActive,avplayPlaying]);
 const openDrawer=name=>{setDrawer(name);setControls(true);focusFirst('[data-tv-drawer-start]')};
 const closeDrawer=()=>{setDrawer('');showControls(true);focusFirst(isPlayer?'[data-tv-play]':'.tvMenuButton')};
 const reloadTvWithFreshAssets=useCallback(()=>{try{const next=new URL('/tv',location.origin);if(bridgeDetected&&isTizenBridge())next.searchParams.set('tizenBridge','1');next.searchParams.set('_v',VERSION);next.searchParams.set('_ts',String(Date.now()));location.replace(next.toString())}catch{location.href='/tv?'+(bridgeDetected&&isTizenBridge()?'tizenBridge=1&':'')+'_v='+VERSION+'&_ts='+Date.now()}},[bridgeDetected]);
 const checkUpdates=useCallback(async(forceReload=false)=>{try{const r=await fetch('/tv-version.json?_='+Date.now(),{cache:'no-store'});if(!r.ok)throw new Error('Update check failed');const d=await r.json();const latest=String(d.version||VERSION);const newer=latest.split('.').map(Number),current=version.split('.').map(Number);const isNewer=(()=>{for(let i=0;i<Math.max(newer.length,current.length);i++){const a=newer[i]||0,b=current[i]||0;if(a!==b)return a>b}return false})();setUpdate(isNewer?{version:latest,notes:d.notes||''}:null);setUpdateStatus(isNewer?'Update available':'Up to date');if(isNewer||forceReload){try{localStorage.setItem(VERSION_KEY,VERSION)}catch{}reloadTvWithFreshAssets();return}setRemoteMessage('StreamVG TV is up to date.')}catch{setUpdateStatus('Could not check for updates right now.');setRemoteMessage('Could not check for updates right now.')}},[version,setRemoteMessage,reloadTvWithFreshAssets]);
 useEffect(()=>{try{if(!localStorage.getItem(VERSION_KEY))localStorage.setItem(VERSION_KEY,VERSION)}catch{}checkUpdates();},[checkUpdates]);
 useEffect(()=>{const html=document.documentElement,body=document.body,root=document.getElementById('root'),app=rootRef.current,home=tvHomeRef.current;const nodes=[html,body,root,app].filter(Boolean);const old=nodes.map(n=>({n,width:n.style.width,height:n.style.height,minHeight:n.style.minHeight,overflow:n.style.overflow,margin:n.style.margin,padding:n.style.padding,background:n.style.background}));const oldHome=home?{width:home.style.width,height:home.style.height,minHeight:home.style.minHeight,overflowY:home.style.overflowY,overflowX:home.style.overflowX}:null;const fullscreen=isPlayer&&isTvFullscreen;nodes.forEach(n=>{n.style.width='100%';n.style.height='100%';n.style.minHeight='100%';n.style.overflow='hidden';n.style.margin='0';n.style.padding='0';n.style.background=fullscreen?'#000':'#08090c'});if(home){home.style.width='100%';home.style.height='100%';home.style.minHeight='100%';home.style.overflowY=fullscreen?'hidden':'auto';home.style.overflowX='hidden'}return()=>{old.forEach(x=>{x.n.style.width=x.width;x.n.style.height=x.height;x.n.style.minHeight=x.minHeight;x.n.style.overflow=x.overflow;x.n.style.margin=x.margin;x.n.style.padding=x.padding;x.n.style.background=x.background});if(home&&oldHome){home.style.width=oldHome.width;home.style.height=oldHome.height;home.style.minHeight=oldHome.minHeight;home.style.overflowY=oldHome.overflowY;home.style.overflowX=oldHome.overflowX}}},[isPlayer,isTvFullscreen]);
 
 useEffect(()=>{const v=videoRef.current;if(!v)return;const updateRatio=()=>{if(v.videoWidth>0&&v.videoHeight>0)setVideoRatio(v.videoWidth/v.videoHeight)};v.addEventListener('loadedmetadata',updateRatio);v.addEventListener('resize',updateRatio);if(source)updateRatio();else setVideoRatio(16/9);return()=>{v.removeEventListener('loadedmetadata',updateRatio);v.removeEventListener('resize',updateRatio)}},[source,videoRef]);
 useEffect(()=>{const v=videoRef.current;if(!v)return;const tick=()=>setClock(v.currentTime||0);v.addEventListener('timeupdate',tick);v.addEventListener('loadedmetadata',tick);return()=>{v.removeEventListener('timeupdate',tick);v.removeEventListener('loadedmetadata',tick)}},[source,videoRef]);
 useEffect(()=>{if(!source)return;const v=videoRef.current;if(!v)return;const saved=Number(localStorage.getItem(posKey(source))||0);if(saved>10){const apply=()=>{if(!Number.isFinite(v.duration)||saved<v.duration-30)v.currentTime=saved;v.removeEventListener('loadedmetadata',apply)};if(v.readyState>=1)apply();else{v.addEventListener('loadedmetadata',apply);return()=>v.removeEventListener('loadedmetadata',apply)}}},[source,videoRef]);
 useEffect(()=>{const v=videoRef.current;if(!v)return;let last=0;const save=(force=false)=>{if(source&&(force||Date.now()-last>10000)){try{localStorage.setItem(posKey(source),String(v.currentTime||0));localStorage.setItem(durationKey(source),String(v.duration||0));last=Date.now()}catch{}}};const tick=()=>save(false),leave=()=>save(true);v.addEventListener('timeupdate',tick);window.addEventListener('pagehide',leave);return()=>{leave();v.removeEventListener('timeupdate',tick);window.removeEventListener('pagehide',leave)}},[source,videoRef]);
 useEffect(()=>{const focusHome=()=>{try{window.focus()}catch{};const root=rootRef.current;const start=root?.querySelector('[data-tv-start]');const target=start&&!start.disabled?start:focusables()[0];if(target)setTvFocus(target)};focusHome();const retry=setTimeout(focusHome,250);return()=>clearTimeout(retry)},[setTvFocus]);
 useEffect(()=>{focusFirst(isPlayer?'[data-tv-play]':'[data-tv-start]')},[isPlayer,focusFirst]);

 useEffect(()=>{if(!remoteSession)return;if(remotePhaseRef.current==='closing'||remotePhaseRef.current==='closed'){setRemoteSession('');return}remoteReceiveHandledRef.current='';setDisplaySession(remoteSession);setQrBusy(false)},[remoteSession,focusFirst,setRemoteSession]);
 useEffect(()=>{if(remotePhase!=='opening')return;const generation=++remotePhaseGenerationRef.current;clearTimeout(remotePhaseTimerRef.current);remotePhaseTimerRef.current=setTimeout(()=>{if(remotePhaseGenerationRef.current===generation){setRemotePhase('open');focusFirst('.tvRemoteModal .remoteClose')}},340);return()=>clearTimeout(remotePhaseTimerRef.current)},[remotePhase,focusFirst]);
 useEffect(()=>{if(remotePhase!=='open'||displaySession||String(remoteMessage||'').startsWith('Creating'))return;focusFirst('.tvRemoteRetry')},[remotePhase,displaySession,remoteMessage,focusFirst]);
 useEffect(()=>{if(remoteSession||!displaySession||!String(remoteMessage||'').startsWith('Link received')||remoteReceiveHandledRef.current===displaySession||remotePhase==='closing'||remotePhase==='closed')return;remoteReceiveHandledRef.current=displaySession;playScannerReceiveSound();setRemotePhase('received')},[remoteSession,displaySession,remoteMessage,remotePhase,playScannerReceiveSound]);
 useEffect(()=>{if(remotePhase!=='received')return;const generation=++remotePhaseGenerationRef.current;clearTimeout(remotePhaseTimerRef.current);remotePhaseTimerRef.current=setTimeout(()=>{if(remotePhaseGenerationRef.current===generation){remoteCloseDelayRef.current=280;setRemotePhase('closing')}},800);return()=>clearTimeout(remotePhaseTimerRef.current)},[remotePhase]);
 useEffect(()=>{if(remotePhase!=='closing')return;const generation=++remotePhaseGenerationRef.current;clearTimeout(remotePhaseTimerRef.current);remotePhaseTimerRef.current=setTimeout(()=>{if(remotePhaseGenerationRef.current!==generation)return;const received=Boolean(remoteReceiveHandledRef.current);setRemoteSession('');setDisplaySession('');setQrBusy(false);setRemotePhase('closed');if(received){remoteReceiveHandledRef.current='';focusPlayerAfterRemoteRef.current=true;beginPlayerLaunch()}else{focusFirst('[data-tv-start]')}},280);return()=>clearTimeout(remotePhaseTimerRef.current)},[remotePhase,setRemoteSession,beginPlayerLaunch,focusFirst]);
 useEffect(()=>()=>{clearTimeout(launchTimerRef.current);clearTimeout(streamAcceptedTimerRef.current);clearTimeout(remotePhaseTimerRef.current);clearTimeout(timelineLiveTimerRef.current);clearTimeout(timelineCommitTimerRef.current);clearTimeout(timelineClearTimerRef.current)},[]);

 useEffect(()=>{if(!source||remotePhase!=='closed'||!focusPlayerAfterRemoteRef.current)return;focusPlayerAfterRemoteRef.current=false;requestAnimationFrame(()=>focusFirst('[data-tv-play]'))},[source,remotePhase,focusFirst]);
 useEffect(()=>{if(!source||!String(remoteMessage||'').startsWith('Link received'))return;const v=videoRef.current;if(!v)return;const start=()=>{v.play().catch(()=>{})};if(v.readyState>=1)start();else v.addEventListener('loadedmetadata',start,{once:true});return()=>v.removeEventListener('loadedmetadata',start)},[source,remoteMessage,videoRef]);

 useEffect(()=>{const keys=['MediaPlayPause','MediaPlay','MediaPause','MediaStop','MediaRewind','MediaFastForward','MediaTrackPrevious','MediaTrackNext','Info','Caption'];let registered=[];const input=window.tizen?.tvinputdevice;try{if(input?.registerKeyBatch){try{input.registerKeyBatch(keys);registered=keys.slice()}catch{for(const key of keys){try{input.registerKey?.(key);registered.push(key)}catch{}}}}else{for(const key of keys){try{input?.registerKey?.(key);if(input?.registerKey)registered.push(key)}catch{}}}}catch{}return()=>{try{if(registered.length===keys.length&&input?.unregisterKeyBatch){input.unregisterKeyBatch(keys)}else{for(const key of registered)try{input?.unregisterKey?.(key)}catch{}}}catch{for(const key of registered)try{input?.unregisterKey?.(key)}catch{}}}},[]);
 useEffect(()=>{const onKey=e=>{try{
  const code=e.keyCode||e.which,key=e.key||'';
  const tracked=focusedElRef.current&&rootRef.current?.contains(focusedElRef.current)?focusedElRef.current:null;
  const scopeActive=tracked||document.activeElement;
  const left=code===37||key==='ArrowLeft'||key==='Left',up=code===38||key==='ArrowUp'||key==='Up',right=code===39||key==='ArrowRight'||key==='Right',down=code===40||key==='ArrowDown'||key==='Down',enter=code===13||key==='Enter'||key==='Return';
  const modal=rootRef.current?.querySelector('.tvRemoteModal'),popover=rootRef.current?.querySelector('.tvVideoWrap .svPopover'),menu=rootRef.current?.querySelector('.tvMenuDrawer'),exitModal=rootRef.current?.querySelector('.tvExitModal');
  const overlay=rootRef.current?.querySelector('.svOverlay');
  const overlayHidden=!controls||!overlay||overlay.classList.contains('svHidden')||overlay.style.opacity==='0';
  if(!overlayHidden&&tracked?.closest?.('.tvPlayerStage'))overlay?.dispatchEvent(new Event('pointermove',{bubbles:true}));
  const inToolbar=Boolean(scopeActive?.closest?.('.svBar,.svPopover')&&!overlayHidden);
  let candidates=focusables();
  if(modal)candidates=candidates.filter(el=>modal.contains(el));
  else if(popover)candidates=candidates.filter(el=>popover.contains(el));
  else if(menu)candidates=candidates.filter(el=>menu.contains(el));
  else if(exitModal)candidates=candidates.filter(el=>exitModal.contains(el));
  else if(isPlayer&&isTvFullscreen)candidates=candidates.filter(el=>el.closest('.svOverlay')||el.classList.contains('tvBackHomeBtn'));
  const current=(focusedElRef.current&&candidates.includes(focusedElRef.current))?focusedElRef.current:(candidates.includes(document.activeElement)?document.activeElement:null);
  const active=current||document.activeElement;
  const inRange=active?.tagName==='INPUT'&&active.type==='range';
  const urlArrowExit=active===urlRef.current&&urlEditingRef.current&&(up||down||(left&&urlRef.current.selectionStart===0)||(right&&urlRef.current.selectionEnd===urlRef.current.value.length));
  const isActivelyTyping = active === urlRef.current ? urlEditingRef.current : ((active?.tagName === 'INPUT' && active.type !== 'range') || active?.tagName === 'TEXTAREA' || Boolean(active?.isContentEditable));
  const typing=isActivelyTyping;
  if(tracked?.closest?.('.tvPlayerStage')||isTvFullscreen)lastPlayerFocusRef.current=true;
  const inRestMode=isPlayer&&!drawer&&!modal&&!popover&&!menu&&!exitModal&&overlayHidden&&(isTvFullscreen||lastPlayerFocusRef.current);
  const restRewind=code===412||key==='MediaRewind'||code===10232||key==='MediaTrackPrevious';
  const restForward=code===417||key==='MediaFastForward'||code===10233||key==='MediaTrackNext';
  if(inRestMode){
   if(up||down){e.preventDefault();e.stopPropagation();clearTimeout(restSeekRef.current.timer);restSeekRef.current.timer=null;showControls(true);return}
   if(enter){e.preventDefault();e.stopPropagation();clearTimeout(restSeekRef.current.timer);restSeekRef.current.timer=null;togglePlayback();return}
   if(left||right||restRewind||restForward){
    e.preventDefault();e.stopPropagation();
    const now=Date.now(),dir=(left||restRewind)?-1:1,previous=restSeekRef.current,same=previous.dir===dir&&now-previous.lastAt<=650;
    const taps=same?previous.taps+1:1,anchor=same?previous.anchor:(avplayActiveRef.current?Number(avplayTimeRef.current)||0:Number(videoRef.current?.currentTime)||0);
    const mediaDuration=avplayActiveRef.current?Number(avplayDurationRef.current)||0:(Number.isFinite(videoRef.current?.duration)?videoRef.current.duration:0);
    const target=Math.max(0,Math.min(mediaDuration||Infinity,anchor+dir*taps*10));
    clearTimeout(previous.timer);
    if(taps>=4||e.repeat){
     restSeekRef.current={dir,taps,anchor,target,lastAt:now,timer:null};
     timelineScrubRef.current={active:true,time:target};setTimelineScrub(timelineScrubRef.current);
     clearTimeout(timelineCommitTimerRef.current);clearTimeout(timelineClearTimerRef.current);
     timelineStepRef.current={dir,count:0,at:now,step:10,fast:Boolean(e.repeat)};setSeekHud('');
     showControls(false);
     const timeline=rootRef.current?.querySelector('[data-tv-timeline]');
     if(timeline)setTvFocus(timeline);
     timelineCommitTimerRef.current=setTimeout(()=>{
      const pending=timelineScrubRef.current;if(!pending.active)return;
      if(Math.abs(pending.time-lastMainSeekRef.current.time)>=1){if(avplayActiveRef.current)postAvplay({type:'avplay:seek',ms:Math.floor(pending.time*1000)});else if(videoRef.current)videoRef.current.currentTime=pending.time;lastMainSeekRef.current={at:Date.now(),time:pending.time}}if(wasPlayingBeforeScrubRef.current){wasPlayingBeforeScrubRef.current=false;setTimeout(()=>postAvplay({type:'avplay:play'}),120)}
      timelineScrubRef.current={active:true,time:pending.time};setTimelineScrub(timelineScrubRef.current);
      clearTimeout(timelineClearTimerRef.current);timelineClearTimerRef.current=setTimeout(()=>{timelineScrubRef.current={active:false,time:pending.time};setTimelineScrub(timelineScrubRef.current)},450);
     },450);
     return;
    }
    const timer=setTimeout(()=>{
     const pending=restSeekRef.current;
     if(pending.dir!==dir||pending.target!==target)return;
     if(avplayActiveRef.current)postAvplay({type:'avplay:seek',ms:target*1000});else if(videoRef.current)videoRef.current.currentTime=target;
     pending.timer=null;
    },680);
    restSeekRef.current={dir,taps,anchor,target,lastAt:now,timer};
    setSeekHud({dir,seconds:taps*10,target});
    clearTimeout(restSeekHudTimerRef.current);restSeekHudTimerRef.current=setTimeout(()=>setSeekHud(''),850);
    return;
   }
  }
  if((left||right||up||down)&&!current){setTvFocus(candidates[0]);return}
  const exit=code===10182||key==='Exit';
  if(exit){if(bridgeDetected&&isTizenBridge()){e.preventDefault();e.stopPropagation();postAvplay({type:'avplay:exitApp'});return}try{const app=window.tizen?.application?.getCurrentApplication?.();if(typeof app?.exit==='function'){e.preventDefault();e.stopPropagation();app.exit()}}catch{}return}
  const back=code===10009||code===461||code===27||key==='Escape'||key==='XF86Back'||key==='Backspace'||key==='Back'||key==='BrowserBack';
  const mediaPlayPause=code===10252||key==='MediaPlayPause',mediaPlay=code===415||key==='MediaPlay',mediaPause=code===19||key==='MediaPause',mediaStop=code===413||key==='MediaStop',rewind=code===412||key==='MediaRewind'||code===10232||key==='MediaTrackPrevious',forward=code===417||key==='MediaFastForward'||code===10233||key==='MediaTrackNext',caption=code===10221||key==='Caption',info=code===457||key==='Info';
  const inStage=Boolean(active?.closest?.('.tvPlayerStage')),bodyFocus=active===document.body||active===document.documentElement;
  const playerContext=isTvFullscreen||inStage||bodyFocus;
  const wakeToolbar=()=>{const stageOverlay=rootRef.current?.querySelector('.tvVideoWrap .svOverlay');stageOverlay?.dispatchEvent(new Event('pointermove',{bubbles:true}))};
  if(!overlayHidden&&inStage&&(left||right||up||down||enter))wakeToolbar();
  const allowSeek=()=>{const now=Date.now();if(e.repeat&&now-seekRepeatAtRef.current<190)return false;seekRepeatAtRef.current=now;return true};
  if(key===' '&&!typing&&!active?.closest?.('button,input,[role=button],.svBar,.svPopover')){e.preventDefault();e.stopPropagation();togglePlayback();return}
  if(key.toLowerCase()==='f'&&!typing){e.preventDefault();e.stopPropagation();toggleTvFullscreen();return}
  if(mediaPlayPause||mediaPlay||mediaPause||mediaStop||rewind||forward||caption||info){
   e.stopPropagation();
   if(mediaPlayPause){e.preventDefault();togglePlayback();return}
   if(mediaPlay){e.preventDefault();if(avplayActive){postAvplay({type:'avplay:play'})}else videoRef.current?.play?.().catch(()=>{});return}
   if(mediaPause){e.preventDefault();if(avplayActive)postAvplay({type:'avplay:pause'});else videoRef.current?.pause?.();showControls(true);return}
   if(mediaStop){e.preventDefault();goHome();return}
   if(rewind||forward){e.preventDefault();if(allowSeek())doSeek(rewind?-10:10,false);return}
   if(caption){e.preventDefault();const trigger=rootRef.current?.querySelector('.tvVideoWrap .svPopoverTrigger[aria-label="Subtitles"]');trigger?.click();showControls(true);return}
   if(info){e.preventDefault();showControls(true);return}
  }
  if(back){
   if(active===urlRef.current){e.preventDefault();e.stopPropagation();setUrlEditing(false);urlRef.current?.blur?.();return}
   if(typing&&key==='Backspace')return;
   e.stopPropagation();e.preventDefault();
   if(remotePhase!=='closed'){closeRemoteModal();return}
   const popoverClose=rootRef.current?.querySelector('.tvVideoWrap .svPopover .svClose');
   if(popoverClose){popoverClose.click();return}
   if(drawer){closeDrawer();return}
   if(isPlayer&&isTvFullscreen){if(!overlayHidden){hideControls();return}toggleTvFullscreen();return}
   if(exitOpen){setExitOpen(false);focusFirst('[data-tv-start]');return}
   setExitOpen(true);focusFirst('[data-tv-exit-stay]');return;
  }
  if(active===urlRef.current){
   if(!urlEditingRef.current){if(enter){e.preventDefault();e.stopPropagation();setUrlEditing(true);setTvFocus(urlRef.current);return}}
   else if(urlArrowExit){urlEditingRef.current=false;setUrlEditing(false)}
   else{return}
  }
  if(isActivelyTyping && !(inRange && (left || right)) && !urlArrowExit) return;
  const commitTimeline=(keepVisible=true)=>{const pending=timelineScrubRef.current;if(!pending.active)return;clearTimeout(timelineCommitTimerRef.current);clearTimeout(timelineLiveTimerRef.current);const target=pending.time;if(Math.abs(target-lastMainSeekRef.current.time)>=1){if(avplayActiveRef.current)postAvplay({type:'avplay:seek',ms:Math.floor(target*1000)});else if(videoRef.current)videoRef.current.currentTime=target;lastMainSeekRef.current={at:Date.now(),time:target}}if(wasPlayingBeforeScrubRef.current){wasPlayingBeforeScrubRef.current=false;setTimeout(()=>postAvplay({type:'avplay:play'}),120)}timelineScrubRef.current={active:true,time:target};setTimelineScrub(timelineScrubRef.current);clearTimeout(timelineClearTimerRef.current);timelineClearTimerRef.current=setTimeout(()=>{timelineScrubRef.current={active:false,time:target};setTimelineScrub(timelineScrubRef.current)},keepVisible?300:0)};
  if(current?.matches?.('[data-tv-timeline]')){
   if(left||right){e.preventDefault();e.stopPropagation();wakeToolbar();const now=Date.now(),dir=left?-1:1,prev=timelineStepRef.current,count=prev.dir===dir&&now-prev.at<=450?prev.count+1:1;const step=count<=3?5:count<=8?10:count<=15?20:count<=24?30:60;timelineStepRef.current={dir,count,at:now,step,fast:Boolean(e.repeat||step>=20)};if(avplayActiveRef.current&&avplayPlaying&&(count>=2||e.repeat)&&!wasPlayingBeforeScrubRef.current){wasPlayingBeforeScrubRef.current=true;postAvplay({type:'avplay:pause'})}const d=avplayActiveRef.current?Number(avplayDurationRef.current)||0:(Number.isFinite(videoRef.current?.duration)?videoRef.current.duration:0);const t=timelineScrubRef.current.active?timelineScrubRef.current.time:(avplayActiveRef.current?Number(avplayTimeRef.current)||0:Number(videoRef.current?.currentTime)||0);const target=Math.max(0,Math.min(d||Infinity,t+dir*step));timelineScrubRef.current={active:true,time:target};setTimelineScrub(timelineScrubRef.current);clearTimeout(timelineClearTimerRef.current);clearTimeout(timelineCommitTimerRef.current);timelineCommitTimerRef.current=setTimeout(()=>commitTimeline(true),300);return}
   if(up||down){commitTimeline(false);timelineStepRef.current={dir:0,count:0,at:0}}
   if(enter){e.preventDefault();e.stopPropagation();commitTimeline(true);return}
  }
  if(inRange&&(left||right))return;
  if(isPlayer&&!drawer&&playerContext&&!inToolbar&&(left||right)&&overlayHidden&&!rootRef.current?.querySelector('.tvVideoWrap .svPopover')){
   e.preventDefault();e.stopPropagation();if(allowSeek())doSeek(left?-10:10,false);return;
  }
  if(isPlayer&&!drawer&&playerContext&&!inToolbar&&(up||down)&&overlayHidden){
   e.preventDefault();e.stopPropagation();showControls(true);return;
  }
  if(isPlayer&&!drawer&&playerContext&&!inToolbar&&!active?.closest?.('button,[role=button],input')&&enter&&(overlayHidden||videoRef.current?.paused)){
   e.preventDefault();e.stopPropagation();togglePlayback();return;
  }
  if((modal||popover||menu||exitModal)&&(left||right||up||down)){
   e.preventDefault();e.stopPropagation();
   const box=current.getBoundingClientRect(),cx=box.left+box.width/2,cy=box.top+box.height/2;
   let best=null,scoreBest=Infinity;
   for(const el of candidates){if(el===current)continue;const r=el.getBoundingClientRect(),dx=r.left+r.width/2-cx,dy=r.top+r.height/2-cy;if(left&&dx>=-2||right&&dx<=2||up&&dy>=-2||down&&dy<=2)continue;const primary=left||right?Math.abs(dx):Math.abs(dy),secondary=left||right?Math.abs(dy):Math.abs(dx),score=primary+secondary*1.8;if(score<scoreBest){scoreBest=score;best=el}}
   if(best)setTvFocus(best);return;
  }
  if(left||right||up||down){
   e.preventDefault();e.stopPropagation();
   const compactRows=['.tvHeader [data-tv-focus]','.tvOpenStream [data-tv-focus]','.tvShelf .tvRecent, .tvShelf .tvClearHistory','.tvPlayerStageHeader [data-tv-focus], .tvPlayerStageHeader button','.tvPlayerStage .svCenterPlay','.tvPlayerStage [data-tv-timeline]','.tvPlayerStage .svBar button'];
   const fullRows=['.tvPlayerStage .tvBackHomeBtn','.tvPlayerStage .svCenterPlay','.tvPlayerStage [data-tv-timeline]','.tvPlayerStage .svBar button'];
   const selectors=isTvFullscreen?fullRows:compactRows;
   const rows=selectors.map(selector=>candidates.filter(el=>el.matches(selector)&&!el.disabled&&el.getClientRects().length));
   const rowIndex=rows.findIndex(row=>row.includes(current));if(rowIndex<0)return;
   if(left||right){const row=rows[rowIndex].slice().sort((a,b)=>a.getBoundingClientRect().left-b.getBoundingClientRect().left);const index=row.indexOf(current),next=row[index+(left?-1:1)];if(next)setTvFocus(next);return}
   if(!isTvFullscreen&&rowIndex===3&&down&&(overlayHidden||(!rows[4].length&&!rows[5].length&&!rows[6].length))){showControls(false);playerSectionRef.current?.scrollIntoView?.({behavior:'smooth',block:'center',inline:'nearest'});clearTimeout(focusTimer.current);focusTimer.current=setTimeout(()=>{const available=focusables();const target=['.tvPlayerStage .svCenterPlay','.tvPlayerStage [data-tv-timeline]','[data-tv-play]'].map(selector=>available.find(el=>el.matches(selector))).find(Boolean);if(target){setTvFocus(target);wakeToolbar()}},140);return}
   const step=up?-1:1;let nextIndex=rowIndex+step;while(nextIndex>=0&&nextIndex<rows.length&&!rows[nextIndex].length)nextIndex+=step;if(nextIndex<0||nextIndex>=rows.length)return;
   const targetRow=rows[nextIndex],rect=current.getBoundingClientRect(),centerX=rect.left+rect.width/2;
   const closest=items=>items.reduce((best,el)=>{const d=Math.abs(el.getBoundingClientRect().left+el.getBoundingClientRect().width/2-centerX);return !best||d<best.d?{el,d}:best},null)?.el;
   let target=null;
   if(isTvFullscreen&&nextIndex===0)target=targetRow[0];
   else if(!isTvFullscreen&&nextIndex===2)target=targetRow.find(el=>el.matches('.tvRecent'))||targetRow.find(el=>el.matches('.tvClearHistory'));
   else if((isTvFullscreen&&nextIndex===1)||(!isTvFullscreen&&nextIndex===4))target=targetRow.find(el=>el.matches('.svCenterPlay'));
   else if((isTvFullscreen&&nextIndex===2)||(!isTvFullscreen&&nextIndex===5))target=targetRow.find(el=>el.matches('[data-tv-timeline]'));
   else if((isTvFullscreen&&nextIndex===3)||(!isTvFullscreen&&nextIndex===6)){const buttons=targetRow.slice().sort((a,b)=>a.getBoundingClientRect().left-b.getBoundingClientRect().left);target=buttons.find(el=>el.matches('[data-tv-play]'));if(rowIndex===(isTvFullscreen?2:5))target=closest(buttons)}
   else if(!isTvFullscreen&&nextIndex===3)target=targetRow.find(el=>el.matches('.tvFullscreenBtn'))||targetRow.find(el=>el.matches('.tvClosePlayer'));
   else target=closest(targetRow);
   if(!target)target=targetRow[0];
   if(target){setTvFocus(target);if(target.closest?.('.tvPlayerStage'))wakeToolbar();if(!isTvFullscreen)target.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'smooth'})}return;
  }
  if(enter){const candidates=focusables();const current=(focusedElRef.current&&candidates.includes(focusedElRef.current))?focusedElRef.current:(candidates.includes(document.activeElement)?document.activeElement:null);if(current===urlRef.current){e.preventDefault();e.stopPropagation();setUrlEditing(true);setTvFocus(urlRef.current);return}if(current?.matches?.('button,[role=button]')){e.preventDefault();e.stopPropagation();current.click()}}
 }catch{}};document.addEventListener('keydown',onKey,true);return()=>document.removeEventListener('keydown',onKey,true)},[controls,drawer,exitOpen,isPlayer,isTvFullscreen,remoteSession,remotePhase,urlEditing,setTvFocus,closeRemoteModal,setRemoteSession,toggleTvFullscreen,doSeek,togglePlayback,showControls,hideControls,goHome,focusFirst,closeDrawer,videoRef,bridgeDetected]);
 const enterPlay=async()=>{const v=videoRef.current;try{await v?.play?.()}catch{}showControls(false)};
 const recent=(history||[]).slice(0,10).map(item=>{const p=Number(localStorage.getItem(posKey(item.url))||0),d=Number(localStorage.getItem(durationKey(item.url))||0);return {...item,_pos:p,_duration:d,_pct:d?Math.max(0,Math.min(100,p/d*100)):0}});
 const activeAudio=audioTracks.find(t=>t.i===audioTrack);
 const resolution=sourceQuality?.resolution&&sourceQuality.resolution!=='—'?sourceQuality.resolution:(videoRef.current?.videoWidth?videoRef.current.videoWidth+'×'+videoRef.current.videoHeight:'—');
 const quality=videoRef.current?.videoWidth>=3800?'4K':videoRef.current?.videoWidth>=1900?'1080p':videoRef.current?.videoWidth?videoRef.current.videoWidth+'p':'—';
 const buffer=(()=>{const v=videoRef.current;if(!v||!v.duration)return 0;let end=0;for(let i=0;i<v.buffered.length;i++)if(v.buffered.start(i)<=v.currentTime+.5)end=Math.max(end,v.buffered.end(i));return Math.max(0,Math.min(100,(end-v.currentTime)/Math.max(1,v.duration-v.currentTime)*100))})();
 const fmt=s=>{s=Number(s)||0;const h=Math.floor(s/3600),m=Math.floor(s%3600/60),z=Math.floor(s%60);return String(h)+':'+String(m).padStart(2,'0')+':'+String(z).padStart(2,'0')};
 const playUrl=(value,accepted=false)=>{setUrlEditing(false);urlRef.current?.blur?.();beginPlayerLaunch(accepted);const raw=String(value||'').trim();const normalized=normalizeUrlScheme(raw);const streamUrl=isSpecialDirectHost(normalized)?'https://streamvg.pages.dev/api/remote-host-stream?url='+encodeURIComponent(normalized):cleanPixeldrainUrl(normalized);load(streamUrl)};
 const historyPlay=item=>{setUrl(item.url);playUrl(item.url)};
 const clearHistory=()=>{try{localStorage.removeItem(HISTORY_KEY)}catch{}setHistory([]);setRemoteMessage('History cleared.')};
 const bumpSubtitleDelay=delta=>{setSubtitleDelay(v=>Math.round((v+delta)*10)/10);adjustSubtitleDelay?.(delta)};
 useEffect(()=>{if(!avplayActive)return;const html=document.documentElement,body=document.body,root=document.getElementById('root'),app=rootRef.current;[html,body,root,app].filter(Boolean).forEach(node=>{node.classList.toggle('tvAvplayActive',true);node.classList.toggle('tvAvplayFullscreen',Boolean(isPlayer&&isTvFullscreen))});return()=>[html,body,root,app].filter(Boolean).forEach(node=>{node.classList.remove('tvAvplayActive');node.classList.remove('tvAvplayFullscreen')})},[avplayActive,isPlayer,isTvFullscreen]);
 useEffect(()=>{if(!avplayActive)return;let raf=0;const send=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{let rect={x:0,y:0,w:window.innerWidth,h:window.innerHeight};if(!isTvFullscreen){const r=tvShellRef.current?.getBoundingClientRect();if(r)rect={x:r.left,y:r.top,w:r.width,h:r.height}}postAvplay({type:'avplay:setRect',rect})})};send();window.addEventListener('resize',send);const home=tvHomeRef.current;home?.addEventListener('scroll',send,{passive:true});return()=>{cancelAnimationFrame(raf);window.removeEventListener('resize',send);home?.removeEventListener('scroll',send)}},[avplayActive,isTvFullscreen,videoRatio,cinema]);
 const saveAndUpdate=()=>{try{localStorage.setItem(VERSION_KEY,VERSION)}catch{}setVersion(VERSION);reloadTvWithFreshAssets()};
 return <div className={"tvApp"+(isPlayer&&!isTvFullscreen?" tvAppCompact":"")+(avplayActive?" tvAvplayActive":"")+(avplayActive&&isPlayer&&isTvFullscreen?" tvAvplayFullscreen":"")} ref={rootRef} onMouseMove={syncMouseFocus} onClick={syncMouseFocus}>
  <audio ref={audioARef} crossOrigin="anonymous" preload="auto" aria-hidden="true" tabIndex={-1} style={{display:'none'}}/>
  <audio ref={audioBRef} crossOrigin="anonymous" preload="auto" aria-hidden="true" tabIndex={-1} style={{display:'none'}}/>
  <input ref={subFileRef} hidden type="file" accept=".srt,.vtt" onChange={e=>{const file=e.target.files?.[0];if(file)addSubtitle?.(file);e.target.value=''}}/>
  <div ref={tvHomeRef} className={"tvHome"+(isPlayer&&isTvFullscreen?" tvHomeFullscreen":"")}>
   <header className="tvHeader">
    <div className="tvBrandGroup"><button className="tvMenuButton" data-tv-focus tabIndex={0} aria-label="Open menu" onClick={()=>openDrawer('menu')}><Menu/></button><div className="tvBrand"><span>SV</span><b>StreamVG</b><strong>TV</strong>{update&&<i className="tvUpdateDot"/>}</div></div>
    <div className="tvHeaderActions"><button className="tvRemoteButton" data-tv-focus tabIndex={0} data-tv-start onClick={openRemoteModal}><QrCode/> Phone remote</button></div>
   </header>
   <main className="tvHomeMain">
    <section className={"tvOpenStream"+(streamAccepted?" tvStreamAccepted":"")}><div className="tvOpenStreamLabel">Open stream</div><div className="tvOpenStreamRow">
     <input ref={urlRef} data-tv-focus tabIndex={0} data-tv-home-url readOnly={!urlEditing} onClick={()=>setUrlEditing(true)} value={url} onChange={e=>setUrl(e.target.value)} onPaste={e=>{const pasted=String(e.clipboardData?.getData('text')||'').trim();if(!/^https?:\/\//i.test(pasted))return;try{const parsed=new URL(pasted);if(parsed.protocol!=='http:'&&parsed.protocol!=='https:')return;e.preventDefault();setUrl(pasted);playUrl(pasted,true)}catch{}}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(!urlEditing)setUrlEditing(true);else playUrl(url)}}} placeholder="Paste a stream address" inputMode="url"/>
     <button className="tvPrimary" data-tv-focus tabIndex={0} onClick={()=>playUrl(url,true)}>Play</button><button className="tvLocalButton" data-tv-focus tabIndex={0} onClick={()=>{unlockAudio?.();localInputRef?.current?.click()}}><Upload/> Local</button><button className="tvClearButton" data-tv-focus tabIndex={0} onClick={()=>setUrl('')}>Clear</button>
    </div><input ref={localInputRef} hidden type="file" accept="video/*,audio/*,.mkv,.mp4,.webm,.mov,.avi,.flv,.ts,.m2ts,.mts,.mpeg,.mpg,.wmv,.asf,.vob,.ogm,.ogv,.rm,.rmvb,.3gp,.3g2" onChange={e=>{const file=e.target.files?.[0];if(file){beginPlayerLaunch();localPlay?.(file)}e.target.value=''}}/></section>
     <section className="tvShelf"><div className="tvShelfHeading"><h2>Continue watching</h2><div className="tvShelfActions"><span>{recent.length}/10</span><button type="button" data-tv-focus tabIndex={0} className="tvClearHistory" disabled={!recent.length} onClick={clearHistory}>Clear History</button></div></div><div className="tvShelfRow">{recent.length?recent.map(item=><button className="tvRecent" data-tv-focus tabIndex={0} key={item.url} onFocus={e=>e.currentTarget.scrollIntoView({behavior:'smooth',inline:'center',block:'nearest'})} onClick={()=>historyPlay(item)}><b>{formatMovieTitle(item)}</b><small>{stamp(item.at)} · {item._pos?'Resume '+fmt(item._pos):'Start movie'}</small><span className="tvProgress"><i style={{width:item._pct+'%'}}/></span></button>):<div className="tvEmpty"><b>Nothing played yet</b><small>Your recent streams will appear here.</small></div>}</div></section>
    <section className={"tvPlayerSection"+(cinema&&!isTvFullscreen?" tvCinemaWide":"")} ref={playerSectionRef} style={{"--tv-video-ratio":videoRatio}}>
     {isPlayer&&!isTvFullscreen&&<div className="tvPlayerStageHeader"><div className="tvStageHeadingText"><span>NOW PLAYING</span><b title={title}>{title}</b></div><div className="tvStageActions"><button type="button" className="tvFullscreenBtn" data-tv-focus tabIndex={0} onClick={toggleTvFullscreen}><Maximize size={15}/>Fullscreen</button><button type="button" className="tvClosePlayer" data-tv-focus tabIndex={0} onClick={goHome}><X size={15}/>Close</button></div></div>}
     <div className="tvPlayerAuraWrap">
      {ambient&&!isTvFullscreen&&AmbientHalo&&<AmbientHalo videoRef={videoRef}/>}
      <div ref={tvShellRef} className={"tvPlayerStage"+(isPlayer&&isTvFullscreen?" tvPlayerFullscreen":" tvPlayerBox")+(playerLaunchAnim&&!isTvFullscreen?" tvPlayerLaunching":"")}>
       <div className={"tvIdlePlayer"+(isPlayer?" tvIdlePlayerOut":"")} aria-hidden={isPlayer}><b>StreamVG</b><span>Scan Phone remote or paste a stream URL to start playing</span></div>
       <div className="videoWrap tvVideoWrap" hidden={!!embedSrc} style={{'--vlc-sub-scale':subStyle?.scale||1,'--vlc-sub-bottom':(subStyle?.bottom||3.5)+'%'}}>
        <video ref={videoRef} className={'svVideoFit svFit-'+(videoFit||'fit')} playsInline preload="auto" referrerPolicy="no-referrer">{subtitle&&<track key={subtitle} kind="subtitles" src={subtitle} default={captionTrack>=0}/>}</video>
        {VlcSubtitleOverlay&&<VlcSubtitleOverlay videoRef={videoRef} trackRef={remoteSubTrackRef} captionTrack={captionTrack} lifted={controls} embedSrc={embedSrc} avplayActive={avplayActive} avplaySubtitle={avplaySubtitle}/>}
        {seekHud&&<div className={'tvSeekCapsule '+(seekHud.dir<0?'tvSeekLeft':'tvSeekRight')}><b>{seekHud.dir<0?'«':'»'}</b><span>{seekHud.seconds}s<small>{fmt(seekHud.target)}</small></span></div>}
        {isPlayer&&PlayerControlsOverlay&&<PlayerControlsOverlay {...playerControlsProps} tvScrubTime={timelineScrub.active?timelineScrub.time:null} tvScrubThumb={scrubThumbUrl} tvScrubThumbLoading={scrubThumbLoading} remoteCinema={isTvFullscreen} fullscreenTheatre={toggleTvFullscreen} onAudioTrackHover={onAudioTrackHover} onAudioMenuOpen={onAudioMenuOpen} onSubtitleMenuOpen={onSubtitleMenuOpen} videoRef={videoRef} duration={duration} avplayActive={avplayActive} avplayTime={avplayTime} avplayDuration={avplayDuration} avplayPlaying={avplayPlaying} fitHud={fitHud} chapters={chapters} pendingAudioTrack={pendingAudioTrack} pendingCaptionTrack={pendingCaptionTrack} statusToast={statusToast} tvMode subFileRef={subFileRef} onAvplayPlayPause={()=>postAvplay({type:avplayPlaying?'avplay:pause':'avplay:play'})} onAvplaySeek={ms=>postAvplay({type:'avplay:seek',ms})} levels={levels} level={level} setLevel={setLevel} canChangeQuality={canChangeQuality} qualityOptions={qualityOptions} hlsRef={hlsRef} dashRef={dashRef} bassLevel={bassLevel} setBassLevel={setBassLevel} vocalLevel={vocalLevel} setVocalLevel={setVocalLevel} trebleLevel={trebleLevel} setTrebleLevel={setTrebleLevel} soundExtreme={soundExtreme} setSoundExtreme={setSoundExtreme} onResetSound={resetSound} soundSupported={soundSupported} unlockAudio={unlockAudio} volume={volume} muted={muted} setPlayerVolume={setPlayerVolume} onCycleVideoFit={cycleVideoFit} mediaTitle={localFileName||source||url} onControlsVisibilityChange={setControls}/>}
       </div>
       {embedSrc&&<iframe className="tvEmbed" src={embedSrc} title="StreamVG video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen/>}
       {isPlayer&&isTvFullscreen&&<button className="tvBackHomeBtn" data-tv-focus tabIndex={0} onClick={goHome} style={{opacity:controls?1:0,pointerEvents:controls?'auto':'none'}}>Back to Home</button>}
      </div>
     </div>
    </section>
   </main>
  </div>
  {drawer==='menu'&&<div className="tvMenuShade"><button className="tvMenuBackdrop" aria-label="Close menu" onClick={closeDrawer}/><aside className="tvMenuDrawer" role="dialog" aria-modal="true" aria-label="StreamVG TV menu">
   <header className="tvDrawerHeader"><h2>StreamVG TV</h2><button data-tv-focus tabIndex={0} data-tv-drawer-start className="tvDrawerClose" aria-label="Close menu" onClick={closeDrawer}><X/></button></header>
   <div className="tvMetaRow"><span>App Version</span><b>v{version}</b></div>
   <section className="tvDrawerSection"><h3>Updates</h3><button className="tvDrawerAction" data-tv-focus tabIndex={0} onClick={()=>checkUpdates(true)}><RefreshCw/> Check for Updates</button>{update?<button className="tvUpdateAction" data-tv-focus tabIndex={0} onClick={saveAndUpdate}>Update to v{update.version}</button>:<p className="tvDrawerStatus">{updateStatus}</p>}</section>
   <section className="tvDrawerSection"><h3>History</h3><button className="tvDrawerAction" data-tv-focus tabIndex={0} disabled={!recent.length} onClick={()=>{localStorage.removeItem(HISTORY_KEY);setHistory([]);setRemoteMessage('History cleared.')}}><Trash2/> Clear History <span>{recent.length}/10</span></button></section>
   <section className="tvDrawerSection"><h3>Remote Shortcuts</h3><ul className="tvShortcutList"><li><b>Arrows</b><span>Move</span></li><li><b>OK</b><span>Select / Play-Pause</span></li><li><b>← / →</b><span>±10s seek</span></li><li><b>↑ / ↓</b><span>Controls</span></li><li><b>Back</b><span>Close / Exit</span></li></ul></section>
   <section className="tvDrawerSection"><h3>About</h3><p className="tvAboutText">A native stream and local media player supporting MP4, MKV, HLS and DASH, with easy phone pairing.</p></section>
  </aside></div>}

  {remotePhase!=='closed'&&<div className={'remoteOverlay tvRemoteOverlay tvRemotePhase-'+remotePhase} style={{'--tv-remote-close-ms':'280ms','--tv-remote-close-ease':'cubic-bezier(.4,0,.2,1)'}}><div className="remoteModal tvRemoteModal" role="dialog" aria-modal="true" aria-label="Phone remote connection"><button className="remoteClose" data-tv-focus tabIndex={0} onClick={closeRemoteModal} aria-label="Close"><X/></button><span className="eyebrow"><i/> STREAMVG PHONE REMOTE</span>{remotePhase==='received'?<><div className="tvRemoteFlip"><div className="tvRemoteFlipInner"><div className="tvRemoteFlipFace tvRemoteFlipFront"><h2>Scan to control this TV</h2><div className="tvQrScannerFrame"><img className="remoteQr" src={'https://api.qrserver.com/v1/create-qr-code/?size=520x520&margin=12&data='+encodeURIComponent(location.origin+'/?remote='+displaySession)} alt="Phone remote QR code"/></div></div><div className="tvRemoteFlipFace tvRemoteFlipBack"><div className="tvReceiveSuccess"><span className="tvSuccessRing"/><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M16 33 L27 44 L49 20"/></svg></div><p className="tvReceiveText">Link received — Starting playback</p></div></div></div></>:<><h2>Scan to control this TV</h2><p>Open your phone camera and scan this QR code. Paste a video link on your phone and tap Play on TV.</p>{displaySession?<div className="tvQrScannerFrame"><img className="remoteQr" src={'https://api.qrserver.com/v1/create-qr-code/?size=520x520&margin=12&data='+encodeURIComponent(location.origin+'/?remote='+displaySession)} alt="Scan to open StreamVG phone remote"/></div>:<div className="tvQrScannerFrame tvQrSkeleton" aria-label="Creating secure TV connection"><span/><span/><span/><b>QR</b></div>}<div className="remoteStatus">{remoteMessage}</div>{!displaySession&&!String(remoteMessage||'').startsWith('Creating')&&<button className="secondary tvRemoteRetry" data-tv-focus tabIndex={0} onClick={()=>{setRemoteMessage('Creating secure TV connection…');setQrBusy(true);startRemote?.()}}>Retry</button>}{displaySession&&<button className="secondary" data-tv-focus tabIndex={0} onClick={()=>navigator.clipboard?.writeText(location.origin+'/?remote='+displaySession)}>Copy phone remote link</button>}<small>This one-time connection expires after 15 minutes.</small></>}</div></div>}

  {exitOpen&&<div className="tvExitShade"><section className="tvExitModal"><h2>Exit StreamVG TV?</h2><div><button data-tv-focus tabIndex={0} data-tv-exit-stay onClick={()=>{setExitOpen(false);focusFirst(isPlayer?'[data-tv-play]':'[data-tv-start]')}}>Stay</button><button data-tv-focus tabIndex={0} className="tvPrimary" onClick={()=>{if(bridgeDetected&&isTizenBridge())postAvplay({type:'avplay:exitApp'});else window.tizen?.application?.getCurrentApplication?.()?.exit?.()}}>Exit</button></div></section></div>}
 </div>;
}