import type { Protocol, Snapshot, BoardRow, Radar, SectorInfo, PeerInfo, LiveProtocol, ModelConstants } from './types.ts';

export const MODEL: ModelConstants = {
  floor_ratio: 0.02,
  cap_ratio: 6,
  shrink_k: 6,
  youth_tilt: 1.15,
  youth_days: 365,
  farmer_allocation: 0.1,
  weeks: 6,
};

export const MODEL_VERSION = 'wage-radar-1';

const VERSION_REGEX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function isPreToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function rankable(p: Protocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSION_REGEX.test(p.name);
}

function parseDateSafe(dateStr: string | null): Date | null {
  if (!dateStr) return null;
  const d = new Date(dateStr + 'T00:00:00Z');
  return isNaN(d.getTime()) ? null : d;
}

function daysBetween(from: Date | null, to: Date | null): number | null {
  if (!from || !to) return null;
  const diff = to.getTime() - from.getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function leastSquares(x: number[], y: number[]): { a: number; b: number } {
  const n = x.length;
  if (n < 2) return { a: Math.log(0.5), b: -0.3 };
  const sumX = x.reduce((a, b) => a + b, 0);
  const sumY = y.reduce((a, b) => a + b, 0);
  const sumXY = x.reduce((a, b, i) => a + b * y[i], 0);
  const sumXX = x.reduce((a, b) => a + b * b, 0);
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return { a: Math.log(0.5), b: -0.3 };
  const b = (n * sumXY - sumX * sumY) / denom;
  const a = (sumY - b * sumX) / n;
  return { a, b };
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const asOfDate = parseDateSafe(snapshot.as_of);
  if (!asOfDate) throw new Error('Invalid as_of date');

  const protocols = snapshot.protocols.map(p => ({
    ...p,
    gecko_id: p.gecko_id === '-' ? null : p.gecko_id,
    symbol: p.symbol === '-' ? null : p.symbol,
  }));

  const watchlistSet = new Set(snapshot.watchlist);
  const preTokenNonCEX = protocols.filter(p => isPreToken(p) && p.category !== 'CEX');
  const liveComps = protocols.filter(p => (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0 && p.category !== 'CEX');

  const liveCount = liveComps.length;
  const preTokenNonCEXCount = preTokenNonCEX.length;
  const universeRate = liveCount / (liveCount + preTokenNonCEXCount);

  const sizeFitData = liveComps.map(p => ({
    x: Math.log(Math.max(p.tvl_usd, 1)),
    y: Math.log(p.mcap_usd! / p.tvl_usd),
  }));

  let sizeA = Math.log(0.5);
  let sizeB = -0.3;
  if (sizeFitData.length >= 8) {
    const { a, b } = leastSquares(sizeFitData.map(d => d.x), sizeFitData.map(d => d.y));
    sizeA = a;
    sizeB = clamp(b, -1.2, 0);
  }

  const sizeMultiple = (tvl: number): number => {
    const val = Math.exp(sizeA + sizeB * Math.log(Math.max(tvl, 1)));
    return clamp(val, MODEL.floor_ratio, MODEL.cap_ratio);
  };

  const sectorMap = new Map<string, number[]>();
  for (const p of liveComps) {
    const sector = p.category ?? 'Uncategorized';
    if (!sectorMap.has(sector)) sectorMap.set(sector, []);
    sectorMap.get(sector)!.push(p.mcap_usd! / p.tvl_usd);
  }

  const sectorMultipleMap = new Map<string, number>();
  for (const [sector, ratios] of sectorMap) {
    const med = median(ratios);
    sectorMultipleMap.set(sector, clamp(med, MODEL.floor_ratio, MODEL.cap_ratio));
  }
  if (!sectorMultipleMap.has('Uncategorized')) {
    sectorMultipleMap.set('Uncategorized', MODEL.floor_ratio);
  }

  const sectorStats = new Map<string, { live: number; pre: number }>();
  for (const p of protocols) {
    if (p.category === 'CEX') continue;
    const sector = p.category ?? 'Uncategorized';
    if (!sectorStats.has(sector)) sectorStats.set(sector, { live: 0, pre: 0 });
    const stats = sectorStats.get(sector)!;
    if (isPreToken(p)) stats.pre++; else if ((p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0) stats.live++;
  }

  const sectorLaunchRate = new Map<string, number>();
  for (const [sector, { live, pre }] of sectorStats) {
    const raw = live / (live + pre);
    const shrunk = (live + MODEL.shrink_k * universeRate) / (live + pre + MODEL.shrink_k);
    sectorLaunchRate.set(sector, shrunk);
  }

  const watchlistRows: BoardRow[] = [];
  const watchlistSlugs = new Set<string>();
  for (const slug of snapshot.watchlist) {
    const p = protocols.find(proto => proto.slug === slug);
    if (p && rankable(p)) {
      watchlistSlugs.add(slug);
    }
  }

  const remainingRankable = preTokenNonCEX
    .filter(p => !watchlistSlugs.has(p.slug) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug))
    .slice(0, 160);

  const selectedProtocols = [
    ...protocols.filter(p => watchlistSlugs.has(p.slug)),
    ...remainingRankable,
  ].slice(0, 200);

  const rows: BoardRow[] = selectedProtocols.map(p => {
    const sector = p.category ?? 'Uncategorized';
    const sizeMult = sizeMultiple(p.tvl_usd);
    const sectorMult = sectorMultipleMap.get(sector) ?? MODEL.floor_ratio;
    const sectorN = sectorStats.get(sector)?.pre ?? 0;
    const w = sectorN / (sectorN + 6);
    const blend = sizeMult * (1 - w) + sectorMult * w;

    const growthTilt = clamp(1 + (p.change_7d ?? 0) / 200, 0.8, 1.3);

    const listedDate = parseDateSafe(p.listed_at);
    const ageDays = daysBetween(listedDate, asOfDate);

    const impliedValueUsd = Math.max(1, Math.round(p.tvl_usd * blend * growthTilt));

    let odds = sectorLaunchRate.get(sector) ?? universeRate;
    if (ageDays !== null && ageDays < MODEL.youth_days) {
      odds *= MODEL.youth_tilt;
    }
    odds = clamp(odds, 0.02, 0.9);

    const expectedValueUsd = Math.round(impliedValueUsd * odds);

    let capitalUsd: number;
    if (p.tvl_usd >= 5e9) capitalUsd = 250;
    else if (p.tvl_usd >= 1e9) capitalUsd = 150;
    else if (p.tvl_usd >= 1e8) capitalUsd = 100;
    else capitalUsd = 50;

    const weeks = MODEL.weeks;
    const hours = 3 + 0.5 * weeks;

    let gasUsd: number;
    if (capitalUsd >= 150) gasUsd = 12;
    else if (capitalUsd >= 100) gasUsd = 8;
    else gasUsd = 5;

    const share = Math.min(0.1, 0.1 * capitalUsd / (p.tvl_usd * 0.01));
    const airdropUsd = Math.round(expectedValueUsd * share);
    const wagePerHour = Math.round(airdropUsd / hours * 100) / 100;

    let verdict: 'FARM NOW' | 'WATCH' | 'SKIP';
    if (wagePerHour >= 15 && odds >= 0.4) verdict = 'FARM NOW';
    else if (wagePerHour >= 5) verdict = 'WATCH';
    else verdict = 'SKIP';

    const verdictReason = `Wage $${wagePerHour.toFixed(2)}/hr, odds ${(odds * 100).toFixed(1)}%.`;

    const farmSteps = buildFarmSteps(p, capitalUsd, gasUsd, weeks, hours, airdropUsd, wagePerHour);

    return {
      rank: 0,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      token_status: 'pre-token' as const,
      age_days: ageDays,
      implied_value_usd: impliedValueUsd,
      sector,
      sector_multiple: sectorMult,
      size_multiple: sizeMult,
      blend_multiple: blend,
      growth_tilt: growthTilt,
      odds,
      expected_value_usd: expectedValueUsd,
      capital_usd: capitalUsd,
      weeks,
      hours,
      gas_usd: gasUsd,
      airdrop_usd: airdropUsd,
      wage_per_hour: wagePerHour,
      verdict,
      verdict_reason: verdictReason,
      farm_steps: farmSteps,
    };
  });

  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug));
  rows.forEach((r, i) => r.rank = i + 1);

  const board = rows;

  const sectors: SectorInfo[] = [];
  for (const [sector, { live, pre }] of sectorStats) {
    const ratios = sectorMap.get(sector) ?? [];
    sectors.push({
      sector,
      live_count: live,
      pre_count: pre,
      launch_rate: sectorLaunchRate.get(sector) ?? universeRate,
      median_ratio: ratios.length > 0 ? median(ratios) : 0,
    });
  }
  sectors.sort((a, b) => a.sector.localeCompare(b.sector));

  const peers: Record<string, PeerInfo[]> = {};
  for (const [sector, ratios] of sectorMap) {
    const sectorLive = liveComps.filter(p => (p.category ?? 'Uncategorized') === sector);
    sectorLive.sort((a, b) => b.mcap_usd! - a.mcap_usd!);
    peers[sector] = sectorLive.slice(0, 6).map(p => ({
      name: p.name,
      mcap_usd: p.mcap_usd!,
      tvl_usd: p.tvl_usd,
      ratio: p.mcap_usd! / p.tvl_usd,
    }));
  }

  const liveSorted = [...liveComps].sort((a, b) => b.mcap_usd! - a.mcap_usd!);
  const liveTop60: LiveProtocol[] = liveSorted.slice(0, 60).map(p => ({
    slug: p.slug,
    name: p.name,
    sector: p.category ?? 'Uncategorized',
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd!,
    ratio: p.mcap_usd! / p.tvl_usd,
  }));

  const earlySize = preTokenNonCEX.filter(p => p.tvl_usd < snapshot.floor_usd).length;

  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: earlySize,
    live_size: liveCount,
    universe_launch_rate: universeRate,
    size_fit: { a: sizeA, b: sizeB, n: sizeFitData.length },
    sectors,
    peers,
    rows: board,
    live: liveTop60,
  };

  return { board, radar };
}

function buildFarmSteps(
  p: Protocol,
  capitalUsd: number,
  gasUsd: number,
  weeks: number,
  hours: number,
  airdropUsd: number,
  wagePerHour: number
): string[] {
  const firstChain = p.chains[0] ?? 'Ethereum';
  const category = p.category ?? '';
  const name = p.name;

  let actionStep: string;
  const catLower = category.toLowerCase();
  if (catLower.includes('lending') || catLower.includes('cdp')) {
    actionStep = `Supply USDC to ${name} on ${firstChain}.`;
  } else if (catLower.includes('dex') || catLower.includes('yield') || catLower.includes('amm')) {
    actionStep = `Provide liquidity on ${name} on ${firstChain}.`;
  } else if (catLower.includes('bridge')) {
    actionStep = `Bridge USDC via ${name} on ${firstChain}.`;
  } else if (catLower.includes('staking') || catLower.includes('restaking')) {
    actionStep = `Stake ${firstChain} native asset on ${name}.`;
  } else if (catLower.includes('perp') || catLower.includes('derivative')) {
    actionStep = `Deposit margin on ${name} on ${firstChain}.`;
  } else if (catLower.includes('rwa') || catLower.includes('real world')) {
    actionStep = `Mint yield-bearing asset on ${name} on ${firstChain}.`;
  } else {
    actionStep = `Deposit USDC on ${name} on ${firstChain}.`;
  }

  const steps = [
    `Create a fresh wallet for ${name} farming. Fund with $${capitalUsd} USDC and $${gasUsd} gas on ${firstChain}. Cost: $${gasUsd}. Time: 10 min.`,
    `${actionStep} Cost: $${gasUsd}. Time: 15 min.`,
    `Repeat a qualifying action weekly (e.g., re-deposit, compound, or vote) for ${weeks} weeks. Cost: $2 gas/week. Time: 10 min/week.`,
    `Hold position for ${weeks} weeks so snapshot eligibility counts. Cost: $0. Time: ${weeks} weeks.`,
    `Expected airdrop ~$${airdropUsd} over ${hours} hrs farming → $${wagePerHour.toFixed(2)}/hr. Never pay to claim. Cost: $0. Time: claim window.`,
    `Log each action in a farm journal: date, tx hash, gas spent, position size. Cost: $0. Time: 5 min/week.`,
  ];

  return steps.map(s => {
    if (s.length > 600) return s.slice(0, 597) + '...';
    if (s.length < 20) return s.padEnd(20, ' ');
    return s;
  });
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const watchlistSet = new Set(snapshot.watchlist);
  for (const slug of watchlistSet) {
    if (!board.some(r => r.slug === slug)) {
      return `Watchlist slug missing from board: ${slug}`;
    }
  }

  const ranks = board.map(r => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) {
      return `Ranks not 1..N: got ${ranks.join(',')}`;
    }
  }

  for (let i = 1; i < board.length; i++) {
    if (board[i].implied_value_usd > board[i - 1].implied_value_usd) {
      return `Implied value not non-increasing at rank ${board[i].rank}`;
    }
  }

  const allEqual = board.every(r => r.implied_value_usd === board[0].implied_value_usd);
  if (allEqual && board.length > 1) {
    return 'All rows have equal implied_value_usd';
  }

  for (const row of board) {
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `Row ${row.rank} farm_steps count ${row.farm_steps.length} not in 3..12`;
    }
    for (const step of row.farm_steps) {
      if (step.length < 20 || step.length > 600) {
        return `Row ${row.rank} farm_step length ${step.length} not in 20..600`;
      }
    }
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `Row ${row.rank} implied_value_usd not positive safe integer`;
    }
  }

  return null;
}