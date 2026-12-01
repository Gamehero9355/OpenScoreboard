/** Host sounds are files in a folder next to the app, served only by name. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readSound } from '../src/backend/net/sounds';

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();

    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tsb-sounds-'));

  dirs.push(dir);

  return dir;
}

describe('host sounds', () => {
  it('reads a named mp3 as audio bytes', async () => {
    const dir = folder();

    writeFileSync(join(dir, 'horn.mp3'), Buffer.from([1, 2, 3]));

    const sound = await readSound(dir, 'horn.mp3');

    expect(sound?.contentType).toBe('audio/mpeg');
    expect([...(sound?.body ?? [])]).toEqual([1, 2, 3]);
  });

  it('refuses names that are not plain audio files in the folder', async () => {
    const dir = folder();

    writeFileSync(join(dir, 'horn.mp3'), Buffer.from([1]));

    expect(await readSound(dir, 'horn.wav')).toBeNull();
    expect(await readSound(dir, 'missing.mp3')).toBeNull();
    expect(await readSound(dir, '../horn.mp3')).toBeNull();
    expect(await readSound(null, 'horn.mp3')).toBeNull();
  });
});
