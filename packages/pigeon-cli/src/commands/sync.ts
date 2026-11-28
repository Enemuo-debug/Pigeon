import fs from 'fs';
import path from 'path';
import { loadConfig, PIGEON_PENDING_DIR } from '../config.js';

export async function runSync(options: { apiUrl?: string; token?: string }): Promise<void> {
  if (!fs.existsSync(PIGEON_PENDING_DIR)) {
    return;
  }

  const files = fs.readdirSync(PIGEON_PENDING_DIR).filter((f) => f.endsWith('.txt'));
  if (files.length === 0) {
    return;
  }

  const notes = files
    .map((file) => {
      const sha = file.replace(/\.txt$/, '');
      const transcript = fs.readFileSync(path.join(PIGEON_PENDING_DIR, file), 'utf-8').trim();
      return { sha, transcript, file };
    })
    .filter((n) => n.sha && n.transcript);

  if (notes.length === 0) {
    return;
  }

  const config = loadConfig({ apiUrl: options.apiUrl, token: options.token });
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.token) {
    headers.Authorization = `Bearer ${config.token}`;
  }

  const res = await fetch(`${config.apiUrl}/api/voice-notes/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      notes: notes.map(({ sha, transcript }) => ({ sha, transcript })),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to sync voice notes (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { synced?: number };
  for (const note of notes) {
    fs.unlinkSync(path.join(PIGEON_PENDING_DIR, note.file));
  }

  console.log(`🕊️  Synced ${data.synced ?? notes.length} pending #Pigeon.VN voice note(s) to Pigeon.`);
}
