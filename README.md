# StreamVG — clean player rebuild

StreamVG accepts a public media URL, resolves supported webpage links with yt-dlp, then prepares a browser-compatible HLS stream with H.264 video and AAC audio using FFmpeg.

## Run locally
```bash
npm install
npm run dev
```
Backend:
```bash
npm start
```

Set `VITE_API_BASE_URL` to the backend URL when building the frontend.

## Supported sources
- Direct public media URLs (MP4, MKV, WebM, MOV, MP3, M4A, WAV, FLAC, OGG, AAC, TS)
- HLS and DASH links readable by FFmpeg
- Webpage links supported by yt-dlp

## Important limits
- DRM-protected streams, private/password-protected sources, expired signed URLs, and sources that block server access cannot be played.
- The server converts media to H.264/AAC HLS. This improves browser compatibility but uses CPU, disk, and bandwidth. Keep concurrency low on small hosting plans.
- Only play content you own or have permission to access.
