(function(g){'use strict';
var keys=['MediaPlayPause','MediaPlay','MediaPause','MediaStop','MediaRewind','MediaFastForward','MediaTrackPrevious','MediaTrackNext','Caption','Info','PictureSize','ColorF0Red','ColorF1Green','ColorF2Yellow','ColorF3Blue'];
function register(){if(!g.tizen||!g.tizen.tvinputdevice)return;keys.forEach(function(k){try{g.tizen.tvinputdevice.registerKey(k)}catch(e){}})}
g.StreamVGKeys={LEFT:37,UP:38,RIGHT:39,DOWN:40,ENTER:13,BACK:10009,PLAY_PAUSE:10252,PLAY:415,PAUSE:19,STOP:413,REWIND:412,FAST_FORWARD:417,CAPTION:10221,INFO:457,EXIT:10182,register:register,isBack:function(e){return e.keyCode===10009||e.keyCode===10182||e.key==='Escape'||e.key==='Back'||e.key==='Exit'}};
})(window);