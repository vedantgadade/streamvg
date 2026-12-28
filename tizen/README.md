# StreamVG Player — Samsung Tizen TV

## Install on Windows
1. Install Tizen Studio and the Samsung TV Extension.
2. Open Certificate Manager, sign in with your Samsung Developer account, and create a Samsung TV certificate profile.
3. On the TV, enable Developer Mode, enter your PC IP address, and restart the TV.
4. Open a TV Web Application project in Tizen Studio and copy this folder into the project root. Keep config.xml at the root.
5. Connect the TV in Device Manager. Build and sign the web app using your certificate profile.
6. Choose Run As → Tizen Web Application to install it. To install later, create a signed WGT package and use Device Manager or sdb install.
7. Launch StreamVG Player from the TV Apps screen.

The TV and PC must be on the same network for installation.

## API formats checked on main
- POST /api/remote-media-session: JSON {url, headers?}. headers may contain authorization, cookie, referer, origin, user-agent. Success: {token, expiresIn, streams, chapters, format}; stream rows contain index, codec_type, codec_name, dimensions, language, title, channels and codec details. Errors return {error}; unreadable media is HTTP 422.
- GET /api/remote-subtitle/:token/:track?start=seconds&duration=seconds: WebVTT response (text/vtt; charset=utf-8). track is zero-based in the subtitle-only stream list. duration is limited to 600 seconds. Expired token 410; invalid track 400; image/unsupported subtitle 415; conversion error 422.
- GET /api/resolve?url=encoded-url: {kind:'media',url,...} or {kind:'page',url,candidates,iframes,links}; errors return {error}. Direct media and signed S3/R2 URLs should skip resolution.
- POST /api/remote/create: empty JSON body is accepted; success {code,expiresIn}. Code expires after 15 minutes.
- GET /api/remote/:code/poll: {url:null|string,expiresIn}; URL is consumed once. Expired code returns 410 {error}. Phone sends links using POST /api/remote/:code/play with JSON {url}.

## Playback notes
AVPlay is used for playback; .mpd shows an unsupported-format message. The Railway remote-remux route is /api/remote-remux/:token?track=0&start=seconds and returns fragmented MP4, but requires a remote-media-session token. This app does not alter the website or backend.