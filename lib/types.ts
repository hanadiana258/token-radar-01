export type Protocol = {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
};

export type Snapshot = {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
};

export type BoardRow = {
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
};

export type Radar = {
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
  sectors: SectorInfo[];
  peers: Record<string, PeerInfo[]>;
  rows: BoardRow[];
  live: LiveProtocol[];
};

export type ModelConstants = {
  floor_ratio: number;
  cap_ratio: number;
  shrink_k: number;
  youth_tilt: number;
  youth_days: number;
  farmer_allocation: number;
  weeks: number;
};

export type SectorInfo = {
  sector: string;
  live_count: number;
  pre_count: number;
  launch_rate: number;
  median_ratio: number;
};

export type PeerInfo = {
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  ratio: number;
};

export type LiveProtocol = {
  slug: string;
  name: string;
  sector: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
};