#!/usr/bin/env node
// Cross-platform Python 3 launcher. macOS no longer ships `python`, Windows
// installations vary between `python`, `python3` and the `py -3` shim.
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const candidates = [
  ['python3', []],
  ['python', []],
  ['py', ['-3']]
];

function isPython3(command, prefix) {
  const probe = spawnSync(command, [...prefix, '--version'], {
    encoding: 'utf8',
    windowsHide: true
  });
  if (probe.error || probe.status !== 0) return false;
  return /Python\s+3\./.test(String(probe.stdout || '') + String(probe.stderr || ''));
}

for (const [command, prefix] of candidates) {
  if (!isPython3(command, prefix)) continue;
  const result = spawnSync(command, [...prefix, ...args], {
    stdio: 'inherit',
    windowsHide: true
  });
  if (result.error) {
    console.error('PYTHON LAUNCH FAILED: ' + result.error.message);
    process.exit(1);
  }
  process.exit(result.status == null ? 1 : result.status);
}

console.error('PYTHON 3 NOT FOUND. Install Python 3 and make sure python3, python or py -3 works.');
process.exit(1);
