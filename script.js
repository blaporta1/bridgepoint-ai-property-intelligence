/* ============================================================
   BridgePoint AI – script.js
   Main application controller.
   Manages state, coordinates import pipeline, table rendering,
   filtering, sorting, pagination, and the property detail modal.
   ============================================================ */

/* -------------------------------------------------------
   APPLICATION STATE
------------------------------------------------------- */
const AppState = {
  properties:    [],       // full dataset in memory
  filtered:      [],       // filtered/searched subset
  currentPage:   1,
  rowsPerPage:   25,
  sortColumn:    'dealScore',
  sortDirection: 'desc',   // 'asc' | 'desc'
  pendingImport: null,     // { properties, columnMap } awaiting user confirmation
  activeModal:   null,     // currently open property id
};

/* -------------------------------------------------------
   INITIALIZATION
------------------------------------------------------- */
document.addEventListener('DOMContentLoaded', async () => {
  // Scroll-activated navbar
  window.addEventListener('scroll', () => {
    document.getElementById('navbar').classList.toggle('scrolled', window.scrollY > 30);
  });

  // Initialize IndexedDB
  try {
    await db.init();
    const saved = await db.getAllProperties();
    if (saved.length) {
      loadIntoState(saved);
      showToast(`Restored ${saved.length} properties from last session.`, 'info');
    }
  } catch (err) {
    console.error('[Init] IndexedDB error:', err);
    showToast('Local database unavailable — data will not persist between sessions.', 'error');
  }

  // Keyboard: close modal on Escape
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
  });
});

/* -------------------------------------------------------
   FILE UPLOAD HANDLERS
------------------------------------------------------- */

function handleDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  document.getElementById('dropZone').classList.add('drag-over');
}

function handleDragLeave(e) {
  e.preventDefault();
  e.stopPropagation();
  document.getElementById('dropZone').classList.remove('drag-over');
}

function handleDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  const dropZone = document.getElementById('dropZone');
  dropZone.classList.remove('drag-over');

  const file = e.dataTransfer.files[0];
  if (file) processFile(file);
}

function handleFileSelect(e) {
  const file = e.target.files[0];
  if (file) processFile(file);
}

/* -------------------------------------------------------
   IMPORT PIPELINE
------------------------------------------------------- */

/**
 * Step 1: Parse the file and show the column mapping preview.
 * @param {File} file
 */
async function processFile(file) {
  const validTypes = [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'text/csv',
    'application/csv',
  ];

  // Accept by extension too (MIME types vary by OS)
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['xlsx', 'xls', 'csv'].includes(ext)) {
    showToast('Please upload an .xlsx, .xls, or .csv file.', 'error');
    return;
  }

  showUploadProgress('Parsing file...', 'Detecting column mappings...');

  try {
    const { properties, columnMap, rawCount, formatName } = await parseAndNormalize(file);

    hideUploadProgress();

    if (!properties.length) {
      showToast('No usable rows found in the file. Check that it has a header row.', 'error');
      return;
    }

    AppState.pendingImport = { properties, columnMap };

    // Show column mapping preview
    showColumnMappingPreview(columnMap, properties.length, rawCount, file.name, formatName);
  } catch (err) {
    hideUploadProgress();
    showToast(`Parse error: ${err.message}`, 'error');
    console.error('[Import]', err);
  }
}

/** Show the progress overlay in the drop zone */
function showUploadProgress(main, sub) {
  document.getElementById('progressText').textContent  = main;
  document.getElementById('progressSub').textContent   = sub;
  document.getElementById('uploadProgress').classList.remove('hidden');
}

function hideUploadProgress() {
  document.getElementById('uploadProgress').classList.add('hidden');
}

/**
 * Render the detected column mappings for user review.
 */
function showColumnMappingPreview(columnMap, matchedCount, rawCount, fileName, formatName = 'Generic County Format') {
  const container = document.getElementById('columnMappings');
  const stats     = document.getElementById('parseStats');

  stats.innerHTML = `<strong class="text-white">${matchedCount.toLocaleString()}</strong> records detected &nbsp;·&nbsp; Format: <span class="text-bp-blue font-medium">${escapeHtml(formatName)}</span> &nbsp;·&nbsp; ${rawCount.toLocaleString()} raw rows in <em>${escapeHtml(fileName)}</em>`;

  // Human-readable field labels
  const fieldLabels = {
    ownerName:        'Owner Name',
    situsAddress:     'Property Address',
    mailingAddress:   'Mailing Address',
    parcelNumber:     'Parcel Number',
    assessedValue:    'Assessed Value',
    delinquentAmount: 'Delinquent Amount',
    yearsDelinquent:  'Years Delinquent',
    propertyType:     'Property Type',
    acreage:          'Acreage / Sq Ft',
  };

  container.innerHTML = Object.entries(fieldLabels).map(([key, label]) => {
    const mapped = columnMap[key];
    return `
      <div class="mapping-chip">
        <span class="font-medium text-gray-300">${label}</span>
        ${mapped
          ? `<span class="mapped flex items-center gap-1">
               <svg class="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                 <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/>
               </svg>
               ${escapeHtml(mapped)}
             </span>`
          : `<span class="unmapped text-xs italic">Not detected</span>`
        }
      </div>`;
  }).join('');

  document.getElementById('parsePreview').classList.remove('hidden');
  document.getElementById('parsePreview').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/**
 * Step 2: User confirms the import — save to DB and update UI.
 */
async function confirmImport() {
  if (!AppState.pendingImport) return;
  const { properties } = AppState.pendingImport;

  showUploadProgress('Storing data...', 'Writing to local database...');

  try {
    await db.clearAll();
    await db.addProperties(properties);

    hideUploadProgress();
    document.getElementById('parsePreview').classList.add('hidden');
    AppState.pendingImport = null;

    // Reset file input
    document.getElementById('fileInput').value = '';

    loadIntoState(properties);
    showImportSuccess(properties.length);
  } catch (err) {
    hideUploadProgress();
    showToast(`Failed to save data: ${err.message}`, 'error');
    console.error('[Confirm Import]', err);
  }
}

function cancelImport() {
  AppState.pendingImport = null;
  document.getElementById('parsePreview').classList.add('hidden');
  document.getElementById('fileInput').value = '';
}

function showImportSuccess(count) {
  const el = document.getElementById('importSuccess');
  document.getElementById('importSuccessTitle').textContent =
    `Import complete — ${count.toLocaleString()} properties loaded`;
  document.getElementById('importSuccessMsg').textContent =
    'Data normalized, scored, and stored locally. View your dashboard below.';
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 8000);
}

/* -------------------------------------------------------
   SAMPLE DATA
------------------------------------------------------- */

async function loadSampleData() {
  showUploadProgress('Generating sample data...', 'Creating 50 demo properties...');

  await sleep(400); // brief UX pause so spinner shows

  const properties = generateSampleData(50);

  try {
    await db.clearAll();
    await db.addProperties(properties);
    loadIntoState(properties);
    hideUploadProgress();
    showImportSuccess(properties.length);
    showToast('Sample dataset loaded — explore BridgePoint AI features!', 'info');
    document.getElementById('dashboard').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    hideUploadProgress();
    // If DB fails, still load into memory
    loadIntoState(properties);
    hideUploadProgress();
    showToast('Data loaded (not persisted — DB unavailable).', 'info');
    document.getElementById('dashboard').scrollIntoView({ behavior: 'smooth' });
  }
}

/* -------------------------------------------------------
   STATE LOADER
   Called after import or on session restore.
------------------------------------------------------- */

function loadIntoState(properties) {
  AppState.properties  = properties;
  AppState.filtered    = [...properties];
  AppState.currentPage = 1;

  updateDashboardStats(properties);
  renderTable();
  renderAllAnalytics(properties);

  // Show table controls
  document.getElementById('tableControls').classList.remove('hidden');
  document.getElementById('propertyTable').classList.remove('hidden');
  document.getElementById('tableEmpty').classList.add('hidden');
}

/* -------------------------------------------------------
   FILTERING & SEARCHING
------------------------------------------------------- */

function applyFilters() {
  const search   = document.getElementById('searchInput').value.toLowerCase().trim();
  const typeFilter      = document.getElementById('typeFilter').value.toLowerCase();
  const priorityFilter  = document.getElementById('priorityFilter').value;
  const minDelinquent   = parseFloat(document.getElementById('minDelinquent').value) || 0;

  AppState.filtered = AppState.properties.filter(p => {
    // Text search across key fields
    if (search) {
      const searchable = [
        p.ownerName, p.situsAddress, p.mailingAddress, p.parcelNumber, p.propertyType,
      ].join(' ').toLowerCase();
      if (!searchable.includes(search)) return false;
    }

    // Property type filter
    if (typeFilter && !p.propertyType?.toLowerCase().includes(typeFilter)) return false;

    // Priority filter
    if (priorityFilter === 'high'   && p.dealScore <  70) return false;
    if (priorityFilter === 'medium' && (p.dealScore < 40 || p.dealScore >= 70)) return false;
    if (priorityFilter === 'low'    && p.dealScore >= 40) return false;

    // Min delinquent
    if (minDelinquent && p.delinquentAmount < minDelinquent) return false;

    return true;
  });

  AppState.currentPage = 1;
  renderTable();

  // Filter summary
  const summary = document.getElementById('filterSummary');
  const clearBtn = document.getElementById('clearFiltersBtn');
  const isFiltered = search || typeFilter || priorityFilter || minDelinquent;

  summary.textContent = isFiltered
    ? `Showing ${AppState.filtered.length} of ${AppState.properties.length} properties`
    : `Showing all ${AppState.properties.length} properties`;

  clearBtn.classList.toggle('hidden', !isFiltered);
}

function clearFilters() {
  document.getElementById('searchInput').value    = '';
  document.getElementById('typeFilter').value     = '';
  document.getElementById('priorityFilter').value = '';
  document.getElementById('minDelinquent').value  = '';
  applyFilters();
}

/* -------------------------------------------------------
   SORTING
------------------------------------------------------- */

function sortTable(column) {
  if (AppState.sortColumn === column) {
    AppState.sortDirection = AppState.sortDirection === 'asc' ? 'desc' : 'asc';
  } else {
    AppState.sortColumn    = column;
    AppState.sortDirection = 'desc';
  }

  // Update sort icons
  document.querySelectorAll('.sort-icon').forEach(el => {
    el.textContent = '↕';
    el.classList.remove('asc', 'desc');
  });
  const activeIcon = document.querySelector(`.sort-icon[data-col="${column}"]`);
  if (activeIcon) {
    activeIcon.textContent = AppState.sortDirection === 'asc' ? '↑' : '↓';
    activeIcon.classList.add(AppState.sortDirection);
  }

  // Sort filtered array
  AppState.filtered.sort((a, b) => {
    let av = a[column], bv = b[column];
    if (typeof av === 'string') av = av.toLowerCase();
    if (typeof bv === 'string') bv = bv.toLowerCase();
    if (av < bv) return AppState.sortDirection === 'asc' ? -1 : 1;
    if (av > bv) return AppState.sortDirection === 'asc' ?  1 : -1;
    return 0;
  });

  AppState.currentPage = 1;
  renderTable();
}

/* -------------------------------------------------------
   TABLE RENDERING
------------------------------------------------------- */

function renderTable() {
  const tbody = document.getElementById('tableBody');
  if (!tbody) return;

  const { filtered, currentPage, rowsPerPage } = AppState;
  const start = (currentPage - 1) * rowsPerPage;
  const page  = filtered.slice(start, start + rowsPerPage);

  if (!page.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" class="text-center py-12 text-bp-muted">
          No properties match your filters.
        </td>
      </tr>`;
    renderPagination(0, 0);
    return;
  }

  tbody.innerHTML = page.map(p => {
    const priority = getPriorityLabel(p.dealScore);
    return `
      <tr class="hover:bg-blue-950 hover:bg-opacity-20 transition-colors cursor-pointer"
          onclick="openModal('${escapeHtml(p.id)}')">
        <td class="px-5 py-4 text-white font-medium text-sm max-w-[180px]">
          <div class="truncate" title="${escapeHtml(p.ownerName)}">${escapeHtml(p.ownerName || '—')}</div>
        </td>
        <td class="px-5 py-4 text-bp-muted text-sm max-w-[200px]">
          <div class="truncate" title="${escapeHtml(p.situsAddress)}">${escapeHtml(p.situsAddress || '—')}</div>
        </td>
        <td class="px-5 py-4 text-bp-muted font-mono text-xs">${escapeHtml(p.parcelNumber || '—')}</td>
        <td class="px-5 py-4 text-white text-sm">${formatCurrency(p.assessedValue)}</td>
        <td class="px-5 py-4 font-medium text-sm">
          <span class="text-bp-red">${formatCurrency(p.delinquentAmount)}</span>
        </td>
        <td class="px-5 py-4 text-center">
          <span class="inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
            p.yearsDelinquent >= 5 ? 'text-bp-red bg-red-950 bg-opacity-50' :
            p.yearsDelinquent >= 3 ? 'text-bp-gold bg-yellow-950 bg-opacity-50' :
            'text-bp-muted'
          }">${p.yearsDelinquent || 0}</span>
        </td>
        <td class="px-5 py-4 text-bp-muted text-xs">${escapeHtml(p.propertyType || '—')}</td>
        <td class="px-5 py-4">
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold ${priority.cssClass}">
            ${p.dealScore || 0}
          </span>
        </td>
        <td class="px-5 py-4">
          <button class="text-bp-blue hover:text-white text-xs font-medium transition-colors whitespace-nowrap">
            View →
          </button>
        </td>
      </tr>`;
  }).join('');

  renderPagination(filtered.length, rowsPerPage);
}

/* -------------------------------------------------------
   PAGINATION
------------------------------------------------------- */

function renderPagination(total, perPage) {
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const current    = AppState.currentPage;

  document.getElementById('paginationInfo').textContent =
    `Page ${current} of ${totalPages} (${total.toLocaleString()} records)`;

  // Prev / next button states
  document.getElementById('prevBtn').disabled = current <= 1;
  document.getElementById('nextBtn').disabled = current >= totalPages;

  // Page number buttons (show up to 7)
  const pageNums = document.getElementById('pageNumbers');
  const pages    = getPaginationRange(current, totalPages, 7);

  pageNums.innerHTML = pages.map(p => {
    if (p === '...') {
      return `<span class="px-2 py-2 text-bp-muted text-sm">…</span>`;
    }
    return `
      <button onclick="goToPage(${p})"
              class="w-8 h-8 rounded-lg text-sm font-medium transition-colors ${
                p === current
                  ? 'bg-bp-blue text-white'
                  : 'text-bp-muted hover:text-white border border-bp-border hover:border-bp-blue'
              }">
        ${p}
      </button>`;
  }).join('');
}

/** Generate compact page range with ellipsis */
function getPaginationRange(current, total, maxVisible = 7) {
  if (total <= maxVisible) return Array.from({ length: total }, (_, i) => i + 1);

  const half   = Math.floor(maxVisible / 2);
  let start    = Math.max(1, current - half);
  let end      = Math.min(total, start + maxVisible - 1);
  if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);

  const range = [];
  if (start > 1) { range.push(1); if (start > 2) range.push('...'); }
  for (let i = start; i <= end; i++) range.push(i);
  if (end < total) { if (end < total - 1) range.push('...'); range.push(total); }
  return range;
}

function prevPage() {
  if (AppState.currentPage > 1) { AppState.currentPage--; renderTable(); scrollToTable(); }
}

function nextPage() {
  const totalPages = Math.ceil(AppState.filtered.length / AppState.rowsPerPage);
  if (AppState.currentPage < totalPages) { AppState.currentPage++; renderTable(); scrollToTable(); }
}

function goToPage(n) {
  AppState.currentPage = n;
  renderTable();
  scrollToTable();
}

function scrollToTable() {
  document.getElementById('table').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* -------------------------------------------------------
   PROPERTY DETAIL MODAL
------------------------------------------------------- */

async function openModal(propertyId) {
  let property = AppState.properties.find(p => p.id === propertyId);
  if (!property) {
    // Try DB
    try { property = await db.getProperty(propertyId); } catch {}
  }
  if (!property) return;

  AppState.activeModal = property;

  const priority = getPriorityLabel(property.dealScore);

  // Header
  document.getElementById('modalPriority').textContent  = priority.label + ' Priority';
  document.getElementById('modalPriority').className    =
    `px-2 py-0.5 rounded-full text-xs font-semibold ${priority.priorityClass}`;
  document.getElementById('modalParcel').textContent    = property.parcelNumber || 'No parcel #';
  document.getElementById('modalOwner').textContent     = property.ownerName    || 'Unknown Owner';
  document.getElementById('modalAddress').textContent   = property.situsAddress || 'No address';

  // Metrics
  document.getElementById('modalScore').textContent     = property.dealScore ?? '—';
  document.getElementById('modalScore').className       =
    `text-2xl font-black ${priority.cssClass.includes('high') ? 'text-bp-green' : priority.cssClass.includes('medium') ? 'text-bp-gold' : 'text-bp-muted'}`;
  document.getElementById('modalDelinquent').textContent = formatCurrency(property.delinquentAmount);
  document.getElementById('modalYears').textContent     = `${property.yearsDelinquent || 0} yr${property.yearsDelinquent !== 1 ? 's' : ''}`;

  // Core detail rows
  const details = [
    { label: 'Mailing Address',   value: property.mailingAddress  || '—' },
    { label: 'Property Type',     value: property.propertyType    || '—' },
    { label: 'Assessed Value',    value: formatCurrency(property.assessedValue)  },
    { label: 'Annual Levy',       value: property.levy ? formatCurrency(property.levy) : '—' },
    { label: 'Acreage',           value: property.acreage ? `${property.acreage} acres` : '—' },
    { label: 'Sq Ft',             value: property.sqft ? property.sqft.toLocaleString() + ' sf' : '—' },
    { label: 'Year Built',        value: property.yearBuilt && property.yearBuilt !== '0' ? property.yearBuilt : '—' },
    { label: 'Account Number',    value: property.parcelNumber    || '—' },
  ];

  document.getElementById('modalDetails').innerHTML = details.map(d => `
    <div class="detail-row">
      <span class="detail-label">${d.label}</span>
      <span class="detail-value">${escapeHtml(String(d.value))}</span>
    </div>`).join('');

  // Wise County / Texas extras
  const extrasGrid = document.getElementById('modalExtrasGrid');
  const extrasSection = document.getElementById('modalExtras');
  const extras = [];

  if (property.legalDesc)  extras.push({ label: 'Legal Description',      value: property.legalDesc });
  if (property.sptbCode)   extras.push({ label: 'SPTB Code',               value: property.sptbCode });
  if (property.rollCode)   extras.push({ label: 'Roll Code',               value: property.rollCode });
  if (property.taxUnits)   extras.push({ label: 'Tax Units',               value: property.taxUnits });
  if (property.exemptions) extras.push({ label: 'Exemption Codes',         value: property.exemptions });
  if (property.apprDistNum) extras.push({ label: 'Appraisal District #',   value: property.apprDistNum });

  if (extras.length) {
    extrasGrid.innerHTML = extras.map(d => `
      <div class="detail-row">
        <span class="detail-label">${d.label}</span>
        <span class="detail-value">${escapeHtml(String(d.value))}</span>
      </div>`).join('');
    extrasSection.classList.remove('hidden');
  } else {
    extrasSection.classList.add('hidden');
  }

  // Google Maps link — prefer situs address + "Wise County TX" for better results
  const mapsAddr = property.situsAddress
    ? `${property.situsAddress}, Wise County, TX`
    : property.ownerName || '';
  document.getElementById('modalMapsLink').href =
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsAddr)}`;

  // Show modal
  document.getElementById('propertyModal').classList.remove('hidden');
  document.getElementById('propertyModal').classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  document.getElementById('propertyModal').classList.add('hidden');
  document.getElementById('propertyModal').classList.remove('open');
  document.body.style.overflow = '';
  AppState.activeModal = null;
}

function exportSingleProperty() {
  if (!AppState.activeModal) return;
  exportToCSV([AppState.activeModal], `bridgepoint-${AppState.activeModal.id}.csv`);
}

/* -------------------------------------------------------
   GLOBAL EXPORT & CLEAR
------------------------------------------------------- */

/** Called by the Export CSV button in the navbar/dashboard. */
function exportToCSV(propertiesArg, filenameArg) {
  const props = propertiesArg || AppState.filtered;
  const fname = filenameArg  || 'bridgepoint-ai-properties.csv';
  if (window._exportToCSV) {
    window._exportToCSV(props, fname);
  } else {
    showToast('Export function not ready.', 'error');
  }
}

async function clearAllData() {
  if (!AppState.properties.length) {
    showToast('No data to clear.', 'info');
    return;
  }

  if (!confirm('Clear all imported properties? This cannot be undone.')) return;

  try {
    await db.clearAll();
  } catch {}

  AppState.properties  = [];
  AppState.filtered    = [];
  AppState.currentPage = 1;

  // Reset UI
  document.getElementById('statTotal').textContent       = '—';
  document.getElementById('statDelinquent').textContent  = '—';
  document.getElementById('statAvgYears').textContent    = '—';
  document.getElementById('statHighPriority').textContent = '—';
  document.getElementById('statTotalSub').textContent       = 'Import a file to begin';
  document.getElementById('statDelinquentSub').textContent  = 'Across all properties';
  document.getElementById('statAvgYearsSub').textContent    = 'Average hold period';
  document.getElementById('statHighPrioritySub').textContent = 'Score ≥ 70 threshold';
  document.getElementById('emptyDashboard').classList.remove('hidden');
  document.getElementById('tableControls').classList.add('hidden');
  document.getElementById('propertyTable').classList.add('hidden');
  document.getElementById('tableEmpty').classList.remove('hidden');
  document.getElementById('analyticsEmpty').classList.remove('hidden');
  document.getElementById('analyticsContent').classList.add('hidden');

  showToast('All data cleared.', 'info');
}

/* -------------------------------------------------------
   TOAST NOTIFICATIONS
------------------------------------------------------- */

/**
 * Show a toast notification.
 * @param {string} message
 * @param {'success'|'error'|'info'} type
 * @param {number} duration  ms
 */
function showToast(message, type = 'info', duration = 4000) {
  const icons = {
    success: `<svg class="w-5 h-5 toast-icon-success" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>`,
    error:   `<svg class="w-5 h-5 toast-icon-error"   fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>`,
    info:    `<svg class="w-5 h-5 toast-icon-info"    fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`,
  };

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    ${icons[type] || icons.info}
    <span class="text-gray-200 flex-1">${escapeHtml(message)}</span>
    <button onclick="this.parentElement.remove()" class="text-bp-muted hover:text-white ml-2 flex-shrink-0">
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
      </svg>
    </button>`;

  document.getElementById('toastContainer').appendChild(toast);
  setTimeout(() => toast.remove(), duration);
}

/* -------------------------------------------------------
   UTILITY
------------------------------------------------------- */

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// analytics.js sets window._exportToCSV on load.
// Fallback: if it didn't load, define a simple version.
window.addEventListener('load', () => {
  if (!window._exportToCSV) {
    window._exportToCSV = function(properties, filename = 'bridgepoint-ai-properties.csv') {
      if (!properties?.length) { showToast('No data to export.', 'error'); return; }
      const cols = ['id','ownerName','situsAddress','mailingAddress','parcelNumber',
                    'propertyType','assessedValue','delinquentAmount','yearsDelinquent','acreage','dealScore'];
      const header = cols.map(c => `"${c}"`).join(',');
      const rows   = properties.map(p => cols.map(c => `"${String(p[c]??'').replace(/"/g,'""')}"`).join(','));
      const csv    = [header,...rows].join('\n');
      const url    = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8;'}));
      const a      = Object.assign(document.createElement('a'), {href:url, download:filename});
      a.click(); URL.revokeObjectURL(url);
      showToast(`Exported ${properties.length} records.`, 'success');
    };
  }
});
