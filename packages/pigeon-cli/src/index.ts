#!/usr/bin/env node
import { runInit } from './commands/init.js';
import { runRecord } from './commands/record.js';
import { runSync } from './commands/sync.js';

function parseArgs(argv: string[]) {
  const command = argv[0];
  const flags: Record<string, string> = {};
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      flags[key] = val;
    }
  }
  return { command, flags };
}

function printHelp() {
  console.log(`Pigeon CLI (#Pigeon.VN Terminal Voice-to-Context)

Usage:
  pigeon init [--api-url <url>] [--token <token>]   Install Git post-commit & pre-push hooks
  pigeon record --sha <commit_sha>                  Record, pause/resume, and transcribe voice note
  pigeon sync [--api-url <url>] [--token <token>]   Upload pending voice notes to Pigeon
`);
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const apiUrl = flags['api-url'];
  const token = flags.token;

  switch (command) {
    case 'init':
      runInit({ apiUrl, token });
      break;
    case 'record':
      await runRecord({ sha: flags.sha || '', apiUrl, token });
      break;
    case 'sync':
      await runSync({ apiUrl, token });
      break;
    case '--help':
    case '-h':
    case undefined:
      printHelp();
      break;
    default:
      console.error(`Unknown command: ${command}`);
      printHelp();
      process.exit(1);
  }
}

main().catch((err: any) => {
  console.error(`❌ Error: ${err?.message || err}`);
  process.exit(1);
});
