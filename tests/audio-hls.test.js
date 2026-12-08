import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('FFmpeg creates audio-only AAC fragmented-MP4 HLS from AC-3 input', { timeout: 60000 }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'streamvg-audio-hls-'));
  try {
    const input = path.join(dir, 'sample.mkv');
    const output = path.join(dir, 'hls');
    mkdirSync(output);
    const playlist = path.join(output, 'index.m3u8');
    const segmentPattern = path.join(output, 'segment%05d.m4s');
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8',
      '-c:a', 'ac3', '-b:a', '384k', input,
    ]);
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', input,
      '-map', '0:0', '-vn', '-sn', '-dn',
      '-c:a', 'aac', '-profile:a', 'aac_low', '-b:a', '192k',
      '-ar', '48000', '-ac', '2', '-f', 'hls',
      '-hls_time', '4', '-hls_playlist_type', 'event',
      '-hls_segment_type', 'fmp4', '-hls_fmp4_init_filename', 'init.mp4',
      '-hls_segment_filename', segmentPattern, playlist,
    ]);
    const text = readFileSync(playlist, 'utf8');
    assert.match(text, /#EXT-X-MAP:URI="init\.mp4"/);
    assert.match(text, /segment\d{5}\.m4s/);
    assert.match(text, /#EXT-X-ENDLIST/, 'the full audio playlist must be ready for seeking');
    const files = readdirSync(output);
    assert.ok(files.includes('init.mp4'));
    assert.ok(files.some(name => /^segment\d{5}\.m4s$/.test(name)));
    const probe = execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels',
      '-of', 'json', path.join(output, 'init.mp4'),
    ], { encoding: 'utf8' });
    const stream = JSON.parse(probe).streams[0];
    assert.equal(stream.codec_name, 'aac');
    assert.equal(stream.sample_rate, '48000');
    assert.equal(stream.channels, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
