import fs from 'fs';
import os from 'os';
import path from 'path';

export interface PigeonCliConfig {
  apiUrl: string;
  token: string;
}

export const PIGEON_HOME_DIR = path.join(os.homedir(), '.pigeon');
export const PIGEON_PENDING_DIR = path.join(PIGEON_HOME_DIR, 'pending');
export const PIGEON_CONFIG_FILE = path.join(PIGEON_HOME_DIR, 'config.json');

export function ensurePigeonDirs(): void {
  fs.mkdirSync(PIGEON_HOME_DIR, { recursive: true });
  fs.mkdirSync(PIGEON_PENDING_DIR, { recursive: true });
}

export function loadConfig(overrides?: { apiUrl?: string; token?: string }): PigeonCliConfig {
  let fileConfig: Partial<PigeonCliConfig> = {};
  if (fs.existsSync(PIGEON_CONFIG_FILE)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(PIGEON_CONFIG_FILE, 'utf-8'));
    } catch {
      fileConfig = {};
    }
  }

  const apiUrl = (
    overrides?.apiUrl ||
    process.env.PIGEON_API_URL ||
    fileConfig.apiUrl ||
    'http://localhost:5000'
  ).replace(/\/+$/, '');

  const token =
    overrides?.token ||
    process.env.PIGEON_TOKEN ||
    process.env.PIGEON_API_KEY ||
    fileConfig.token ||
    '';

  return { apiUrl, token };
}

export function saveConfig(partial: Partial<PigeonCliConfig>): PigeonCliConfig {
  ensurePigeonDirs();
  const current = loadConfig();
  const next: PigeonCliConfig = {
    apiUrl: (partial.apiUrl || current.apiUrl).replace(/\/+$/, ''),
    token: partial.token !== undefined ? partial.token : current.token,
  };
  fs.writeFileSync(PIGEON_CONFIG_FILE, JSON.stringify(next, null, 2) + '\n', 'utf-8');
  return next;
}
