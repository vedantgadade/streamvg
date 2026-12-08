import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';

const freePort = async () => {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
};

test('local upload API returns complete AAC HLS and byte-range MKV', { timeout: 120000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'streamvg-api-audio-'));
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;
  const input = path.join(dir, 'sample.mkv');
  const app = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), PUBLIC_API_URL: base },
    stdio: 'ignore',
  });
  try {
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8',
      '-c:a', 'ac3', '-b:a', '384k', input,
    ]);
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const health = await fetch(base + '/api/health');
        if (health.ok) { ready = true; break; }
      } catch {}
      if (app.exitCode !== null) throw new Error('StreamVG server exited before startup');
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.equal(ready, true, 'server should start');

    const start = await fetch(base + '/api/local-session/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ size: readFileSync(input).length, name: 'sample.mkv' }),
    });
    assert.equal(start.status, 200);
    const upload = await start.json();
    const bytes = readFileSync(input);
    const chunk = await fetch(base + '/api/local-session/chunk/' + upload.token + '/0', {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(bytes),
    });
    assert.equal(chunk.status, 200);

    const finish = await fetch(base + '/api/local-session/finish/' + upload.token, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(finish.status, 200);
    const session = await finish.json();
    assert.ok(session.streams.some(stream => stream.codec_type === 'audio' && stream.codec_name === 'ac3'));

    const prepared = await fetch(base + '/api/local-audio-hls/' + session.token + '?track=0');
    assert.equal(prepared.status, 200);
    const audio = await prepared.json();
    assert.ok(audio.playlist);
    const playlistResponse = await fetch(base + audio.playlist);
    assert.equal(playlistResponse.status, 200);
    const playlist = await playlistResponse.text();
    assert.match(playlist, /#EXT-X-ENDLIST/);
    assert.match(playlist, /#EXT-X-MAP:URI="init\.mp4"/);
    const init = await fetch(base + audio.playlist.replace('index.m3u8', 'init.mp4'));
    assert.equal(init.status, 200);
    assert.ok((await init.arrayBuffer()).byteLength > 0);
    const segmentName = playlist.split(/\r?\n/).find(line => /^segment\d+\.m4s$/.test(line));
    assert.ok(segmentName);
    const segment = await fetch(base + audio.playlist.replace('index.m3u8', segmentName));
    assert.equal(segment.status, 200);
    assert.ok((await segment.arrayBuffer()).byteLength > 0);

    const range = await fetch(base + '/api/local-media/' + session.token, { headers: { Range: 'bytes=0-99' } });
    assert.equal(range.status, 206);
    assert.equal(range.headers.get('content-range'), 'bytes 0-99/' + bytes.length);
    assert.equal((await range.arrayBuffer()).byteLength, 100);
  } finally {
    app.kill('SIGTERM');
    await new Promise(resolve => {
      if (app.exitCode !== null) return resolve();
      app.once('exit', resolve);
      setTimeout(resolve, 3000);
    });
    rmSync(dir, { recursive: true, force: true });
  }
});
