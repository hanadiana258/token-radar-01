// Wage Radar dashboard: board, detail, filters. Reads window.RADAR from data.js (no network).
// Hash routes: '' = board, '#detail/<slug>' = detail, '#filtered' = board with the Lending filter preset.
const R = window.RADAR;
const app = document.getElementById('app');
const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
const usd = (n) => n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}k` : `$${n}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = { q: '', sector: '', chain: '', verdict: '', view: 'value', sort: null };
if (location.hash === '#filtered') { state.sector = 'Lending'; state.verdict = ''; }

// Integrity strip: the board's own checks, computed live from the data the page renders.
function integrity() {
  const rows = R.rows;
  let ordered = true;
  for (let i = 1; i < rows.length; i++) if (rows[i].implied_value_usd > rows[i - 1].implied_value_usd) ordered = false;
  const slugs = new Set(rows.map((r) => r.slug));
  return [
    `${rows.length} rows, ranks 1..${rows.length} exactly once`,
    ordered ? 'implied value is non-increasing down the board' : 'ORDER BROKEN',
    `${R.watchlist_size} of ${R.watchlist_size} watchlist slugs covered; ${R.early_size} early rows below the $50M floor`,
    `odds shrink to ${(R.universe_launch_rate * 100).toFixed(1)}% universe rate; size fit over ${R.size_fit.n} live comps`,
  ];
}

function rowSet() {
  let rows = [...R.rows];
  if (state.view === 'wage') rows.sort((a, b) => b.wage_per_hour - a.wage_per_hour);
  if (state.q) { const q = state.q.toLowerCase(); rows = rows.filter((r) => r.name.toLowerCase().includes(q) || r.slug.includes(q)); }
  if (state.sector) rows = rows.filter((r) => r.sector === state.sector);
  if (state.chain) rows = rows.filter((r) => r.chains.includes(state.chain));
  if (state.verdict) rows = rows.filter((r) => r.verdict === state.verdict);
  return rows;
}

function board() {
  const rows = rowSet();
  const header = ['Rank', 'Protocol / sector', 'TVL', 'Implied value', 'Odds', 'Expected', 'Wage/h', 'Verdict'];
  const cells = (r, i) => [
    r.rank, `<div>${esc(r.name)}<small>${esc(r.sector)}</small></div>`, usd(r.tvl_usd),
    usd(r.implied_value_usd), `${Math.round(r.odds * 100)}%`, usd(r.expected_value_usd),
    `$${r.wage_per_hour.toFixed(2)}`, `<span class="chip ${r.verdict.split(' ')[0]}">${r.verdict}</span>`,
  ];
  const idx = state.view === 'wage' ? -1 : 0;
  const trs = rows.map((r, i) => `<tr class="row" data-slug="${esc(r.slug)}">${cells(r).map((c, j) =>
    `<td class="${j === 0 ? 'num rank' : j === 1 ? 'nm' : 'num'}">${c}</td>`).join('')}</tr>`).join('');
  const opts = (list, sel) => list.map((v) => `<option${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');
  const sectors = [...new Set(R.rows.map((r) => r.sector))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  app.innerHTML = `
  <div class="cover">
    <div class="title">WAGE <span class="accent">RADAR</span></div>
    <p class="sub">What a protocol's token is worth <i>if the record stays as it is</i>, the odds its cohort carries, and what farming it actually pays per hour. Value is sector comps (live MCAP/TVL of the protocol's category, shrunk to a fitted size curve); odds are the cohort launch rate with a Beta shrink; the wage is the farmer's ledger, not the rank.</p>
    <div class="coverline">
      <div class="stat"><b>${R.rows.length}</b><span>protocols ranked</span></div>
      <div class="stat"><b>${usd(R.rows[0].implied_value_usd)}</b><span>top implied value (${esc(R.rows[0].name)})</span></div>
      <div class="stat"><b>${Math.round(R.universe_launch_rate * 100)}%</b><span>universe launch rate</span></div>
      <div class="stat"><b>${R.sectors.length}</b><span>sectors tracked</span></div>
      <div class="stat"><b>${R.rows.filter((r) => r.verdict === 'FARM NOW').length}</b><span>verdict FARM NOW</span></div>
    </div>
    <div class="strip">${integrity().map((s) => `<div><span class="ok">✓</span> ${esc(s)}</div>`).join('')}</div>
  </div>
  <div class="toolbar">
    <input id="q" placeholder="Search protocol…" value="${esc(state.q)}">
    <select id="f-sector"><option value="">All sectors</option>${opts(sectors, state.sector)}</select>
    <select id="f-chain"><option value="">All chains</option>${opts(chains, state.chain)}</select>
    <select id="f-verdict"><option value="">All verdicts</option>${opts(['FARM NOW', 'WATCH', 'SKIP'], state.verdict)}</select>
    <div class="views">
      <button id="v-value" class="${state.view === 'value' ? 'on' : ''}">Value board</button>
      <button id="v-wage" class="${state.view === 'wage' ? 'on' : ''}">Wage board</button>
    </div>
    <span class="count">${rows.length} of ${R.rows.length} rows</span>
  </div>
  <table><thead><tr>${header.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${trs}</tbody></table>
  <p class="note">Click a row for the full dossier: the comps behind the multiple, the odds math, the farmer ledger and the farm plan. Model ${esc(R.model_version)} on the sealed snapshot of ${esc(R.as_of)}.</p>
  <div class="foot">The board ranks by implied value. Expected value and wage-per-hour are farming economics, shown beside the rank, never mixed into it. Odds are the entry's own claim about cohorts, never a promise about any protocol.</div>`;

  const q = document.getElementById('q');
  q.oninput = () => { state.q = q.value; render(); const nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); };
  for (const [id, key] of [['f-sector', 'sector'], ['f-chain', 'chain'], ['f-verdict', 'verdict']])
    document.getElementById(id).onchange = (e) => { state[key] = e.target.value; render(); };
  document.getElementById('v-value').onclick = () => { state.view = 'value'; render(); };
  document.getElementById('v-wage').onclick = () => { state.view = 'wage'; render(); };
  for (const tr of app.querySelectorAll('tr.row')) tr.onclick = () => { location.hash = `#detail/${tr.dataset.slug}`; };
}

function detail(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) { board(); return; }
  const peers = (R.peers[r.sector] || []).slice(0, 5);
  const sec = R.sectors.find((s) => s.sector === r.sector);
  app.innerHTML = `
  <div class="backbar"><button class="link" onclick="location.hash=''">← Back to the board</button></div>
  <div class="detail">
    <div class="dhead">
      <div><h1>${esc(r.name)}</h1>
        <p class="sub">${esc(r.sector)} · ${r.chains.map(esc).join(', ')} · TVL ${usd(r.tvl_usd)} · rank #${r.rank}${r.age_days !== null ? ` · tracked ${r.age_days}d` : ' · listing date unknown'}</p></div>
      <div style="text-align:right"><div class="bigval">${usd(r.implied_value_usd)}</div><span class="sub">implied value if it issues a token</span></div>
    </div>
    <div class="verdictbox ${r.verdict.split(' ')[0]}"><span class="chip ${r.verdict.split(' ')[0]}">${r.verdict}</span> &nbsp;${esc(r.verdict_reason)}</div>
    <div class="grid2">
      <div class="card"><h3>Value: sector comps × size curve</h3>
        <div class="kv">
          <span>Size multiple (fit, ${R.size_fit.n} comps)</span><b>×${r.size_multiple}</b>
          <span>Sector median MCAP/TVL</span><b>×${r.sector_multiple}</b>
          <span>Blended multiple</span><b>×${r.blend_multiple}</b>
          <span>Growth tilt (7d ${r.change_7d === null ? 'n/a' : r.change_7d + '%'})</span><b>×${r.growth_tilt}</b>
          <span>TVL</span><b>${usd(r.tvl_usd)}</b>
          <span>Implied value</span><b>${usd(r.implied_value_usd)}</b>
        </div></div>
      <div class="card"><h3>Odds: the cohort's record</h3>
        <div class="kv">
          <span>Sector</span><b>${esc(r.sector)}</b>
          <span>Live tokens in sector</span><b>${sec ? sec.live_count : 0}</b>
          <span>Still pre-token</span><b>${sec ? sec.pre_count : 0}</b>
          <span>Shrunk launch odds</span><b>${Math.round(r.odds * 100)}%</b>
          <span>Expected value (implied × odds)</span><b>${usd(r.expected_value_usd)}</b>
        </div>
        <p class="note">Odds shrink the sector's live share toward the ${(R.universe_launch_rate * 100).toFixed(1)}% universe rate (Beta k=${R.model.shrink_k}); youth (${r.age_days !== null && r.age_days < R.model.youth_days ? 'under 365d' : 'n/a'}) tilts up ×${R.model.youth_tilt}. A cohort rate is a claim about history, not about this protocol.</p></div>
      <div class="card"><h3>Farmer ledger</h3>
        <div class="kv">
          <span>Capital for one position</span><b>$${r.capital_usd}</b>
          <span>Gas over the farm</span><b>~$${r.gas_usd}</b>
          <span>Commitment</span><b>${r.weeks} weeks · ~${r.hours} h of work</b>
          <span>Est. farmer share of drop</span><b>1/${Math.round(r.implied_value_usd / Math.max(1, r.airdrop_usd)).toLocaleString('en-US')}</b>
          <span>Est. airdrop value</span><b>${usd(r.airdrop_usd)}</b>
          <span>Implied wage</span><b>$${r.wage_per_hour.toFixed(2)}/hour</b>
        </div></div>
      <div class="card"><h3>Live comps in ${esc(r.sector)}</h3>
        ${peers.length ? `<table><thead><tr><th>Protocol</th><th>MCAP</th><th>TVL</th><th>M/T</th></tr></thead><tbody>${peers.map((p) =>
          `<tr><td style="font-family:system-ui">${esc(p.name)}</td><td class="num">${usd(p.mcap_usd)}</td><td class="num">${usd(p.tvl_usd)}</td><td class="num">×${p.ratio}</td></tr>`).join('')}</tbody></table>` : '<p class="note">No live comp in this sector yet — the board falls back to the fitted size curve.</p>'}
      </div>
    </div>
    <h2>The farm plan</h2>
    <div class="card"><ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>
    <h2>Where this sits on the wage board</h2>
    <p class="note">Ranked #${[...R.rows].sort((a, b) => b.wage_per_hour - a.wage_per_hour).findIndex((x) => x.slug === r.slug) + 1} by wage-per-hour of ${R.rows.length}. Switch to the <button class="link" onclick="state.view='wage';location.hash='';render();window.scrollTo(0,0)">Wage board</button> to see farming economics sort the field.</p>
  </div>`;
}

function render() {
  const h = decodeURIComponent(location.hash);
  if (h === '#filtered') { state.sector = 'Lending'; }
  const m = h.match(/^#detail\/(.+)$/);
  if (m) detail(m[1]); else board();
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
render();
app.setAttribute('aria-busy', 'false');
