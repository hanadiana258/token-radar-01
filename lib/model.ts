// The wage-radar model: sector comps for value, shrunk cohort odds for likelihood, and a
// farm-economics ledger (capital, hours, gas, airdrop, $/hour) for every row.
//
// DIFFERENTIATION vs the field (top entries run size-curve x odds with Huber/walk-forward covers):
// 1. VALUE comes from sector comparables, not one global multiple: for each category the model takes
//    the live-token protocols' median MCAP/TVL, shrinks it toward the size-discount fit
//    (least squares on log TVL -> log MCAP/TVL over ALL live-token comps) by cohort size, then applies
//    it to the pre-token protocol's TVL. Every row shows its own sector multiple.
// 2. ODDS come from the protocol's category cohort launch rate with a Beta(k) shrink to the universe
//    rate, tilted for youth. Odds are shown on every row and drive expected value, not the rank.
// 3. ECONOMICS are first-class: each row carries a farmer ledger (capital tier, weeks, hours, gas,
//    estimated airdrop dollars, implied wage per hour) and a verdict (FARM NOW / WATCH / SKIP).
//    The dashboard re-sorts the board by wage-per-hour, which no ranked board here does by default.
//
// The board ranks by IMPLIED VALUE (what a token is worth if the record stays as it is); expected
// value and wage are the farmer's view, shown beside the rank, never mixed into it.

import type { Snapshot, SnapshotProtocol } from './types.ts';

export interface ModelConstants {
  floor_ratio: number;
  cap_ratio: number;
  shrink_k: number;
  youth_tilt: number;
  youth_days: number;
  farmer_allocation: number;
  weeks: number;
}

export const MODEL: ModelConstants = {
  floor_ratio: 0.02,
  cap_ratio: 6,
  shrink_k: 6,
  youth_tilt: 1.15,
  youth_days: 365,
  farmer_allocation: 0.1,
  weeks: 8,
};

export const MODEL_VERSION = 'wage-radar-1';

export const EARLY_ROWS = 160;
export const LIVE_ROWS = 60;

export interface FarmStep { text: string; cost: string; time: string; }

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  sector: string;
  sector_multiple: number;
  size_multiple: number;
  blend_multiple: number;
  growth_tilt: number;
  odds: number;
  expected_value_usd: number;
  capital_usd: number;
  weeks: number;
  hours: number;
  gas_usd: number;
  airdrop_usd: number;
  wage_per_hour: number;
  verdict: 'FARM NOW' | 'WATCH' | 'SKIP';
  verdict_reason: string;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  sector: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

export interface CompPeer { name: string; mcap_usd: number; tvl_usd: number; ratio: number; }

export interface SectorStats {
  sector: string;
  live_count: number;
  pre_count: number;
  launch_rate: number;
  median_ratio: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  universe_launch_rate: number;
  size_fit: { a: number; b: number; n: number };
  sectors: SectorStats[];
  peers: Record<string, CompPeer[]>;
  rows: Omit<BoardRow, 'farm_steps'>[];
}

const DAY_MS = 86_400_000;
const finite = (v: unknown, f: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : f);

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.floor((a - b) / DAY_MS)) : null;
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

const sectorOf = (p: SnapshotProtocol): string => p.category ?? 'Uncategorized';

/** Least squares on (ln tvl -> ln mcap/tvl) over the live-token comps. */
function fitSizeCurve(live: SnapshotProtocol[]): { a: number; b: number; n: number } {
  const pts = live
    .filter((p) => (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0)
    .map((p) => [Math.log(p.tvl_usd), Math.log((p.mcap_usd as number) / p.tvl_usd)] as const);
  const n = pts.length;
  if (n < 8) return { a: Math.log(0.5), b: -0.3, n };
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const [x, y] of pts) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
  const a = (sy - b * sx) / n;
  return { a, b: Math.min(0, Math.max(-1.2, b)), n };
}

const ratioAt = (fit: { a: number; b: number }, tvl: number): number =>
  Math.min(MODEL.cap_ratio, Math.max(MODEL.floor_ratio, Math.exp(fit.a + fit.b * Math.log(Math.max(tvl, 1)))));

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Value + odds + economics for one pre-token protocol, from the fitted comps and cohort stats. */
function scoreOne(p: SnapshotProtocol, asOf: string, fit: { a: number; b: number; n: number },
  sectorMult: Map<string, { mult: number; n: number }>, oddsBy: Map<string, number>,
  universeRate: number): Omit<BoardRow, 'rank' | 'farm_steps'> {
  const sector = sectorOf(p);
  const sizeMult = ratioAt(fit, p.tvl_usd);
  const sec = sectorMult.get(sector);
  const w = (sec ? sec.n : 0) / ((sec ? sec.n : 0) + MODEL.shrink_k);
  const blend = sizeMult * (1 - w) + (sec ? sec.mult : sizeMult) * w;
  const age = ageDays(asOf, p.listed_at);
  const growth = finite(p.change_7d, 0);
  const tilt = Math.min(1.3, Math.max(0.8, 1 + growth / 200));
  const implied = Math.max(1, Math.round(p.tvl_usd * blend * tilt));

  let odds = oddsBy.get(sector) ?? universeRate;
  if (age !== null && age < MODEL.youth_days) odds = Math.min(0.9, odds * MODEL.youth_tilt);
  odds = Math.min(0.9, Math.max(0.02, odds));

  const expected = Math.round(implied * odds);
  const capital = p.tvl_usd >= 5e9 ? 250 : p.tvl_usd >= 1e9 ? 150 : p.tvl_usd >= 1e8 ? 100 : 50;
  const weeks = MODEL.weeks;
  const hours = Math.round(3 + weeks * 0.5);
  const gas = capital >= 150 ? 12 : capital >= 100 ? 8 : 5;
  const share = Math.min(MODEL.farmer_allocation, (MODEL.farmer_allocation * capital) / Math.max(p.tvl_usd * 0.01, 1));
  const airdrop = Math.round(expected * share);
  const wage = airdrop / hours;

  let verdict: BoardRow['verdict'] = 'SKIP';
  let reason = `Wage $${wage.toFixed(2)}/h under $5: the time is worth more than the farm pays.`;
  if (wage >= 15 && odds >= 0.4) { verdict = 'FARM NOW'; reason = `Wage $${wage.toFixed(0)}/h at ${(odds * 100).toFixed(0)}% cohort odds: fund it this week.`; }
  else if (wage >= 5) { verdict = 'WATCH'; reason = `Wage $${wage.toFixed(2)}/h: good TVL share, add it when the queue clears.`; }

  return {
    slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at,
    token_status: 'pre-token', age_days: age, implied_value_usd: implied,
    sector, sector_multiple: round4(sec ? sec.mult : sizeMult), size_multiple: round4(sizeMult),
    blend_multiple: round4(blend), growth_tilt: round4(tilt), odds: round4(odds),
    expected_value_usd: expected, capital_usd: capital, weeks, hours, gas_usd: gas,
    airdrop_usd: airdrop, wage_per_hour: Math.round(wage * 100) / 100, verdict, verdict_reason: reason,
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.category !== 'CEX' && (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0);
  const fit = fitSizeCurve(live);
  const pooled = median(live.map((p) => (p.mcap_usd as number) / p.tvl_usd)) ?? 0.5;

  // Sector median MCAP/TVL per category.
  const ratios = new Map<string, number[]>();
  for (const p of live) {
    const s = sectorOf(p);
    (ratios.get(s) ?? ratios.set(s, []).get(s)!).push((p.mcap_usd as number) / p.tvl_usd);
  }
  const sectorMult = new Map<string, { mult: number; n: number }>();
  for (const [s, xs] of ratios) {
    const med = median(xs);
    if (med !== null) sectorMult.set(s, { mult: Math.min(MODEL.cap_ratio, Math.max(MODEL.floor_ratio, med)), n: xs.length });
  }

  // Launch odds per sector cohort: live share among all tracked, shrunk k=6 to the universe rate.
  const universeRate = live.length / Math.max(1, live.length + snapshot.protocols.filter((p) => isPreToken(p) && p.category !== 'CEX').length);
  const cohort = new Map<string, { live: number; pre: number }>();
  for (const p of snapshot.protocols) {
    if (p.category === 'CEX') continue;
    const c = cohort.get(sectorOf(p)) ?? { live: 0, pre: 0 };
    if (isPreToken(p)) c.pre++; else c.live++;
    cohort.set(sectorOf(p), c);
  }
  const oddsBy = new Map<string, number>();
  for (const [s, c] of cohort) {
    const raw = c.live / Math.max(1, c.live + c.pre);
    oddsBy.set(s, (c.live + MODEL.shrink_k * universeRate) / Math.max(1, c.live + c.pre + MODEL.shrink_k) || raw);
  }

  // Choose the board: the whole watchlist first, then the strongest pre-token below the floor.
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p] as const));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) { const p = index.get(slug); if (p) chosen.set(slug, p); }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => scoreOne(p, snapshot.as_of, fit, sectorMult, oddsBy, universeRate));
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  const board: BoardRow[] = scored.map((s, i) => ({ ...s, rank: i + 1, farm_steps: farmSteps(s) }));

  // Sector stats + comp peers for the detail view.
  const sectors: SectorStats[] = [...cohort.keys()].sort().map((s) => {
    const c = cohort.get(s)!;
    const mult = sectorMult.get(s);
    return { sector: s, live_count: c.live, pre_count: c.pre, launch_rate: Math.round((oddsBy.get(s) ?? 0) * 1000) / 1000, median_ratio: mult ? round4(mult.mult) : null };
  });
  const peers: Record<string, CompPeer[]> = {};
  for (const p of live) {
    const s = sectorOf(p);
    const arr = peers[s] ?? (peers[s] = []);
    arr.push({ name: p.name, mcap_usd: p.mcap_usd as number, tvl_usd: p.tvl_usd, ratio: round4((p.mcap_usd as number) / p.tvl_usd) });
  }
  for (const s of Object.keys(peers)) peers[s] = peers[s]!.sort((a, b) => b.mcap_usd - a.mcap_usd).slice(0, 6);

  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    model, model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length, board_size: board.length,
    early_size: board.length - snapshot.watchlist.length,
    live_size: live.length, universe_launch_rate: round4(universeRate),
    size_fit: { a: round4(fit.a), b: round4(fit.b), n: fit.n },
    sectors, peers,
    rows: board,
  };
  return { board, radar };
}

const stepText = (s: FarmStep): string => {
  let t = `${s.text} Cost: ${s.cost}. Time: ${s.time}.`;
  if (t.length > 600) t = `${t.slice(0, 596)}...`;
  if (t.length < 20) t += ' Hold the position and check the protocol page.';
  return t;
};

/** The farm plan: safety, the action, weekly activity, the hold, the claim hygiene, the log. */
function farmSteps(r: Omit<BoardRow, 'rank' | 'farm_steps'>): string[] {
  const chain = r.chains.length > 0 ? r.chains[0]! : 'its main chain';
  const c = (r.category ?? '').toLowerCase();
  const cap = r.capital_usd;
  let action: string;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) action = `Supply $${cap} of USDC to ${r.name} on ${chain} and keep the position open.`;
  else if (c.includes('dex') || c.includes('yield')) action = `Provide $${cap} of liquidity to ${r.name}'s main pool on ${chain} and keep the LP tokens.`;
  else if (c.includes('bridge')) action = `Bridge $${cap} of USDC to ${chain} through ${r.name} and use the funds inside its app.`;
  else if (c.includes('staking') || c.includes('restak')) action = `Stake $${cap} of the chain asset through ${r.name} and keep the receipt token.`;
  else if (c.includes('perp') || c.includes('derivative')) action = `Deposit $${cap} of USDC as margin on ${r.name} and open one small hedge.`;
  else if (c.includes('stable')) action = `Mint or deposit $${cap} of the stable asset through ${r.name} on ${chain}.`;
  else if (c.includes('rwa')) action = `Mint $${cap} of the yield asset on ${chain} and hold it in the farming wallet.`;
  else action = `Deposit $${cap} of USDC into ${r.name} on ${chain} and keep the position open.`;
  return [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: action, cost: `$${cap} of capital and about $${r.gas_usd} of gas`, time: '15 minutes to set up' },
    { text: 'Make one qualifying action each week: a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold for ${r.weeks} weeks so the wallet appears in more than one snapshot.`, cost: `the $${cap} stays in the position`, time: `${r.weeks} weeks` },
    { text: `The ledger prices this farm at $${r.airdrop_usd.toLocaleString('en-US')} over ${r.hours} hours (about $${r.wage_per_hour.toFixed(2)}/hour); unwind if the cohort odds drop.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: 'Log the wallet, dates and every transaction so the position can be repeated or unwound.', cost: 'nothing but the log', time: '5 minutes' },
  ].map(stepText);
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, sector: sectorOf(p), tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd as number, ratio: round4((p.mcap_usd as number) / p.tvl_usd) }));
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('snapshot.json is not JSON'); }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !Array.isArray(o.protocols) || !Array.isArray(o.watchlist)) throw new Error('snapshot.json lacks as_of, protocols or watchlist');
  if (typeof o.floor_usd !== 'number') throw new Error('snapshot.json lacks floor_usd');
  const protocols = o.protocols.map((v, i) => {
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') throw new Error(`protocol ${i} lacks slug, name or tvl_usd`);
    return {
      slug: p.slug, name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c) => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' && p.gecko_id !== '-' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' && p.symbol !== '-' ? p.symbol : null,
    } as SnapshotProtocol;
  });
  return { as_of: o.as_of, source: typeof o.source === 'string' ? o.source : '', floor_usd: o.floor_usd, protocols, watchlist: o.watchlist.filter((s) => typeof s === 'string') };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) if (board[i]!.rank !== i + 1) return `rank ${i + 1} is ${board[i]!.rank}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return `all rows share one implied value`;
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has a bad implied value`;
  }
  return null;
}

export function dataScript(radar: RadarData, live: LiveRow[]): string {
  return `window.RADAR=${JSON.stringify({ ...radar, live })};\n`;
}
