import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { open } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Problem } from '../ruhmaya/http.js';

const invalid = () => new Problem(422, 'INVALID_WEBM', 'The uploaded WebM is invalid or incomplete.');

// Chromium's live WebM often omits duration and seek cues. Measure the packet
// timeline directly without decoding frames or buffering probe output.
export async function inspectWebM(path: string, binary?: string) {
  const file = await open(path, 'r');
  try {
    const header = Buffer.alloc(128);
    await file.read(header);
    if (header.readUInt32BE() !== 0x1a45dfa3 || !header.includes(Buffer.from('4282847765626d', 'hex'))) throw invalid();
  } finally { await file.close(); }
  const child = spawn(binary ?? (await import('@ffprobe-installer/ffprobe')).default.path, ['-v', 'error', '-max_alloc', '33554432', '-protocol_whitelist', 'file',
    '-f', 'matroska', '-threads', '1', '-show_entries',
    'packet=stream_index,pts_time,duration_time,size:stream=index,codec_type,codec_name,width,height',
    '-of', 'compact', path], { stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(child, 'close');
  // Observe launch failures immediately even while stdout is still draining.
  void exit.catch(() => {});
  let diagnostic = false;
  child.stderr.on('data', () => { diagnostic = true; });
  const timer = setTimeout(() => child.kill('SIGKILL'), 90000).unref();
  try {
    const packets = new Map<number, { count: number; bytes: number }>();
    const streams: Record<string, string>[] = [];
    let first = Infinity, last = -Infinity;
    for await (const line of createInterface({ input: child.stdout })) {
      const [kind, ...fields] = line.split('|');
      const data = Object.fromEntries(fields.map(value => value.split('=')));
      if (kind === 'stream') {
        if (streams.length >= 2) throw invalid();
        streams.push(data);
      }
      if (kind === 'packet') {
        const index = Number(data.stream_index), timestamp = Number(data.pts_time), bytes = Number(data.size);
        if (![0,1].includes(index) || !Number.isFinite(timestamp) || !(bytes > 0)) throw invalid();
        const track = packets.get(index) ?? { count: 0, bytes: 0 };
        track.count++;
        track.bytes += bytes;
        packets.set(index, track);
        first = Math.min(first, timestamp);
        last = Math.max(last, timestamp + (Number(data.duration_time) || 0));
      }
    }
    if ((await exit)[0] !== 0 || diagnostic) throw invalid();
    const video = streams.find(s => s.codec_type === 'video'), audio = streams.find(s => s.codec_type === 'audio');
    const videoPackets = packets.get(Number(video?.index)), audioPackets = packets.get(Number(audio?.index));
    if (streams.length !== 2 || !video || !['vp8','vp9'].includes(video.codec_name) || audio?.codec_name !== 'opus' ||
        !videoPackets || !audioPackets || !(Number(video.width) > 0 && Number(video.height) > 0 && last > first)) throw invalid();
    const seconds = last - first;
    return { width: Number(video.width), height: Number(video.height), codec: video.codec_name, durationMs: Math.round(seconds * 1000),
      fps: videoPackets.count / seconds, videoBps: 8 * videoPackets.bytes / seconds, audioBps: 8 * audioPackets.bytes / seconds };
  } catch { throw invalid(); }
  finally { clearTimeout(timer); child.kill(); }
}
