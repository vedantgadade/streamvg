import React,{memo,useCallback,useEffect,useRef,useState}from'react';

const clock=s=>{if(!Number.isFinite(s)||s<0)return'0:00';const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=Math.floor(s%60);return(h?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(x).padStart(2,'0')};
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const PlayerControlsOverlay=memo(function PlayerControlsOverlay({
 videoRef,duration=0,fitHud='',chapters=[],audioTracks=[],audioTrack=-1,changeAudio,captionTracks=[],captionTrack=-1,changeCaption,subFileRef,onSubtitleMenuOpen,
 subStyle,setSubStyle,audioDelay,setAudioDelay,levels=[],level=-1,setLevel,canChangeQuality=false,qualityOptions=[],hlsRef,dashRef,
 speed=1,setSpeed,soundMode='normal',setSoundMode,bassLevel=0,setBassLevel,soundSupported=false,unlockAudio,
 volume=1,muted=false,setPlayerVolume,cinema,setCinema,theater,setTheater,fullscreenTheatre,screenshot,
 onControlsVisibilityChange,videoFit,setVideoFit
}){
 const scrubBarRef=useRef(null),barRef=useRef(null),currentChapterRef=useRef(null),playedRef=useRef(null),bufferRef=useRef(null),thumbRef=useRef(null),clockRef=useRef(null),tipRef=useRef(null),tipTimeRef=useRef(null),tipChapterRef=useRef(null),playButtonRef=useRef(null);
 const dragRef=useRef(false),scrubRef=useRef(0),clickTimer=useRef(null),hideTimer=useRef(null),visibleRef=useRef(true);
 const [visible,setVisible]=useState(true),[popover,setPopover]=useState(''),[hovering,setHovering]=useState(false),[volumeOpen,setVolumeOpen]=useState(false);
 const [localFitHud,setLocalFitHud]=useState('');
 const durationRef=useRef(0);
 const currentChapter=t=>chapters.find(c=>t>=c.start&&t<c.end)||null;
 const paint=v=>{if(!v)return;const d=Number.isFinite(v.duration)?v.duration:0,t=clamp(v.currentTime||0,0,d||0),p=d?t/d*100:0;durationRef.current=d;if(playButtonRef.current)playButtonRef.current.textContent=v.paused?'▶':'Ⅱ';if(!dragRef.current){if(playedRef.current)playedRef.current.style.width=p+'%';if(thumbRef.current)thumbRef.current.style.left=p+'%';if(clockRef.current)clockRef.current.textContent=clock(t)+' / '+clock(d);if(currentChapterRef.current)currentChapterRef.current.textContent=currentChapter(t)?.title||'';} {let b=0;try{for(let i=0;i<v.buffered.length;i++)if(v.buffered.start(i)<=t+.25)b=Math.max(b,v.buffered.end(i))}catch{}if(bufferRef.current)bufferRef.current.style.width=(d?clamp(b/d*100,0,100):0)+'%'}};
 const updateVisibility=useCallback(next=>{if(visibleRef.current===next)return;visibleRef.current=next;setVisible(next);onControlsVisibilityChange?.(next)},[onControlsVisibilityChange]);
 const scheduleHide=useCallback(()=>{clearTimeout(hideTimer.current);const v=videoRef.current;if(!v||v.paused||hovering||popover)return;hideTimer.current=setTimeout(()=>{if(videoRef.current&&!videoRef.current.paused&&!hovering&&!popover&&!dragRef.current)updateVisibility(false)},2800)},[videoRef,hovering,popover,updateVisibility]);
 const show=useCallback(()=>{updateVisibility(true);scheduleHide()},[updateVisibility,scheduleHide]);
 useEffect(()=>{const v=videoRef.current;if(!v)return;const tick=()=>paint(v),play=()=>{paint(v);scheduleHide()},pause=()=>{clearTimeout(hideTimer.current);paint(v);updateVisibility(true)};['timeupdate','progress','loadedmetadata','durationchange','seeked','play','pause'].forEach(e=>v.addEventListener(e,tick));v.addEventListener('play',play);v.addEventListener('pause',pause);paint(v,true);return()=>{['timeupdate','progress','loadedmetadata','durationchange','seeked','play','pause'].forEach(e=>v.removeEventListener(e,tick));v.removeEventListener('play',play);v.removeEventListener('pause',pause)}},[videoRef,scheduleHide,updateVisibility,chapters]);
 useEffect(()=>{scheduleHide();return()=>clearTimeout(hideTimer.current)},[scheduleHide,visible]);
 useEffect(()=>()=>{clearTimeout(clickTimer.current);clearTimeout(hideTimer.current)},[]);
 const getScrubTime=e=>{const r=scrubBarRef.current?.getBoundingClientRect(),v=videoRef.current;if(!r||!v)return 0;return clamp((e.clientX-r.left)/r.width,0,1)*(Number.isFinite(v.duration)?v.duration:0)};
 const preview=(e,t)=>{const r=scrubBarRef.current?.getBoundingClientRect();if(!r)return;const p=clamp((e.clientX-r.left)/r.width,0,1);if(tipRef.current){tipRef.current.style.left=(p*100)+'%';tipRef.current.style.display='block'}const ch=currentChapter(t);if(tipTimeRef.current)tipTimeRef.current.textContent=clock(t);if(tipChapterRef.current){tipChapterRef.current.textContent=ch?.title||'';tipChapterRef.current.style.display=ch?'inline':'none'}};
 const beginScrub=e=>{if(e.button!==0)return;e.preventDefault();dragRef.current=true;scrubRef.current=getScrubTime(e);paintPreview(scrubRef.current);preview(e,scrubRef.current);try{scrubBarRef.current?.setPointerCapture(e.pointerId)}catch{}};
 const paintPreview=t=>{const v=videoRef.current,d=Number.isFinite(v?.duration)?v.duration:0,p=d?t/d*100:0;if(playedRef.current)playedRef.current.style.width=p+'%';if(thumbRef.current)thumbRef.current.style.left=p+'%'};
 const moveScrub=e=>{const t=getScrubTime(e);preview(e,t);if(dragRef.current){scrubRef.current=t;paintPreview(t)}};
 const finishScrub=e=>{if(!dragRef.current)return;dragRef.current=false;const t=getScrubTime(e);scrubRef.current=t;if(videoRef.current)videoRef.current.currentTime=t;paint(videoRef.current,true);if(tipRef.current)tipRef.current.style.display='none'};
 const onSurfaceClick=e=>{show();if(e.target.closest('.svBar,.svPopover,.svScrub,.svActionDock,.svFitHud'))return;if(e.detail>1)return;clearTimeout(clickTimer.current);clickTimer.current=setTimeout(()=>{const v=videoRef.current;if(v){if(v.paused)v.play().catch(()=>{});else v.pause()}},200)};
 const onDoubleClick=e=>{if(e.target.closest('.svBar,.svPopover,.svScrub,.svActionDock'))return;clearTimeout(clickTimer.current);fullscreenTheatre?.()};
 const togglePopover=name=>{setPopover(old=>{const next=old===name?'':name;if(next==='audio'&&old!==name)onSubtitleMenuOpen?.();return next})};
 const setStyle=(key,value)=>setSubStyle?.(old=>({...old,[key]:value}));
 const changeFit=fit=>{setVideoFit?.(fit);setLocalFitHud(fit.toUpperCase());setTimeout(()=>setLocalFitHud(''),1200)};
 const setQuality=x=>{const n=Number(x);setLevel?.(n);if(hlsRef?.current)hlsRef.current.currentLevel=n;else if(dashRef?.current){try{dashRef.current.updateSettings({streaming:{abr:{autoSwitchBitrate:{video:n<0}}}});if(n>=0)dashRef.current.setRepresentationForTypeByIndex('video',n,true)}catch(err){console.warn(err)}}};
 const current=videoRef.current?.currentTime||0,activeChapter=currentChapter(current);
 const codecLabel=t=>[String(t.codec||'').toUpperCase(),t.channels?(t.channels===6?'5.1':t.channels===8?'7.1':t.channels+'ch'):''].filter(Boolean).join(' ');
 const stop=e=>e.stopPropagation();
 return <div ref={wrapRef} className={'svOverlay'+(visible?' svVisible':' svHidden')} onPointerMove={e=>{show();if(e.target.closest('.svScrub'))moveScrub(e)}} onPointerLeave={()=>{setHovering(false);if(tipRef.current)tipRef.current.style.display='none';scheduleHide()}} onClick={onSurfaceClick} onDoubleClick={onDoubleClick}>
  {(fitHud||localFitHud)&&<div className="svFitHud">{fitHud||localFitHud}</div>}
  <div className="svScrub" ref={scrubBarRef} onPointerDown={beginScrub} onPointerMove={moveScrub} onPointerUp={finishScrub} onPointerCancel={finishScrub} onPointerLeave={()=>{if(!dragRef.current&&tipRef.current)tipRef.current.style.display='none'}}>
   <div className="svScrubBase"/><div className="svScrubBuffer" ref={bufferRef}/><div className="svScrubPlayed" ref={playedRef}/>{chapters.map(c=><i key={c.id} className="svChapterTick" style={{left:(duration>0?c.start/duration*100:0)+'%'}}/>)}<i className="svScrubThumb" ref={thumbRef}/>
   <div className="svScrubTip" ref={tipRef}><b ref={tipTimeRef}>0:00</b><span ref={tipChapterRef}/></div>
  </div>
  <div className="svBar" ref={barRef} onPointerDown={stop} onMouseEnter={()=>{setHovering(true);updateVisibility(true)}} onMouseLeave={()=>{setHovering(false);scheduleHide()}}>
   <div className="svBarLeft">
    <button ref={playButtonRef} title="Play / Pause" onClick={()=>{const v=videoRef.current;if(v?.paused)v.play().catch(()=>{});else v?.pause()}}>{videoRef.current?.paused?'▶':'Ⅱ'}</button>
    <button title="Back 10 seconds" onClick={()=>{const v=videoRef.current;if(v)v.currentTime=Math.max(0,v.currentTime-10)}}>−10</button><button title="Forward 10 seconds" onClick={()=>{const v=videoRef.current;if(v)v.currentTime=Math.min(v.duration||Infinity,v.currentTime+10)}}>+10</button>
    <button title="Mute" onClick={()=>setPlayerVolume?.(muted?(volume||1):0)}>{muted?'🔇':'🔊'}</button><button title="Show volume slider" onClick={()=>setVolumeOpen(x=>!x)}>⌄</button><input className={'svVolume'+(volumeOpen?' open':'')} aria-label="Volume" type="range" min="0" max="1" step=".01" value={muted?0:volume} onChange={e=>setPlayerVolume?.(e.target.value)}/>
    <span className="svClock" ref={clockRef}>0:00 / 0:00</span><span className="svCurrentChapter" ref={currentChapterRef}>{activeChapter?.title||''}</span>
   </div>
   <div className="svBarRight">
    <div className="svPopWrap"><button onClick={()=>togglePopover('audio')}>Audio / Subs</button>{popover==='audio'&&<div className="svPopover" onClick={stop}>
     <b>Audio Tracks</b>{audioTracks.length?audioTracks.map((t,i)=><button className="svChoice" key={t.i??i} onClick={()=>changeAudio?.(t.i??i)}><span>{t.label||'Audio '+(i+1)} <small>{codecLabel(t)}</small></span>{(t.i??i)===audioTrack?'✓':''}</button>):<small>No audio track details</small>}
     <b>Subtitle Tracks</b><button className="svChoice" onClick={()=>changeCaption?.(-1)}>Off {captionTrack<0?'✓':''}</button>{captionTracks.map((t,i)=><button className="svChoice" key={t.i??i} onClick={()=>changeCaption?.(t.i??i)}>{t.label||'Subtitle '+(i+1)} {(t.i??i)===captionTrack?'✓':''}</button>)}<button className="svChoice" onClick={()=>subFileRef?.current?.click()}>＋ Load .srt / .vtt</button>
     <b>Subtitle Appearance</b><div className="svInline">{[.85,1,1.2,1.4].map(x=><button className={subStyle?.scale===x?'active':''} key={x} onClick={()=>setStyle('scale',x)}>{x.toFixed(2)}×</button>)}</div><label className="svRange">Bottom offset <input type="range" min="2" max="18" step=".5" value={subStyle?.bottom??3.5} onChange={e=>setStyle('bottom',Number(e.target.value))}/><small>{(subStyle?.bottom??3.5).toFixed(1)}%</small></label>
     <b>Lip Sync</b><div className="svInline"><button onClick={()=>setAudioDelay?.(x=>clamp(Math.round((x-.025)*1000)/1000,-2,2))}>−25ms</button><button onClick={()=>setAudioDelay?.(0)}>0ms</button><button onClick={()=>setAudioDelay?.(x=>clamp(Math.round((x+.025)*1000)/1000,-2,2))}>+25ms</button></div><small>Offset: {audioDelay>=0?'+':''}{(audioDelay*1000).toFixed(0)}ms</small>
    </div>}</div>
    <div className="svPopWrap"><button onClick={()=>togglePopover('settings')}>Settings</button>{popover==='settings'&&<div className="svPopover" onClick={stop}>
     <b>Quality</b>{canChangeQuality?<select value={level} onChange={e=>setQuality(e.target.value)}><option value="-1">Auto (ABR)</option>{qualityOptions.map(q=><option key={q.level} value={q.level}>{q.height}p</option>)}{levels.filter(l=>!qualityOptions.some(q=>q.level===l.i)).map(l=><option key={l.i} value={l.i}>{l.height?l.height+'p':'Source'}</option>)}</select>:<span className="svSourceBadge">Original Source</span>}
     <b>Playback Speed</b><div className="svInline">{[.5,.75,1,1.25,1.5,2].map(x=><button className={speed===x?'active':''} key={x} onClick={()=>{setSpeed?.(x);if(videoRef.current)videoRef.current.playbackRate=x}}>{x}×</button>)}</div>
     <b>Video Fit</b><div className="svInline">{['fit','fill','zoom','stretch'].map(x=><button className={videoFit===x?'active':''} key={x} onClick={()=>changeFit(x)}>{x}</button>)}</div>
     {chapters.length>0&&<><b>Chapters</b><div className="svChapterList">{chapters.map((c,i)=><button className="svChoice" key={c.id??i} onClick={()=>{if(videoRef.current)videoRef.current.currentTime=c.start;setPopover('')}}><span>{clock(c.start)} · {c.title}</span></button>)}</div></>}
     <b>Sound EQ & Bass</b><label className="svRange">Mode <select value={soundMode} disabled={!soundSupported} onChange={e=>{unlockAudio?.();setSoundMode?.(e.target.value)}}><option value="normal">Normal</option><option value="overall">Overall</option><option value="vocal">Vocal clarity</option><option value="bass">Bass boost</option></select></label><label className="svRange">Bass <input type="range" min="-12" max="12" value={bassLevel} disabled={!soundSupported} onChange={e=>{unlockAudio?.();setBassLevel?.(Number(e.target.value))}}/><small>{bassLevel} dB</small></label>
    </div>}</div>
    <div className="svActionDock"><button title="Picture in Picture" onClick={()=>videoRef.current?.requestPictureInPicture?.()}>PiP</button><button className={cinema?'active':''} onClick={()=>setCinema?.(x=>!x)}>Cinema</button><button className={theater?'active':''} onClick={()=>setTheater?.(x=>!x)}>Theatre</button><button title="Screenshot" onClick={screenshot}>Shot</button><button title="Fullscreen" onClick={fullscreenTheatre}>⛶</button></div>
   </div>
  </div>
 </div>
});
export default PlayerControlsOverlay;
