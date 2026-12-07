#!/usr/bin/env node
// Zero-dependency builder for Chromium & Firefox extension targets from single src/ + manifests/.
// Usage:
//   node scripts/build.mjs [--check] [--lint] [--pack] [--watch] [--tag vX.Y.Z] [--target chromium|firefox]
import { execFileSync } from 'node:child_process';
import {
  copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync,
  rmSync, watch, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const MANIFESTS = join(ROOT, 'manifests');
const DIST = join(ROOT, 'dist');
const ALL_TARGETS = ['chromium', 'firefox'];

function parseArgs(argv) {
  const opts = { check: false, lint: false, pack: false, watch: false, tag: null, targets: ALL_TARGETS };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') opts.check = true;
    else if (arg === '--lint') opts.lint = true;
    else if (arg === '--pack') opts.pack = true;
    else if (arg === '--watch') opts.watch = true;
    else if (arg === '--tag') {
      const val = argv[++i];
      if (!val || !/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(val)) {
        throw new Error('--tag must look like v1.2.3');
      }
      opts.tag = val;
    } else if (arg === '--target') {
      const val = argv[++i];
      if (!ALL_TARGETS.includes(val)) {
        throw new Error(`--target must be one of: ${ALL_TARGETS.join(', ')}`);
      }
      opts.targets = [val];
    } else if (arg === '-h' || arg === '--help') {
      console.log('Usage: node scripts/build.mjs [--check] [--lint] [--pack] [--watch] [--tag vX.Y.Z] [--target chromium|firefox]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function mergeManifest(target, tag) {
  const base = readJson(join(MANIFESTS, 'base.json'));
  const override = readJson(join(MANIFESTS, `${target}.json`));
  const merged = { ...base, ...override };
  if (tag) merged.version = tag.slice(1);
  return merged;
}

function collectManifestFiles(manifest) {
  const refs = new Set();
  const add = (value) => {
    if (typeof value === 'string' && value) refs.add(value.split('?')[0]);
  };
  add(manifest.background?.service_worker);
  for (const s of manifest.background?.scripts ?? []) add(s);
  add(manifest.action?.default_popup);
  add(manifest.options_ui?.page);
  for (const v of Object.values(manifest.icons ?? {})) add(v);
  for (const v of Object.values(manifest.action?.default_icon ?? {})) add(v);
  for (const entry of manifest.content_scripts ?? []) {
    for (const s of entry.js ?? []) add(s);
    for (const s of entry.css ?? []) add(s);
  }
  for (const entry of manifest.web_accessible_resources ?? []) {
    for (const r of entry.resources ?? []) add(r);
  }
  return [...refs];
}

function checkSyntax() {
  const files = [
    ...readdirSync(SRC).filter((f) => f.endsWith('.js')).map((f) => join(SRC, f)),
    join(ROOT, 'scripts', 'build.mjs'),
  ];
  for (const file of files) {
    execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  }
}

function validateTarget(target, outDir, manifest) {
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(manifest.version ?? '')) {
    throw new Error(`${target}: invalid manifest version "${manifest.version}"`);
  }
  if (target === 'firefox') {
    const bss = manifest.browser_specific_settings;
    if (!bss?.gecko?.id || !bss?.gecko_android) {
      throw new Error('firefox manifest must declare browser_specific_settings.gecko.id and gecko_android');
    }
    if (!Array.isArray(bss.gecko.data_collection_permissions?.required)) {
      throw new Error('firefox manifest must declare browser_specific_settings.gecko.data_collection_permissions.required');
    }
  }
  for (const rel of collectManifestFiles(manifest)) {
    if (!existsSync(join(outDir, rel))) {
      throw new Error(`${target}: manifest references missing file "${rel}"`);
    }
  }
  // Verify dynamic content script list in background.js matches files in dist/<target>.
  const bg = readFileSync(join(outDir, 'background.js'), 'utf8');
  const match = bg.match(/const CONTENT_SCRIPTS\s*=\s*(\[[^\]]+\])/);
  if (match) {
    const scripts = JSON.parse(match[1].replaceAll("'", '"'));
    for (const rel of scripts) {
      if (!existsSync(join(outDir, rel))) {
        throw new Error(`${target}: background.js CONTENT_SCRIPTS references missing file "${rel}"`);
      }
    }
  }
}

function buildTarget(target, { tag, check }) {
  const outDir = join(DIST, target);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(SRC, outDir, { recursive: true });
  const rootLicense = join(ROOT, 'license.md');
  if (existsSync(rootLicense)) copyFileSync(rootLicense, join(outDir, 'LICENSE'));

  const manifest = mergeManifest(target, tag);
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  if (check) validateTarget(target, outDir, manifest);
  return { outDir, version: manifest.version };
}

function zipDir(sourceDir, outFile) {
  rmSync(outFile, { force: true });
  if (process.platform === 'win32') {
    execFileSync('powershell', [
      '-NoProfile', '-Command',
      `Compress-Archive -Path '${sourceDir}\\*' -DestinationPath '${outFile}' -Force`,
    ], { stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-qr', '-X', outFile, '.'], { cwd: sourceDir, stdio: 'inherit' });
  }
}

function packTarget(target, outDir, tag) {
  const suffix = tag ? `-${tag}` : '';
  const zipPath = join(DIST, `vk-teams-custom-${target}${suffix}.zip`);
  zipDir(outDir, zipPath);
  const artifacts = [zipPath];
  if (target === 'firefox') {
    const xpiPath = join(DIST, `vk-teams-custom-firefox${suffix}.xpi`);
    copyFileSync(zipPath, xpiPath);
    artifacts.push(xpiPath);
  }
  return artifacts;
}

function runWebExtLint(firefoxDir) {
  const args = ['lint', '--warnings-as-errors', '-s', firefoxDir];
  try {
    execFileSync(process.platform === 'win32' ? 'web-ext.cmd' : 'web-ext', args, { stdio: 'inherit' });
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
    execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['--yes', 'web-ext', ...args], { stdio: 'inherit' });
  }
}

function runBuild(opts) {
  const started = Date.now();
  if (opts.check) checkSyntax();
  mkdirSync(DIST, { recursive: true });
  const built = [];
  for (const target of opts.targets) {
    const { outDir, version } = buildTarget(target, opts);
    const artifacts = opts.pack ? packTarget(target, outDir, opts.tag) : [];
    built.push({ target, outDir, version, artifacts });
  }
  if (opts.lint) {
    const ff = built.find((b) => b.target === 'firefox');
    if (ff) runWebExtLint(ff.outDir);
  }
  const ms = Date.now() - started;
  const summary = built.map(({ target, version, artifacts }) => (
    artifacts.length
      ? `${target}@${version} (${artifacts.map((a) => a.slice(DIST.length + 1)).join(', ')})`
      : `${target}@${version}`
  )).join(' · ');
  console.log(`Built ${summary} in ${ms}ms`);
}

const opts = parseArgs(process.argv.slice(2));
runBuild(opts);

if (opts.watch) {
  let timer;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        runBuild(opts);
      } catch (err) {
        console.error(`Build failed: ${err.message}`);
      }
    }, 80);
  };
  for (const dir of [SRC, MANIFESTS]) {
    watch(dir, { recursive: false }, rebuild);
  }
  console.log('Watching src/ and manifests/ for changes… (Ctrl+C to stop)');
}
