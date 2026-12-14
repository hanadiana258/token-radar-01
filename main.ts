import { readFileSync, writeFileSync, mkdirSync, cpSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Snapshot, Radar } from './lib/types.ts';
import { buildRadar, boardIssue } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function parseArgs(): { input: string; output: string } {
  const args = process.argv.slice(2);
  let input = '/input';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--input' && i + 1 < args.length) {
      input = args[i + 1];
      i++;
    }
  }
  const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  return { input, output };
}

function loadSnapshot(inputPath: string): Snapshot {
  let path = inputPath;
  if (statSync(path).isDirectory()) {
    path = join(path, 'snapshot.json');
  }
  const content = readFileSync(path, 'utf-8');
  const data = JSON.parse(content);

  if (typeof data.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.as_of)) {
    throw new Error('Invalid as_of format');
  }
  if (typeof data.source !== 'string') {
    throw new Error('Invalid source');
  }
  if (!Number.isSafeInteger(data.floor_usd) || data.floor_usd <= 0) {
    throw new Error('Invalid floor_usd');
  }
  if (!Array.isArray(data.protocols)) {
    throw new Error('Invalid protocols');
  }
  if (!Array.isArray(data.watchlist)) {
    throw new Error('Invalid watchlist');
  }

  for (const p of data.protocols) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new Error('Invalid protocol fields');
    }
    if (p.gecko_id === '-') p.gecko_id = null;
    if (p.symbol === '-') p.symbol = null;
  }

  return data as Snapshot;
}

function copyDir(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    if (entry.startsWith('.')) continue;
    const srcPath = join(src, entry);
    const destPath = join(dest, entry);
    const st = statSync(srcPath);
    if (st.isDirectory()) {
      copyDir(srcPath, destPath);
    } else if (st.isFile()) {
      cpSync(srcPath, destPath);
    }
  }
}

function main(): void {
  const { input, output } = parseArgs();

  const snapshot = loadSnapshot(input);

  const { board, radar } = buildRadar(snapshot);

  const issue = boardIssue(board, snapshot);
  if (issue) {
    console.error(issue);
    process.exit(1);
  }

  mkdirSync(output, { recursive: true });

  writeFileSync(join(output, 'board.json'), JSON.stringify({ rows: board }) + '\n');
  writeFileSync(join(output, 'data.js'), `window.RADAR=${JSON.stringify(radar)};\n`);

  const dashboardSrc = join(__dirname, 'dashboard');
  const dashboardDest = join(output, 'dashboard');
  copyDir(dashboardSrc, dashboardDest);

  const screenshotsSrc = join(__dirname, 'screenshots');
  const screenshotsDest = join(output, 'screenshots');
  copyDir(screenshotsSrc, screenshotsDest);

  const screenshotFiles = readdirSync(screenshotsDest).filter(f => !f.startsWith('.'));
  if (screenshotFiles.length < 3) {
    console.error(`Need at least 3 screenshots, found ${screenshotFiles.length}`);
    process.exit(1);
  }
  for (const name of screenshotFiles) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
      console.error(`Invalid screenshot name: ${name}`);
      process.exit(1);
    }
  }

  const dossierBytes = buildDossier(output, {
    text_max_bytes: 65536,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  });
  writeFileSync(join(output, 'dossier.json'), Buffer.from(dossierBytes));

  console.log(`protocols=${snapshot.protocols.length} watchlist=${snapshot.watchlist.length} rows=${board.length}`);
  console.log(`wrote ${output}/board.json ${output}/data.js ${output}/dashboard/ ${output}/screenshots/ ${output}/dossier.json`);
}

main();