/**
 * Frontend Application Logic
 *
 * Supports two modes:
 * - Single audit: one URL → full detailed results
 * - Comparison: 2-5 URLs → side-by-side comparison view
 *
 * The mode is determined by how many URL inputs the user fills in.
 */

// --- DOM Element References ---
const form = document.getElementById('audit-form');
const urlInputsContainer = document.getElementById('url-inputs');
const addUrlBtn = document.getElementById('add-url-btn');
const runBtn = document.getElementById('run-btn');
const spinner = document.getElementById('spinner');
const spinnerText = document.getElementById('spinner-text');
const errorDiv = document.getElementById('error');
const resultsDiv = document.getElementById('results');
const comparisonDiv = document.getElementById('comparison');
const appContainer = document.getElementById('app-container');

const MAX_URLS = 5;

// --- Collapsible section toggle (event delegation) ---
document.addEventListener('click', (e) => {
  const header = e.target.closest('.collapsible-header');
  if (!header) return;

  const targetId = header.getAttribute('data-target');
  const body = document.getElementById(targetId);
  if (!body) return;

  const isExpanded = header.getAttribute('aria-expanded') === 'true';
  header.setAttribute('aria-expanded', !isExpanded);

  if (isExpanded) {
    body.classList.add('hidden');
    header.classList.add('collapsed');
    header.querySelector('.collapsible-icon').innerHTML = '&#9654;';
  } else {
    body.classList.remove('hidden');
    header.classList.remove('collapsed');
    header.querySelector('.collapsible-icon').innerHTML = '&#9660;';
  }
});

// ================================================================
// URL Input Management
// ================================================================

/** Add a new URL input row to the form */
addUrlBtn.addEventListener('click', () => {
  const rows = urlInputsContainer.querySelectorAll('.url-row');
  if (rows.length >= MAX_URLS) return;

  const row = document.createElement('div');
  row.className = 'url-row';
  row.innerHTML =
    '<input type="url" class="url-field" placeholder="https://example.com" required autocomplete="url">' +
    '<button type="button" class="btn-remove-url" title="Remove">&times;</button>';
  urlInputsContainer.appendChild(row);

  // Focus the new input
  row.querySelector('.url-field').focus();
  updateAddBtnState();
});

/** Remove a URL input row (event delegation) */
urlInputsContainer.addEventListener('click', (e) => {
  if (!e.target.closest('.btn-remove-url')) return;
  e.target.closest('.url-row').remove();
  updateAddBtnState();
});

/** Disable the "Add URL" button once we hit the max */
function updateAddBtnState() {
  const count = urlInputsContainer.querySelectorAll('.url-row').length;
  addUrlBtn.disabled = count >= MAX_URLS;
}

/** Get all non-empty URL values from the form */
function getUrls() {
  const fields = urlInputsContainer.querySelectorAll('.url-field');
  const urls = [];
  fields.forEach(f => {
    const val = f.value.trim();
    if (val) urls.push(val);
  });
  return urls;
}

// ================================================================
// Form Submission
// ================================================================

form.addEventListener('submit', async (e) => {
  e.preventDefault();

  const urls = getUrls();
  if (urls.length === 0) return;

  // Reset UI
  setLoadingState(true);
  hideElement(errorDiv);
  hideElement(resultsDiv);
  hideElement(comparisonDiv);
  appContainer.classList.remove('wide');

  try {
    if (urls.length === 1) {
      // --- Single audit mode ---
      spinnerText.textContent = 'Running audit... This may take a few seconds.';
      const response = await fetch('/api/run-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urls[0] })
      });
      const data = await response.json();

      if (!response.ok || !data.success) {
        showError(data.error || 'An unexpected error occurred.');
        return;
      }
      renderSingleResults(data);

    } else {
      // --- Comparison mode ---
      spinnerText.textContent = 'Running ' + urls.length + ' audits in parallel... This may take a moment.';
      appContainer.classList.add('wide');

      const response = await fetch('/api/run-audit-multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls })
      });
      const data = await response.json();

      if (!response.ok || !data.success) {
        showError(data.error || 'An unexpected error occurred.');
        return;
      }
      renderComparison(data.results);
    }
  } catch (err) {
    showError('Failed to connect to the audit server. Is the server running?');
  } finally {
    setLoadingState(false);
  }
});

// ================================================================
// Single Result Renderer (existing behavior, now builds HTML dynamically)
// ================================================================

function renderSingleResults(data) {
  resultsDiv.innerHTML = '';

  // Summary card
  resultsDiv.appendChild(buildSummaryCard(data));

  // Audit panels
  const audits = [
    { id: 'accessibility', label: 'Accessibility Audit', checks: data.accessibility, open: false },
    { id: 'seo', label: 'SEO Audit', checks: data.seo, open: false },
    { id: 'security', label: 'Security Headers Audit', checks: data.security, open: false },
  ];
  for (const audit of audits) {
    if (audit.checks) {
      resultsDiv.appendChild(buildCollapsibleAuditCard(audit.id, audit.label, audit.checks, audit.open));
    }
  }

  // Network
  if (data.network) {
    resultsDiv.appendChild(buildNetworkCard(data.network));
  }

  // Screenshot
  if (data.screenshotPath) {
    resultsDiv.appendChild(buildScreenshotCard(data.screenshotPath, data.url));
  }

  showElement(resultsDiv);
}

/** Build the summary card with URL, HTTP status, page title */
function buildSummaryCard(data) {
  const card = el('div', 'result-card');
  card.innerHTML =
    '<div class="result-row">' +
      '<span class="result-label">URL</span>' +
      '<span class="result-value"><a href="' + escapeHtml(data.url) + '" target="_blank" rel="noopener noreferrer" class="url-link">' + escapeHtml(data.url) + '</a></span>' +
    '</div>' +
    '<div class="result-row">' +
      '<span class="result-label">HTTP Status</span>' +
      '<span class="result-value status-badge ' + getStatusClass(data.httpStatus) + '">' + data.httpStatus + '</span>' +
    '</div>' +
    '<div class="result-row">' +
      '<span class="result-label">Page Title</span>' +
      '<span class="result-value">' + escapeHtml(data.pageTitle || '(no title)') + '</span>' +
    '</div>';
  return card;
}

/** Build a collapsible audit card with check list and score badge */
function buildCollapsibleAuditCard(id, label, checks, open) {
  const uid = id + '-' + Date.now();
  const card = el('div', 'collapsible-card');

  const score = computeScore(checks);
  const arrowChar = open ? '&#9660;' : '&#9654;';
  const collapsedClass = open ? '' : ' collapsed';
  const hiddenClass = open ? '' : ' hidden';

  // Dynamic left border color based on score
  const borderColorMap = { 'score-good': '#34d399', 'score-moderate': '#fbbf24', 'score-poor': '#f87171' };
  card.style.borderLeftColor = borderColorMap[score.cls] || '#818cf8';

  card.innerHTML =
    '<button class="collapsible-header' + collapsedClass + '" aria-expanded="' + open + '" data-target="' + uid + '">' +
      '<span class="collapsible-title">' +
        '<span class="collapsible-icon">' + arrowChar + '</span>' +
        escapeHtml(label) +
      '</span>' +
      '<span class="audit-score ' + score.cls + '">' + score.text + '</span>' +
    '</button>' +
    '<div id="' + uid + '" class="collapsible-body' + hiddenClass + '">' +
      '<ul class="audit-list">' + checks.map(buildCheckLi).join('') + '</ul>' +
    '</div>';

  return card;
}

/** Build a single check list item HTML string */
function buildCheckLi(item) {
  const icons = { pass: '\u2713', warn: '!', fail: '\u2717' };
  return '<li>' +
    '<span class="audit-status-icon status-' + item.status + '">' + (icons[item.status] || '?') + '</span>' +
    '<div class="audit-detail">' +
      '<span class="audit-check-name">' + escapeHtml(item.check) + '</span>' +
      '<span class="audit-message">' + escapeHtml(item.message) + '</span>' +
    '</div>' +
  '</li>';
}

/** Compute score text and CSS class from checks array */
function computeScore(checks) {
  const total = checks.length;
  const passed = checks.filter(c => c.status === 'pass').length;
  const failed = checks.filter(c => c.status === 'fail').length;
  let cls = 'score-good';
  if (failed > 0 && (passed / total) >= 0.5) cls = 'score-moderate';
  if (failed > 0 && (passed / total) < 0.5) cls = 'score-poor';
  return { text: passed + '/' + total + ' passed', cls, passed, total };
}

/** Build the network performance card */
function buildNetworkCard(network) {
  const card = el('div', 'result-card');
  card.innerHTML = '<h3>Network Performance</h3>';

  // Summary metrics
  const summary = el('div', 'network-summary');
  summary.appendChild(createMetricCard(network.totalRequests, 'Requests', ''));
  summary.appendChild(createMetricCard(formatBytes(network.totalSizeBytes), 'Transfer Size', ''));
  const timeClass = network.totalLoadTimeMs < 1000 ? 'metric-fast'
    : network.totalLoadTimeMs < 3000 ? 'metric-moderate' : 'metric-slow';
  summary.appendChild(createMetricCard(formatTime(network.totalLoadTimeMs), 'Load Time', timeClass));
  card.appendChild(summary);

  // By type table
  const types = Object.entries(network.byType || {}).sort((a, b) => b[1].count - a[1].count);
  if (types.length > 0) {
    card.appendChild(elHtml('h4', 'subsection-title', 'By Resource Type'));
    let tableHtml = '<table class="network-table"><thead><tr><th>Type</th><th>Count</th><th>Size</th><th>Avg Time</th></tr></thead><tbody>';
    for (const [type, info] of types) {
      tableHtml += '<tr><td>' + escapeHtml(type) + '</td><td>' + info.count + '</td><td>' + formatBytes(info.sizeBytes) + '</td><td>' + formatTime(info.avgTimeMs) + '</td></tr>';
    }
    tableHtml += '</tbody></table>';
    const wrapper = el('div');
    wrapper.innerHTML = tableHtml;
    card.appendChild(wrapper);
  }

  // Slowest resources
  if (network.slowestResources && network.slowestResources.length > 0) {
    card.appendChild(elHtml('h4', 'subsection-title', 'Slowest Resources'));
    const maxTime = network.slowestResources[0].timeMs || 1;
    let sTableHtml = '<table class="network-table"><thead><tr><th>Resource</th><th>Type</th><th>Size</th><th>Time</th></tr></thead><tbody>';
    for (const res of network.slowestResources) {
      const barWidth = Math.max(4, Math.round((res.timeMs / maxTime) * 60));
      const barClass = res.timeMs < 200 ? 'bar-fast' : res.timeMs < 1000 ? 'bar-moderate' : 'bar-slow';
      sTableHtml += '<tr>' +
        '<td class="resource-url" title="' + escapeHtml(res.url) + '">' + escapeHtml(res.shortUrl || res.url) + '</td>' +
        '<td>' + escapeHtml(res.type || 'other') + '</td>' +
        '<td>' + formatBytes(res.sizeBytes) + '</td>' +
        '<td class="time-bar-cell"><span class="time-bar ' + barClass + '" style="width:' + barWidth + 'px"></span>' + formatTime(res.timeMs) + '</td>' +
        '</tr>';
    }
    sTableHtml += '</tbody></table>';
    const sWrapper = el('div');
    sWrapper.innerHTML = sTableHtml;
    card.appendChild(sWrapper);
  }

  return card;
}

/** Build a screenshot card */
function buildScreenshotCard(screenshotPath, url) {
  const card = el('div', 'result-card');
  card.innerHTML =
    '<h3>Page Screenshot</h3>' +
    '<div class="screenshot-wrapper">' +
      '<img src="' + escapeHtml(screenshotPath) + '" alt="Screenshot of ' + escapeHtml(url) + '" />' +
    '</div>';
  return card;
}

// ================================================================
// Comparison Renderer
// ================================================================

function renderComparison(results) {
  comparisonDiv.innerHTML = '';
  comparisonDiv.appendChild(elHtml('h2', '', 'Comparison Results'));

  const count = results.length;
  const colsClass = 'cols-' + count;

  // --- 1. Score Overview Cards (one per site) ---
  const overview = el('div', 'compare-overview ' + colsClass);
  for (const data of results) {
    if (!data.success) {
      const errCard = el('div', 'compare-site-card compare-site-error');
      errCard.innerHTML =
        '<a href="' + escapeHtml(data.url) + '" target="_blank" rel="noopener noreferrer" class="compare-site-url">' + escapeHtml(data.url) + '</a>' +
        '<p>Audit failed: ' + escapeHtml(data.error || 'Unknown error') + '</p>';
      overview.appendChild(errCard);
      continue;
    }

    const card = el('div', 'compare-site-card');
    const a11y = computeScore(data.accessibility || []);
    const seo = computeScore(data.seo || []);
    const sec = computeScore(data.security || []);

    card.innerHTML =
      '<a href="' + escapeHtml(data.url) + '" target="_blank" rel="noopener noreferrer" class="compare-site-url">' + escapeHtml(data.url) + '</a>' +
      '<div class="compare-site-title">' + escapeHtml(data.pageTitle || '(no title)') + '</div>' +
      '<div class="compare-scores">' +
        buildCompareScoreItem('Status', data.httpStatus, getStatusClass(data.httpStatus)) +
        buildCompareScoreItem('A11y', a11y.passed + '/' + a11y.total, a11y.cls) +
        buildCompareScoreItem('SEO', seo.passed + '/' + seo.total, seo.cls) +
        buildCompareScoreItem('Security', sec.passed + '/' + sec.total, sec.cls) +
      '</div>';
    overview.appendChild(card);
  }
  comparisonDiv.appendChild(overview);

  // --- 2. Side-by-side audit comparison tables ---
  const auditTypes = [
    { key: 'accessibility', label: 'Accessibility Audit', open: false },
    { key: 'seo', label: 'SEO Audit', open: false },
    { key: 'security', label: 'Security Headers Audit', open: false },
  ];

  for (const audit of auditTypes) {
    comparisonDiv.appendChild(buildComparisonAuditTable(audit.key, audit.label, results, audit.open));
  }

  // --- 3. Network comparison ---
  comparisonDiv.appendChild(buildNetworkComparison(results, colsClass));

  // --- 4. Screenshots side-by-side ---
  comparisonDiv.appendChild(buildScreenshotComparison(results, colsClass));

  showElement(comparisonDiv);
}

/** Build a small score item for the overview card */
function buildCompareScoreItem(label, value, cls) {
  // Map audit score classes to score value colors
  const colorMap = {
    'score-good': '#6ee7b7', 'score-moderate': '#fcd34d', 'score-poor': '#fca5a5',
    'status-2xx': '#6ee7b7', 'status-3xx': '#fcd34d', 'status-4xx': '#fca5a5', 'status-5xx': '#fca5a5'
  };
  const color = colorMap[cls] || '#1a1a2e';
  return '<div class="compare-score-item">' +
    '<span class="compare-score-value" style="color:' + color + '">' + value + '</span>' +
    '<span class="compare-score-label">' + label + '</span>' +
  '</div>';
}

/**
 * Build a collapsible comparison table for one audit type.
 * Rows = check names, columns = sites, cells = status icon + message.
 */
function buildComparisonAuditTable(auditKey, label, results, open) {
  // Collect all unique check names across all results (preserving order)
  const checkNames = [];
  const seen = new Set();
  for (const data of results) {
    if (!data.success || !data[auditKey]) continue;
    for (const item of data[auditKey]) {
      if (!seen.has(item.check)) {
        seen.add(item.check);
        checkNames.push(item.check);
      }
    }
  }

  // Build check lookup per result: { checkName: item }
  const lookups = results.map(data => {
    const map = {};
    if (data.success && data[auditKey]) {
      for (const item of data[auditKey]) {
        map[item.check] = item;
      }
    }
    return map;
  });

  // Compute overall scores for each site for this audit
  const scores = results.map(data => {
    if (!data.success || !data[auditKey]) return null;
    return computeScore(data[auditKey]);
  });

  // Build a combined score text
  const scoreText = scores.map((s, i) => {
    if (!s) return 'N/A';
    return s.passed + '/' + s.total;
  }).join(' vs ');

  // Best combined score class
  const worstCls = scores.reduce((cls, s) => {
    if (!s) return 'score-poor';
    if (s.cls === 'score-poor') return 'score-poor';
    if (s.cls === 'score-moderate' && cls !== 'score-poor') return 'score-moderate';
    return cls;
  }, 'score-good');

  const uid = auditKey + '-cmp-' + Date.now();
  const card = el('div', 'collapsible-card');
  const arrowChar = open ? '&#9660;' : '&#9654;';
  const collapsedClass = open ? '' : ' collapsed';
  const hiddenClass = open ? '' : ' hidden';

  // Dynamic left border color based on worst score across sites
  const borderColorMap = { 'score-good': '#34d399', 'score-moderate': '#fbbf24', 'score-poor': '#f87171' };
  card.style.borderLeftColor = borderColorMap[worstCls] || '#818cf8';

  // Header
  let html = '<button class="collapsible-header' + collapsedClass + '" aria-expanded="' + open + '" data-target="' + uid + '">' +
    '<span class="collapsible-title"><span class="collapsible-icon">' + arrowChar + '</span>' + escapeHtml(label) + '</span>' +
    '<span class="audit-score ' + worstCls + '">' + escapeHtml(scoreText) + '</span>' +
  '</button>';

  // Table body
  html += '<div id="' + uid + '" class="collapsible-body' + hiddenClass + '">';
  html += '<table class="compare-table"><thead><tr><th>Check</th>';
  // Column headers: short site labels
  for (const data of results) {
    const shortUrl = shortenUrl(data.url);
    html += '<th title="' + escapeHtml(data.url) + '">' + escapeHtml(shortUrl) + '</th>';
  }
  html += '</tr></thead><tbody>';

  const icons = { pass: '\u2713', warn: '!', fail: '\u2717' };

  for (const checkName of checkNames) {
    html += '<tr><td class="check-name-col">' + escapeHtml(checkName) + '</td>';
    for (let i = 0; i < results.length; i++) {
      const item = lookups[i][checkName];
      if (!item) {
        html += '<td><span class="compare-cell"><span class="audit-status-icon" style="background:#f3f4f6;color:#9ca3af">-</span></span></td>';
      } else {
        html += '<td><div class="compare-cell">' +
          '<span class="audit-status-icon status-' + item.status + '">' + (icons[item.status] || '?') + '</span>' +
          '<span class="compare-cell-msg">' + escapeHtml(item.message) + '</span>' +
        '</div></td>';
      }
    }
    html += '</tr>';
  }

  html += '</tbody></table></div>';
  card.innerHTML = html;
  return card;
}

/** Build side-by-side network comparison */
function buildNetworkComparison(results, colsClass) {
  const section = el('div', 'result-card');
  section.innerHTML = '<h3>Network Performance Comparison</h3>';

  const grid = el('div', 'compare-network-grid ' + colsClass);

  for (const data of results) {
    const col = el('div', 'compare-network-col');

    if (!data.success || !data.network) {
      col.innerHTML = '<div class="compare-network-label">' + escapeHtml(data.url) + '</div><p style="color:#991b1b">N/A</p>';
      grid.appendChild(col);
      continue;
    }

    const n = data.network;
    const timeClass = n.totalLoadTimeMs < 1000 ? 'metric-fast'
      : n.totalLoadTimeMs < 3000 ? 'metric-moderate' : 'metric-slow';

    col.innerHTML = '<div class="compare-network-label">' + escapeHtml(shortenUrl(data.url)) + '</div>';

    const summary = el('div', 'network-summary');
    summary.appendChild(createMetricCard(n.totalRequests, 'Requests', ''));
    summary.appendChild(createMetricCard(formatBytes(n.totalSizeBytes), 'Size', ''));
    summary.appendChild(createMetricCard(formatTime(n.totalLoadTimeMs), 'Load', timeClass));
    col.appendChild(summary);

    grid.appendChild(col);
  }

  section.appendChild(grid);
  return section;
}

/** Build side-by-side screenshot comparison */
function buildScreenshotComparison(results, colsClass) {
  const section = el('div', 'result-card');
  section.innerHTML = '<h3>Screenshots</h3>';

  const grid = el('div', 'compare-screenshots ' + colsClass);

  for (const data of results) {
    const col = el('div', 'compare-screenshot-col');
    col.innerHTML = '<div class="compare-screenshot-label">' + escapeHtml(shortenUrl(data.url)) + '</div>';

    if (data.success && data.screenshotPath) {
      col.innerHTML += '<div class="screenshot-wrapper"><img src="' + escapeHtml(data.screenshotPath) + '" alt="Screenshot of ' + escapeHtml(data.url) + '" /></div>';
    } else {
      col.innerHTML += '<div style="padding:20px;color:#991b1b;text-align:center">No screenshot available</div>';
    }

    grid.appendChild(col);
  }

  section.appendChild(grid);
  return section;
}

// ================================================================
// Utility Functions
// ================================================================

/** Create a DOM element with optional className */
function el(tag, className) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}

/** Create a DOM element with text content */
function elHtml(tag, className, text) {
  const e = el(tag, className);
  e.textContent = text;
  return e;
}

/** Create a summary metric card element */
function createMetricCard(value, label, extraClass) {
  const card = el('div', 'metric-card ' + extraClass);
  card.innerHTML =
    '<span class="metric-value">' + value + '</span>' +
    '<span class="metric-label">' + label + '</span>';
  return card;
}

/** Shorten a URL to just the hostname for column headers */
function shortenUrl(url) {
  if (!url) return '?';
  try {
    const u = new URL(url);
    return u.hostname;
  } catch {
    return url.substring(0, 30);
  }
}

/** Format bytes into a human-readable string */
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

/** Format milliseconds into a readable string */
function formatTime(ms) {
  if (ms === null || ms === undefined) return 'N/A';
  if (ms < 1000) return Math.round(ms) + ' ms';
  return (ms / 1000).toFixed(2) + ' s';
}

/** Escape HTML special characters to prevent XSS */
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}

/** Return CSS class for HTTP status badge */
function getStatusClass(status) {
  if (status >= 200 && status < 300) return 'status-2xx';
  if (status >= 300 && status < 400) return 'status-3xx';
  if (status >= 400 && status < 500) return 'status-4xx';
  return 'status-5xx';
}

/** Display error message */
function showError(message) {
  errorDiv.textContent = message;
  showElement(errorDiv);
}

/** Toggle loading state */
function setLoadingState(loading) {
  if (loading) {
    showElement(spinner);
    runBtn.disabled = true;
    runBtn.textContent = 'Running...';
    addUrlBtn.disabled = true;
  } else {
    hideElement(spinner);
    runBtn.disabled = false;
    runBtn.textContent = 'Run Audit';
    updateAddBtnState();
  }
}

function showElement(e) { e.classList.remove('hidden'); }
function hideElement(e) { e.classList.add('hidden'); }
