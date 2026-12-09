#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pin = JSON.parse(readFileSync(join(root, 'binding-layer.json'), 'utf8')).catecash.ios;
const source = resolve(root, pin.source);
const staged = join(root, 'ios', 'binding-layer', 'ZingoBindings');

function sha256(path) {
  return `sha256:${createHash('sha256').update(readFileSync(path)).digest('hex')}`;
}

function matches(path) {
  return existsSync(join(path, 'Package.swift')) &&
    Object.entries(pin.files).every(([file, digest]) =>
      existsSync(join(path, file)) && sha256(join(path, file)) === digest);
}

if (!matches(source)) {
  const cache = dirname(source);
  mkdirSync(cache, { recursive: true });
  const temp = mkdtempSync(join(cache, '.download-'));
  try {
    const archive = join(temp, 'binding.zip');
    execFileSync('curl', ['--fail', '--location', '--silent', '--show-error',
      '--output', archive, pin.archive.url]);
    if (sha256(archive) !== pin.archive.sha256) {
      throw new Error('Catecash iOS binding archive differs from binding-layer.json');
    }
    execFileSync('unzip', ['-q', archive, '-d', temp]);
    const extracted = join(temp, 'ZingoBindings');
    if (!matches(extracted)) {
      throw new Error('Catecash iOS binding files differ from binding-layer.json');
    }
    rmSync(source, { recursive: true, force: true });
    renameSync(extracted, source);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

mkdirSync(dirname(staged), { recursive: true });
rmSync(staged, { recursive: true, force: true });
symlinkSync(source, staged, 'dir');
console.log(staged);
