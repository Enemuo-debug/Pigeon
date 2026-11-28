import fs from 'fs';
import os from 'os';
import path from 'path';
import { ChildProcess, execSync, spawn } from 'child_process';
import { ensurePigeonDirs, loadConfig, PIGEON_PENDING_DIR } from '../config.js';

interface AudioInputSpec {
  format: string;
  input: string;
}

function detectWindowsAudioDevice(): string {
  if (process.env.PIGEON_AUDIO_DEVICE) {
    return `audio=${process.env.PIGEON_AUDIO_DEVICE}`;
  }
  try {
    const output = execSync('ffmpeg -list_devices true -f dshow -i dummy 2>&1', {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const audioSection = output.split('DirectShow audio devices')[1] || output;
    const match = audioSection.match(/"([^"]+)"/);
    if (match?.[1]) {
      return `audio=${match[1]}`;
    }
  } catch (err: any) {
    const out = String(err?.stdout || '') + String(err?.stderr || '');
    const audioSection = out.split('DirectShow audio devices')[1] || out;
    const match = audioSection.match(/"([^"]+)"/);
    if (match?.[1]) {
      return `audio=${match[1]}`;
    }
  }
  return 'audio=default';
}

function getAudioInputSpec(): AudioInputSpec {
  if (process.env.PIGEON_AUDIO_FORMAT && process.env.PIGEON_AUDIO_DEVICE) {
    return {
      format: process.env.PIGEON_AUDIO_FORMAT,
      input: process.env.PIGEON_AUDIO_DEVICE,
    };
  }

  switch (process.platform) {
    case 'darwin':
      return { format: 'avfoundation', input: process.env.PIGEON_AUDIO_DEVICE || ':0' };
    case 'win32':
      return { format: 'dshow', input: detectWindowsAudioDevice() };
    default: {
      // Linux: prefer pulse, fallback to alsa
      try {
        execSync('pactl info', { stdio: 'ignore' });
        return { format: 'pulse', input: process.env.PIGEON_AUDIO_DEVICE || 'default' };
      } catch {
        return { format: 'alsa', input: process.env.PIGEON_AUDIO_DEVICE || 'default' };
      }
    }
  }
}

function spawnChunkRecorder(chunkPath: string, spec: AudioInputSpec): ChildProcess {
  return spawn(
    'ffmpeg',
    [
      '-y',
      '-f',
      spec.format,
      '-i',
      spec.input,
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      '-loglevel',
      'error',
      chunkPath,
    ],
    { stdio: ['pipe', 'ignore', 'pipe'] }
  );
}

async function stopChunkGracefully(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.exitCode !== null || proc.killed) return;
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      resolve();
    }, 3000);

    proc.once('exit', () => {
      clearTimeout(timeout);
      resolve();
    });

    try {
      proc.stdin?.write('q');
      proc.stdin?.end();
    } catch {
      try {
        proc.kill('SIGINT');
      } catch {
        clearTimeout(timeout);
        resolve();
      }
    }
  });
}

function concatChunks(chunks: string[], outPath: string): void {
  const validChunks = chunks.filter((c) => fs.existsSync(c) && fs.statSync(c).size > 44);
  if (validChunks.length === 0) {
    throw new Error('No audio data recorded.');
  }
  if (validChunks.length === 1) {
    fs.copyFileSync(validChunks[0], outPath);
    return;
  }

  const listPath = path.join(path.dirname(outPath), 'concat.txt');
  const lines = validChunks.map((c) => `file '${c.replace(/'/g, "'\\''")}'`);
  fs.writeFileSync(listPath, lines.join('\n') + '\n', 'utf-8');

  execSync(`ffmpeg -y -f concat -safe 0 -i "${listPath}" -c copy -loglevel error "${outPath}"`, {
    stdio: 'inherit',
  });
}

function formatDuration(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export async function runRecord(options: {
  sha: string;
  apiUrl?: string;
  token?: string;
}): Promise<void> {
  if (!options.sha) {
    throw new Error('Commit SHA is required (--sha <commit_sha>)');
  }

  ensurePigeonDirs();
  const config = loadConfig({ apiUrl: options.apiUrl, token: options.token });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pigeon-vn-'));
  const spec = getAudioInputSpec();

  const chunks: string[] = [];
  let activeProc: ChildProcess | null = null;
  let isPaused = false;
  let accumulatedMs = 0;
  let segmentStartedAt = Date.now();
  let lastError = '';

  const startNewChunk = () => {
    const chunkPath = path.join(tempDir, `chunk_${chunks.length}.wav`);
    chunks.push(chunkPath);
    const proc = spawnChunkRecorder(chunkPath, spec);
    proc.stderr?.on('data', (d) => {
      lastError += d.toString();
    });
    activeProc = proc;
    segmentStartedAt = Date.now();
    isPaused = false;
  };

  const renderStatus = () => {
    const elapsed = accumulatedMs + (isPaused ? 0 : Date.now() - segmentStartedAt);
    const stateLabel = isPaused ? '[PAUSED]' : '[REC]   ';
    process.stdout.write(
      `\r🕊️  #Pigeon.VN ${stateLabel} ${formatDuration(elapsed)}  (chunks: ${chunks.length})  |  [P] Pause/Resume  [R] Restart  [S/Enter] Send  [C] Cancel `
    );
  };

  console.log(`\n🎙️  Recording voice context for commit ${options.sha.slice(0, 7)} (${spec.format}:${spec.input})`);
  startNewChunk();
  renderStatus();

  const timer = setInterval(renderStatus, 500);

  const cleanup = () => {
    clearInterval(timer);
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
      } catch {
        // ignore
      }
      process.stdin.pause();
    }
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };

  await new Promise<void>((resolve, reject) => {
    let finishing = false;

    const handleCancel = async () => {
      if (finishing) return;
      finishing = true;
      await stopChunkGracefully(activeProc);
      cleanup();
      console.log('\n❌ Voice note cancelled. No transcript saved.');
      resolve();
    };

    const handleTogglePause = async () => {
      if (finishing) return;
      if (!isPaused) {
        accumulatedMs += Date.now() - segmentStartedAt;
        isPaused = true;
        await stopChunkGracefully(activeProc);
        activeProc = null;
        renderStatus();
      } else {
        startNewChunk();
        renderStatus();
      }
    };

    const handleRestart = async () => {
      if (finishing) return;
      await stopChunkGracefully(activeProc);
      activeProc = null;
      for (const chunk of chunks) {
        try {
          if (fs.existsSync(chunk)) fs.unlinkSync(chunk);
        } catch {
          // ignore
        }
      }
      chunks.length = 0;
      accumulatedMs = 0;
      lastError = '';
      process.stdout.write('\n🔄 Restarting recording...\n');
      startNewChunk();
      renderStatus();
    };

    const handleSend = async () => {
      if (finishing) return;
      finishing = true;
      if (!isPaused) {
        accumulatedMs += Date.now() - segmentStartedAt;
      }
      await stopChunkGracefully(activeProc);
      activeProc = null;
      clearInterval(timer);
      console.log('\n⏳ Processing audio and transcribing with ElevenLabs Scribe...');

      try {
        const finalWavPath = path.join(tempDir, 'final.wav');
        concatChunks(chunks, finalWavPath);

        const audioBuffer = fs.readFileSync(finalWavPath);
        const formData = new FormData();
        formData.append('audio', new Blob([audioBuffer], { type: 'audio/wav' }), 'voice-note.wav');

        const headers: Record<string, string> = {};
        if (config.token) {
          headers.Authorization = `Bearer ${config.token}`;
        }

        const res = await fetch(`${config.apiUrl}/api/transcribe`, {
          method: 'POST',
          headers,
          body: formData,
        });

        if (!res.ok) {
          const errBody = await res.text();
          throw new Error(`Transcription API error (${res.status}): ${errBody}`);
        }

        const data = (await res.json()) as { transcript?: string };
        const transcript = (data.transcript || '').trim();
        if (!transcript) {
          throw new Error('Received empty transcript from server.');
        }

        const notePath = path.join(PIGEON_PENDING_DIR, `${options.sha}.txt`);
        fs.writeFileSync(notePath, transcript + '\n', 'utf-8');

        console.log(`✅ Transcript saved to ${notePath}`);
        console.log(`📝 "${transcript}"`);
        cleanup();
        resolve();
      } catch (err: any) {
        if (lastError.trim()) {
          console.error(`\nFFmpeg stderr: ${lastError.trim()}`);
        }
        cleanup();
        reject(err);
      }
    };

    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    process.stdin.on('data', (key: string) => {
      const lower = key.toLowerCase();
      if (key === '\u0003' || lower === 'c' || lower === 'q') {
        void handleCancel();
      } else if (lower === 'p' || key === ' ') {
        void handleTogglePause();
      } else if (lower === 'r') {
        void handleRestart();
      } else if (lower === 's' || key === '\r' || key === '\n') {
        void handleSend();
      }
    });
  });
}
