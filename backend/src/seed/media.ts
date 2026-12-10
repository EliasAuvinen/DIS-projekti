/**
 * Creates the media files in MinIO:
 * - Sample videos, generated locally with ffmpeg: a coloured background with the clip name and a
 *   running timecode burned in, so "resume at 20:24" is visible in the demo. No third-party video
 *   is downloaded and there are no copyright issues. Low resolution and a static background keep
 *   even the 95-minute clip at a few MB.
 * - Poster and backdrop artwork as SVG, drawn from the title name.
 * Videos are uploaded to minio-a; MinIO replication copies them to minio-b.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { objectExists, uploadBuffer, uploadFile } from '../db/minio.js';
import type { TitleDocument } from '../types/catalogue.js';
import { VIDEO_CLIPS } from './catalogue.js';

const CLIP_STYLE: Record<keyof typeof VIDEO_CLIPS, { label: string; colour: string }> = {
  episodeShort: { label: 'Sample episode (25 min)', colour: '0x24304a' },
  episodeLong: { label: 'Sample episode (45 min)', colour: '0x3a2440' },
  movie: { label: 'Sample movie (95 min)', colour: '0x1f3a33' },
};

/**
 * Runs a command and resolves when it exits with code 0.
 * @param command - executable, e.g. "ffmpeg"
 * @param args - arguments (no shell involved)
 * @throws with the command's stderr tail if it fails or cannot start
 */
function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}: ${stderr}`))));
  });
}

/** @returns true if an `ffmpeg` executable is available on PATH. */
export async function hasFfmpeg(): Promise<boolean> {
  try {
    await run('ffmpeg', ['-version']);
    return true;
  } catch {
    return false;
  }
}

/** Escapes text for use inside an ffmpeg drawtext `text='...'` value. */
function drawtextEscape(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/:/g, '\\:').replace(/%/g, '\\%');
}

/**
 * Generates one sample video with ffmpeg.
 * @param outputPath - where to write the .mp4
 * @param durationSec - length of the clip
 * @param label - text shown at the top
 * @param colour - background colour, e.g. "0x24304a"
 * @param fontFile - optional TTF file for drawtext (needed in the Alpine image)
 */
async function generateClip(outputPath: string, durationSec: number, label: string, colour: string, fontFile?: string): Promise<void> {
  const font = fontFile ? `fontfile=${fontFile}:` : '';
  const filters = [
    `drawtext=${font}text='NORDFLIX':fontcolor=white@0.85:fontsize=22:x=(w-tw)/2:y=24`,
    `drawtext=${font}text='${drawtextEscape(label)}':fontcolor=white@0.7:fontsize=14:x=(w-tw)/2:y=56`,
    // Running timecode, e.g. 00:20:24 — proves that playback resumed at the right second.
    `drawtext=${font}text='%{pts\\:hms}':fontcolor=white:fontsize=30:x=(w-tw)/2:y=h-60`,
  ].join(',');
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=${colour}:s=426x240:r=10:d=${durationSec}`,
    '-vf', filters,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32', '-pix_fmt', 'yuv420p', '-g', '50',
    '-movflags', '+faststart',
    outputPath,
  ]);
}

/**
 * Generates and uploads the sample videos that are not in MinIO yet.
 * @param fontFile - TTF font for drawtext (FFMPEG_FONT_FILE); undefined uses ffmpeg's default font lookup
 * @param log - progress logger
 * @returns number of uploaded clips, or null if ffmpeg is missing (videos skipped)
 */
export async function seedVideos(fontFile: string | undefined, log: (message: string) => void): Promise<number | null> {
  if (!(await hasFfmpeg())) {
    log('ffmpeg not found: skipping video generation (run the seed in Docker to create videos)');
    return null;
  }
  const workDir = await mkdtemp(join(tmpdir(), 'nordflix-videos-'));
  let uploaded = 0;
  try {
    for (const [name, clip] of Object.entries(VIDEO_CLIPS) as Array<[keyof typeof VIDEO_CLIPS, (typeof VIDEO_CLIPS)[keyof typeof VIDEO_CLIPS]]>) {
      if (await objectExists(clip.key)) {
        log(`video ${clip.key} already in MinIO, skipping`);
        continue;
      }
      const file = join(workDir, `${name}.mp4`);
      log(`generating ${clip.key} (${clip.durationSec / 60} min) ...`);
      await generateClip(file, clip.durationSec, CLIP_STYLE[name].label, CLIP_STYLE[name].colour, fontFile);
      await uploadFile(clip.key, file, 'video/mp4');
      uploaded++;
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
  return uploaded;
}

/** Escapes text for XML/SVG. */
function xmlEscape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Two gradient colours derived from the title id, so every title looks different but stable. */
function colours(id: string): [string, string] {
  const hash = createHash('sha1').update(id).digest();
  const hue = (hash[0]! * 360) / 255;
  return [`hsl(${hue.toFixed(0)},45%,32%)`, `hsl(${((hue + 40) % 360).toFixed(0)},55%,14%)`];
}

/** Splits a title into at most 3 lines of ~14 characters. */
function wrap(text: string, width = 14): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + ' ' + word).length <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.slice(0, 3);
}

/**
 * Draws poster (2:3) or backdrop (16:9) artwork for a title.
 * @param title - catalogue document
 * @param kind - "poster" or "backdrop"
 * @returns SVG markup
 */
export function artworkSvg(title: TitleDocument, kind: 'poster' | 'backdrop'): string {
  const [from, to] = colours(title._id);
  const [width, height] = kind === 'poster' ? [300, 450] : [480, 270];
  const lines = wrap(title.title);
  const fontSize = kind === 'poster' ? 34 : 30;
  const firstY = height / 2 - ((lines.length - 1) * fontSize * 1.15) / 2;
  const text = lines
    .map((line, index) => `<text x="${width / 2}" y="${(firstY + index * fontSize * 1.15).toFixed(0)}" font-size="${fontSize}" font-weight="700" text-anchor="middle" fill="#fff">${xmlEscape(line)}</text>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Helvetica, Arial, sans-serif">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>`
    + `<rect width="100%" height="100%" fill="url(#g)"/>${text}`
    + `<text x="${width / 2}" y="${height - 22}" font-size="13" text-anchor="middle" fill="#ffffffb0">${title.type === 'movie' ? 'Film' : 'Series'} · ${title.year} · ${xmlEscape(title.genres.join(', '))}</text>`
    + `<text x="16" y="28" font-size="14" font-weight="700" fill="#ffffffd0">NORDFLIX</text></svg>`;
}

/**
 * Uploads poster and backdrop artwork for every title (16 uploads in parallel).
 * @param titles - catalogue documents
 * @param log - progress logger
 */
export async function seedArtwork(titles: TitleDocument[], log: (message: string) => void): Promise<void> {
  const jobs = titles.flatMap((title) => [
    () => uploadBuffer(title.artwork.poster, Buffer.from(artworkSvg(title, 'poster')), 'image/svg+xml'),
    () => uploadBuffer(title.artwork.backdrop, Buffer.from(artworkSvg(title, 'backdrop')), 'image/svg+xml'),
  ]);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) await jobs[next++]!();
  };
  await Promise.all(Array.from({ length: 16 }, worker));
  log(`uploaded ${jobs.length} artwork files`);
}
