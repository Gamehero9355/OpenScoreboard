/**
 * Host-provided sounds, served from a folder beside the app.
 *
 * Same shape as the logo folder: there is nowhere to upload to in an offline
 * venue, so the host drops a file into `sounds/` and the pages play it from the
 * app's own origin. Only plain file names with an audio extension are accepted,
 * and symlinks and oversized files are refused before anything is read.
 */
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, normalize, resolve, sep } from 'node:path';

const SOUND_EXTENSIONS = ['.mp3'];

const MAX_SOUND_BYTES = 10_000_000;

export interface SoundBytes {
  body: Buffer;
  contentType: string;
}

function safeName(name: string): string | null {
  if (!name || name.length > 120) return null;

  if (isAbsolute(name) || name !== normalize(name) || name.includes(sep)) return null;

  if (name.includes('/') || name.includes('\\') || name.includes('..')) return null;

  const lower = name.toLowerCase();

  if (!SOUND_EXTENSIONS.some((extension) => lower.endsWith(extension))) return null;

  return name;
}

/** Read one named sound from the host's folder, or null if it is not there. */
export async function readSound(folder: string | null, requested: string): Promise<SoundBytes | null> {
  const name = safeName(requested);

  if (!folder || !name) return null;
  const root = resolve(folder);
  const file = resolve(root, name);

  if (!file.startsWith(`${root}${sep}`)) return null;

  try {
    const info = await lstat(file);

    if (!info.isFile() || info.size === 0 || info.size > MAX_SOUND_BYTES) return null;

    return { body: await readFile(file), contentType: 'audio/mpeg' };
  } catch {
    return null;
  }
}
