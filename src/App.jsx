import {useEffect,useRef,useState} from 'react';
import Hls from 'hls.js';

const API=(import.meta.env.VITE_API_BASE_URL||'https://streamvg-web-production-22879f12.up.railway.app').replace(/\/$/,'');
export default function App(){
  const media=useRef(null),hls=useRef(null),session=useRef('');
  const [url,setUrl]=useState(''),[status,setStatus]=useState('Paste a video or audio link to begin.'),[busy,setBusy]=useState(false),[title,setTitle]=useState(''),[kind,setKind]=useState('video'),[error,setError]=useState('');
  const stop=async()=>{hls.current?.destroy();hls.current=null;media.current?.pause();if(session.current){fetch(API+'/api/session/'+session.current,{method:'DELETE'}).catch(()=>{});session.current=''}if(media.current){media.current.removeAttribute('src');media.current.load()}};
  useEffect(()=>()=>{hls.current?.destroy();if(session.current)fetch(API+'/api/session/'+session.current,{method:'DELETE'}).catch(()=>{})},[]);
  const play=async(e)=>{e?.preventDefault();const value=url.trim();if(!value)return;try{new URL(value)}catch{setError('Please enter a full link starting with https://');return}
    setBusy(true);setError('');setStatus('Checking link…');setTitle(value);await stop();
    try{
      const response=await fetch(API+'/api/play',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:value})});
      const data=await response.json();if(!response.ok)throw new Error(data.error||'This link could not be opened.');
      session.current=data.sessionId;setTitle(data.title||value);setKind(data.kind||'video');setStatus('Preparing compatible playback…');
      const src=API+data.playlist;
      const el=media.current;if(!el)throw new Error('Player is not ready.');
      if(Hls.isSupported()){
        const engine=new Hls({enableWorker:true,lowLatencyMode:false,backBufferLength:60,maxBufferLength:30,manifestLoadingMaxRetry:6,fragLoadingMaxRetry:6});
        hls.current=engine;engine.on(Hls.Events.ERROR,(_,info)=>{if(info.fatal){setError('Playback stopped: '+(info.details||info.type));setStatus('Playback error.');engine.destroy();hls.current=null}});
        engine.on(Hls.Events.MANIFEST_PARSED,async()=>{setStatus('Ready — press Play if playback did not start.');try{await el.play();setStatus('Playing')}catch{setStatus('Ready — press Play to start sound and video.')}});
        engine.loadSource(src);engine.attachMedia(el);
      }else if(el.canPlayType('application/vnd.apple.mpegurl')){el.src=src;el.oncanplay=()=>{setStatus('Ready');el.play().then(()=>setStatus('Playing')).catch(()=>setStatus('Ready — press Play'))}}
      else throw new Error('This browser cannot play HLS streams.');
    }catch(err){setError(err.message||'Something went wrong.');setStatus('Could not play this link.');await stop()}
    finally{setBusy(false)}
  };
  return <main className="page"><header className="top"><a className="brand" href="/">Stream<span>VG</span></a><span className="tag">UNIVERSAL MEDIA PLAYER</span></header>
    <section className="hero"><p className="eyebrow">ONE LINK. ONE PLAYER.</p><h1>Play anything.<br/><span>Without the hassle.</span></h1><p className="intro">Paste a direct video, audio, HLS, DASH or supported webpage link.</p>
      <form className="url-form" onSubmit={play}><input value={url} onChange={e=>setUrl(e.target.value)} placeholder="Paste your video or audio URL…" aria-label="Media URL" autoComplete="url"/><button disabled={busy||!url.trim()}>{busy?'Loading…':'Play'}</button></form>
      {error&&<p className="error">{error}</p>}<p className="status">{status}</p>
    </section>
    <section className="player-wrap"><div className="player-head"><div><p className="eyebrow">NOW PLAYING</p><h2>{title||'Your media will appear here'}</h2></div><button className="stop" onClick={stop} disabled={!session.current}>Stop</button></div><video ref={media} controls playsInline preload="metadata" className="player" onPlaying={()=>setStatus('Playing')} onWaiting={()=>setStatus('Buffering…')} onError={()=>{if(media.current?.error)setError('Browser media error '+media.current.error.code)}} /></section>
    <section className="notes"><div><b>What it supports</b><p>Direct media links, HLS (.m3u8), DASH (.mpd), and links that the server can resolve.</p></div><div><b>How it works</b><p>StreamVG prepares a browser-friendly stream with H.264 video and AAC audio when needed.</p></div><div><b>Honest limits</b><p>DRM-protected, private, expired, or blocked links cannot be played without valid access.</p></div></section>
    <footer>StreamVG · Built for media you have permission to play.</footer>
  </main>;
}
