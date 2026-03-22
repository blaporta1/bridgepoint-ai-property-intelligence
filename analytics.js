/* ============================================================
   BridgePoint AI – analytics.js
   Chart rendering (Chart.js), dashboard KPI calculation,
   top leads table, and CSV export.
   ============================================================ */

/* ---------- Shared Chart.js defaults ---------- */
Chart.defaults.color           = '#6B7280';
Chart.defaults.borderColor     = '#1E1E24';
Chart.defaults.font.family     = 'Inter, system-ui, sans-serif';
Chart.defaults.font.size       = 12;
Chart.defaults.plugins.legend.labels.boxWidth = 12;
Chart.defaults.plugins.legend.labels.padding  = 16;

/* Active chart instances (kept for destroy-before-recreate) */
const chartInstances = {};

/* BridgePoint palette */
const PALETTE = {
  blue:   '#3B82F6',
  green:  '#22C55E',
  gold:   '#FACC15',
  red:    '#EF4444',
  purple: '#A855F7',
  orange: '#F97316',
  teal:   '#14B8A6',
  pink:   '#EC4899',
};

const CHART_COLORS = Object.values(PALETTE);

/* -------------------------------------------------------
   DASHBOARD KPI CARDS
------------------------------------------------------- */

/**
 * Update the four summary stat cards from a properties array.
 * @param {Array} properties
 */
function updateDashboardStats(properties) {
  if (!properties.length) return;

  const totalProperties  = properties.length;
  const totalDelinquent  = properties.reduce((sum, p) => sum + (p.delinquentAmount || 0), 0);
  const avgYears         = properties.reduce((sum, p) => sum + (p.yearsDelinquent || 0), 0) / totalProperties;
  const highPriorityCount = properties.filter(p => p.dealScore >= 70).length;

  // Total properties
  animateNumber('statTotal', totalProperties, v => v.toLocaleString());
  document.getElementById('statTotalSub').textContent =
    `${properties.filter(p => p.propertyType === 'Residential').length} residential`;

  // Total delinquent
  animateNumber('statDelinquent', totalDelinquent, v => formatCurrency(v));
  document.getElementById('statDelinquentSub').textContent =
    `Avg ${formatCurrency(totalDelinquent / totalProperties)} per property`;

  // Avg years
  animateNumber('statAvgYears', avgYears, v => v.toFixed(1) + ' yrs');
  const maxYears = Math.max(...properties.map(p => p.yearsDelinquent || 0));
  document.getElementById('statAvgYearsSub').textContent = `Max ${maxYears} years recorded`;

  // High priority
  animateNumber('statHighPriority', highPriorityCount, v => v.toLocaleString());
  document.getElementById('statHighPrioritySub').textContent =
    `${Math.round((highPriorityCount / totalProperties) * 100)}% of total dataset`;

  // Hide empty state
  document.getElementById('emptyDashboard').classList.add('hidden');
}

/* -------------------------------------------------------
   CHART RENDERERS
------------------------------------------------------- */

/**
 * Bar chart: properties grouped by years of delinquency.
 * @param {Array} properties
 */
function renderDelinquencyChart(properties) {
  const canvas = document.getElementById('delinquencyChart');
  if (!canvas) return;

  // Bucket properties by year range
  const buckets = { '1 yr': 0, '2 yrs': 0, '3 yrs': 0, '4 yrs': 0, '5 yrs': 0, '6+ yrs': 0 };
  properties.forEach(p => {
    const y = p.yearsDelinquent || 0;
    if      (y <= 1) buckets['1 yr']++;
    else if (y <= 2) buckets['2 yrs']++;
    else if (y <= 3) buckets['3 yrs']++;
    else if (y <= 4) buckets['4 yrs']++;
    else if (y <= 5) buckets['5 yrs']++;
    else             buckets['6+ yrs']++;
  });

  destroyChart('delinquencyChart');
  chartInstances['delinquencyChart'] = new Chart(canvas, {
    type: 'bar',
    data: {
      labels:   Object.keys(buckets),
      datasets: [{
        label:           'Properties',
        data:            Object.values(buckets),
        backgroundColor: [
          'rgba(59,130,246,0.7)',
          'rgba(59,130,246,0.65)',
          'rgba(250,204,21,0.7)',
          'rgba(250,204,21,0.65)',
          'rgba(239,68,68,0.7)',
          'rgba(239,68,68,0.85)',
        ],
        borderColor: [
          PALETTE.blue, PALETTE.blue,
          PALETTE.gold, PALETTE.gold,
          PALETTE.red,  PALETTE.red,
        ],
        borderWidth: 1,
        borderRadius: 6,
      }],
    },
    options: chartOptions('Count'),
  });
}

/**
 * Doughnut chart: property type mix.
 * @param {Array} properties
 */
function renderPropertyTypeChart(properties) {
  const canvas = document.getElementById('propertyTypeChart');
  if (!canvas) return;

  const counts = {};
  properties.forEach(p => {
    const t = p.propertyType || 'Unknown';
    counts[t] = (counts[t] || 0) + 1;
  });

  // Sort by count descending
  const sorted  = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const labels   = sorted.map(([k]) => k);
  const data     = sorted.map(([, v]) => v);

  destroyChart('propertyTypeChart');
  chartInstances['propertyTypeChart'] = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: CHART_COLORS.map(c => c + 'CC'),
        borderColor:     CHART_COLORS,
        borderWidth: 1,
        hoverOffset: 6,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '62%',
      plugins: {
        legend: {
          position: 'right',
          labels: {
            color: '#9CA3AF',
            padding: 14,
            usePointStyle: true,
          },
        },
        tooltip: { ...tooltipConfig() },
      },
    },
  });
}

/**
 * Horizontal bar chart: deal score distribution (0–100 in buckets).
 * @param {Array} properties
 */
function renderScoreDistributionChart(properties) {
  const canvas = document.getElementById('scoreDistributionChart');
  if (!canvas) return;

  const buckets = {
    '0–19 (Very Low)': 0,
    '20–39 (Low)':     0,
    '40–59 (Medium)':  0,
    '60–79 (High)':    0,
    '80–100 (Premium)':0,
  };

  properties.forEach(p => {
    const s = p.dealScore || 0;
    if      (s < 20) buckets['0–19 (Very Low)']++;
    else if (s < 40) buckets['20–39 (Low)']++;
    else if (s < 60) buckets['40–59 (Medium)']++;
    else if (s < 80) buckets['60–79 (High)']++;
    else             buckets['80–100 (Premium)']++;
  });

  destroyChart('scoreDistributionChart');
  chartInstances['scoreDistributionChart'] = new Chart(canvas, {
    type: 'bar',
    data: {
      labels:   Object.keys(buckets),
      datasets: [{
        label: 'Properties',
        data:  Object.values(buckets),
        backgroundColor: [
          'rgba(107,114,128,0.7)',
          'rgba(59,130,246,0.5)',
          'rgba(250,204,21,0.6)',
          'rgba(34,197,94,0.6)',
          'rgba(34,197,94,0.9)',
        ],
        borderColor: [
          '#6B7280', PALETTE.blue, PALETTE.gold, PALETTE.green, PALETTE.green,
        ],
        borderWidth: 1,
        borderRadius: 6,
      }],
    },
    options: {
      ...chartOptions('Count'),
      indexAxis: 'y',
    },
  });
}

/**
 * Bar chart: delinquent amount ranges.
 * @param {Array} properties
 */
function renderAmountRangesChart(properties) {
  const canvas = document.getElementById('amountRangesChart');
  if (!canvas) return;

  const buckets = {
    'Under $1K':      0,
    '$1K–$5K':        0,
    '$5K–$10K':       0,
    '$10K–$25K':      0,
    '$25K–$50K':      0,
    'Over $50K':      0,
  };

  properties.forEach(p => {
    const a = p.delinquentAmount || 0;
    if      (a < 1000)  buckets['Under $1K']++;
    else if (a < 5000)  buckets['$1K–$5K']++;
    else if (a < 10000) buckets['$5K–$10K']++;
    else if (a < 25000) buckets['$10K–$25K']++;
    else if (a < 50000) buckets['$25K–$50K']++;
    else                buckets['Over $50K']++;
  });

  destroyChart('amountRangesChart');
  chartInstances['amountRangesChart'] = new Chart(canvas, {
    type: 'bar',
    data: {
      labels:   Object.keys(buckets),
      datasets: [{
        label:           'Properties',
        data:            Object.values(buckets),
        backgroundColor: 'rgba(239,68,68,0.65)',
        borderColor:     PALETTE.red,
        borderWidth: 1,
        borderRadius: 6,
      }],
    },
    options: chartOptions('Count'),
  });
}

/* -------------------------------------------------------
   TOP LEADS TABLE
------------------------------------------------------- */

/**
 * Render the top 10 priority leads table in the analytics section.
 * @param {Array} properties
 */
function renderTopLeads(properties) {
  const tbody = document.getElementById('topLeadsBody');
  if (!tbody) return;

  const top = [...properties]
    .sort((a, b) => b.dealScore - a.dealScore)
    .slice(0, 10);

  tbody.innerHTML = top.map((p, i) => {
    const priority  = getPriorityLabel(p.dealScore);
    const rankBadge = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`;

    return `
      <tr class="hover:bg-bp-blue hover:bg-opacity-5 transition-colors cursor-pointer"
          onclick="openModal('${p.id}')">
        <td class="px-5 py-4 text-bp-muted font-mono text-sm">${rankBadge}</td>
        <td class="px-5 py-4 text-white font-medium">${escapeHtml(p.ownerName || '—')}</td>
        <td class="px-5 py-4 text-bp-muted text-sm">${escapeHtml(p.situsAddress || '—')}</td>
        <td class="px-5 py-4">
          <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${priority.cssClass}">
            ${p.dealScore}
          </span>
        </td>
        <td class="px-5 py-4 text-white font-mono">${formatCurrency(p.delinquentAmount)}</td>
        <td class="px-5 py-4 text-bp-gold font-medium">${p.yearsDelinquent} yr${p.yearsDelinquent !== 1 ? 's' : ''}</td>
        <td class="px-5 py-4">
          <button class="text-bp-blue hover:text-white text-sm font-medium transition-colors">View →</button>
        </td>
      </tr>`;
  }).join('');
}

/* -------------------------------------------------------
   CSV EXPORT
------------------------------------------------------- */

/**
 * Export a properties array to a downloadable CSV file.
 * Called by script.js via window._exportToCSV.
 * @param {Array} properties
 * @param {string} filename
 */
function _exportToCSV(properties, filename = 'bridgepoint-ai-properties.csv') {
  if (!properties || !properties.length) {
    showToast('No data to export.', 'error');
    return;
  }

  const columns = [
    { key: 'id',               label: 'Record ID'           },
    { key: 'ownerName',        label: 'Owner Name'          },
    { key: 'situsAddress',     label: 'Property Address'    },
    { key: 'mailingAddress',   label: 'Mailing Address'     },
    { key: 'parcelNumber',     label: 'Parcel Number'       },
    { key: 'propertyType',     label: 'Property Type'       },
    { key: 'assessedValue',    label: 'Assessed Value'      },
    { key: 'delinquentAmount', label: 'Delinquent Amount'   },
    { key: 'yearsDelinquent',  label: 'Years Delinquent'    },
    { key: 'acreage',          label: 'Acreage'             },
    { key: 'dealScore',        label: 'Deal Score (0-100)'  },
    { key: 'isHighPriority',   label: 'High Priority Lead'  },
  ];

  const header = columns.map(c => `"${c.label}"`).join(',');
  const rows   = properties.map(p =>
    columns.map(c => {
      const val = p[c.key];
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    }).join(',')
  );

  const csv  = [header, ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href     = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);

  showToast(`Exported ${properties.length} records to CSV.`, 'success');
}

// Expose as global so script.js can call it
window._exportToCSV = _exportToCSV;

/* -------------------------------------------------------
   UTILITY HELPERS
------------------------------------------------------- */

/** Format number as USD currency string */
function formatCurrency(num) {
  if (!num && num !== 0) return '—';
  return new Intl.NumberFormat('en-US', {
    style:    'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(num);
}

/** Animate a number counting up */
function animateNumber(elementId, target, formatter) {
  const el = document.getElementById(elementId);
  if (!el) return;

  const start    = 0;
  const duration = 800;
  const startTime = performance.now();

  function update(currentTime) {
    const elapsed  = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased    = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    const value    = start + (target - start) * eased;
    el.textContent = formatter(value);
    if (progress < 1) requestAnimationFrame(update);
  }

  requestAnimationFrame(update);
}

/** Destroy an existing chart before re-rendering */
function destroyChart(id) {
  if (chartInstances[id]) {
    chartInstances[id].destroy();
    delete chartInstances[id];
  }
}

/** Shared Chart.js options factory */
function chartOptions(yLabel = '') {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend:  { display: false },
      tooltip: tooltipConfig(),
    },
    scales: {
      x: {
        grid:  { color: 'rgba(30,30,36,0.8)' },
        ticks: { color: '#6B7280' },
      },
      y: {
        grid:  { color: 'rgba(30,30,36,0.8)' },
        ticks: { color: '#6B7280' },
        title: yLabel
          ? { display: true, text: yLabel, color: '#6B7280' }
          : { display: false },
      },
    },
  };
}

/** Shared tooltip style */
function tooltipConfig() {
  return {
    backgroundColor: '#16161A',
    borderColor:     '#1E1E24',
    borderWidth:     1,
    titleColor:      '#F9FAFB',
    bodyColor:       '#9CA3AF',
    padding:         12,
    cornerRadius:    8,
  };
}

/** Escape HTML to prevent XSS in table rendering */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Show all analytics charts and the top leads table.
 * Called when data is loaded.
 * @param {Array} properties
 */
function renderAllAnalytics(properties) {
  if (!properties.length) return;

  document.getElementById('analyticsEmpty').classList.add('hidden');
  document.getElementById('analyticsContent').classList.remove('hidden');

  renderDelinquencyChart(properties);
  renderPropertyTypeChart(properties);
  renderScoreDistributionChart(properties);
  renderAmountRangesChart(properties);
  renderTopLeads(properties);
}
