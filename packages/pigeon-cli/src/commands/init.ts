import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { saveConfig } from '../config.js';

const POST_COMMIT_HOOK = `#!/bin/sh
COMMIT_MSG=$(git log -1 --pretty=%B)
COMMIT_SHA=$(git rev-parse HEAD)
if echo "$COMMIT_MSG" | grep -q "#Pigeon\\.VN"; then
  exec < /dev/tty
  pigeon record --sha "$COMMIT_SHA"
fi
`;

const PRE_PUSH_HOOK = `#!/bin/sh
pigeon sync
`;

function resolveHooksDir(): string {
  try {
    const gitDir = execSync('git rev-parse --git-dir', { encoding: 'utf-8' }).trim();
    return path.resolve(process.cwd(), gitDir, 'hooks');
  } catch {
    throw new Error('Not inside a Git repository. Run `pigeon init` from the root of a Git repo.');
  }
}

export function runInit(options: { apiUrl?: string; token?: string }): void {
  const hooksDir = resolveHooksDir();
  fs.mkdirSync(hooksDir, { recursive: true });

  const postCommitPath = path.join(hooksDir, 'post-commit');
  const prePushPath = path.join(hooksDir, 'pre-push');

  fs.writeFileSync(postCommitPath, POST_COMMIT_HOOK, { encoding: 'utf-8', mode: 0o755 });
  fs.chmodSync(postCommitPath, 0o755);

  fs.writeFileSync(prePushPath, PRE_PUSH_HOOK, { encoding: 'utf-8', mode: 0o755 });
  fs.chmodSync(prePushPath, 0o755);

  if (options.apiUrl || options.token) {
    saveConfig({ apiUrl: options.apiUrl, token: options.token });
  }

  console.log('Pigeon #Pigeon.VN Git hooks installed:');
  console.log(`  - ${postCommitPath}`);
  console.log(`  - ${prePushPath}`);
  console.log('');
  console.log('Commit with "#Pigeon.VN" in your message to record a voice note.');
  console.log('Configure auth via PIGEON_TOKEN / PIGEON_API_URL or ~/.pigeon/config.json.');
}
