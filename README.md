# StreamVG

Free web video player and streaming diagnostics tool.

Features: direct MP4/WebM, HLS, DASH, local playback, quality selection, diagnostics, subtitles, A-B loop, sleep timer, resume, history, sharing and optional public-stream proxy. Unsupported audio tracks can be converted to audio-only AAC HLS while the original video remains untouched when the browser can decode it. Local and remote MKV files can also try Shaka's experimental Matroska engine.

Run:
npm install
npm run dev

Production:
npm run build
npm start

Production note: browser URL history navigation is handled with the browser History API.


Deployment and monetization readiness:
- Cloudflare Pages can build `main` with `npm run build` and publish `dist`.
- Set `VITE_API_BASE_URL` on the Pages project to the Railway backend URL so browser API calls reach the resolver.
- SEO essentials include canonical metadata, robots.txt, sitemap.xml and dedicated informational pages.
- The site is prepared for later AdSense integration without fake publisher IDs or ad code. Add Google-provided code only after approval and policy review.
- The resolver uses yt-dlp when available and falls back to page/media extraction. It does not bypass DRM, passwords, or access controls.


## Audio compatibility

- Local and remote audio compatibility uses a separate AAC/fMP4 HLS stream. The video stream is not re-encoded by this audio path.
- Local file compatibility uploads the selected file to the Railway backend temporarily for stream inspection and audio conversion. Temporary local sessions expire after 8 hours; audio HLS sessions expire after 30 minutes.
- Local MKV playback first attempts Shaka Player's experimental Matroska build. It requires a Matroska Cues index, HTTP byte-range support, MediaSource Extensions, and browser support for the codecs in the file. If it cannot play the file, StreamVG falls back to original browser video plus separate AAC HLS audio.
- If the browser cannot decode the video codec itself, StreamVG can still try the existing H.264/AAC compatibility video path. That path re-encodes video and may reduce quality or increase startup time.
- No web player can promise support for every codec, DRM-protected file, missing index, or restricted URL.

Run tests with `npm test` (FFmpeg and ffprobe are required).