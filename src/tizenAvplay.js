export function isTizenBridge(){
 if(typeof window==='undefined'||typeof location==='undefined'||window.parent===window)return false;
 try{
  const query=new URLSearchParams(location.search).get('tizenBridge')==='1';
  if(query){try{sessionStorage.setItem('streamvg-tizen-bridge','1')}catch{}}
  let stored=false;try{stored=sessionStorage.getItem('streamvg-tizen-bridge')==='1'}catch{}
  return query||stored;
 }catch{return false}
}
export function postAvplay(payload){
 if(!isTizenBridge())return;
 try{window.parent.postMessage(payload,'*')}catch{}
}
export function mapAvplayTracks(tracks){
 const audioTracks=[],captionTracks=[];
 let videoQuality={resolution:'—',codec:'—',bitrate:'Native 4K'};
 (Array.isArray(tracks)?tracks:[]).forEach((item,i)=>{
  let extra=item?.extra||{};
  if(typeof extra==='string'){try{extra=JSON.parse(extra)}catch{extra={}}}
  const type=String(item?.type||'').toUpperCase(),index=Number(item?.index);
  const lang=String(extra.Language||extra.language||extra.Lang||extra.lang||'');
  const codec=String(extra.Codec||extra.codec||extra.FourCC||extra.fourCC||'');
  const label=String(extra.Name||extra.name||extra.Title||extra.title||lang||type+' '+(i+1));
  if(type==='AUDIO')audioTracks.push({i:audioTracks.length,avplayIndex:Number.isFinite(index)?index:item.index,label,lang,codec,channels:extra.Channels??extra.channels??extra.Channel??''});
  if(type==='TEXT')captionTracks.push({i:captionTracks.length,avplayIndex:Number.isFinite(index)?index:item.index,label,lang,codec});
  if(type==='VIDEO'){
   const width=Number(extra.Width||extra.width)||0,height=Number(extra.Height||extra.height)||0;
   videoQuality={resolution:width&&height?width+'×'+height:'—',codec:codec||String(extra.fourCC||'—'),bitrate:'Native 4K'};
  }
 });
 return {audioTracks,captionTracks,videoQuality};
}
