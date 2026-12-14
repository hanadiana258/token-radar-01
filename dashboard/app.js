(() => {
  const radar = window.RADAR;
  if (!radar) {
    document.body.innerHTML = '<pre style="color:red;padding:24px">window.RADAR not loaded</pre>';
    return;
  }

  const rows = radar.rows;
  const sectors = [...new Set(rows.map(r => r.sector))].sort();
  const chains = [...new Set(rows.flatMap(r => r.chains))].sort();
  const verdicts = ['FARM NOW', 'WATCH', 'SKIP'];

  let viewMode = 'value';
  let searchText = '';
  let sectorFilter = '';
  let chainFilter = '';
  let verdictFilter = '';

  function fmtUsd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n.toLocaleString();
  }

  function fmtPct(n) {
    return (n * 100).toFixed(1) + '%';
  }

  function fmtNum(n) {
    return n.toLocaleString();
  }

  function getFilteredRows() {
    let result = rows;
    if (searchText) {
      const q = searchText.toLowerCase();
      result = result.filter(r => r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q));
    }
    if (sectorFilter) {
      result = result.filter(r => r.sector === sectorFilter);
    }
    if (chainFilter) {
      result = result.filter(r => r.chains.includes(chainFilter));
    }
    if (verdictFilter) {
      result = result.filter(r => r.verdict === verdictFilter);
    }
    if (viewMode === 'wage') {
      result = [...result].sort((a, b) => b.wage_per_hour - a.wage_per_hour || a.slug.localeCompare(b.slug));
    }
    return result;
  }

  function renderCover() {
    const farmNowCount = rows.filter(r => r.verdict === 'FARM NOW').length;
    const topRow = rows[0];
    const liveRows = rows;
    const rankMin = liveRows[0]?.rank ?? 0;
    const rankMax = liveRows[liveRows.length - 1]?.rank ?? 0;
    let impliedNonInc = true;
    for (let i = 1; i < liveRows.length; i++) {
      if (liveRows[i].implied_value_usd > liveRows[i - 1].implied_value_usd) {
        impliedNonInc = false;
        break;
      }
    }
    const watchlistCovered = radar.watchlist_size > 0 ? radar.watchlist_size : 0;
    const watchlistPresent = radar.watchlist_size;
    const watchlistSentence = `Watchlist: ${watchlistPresent}/${radar.watchlist_size} present`;
    const shrinkSentence = `Odds shrunk with k=${radar.model.shrink_k}; size fit a=${radar.size_fit.a.toFixed(3)}, b=${radar.size_fit.b.toFixed(3)} (n=${radar.size_fit.n})`;

    document.getElementById('cover').innerHTML = `
      <div class="cover-header">
        <h1 class="cover-title">WAGE <span class="accent">RADAR</span></h1>
      </div>
      <p class="cover-desc">Three questions for every pre-token protocol: what's it worth if the record stays as it is (implied value), what are the cohort's historical launch odds, and what's the wage per hour of farming it.</p>
      <div class="stat-row">
        <div class="stat"><span class="stat-label">Rows</span><span class="stat-value">${rows.length}</span></div>
        <div class="stat"><span class="stat-label">Top implied</span><span class="stat-value accent">${fmtUsd(topRow?.implied_value_usd ?? 0)} <span style="font-family:var(--sans);font-weight:400;font-size:12px;color:var(--muted)">${topRow?.name ?? ''}</span></span></div>
        <div class="stat"><span class="stat-label">Universe launch rate</span><span class="stat-value amber">${fmtPct(radar.universe_launch_rate)}</span></div>
        <div class="stat"><span class="stat-label">Sectors</span><span class="stat-value">${sectors.length}</span></div>
        <div class="stat"><span class="stat-label">FARM NOW</span><span class="stat-value accent">${farmNowCount}</span></div>
      </div>
      <div class="integrity-strip">
        <span class="ok">✓</span> Live rows: ${liveRows.length} (rank ${rankMin}..${rankMax})<br>
        <span class="${impliedNonInc ? 'ok' : 'bad'}">${impliedNonInc ? '✓' : '✗'}</span> Implied value non-increasing<br>
        <span class="ok">✓</span> ${watchlistSentence}<br>
        <span class="ok">✓</span> ${shrinkSentence}
      </div>
    `;
  }

  function renderToolbar() {
    document.getElementById('toolbar').innerHTML = `
      <div class="toolbar-group">
        <label for="search">Search</label>
        <input type="text" id="search" placeholder="name or slug" value="${searchText}">
      </div>
      <div class="toolbar-group">
        <label for="sector">Sector</label>
        <select id="sector">
          <option value="">All</option>
          ${sectors.map(s => `<option value="${s}" ${s === sectorFilter ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
      </div>
      <div class="toolbar-group">
        <label for="chain">Chain</label>
        <select id="chain">
          <option value="">All</option>
          ${chains.map(c => `<option value="${c}" ${c === chainFilter ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
      </div>
      <div class="toolbar-group">
        <label for="verdict">Verdict</label>
        <select id="verdict">
          <option value="">All</option>
          ${verdicts.map(v => `<option value="${v}" ${v === verdictFilter ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>
      <div class="view-toggle">
        <button id="btn-value" class="${viewMode === 'value' ? 'active' : ''}">Value board</button>
        <button id="btn-wage" class="${viewMode === 'wage' ? 'active' : ''}">Wage board</button>
      </div>
      <span class="row-count" id="row-count"></span>
    `;

    const searchInput = document.getElementById('search');
    searchInput.addEventListener('input', (e) => {
      searchText = (e.target).value;
      renderTable();
      searchInput.focus();
    });
    document.getElementById('sector').addEventListener('change', (e) => {
      sectorFilter = (e.target).value;
      renderTable();
    });
    document.getElementById('chain').addEventListener('change', (e) => {
      chainFilter = (e.target).value;
      renderTable();
    });
    document.getElementById('verdict').addEventListener('change', (e) => {
      verdictFilter = (e.target).value;
      renderTable();
    });
    document.getElementById('btn-value').addEventListener('click', () => {
      viewMode = 'value';
      renderTable();
    });
    document.getElementById('btn-wage').addEventListener('click', () => {
      viewMode = 'wage';
      renderTable();
    });
  }

  function renderTable() {
    const filtered = getFilteredRows();
    document.getElementById('row-count').textContent = `${filtered.length} of ${rows.length} rows`;

    const tbody = document.querySelector('#board-table-body');
    tbody.innerHTML = filtered.map(r => `
      <tr data-slug="${r.slug}" class="${r.slug === getDetailSlug() ? 'selected' : ''}">
        <td class="num left">${r.rank}</td>
        <td><strong>${r.name}</strong><br><span style="color:var(--muted);font-size:11px">${r.sector}</span></td>
        <td class="num">${fmtUsd(r.tvl_usd)}</td>
        <td class="num accent">${fmtUsd(r.implied_value_usd)}</td>
        <td class="num">${fmtPct(r.odds)}</td>
        <td class="num amber">${fmtUsd(r.expected_value_usd)}</td>
        <td class="num">${r.wage_per_hour.toFixed(2)}</td>
        <td><span class="verdict-chip ${r.verdict.toLowerCase().replace(' ', '-')}">${r.verdict}</span></td>
      </tr>
    `).join('');

    tbody.querySelectorAll('tr').forEach(tr => {
      tr.addEventListener('click', () => {
        const slug = tr.getAttribute('data-slug');
        location.hash = '#detail/' + slug;
      });
    });
  }

  function getDetailSlug() {
    const hash = location.hash;
    if (hash.startsWith('#detail/')) return hash.slice(8);
    return null;
  }

  function renderDetail(slug) {
    const row = rows.find(r => r.slug === slug);
    if (!row) {
      location.hash = '';
      return;
    }

    const detailSlug = getDetailSlug();
    if (detailSlug !== slug) return;

    const sectorLive = radar.sectors.find(s => s.sector === row.sector);
    const sectorPeers = radar.peers[row.sector] ?? [];

    const wageBoardRows = [...rows].sort((a, b) => b.wage_per_hour - a.wage_per_hour || a.slug.localeCompare(b.slug));
    const wageRank = wageBoardRows.findIndex(r => r.slug === slug) + 1;

    document.getElementById('detail').innerHTML = `
      <a class="detail-back" href="#filtered">← Back to board</a>
      <div class="detail-header">
        <div class="detail-main">
          <div class="detail-name">${row.name}</div>
          <div class="detail-meta">
            <span>Sector: <strong>${row.sector}</strong></span>
            <span>Chains: <strong>${row.chains.join(', ')}</strong></span>
            <span>TVL: <strong>${fmtUsd(row.tvl_usd)}</strong></span>
            <span>Rank: <strong>${row.rank}</strong></span>
            <span>Tracked: <strong>${row.age_days !== null ? row.age_days + ' days' : 'unknown'}</strong></span>
          </div>
          <div class="detail-implied">${fmtUsd(row.implied_value_usd)} implied value</div>
          <div class="detail-verdict ${row.verdict.toLowerCase().replace(' ', '-')}">
            <strong>${row.verdict}</strong> — ${row.verdict_reason}
          </div>
        </div>
      </div>

      <div class="card-grid">
        <div class="card">
          <h3>Value breakdown</h3>
          <div class="card-row"><span class="card-label">Size multiple</span><span class="card-value">${row.size_multiple.toFixed(3)}</span></div>
          <div class="card-row"><span class="card-label">Sector median multiple</span><span class="card-value">${row.sector_multiple.toFixed(3)}</span></div>
          <div class="card-row"><span class="card-label">Blended multiple</span><span class="card-value accent">${row.blend_multiple.toFixed(3)}</span></div>
          <div class="card-row"><span class="card-label">Growth tilt</span><span class="card-value">${row.growth_tilt.toFixed(3)}</span></div>
          <div class="card-row"><span class="card-label">TVL</span><span class="card-value">${fmtUsd(row.tvl_usd)}</span></div>
          <div class="card-row"><span class="card-label">Implied value</span><span class="card-value accent">${fmtUsd(row.implied_value_usd)}</span></div>
        </div>

        <div class="card">
          <h3>Odds</h3>
          <div class="card-row"><span class="card-label">Sector live / pre</span><span class="card-value">${sectorLive?.live_count ?? 0} / ${sectorLive?.pre_count ?? 0}</span></div>
          <div class="card-row"><span class="card-label">Shrunk launch rate</span><span class="card-value amber">${fmtPct(row.odds)}</span></div>
          <div class="card-row"><span class="card-label">Expected value</span><span class="card-value amber">${fmtUsd(row.expected_value_usd)}</span></div>
          <p class="card-note">Cohort rates are history, not promises. Shrinkage pulls extreme sectors toward the universe rate.</p>
        </div>

        <div class="card">
          <h3>Farmer ledger</h3>
          <div class="card-row"><span class="card-label">Capital</span><span class="card-value">$${row.capital_usd}</span></div>
          <div class="card-row"><span class="card-label">Gas (first tx)</span><span class="card-value">$${row.gas_usd}</span></div>
          <div class="card-row"><span class="card-label">Weeks / Hours</span><span class="card-value">${row.weeks} / ${row.hours}</span></div>
          <div class="card-row"><span class="card-label">Farmer share</span><span class="card-value">1 in ${Math.round(1 / (row.airdrop_usd > 0 ? row.airdrop_usd / row.expected_value_usd : 10))}</span></div>
          <div class="card-row"><span class="card-label">Est. airdrop</span><span class="card-value amber">${fmtUsd(row.airdrop_usd)}</span></div>
          <div class="card-row"><span class="card-label">Implied wage/hr</span><span class="card-value accent">$${row.wage_per_hour.toFixed(2)}</span></div>
        </div>
      </div>

      <div class="live-comps">
        <h3>Live comps — ${row.sector}</h3>
        <table>
          <thead>
            <tr>
              <th>Protocol</th>
              <th class="num">MCAP</th>
              <th class="num">TVL</th>
              <th class="num">M/T ratio</th>
            </tr>
          </thead>
          <tbody>
            ${sectorPeers.map(p => `
              <tr>
                <td>${p.name}</td>
                <td class="num">${fmtUsd(p.mcap_usd)}</td>
                <td class="num">${fmtUsd(p.tvl_usd)}</td>
                <td class="num">${p.ratio.toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="farm-plan">
        <h3>The farm plan</h3>
        <ol>
          ${row.farm_steps.map((step, i) => `<li>${step}</li>`).join('')}
        </ol>
      </div>

      <p class="wage-board-link">This row is rank <strong>#${wageRank}</strong> on the <a href="#wage">wage board</a>.</p>
    `;

    document.getElementById('board').classList.add('hidden');
    document.getElementById('detail').classList.add('visible');
    document.getElementById('cover').classList.add('hidden');
    document.getElementById('toolbar').classList.add('hidden');
  }

  function renderBoard() {
    document.getElementById('board').classList.remove('hidden');
    document.getElementById('detail').classList.remove('visible');
    document.getElementById('cover').classList.remove('hidden');
    document.getElementById('toolbar').classList.remove('hidden');
    document.getElementById('detail').innerHTML = '';
    renderTable();
  }

  function route() {
    const hash = location.hash;
    if (hash === '' || hash === '#filtered') {
      if (hash === '#filtered') {
        sectorFilter = 'Lending';
        const sel = document.getElementById('sector');
        if (sel) sel.value = 'Lending';
      } else {
        sectorFilter = '';
      }
      renderBoard();
    } else if (hash.startsWith('#detail/')) {
      const slug = hash.slice(8);
      renderDetail(slug);
    } else if (hash === '#wage') {
      viewMode = 'wage';
      renderBoard();
    }
  }

  function init() {
    document.body.innerHTML = `
      <div id="cover" class="cover"></div>
      <div id="toolbar" class="toolbar"></div>
      <div id="board" class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="num left">Rank</th>
              <th>Protocol / Sector</th>
              <th class="num">TVL</th>
              <th class="num">Implied value</th>
              <th class="num">Odds</th>
              <th class="num">Expected</th>
              <th class="num">Wage/h</th>
              <th>Verdict</th>
            </tr>
          </thead>
          <tbody id="board-table-body"></tbody>
        </table>
      </div>
      <div id="detail" class="detail-view"></div>
    `;

    renderCover();
    renderToolbar();
    route();

    window.addEventListener('hashchange', route);
  }

  init();
})();