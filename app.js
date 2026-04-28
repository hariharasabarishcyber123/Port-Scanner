'use strict';

const $ = (id) => document.getElementById(id);

let eventSource = null;
let allResults = [];
let currentFilter = 'all';
let openCount = 0;
let closedCount = 0;
let aborted = false;
let resolveTimer = null;

// --- DOM refs ---
const form = $('scanForm');
const scanBtn = $('scanBtn');
const stopBtn = $('stopBtn');
const exportBtn = $('exportBtn');
const btnText = scanBtn.querySelector('.btn-text');
const btnLoader = scanBtn.querySelector('.btn-loader');
const targetInput = $('target');
const resolvedLabel = $('resolvedIP');
const progressSection = $('progressSection');
const resultsSection = $('resultsSection');
const summarySection = $('summarySection');
const resultsBody = $('resultsBody');
const progressBar = $('progressBar');
const progressPct = $('progressPct');
const statScanned = $('statScanned');
const statOpen = $('statOpen');
const statClosed = $('statClosed');
const statTime = $('statTime');
const scanTarget = $('scanTarget');
const scanPortRange = $('scanPortRange');
const searchInput = $('searchPorts');
const emptyState = $('emptyState');

// --- Preset buttons ---
document.querySelectorAll('.preset-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    $('startPort').value = btn.dataset.start;
    $('endPort').value = btn.dataset.end;
  });
});

// --- Tab buttons ---
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    renderTable();
  });
});

// --- Search filter ---
searchInput.addEventListener('input', renderTable);

// --- Hostname resolve ---
targetInput.addEventListener('input', () => {
  resolvedLabel.textContent = '';
  clearTimeout(resolveTimer);
  const val = targetInput.value.trim();
  if (!val || isIPv4(val)) return;
  resolveTimer = setTimeout(() => resolveHost(val), 600);
});

function isIPv4(str) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(str);
}

async function resolveHost(host) {
  try {
    const res = await fetch('/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: host })
    });
    const data = await res.json();
    if (data.ip) {
      resolvedLabel.textContent = `→ Resolved: ${data.ip}`;
    } else {
      resolvedLabel.textContent = data.error || '';
      resolvedLabel.style.color = 'var(--red)';
    }
  } catch (e) {}
}

// --- Form submit ---
form.addEventListener('submit', async (e) => {
  e.preventDefault();

  const target = targetInput.value.trim();
  const startPort = parseInt($('startPort').value);
  const endPort = parseInt($('endPort').value);
  const threads = parseInt($('threads').value);
  const timeout = parseFloat($('timeout').value);

  if (!target) return showError('Please enter a target IP or hostname.');
  if (isNaN(startPort) || isNaN(endPort) || startPort > endPort) return showError('Invalid port range.');
  if (endPort - startPort > 9999) return showError('Max range is 10,000 ports per scan.');

  startScan({ target, startPort, endPort, threads, timeout });
});

function startScan({ target, startPort, endPort, threads, timeout }) {
  // Reset state
  allResults = [];
  openCount = 0;
  closedCount = 0;
  aborted = false;
  resultsBody.innerHTML = '';
  progressBar.style.width = '0%';
  progressPct.textContent = '0%';
  statScanned.textContent = '0';
  statOpen.textContent = '0';
  statClosed.textContent = '0';
  statTime.textContent = '0s';
  resolvedLabel.style.color = 'var(--accent2)';

  // UI state
  setScanningUI(true);
  progressSection.hidden = false;
  resultsSection.hidden = false;
  summarySection.hidden = true;
  emptyState.hidden = true;

  scanTarget.textContent = target;
  scanPortRange.textContent = `ports ${startPort}–${endPort}`;

  // Close previous stream
  if (eventSource) eventSource.close();

  // Send scan request via POST then SSE
  fetch('/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, start_port: startPort, end_port: endPort, threads, timeout })
  }).then(response => {
    if (!response.ok) {
      return response.json().then(d => { throw new Error(d.error || 'Scan failed'); });
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    function read() {
      reader.read().then(({ done, value }) => {
        if (done || aborted) {
          if (!aborted) finishScan();
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        lines.forEach(line => {
          if (line.startsWith('data: ')) {
            try {
              handleEvent(JSON.parse(line.slice(6)));
            } catch (e) {}
          }
        });
        read();
      });
    }
    read();
  }).catch(err => {
    setScanningUI(false);
    showError(err.message);
  });
}

function handleEvent(data) {
  switch (data.type) {
    case 'start':
      break;
    case 'result':
      processResult(data);
      updateProgress(data.scanned, data.total, data.elapsed);
      break;
    case 'complete':
      updateProgress(data.total, data.total, data.elapsed);
      finishScan(data);
      break;
    case 'error':
      showError(data.message);
      setScanningUI(false);
      break;
  }
}

function processResult(data) {
  allResults.push(data);
  if (data.status === 'open') openCount++;
  else closedCount++;

  statOpen.textContent = openCount;
  statClosed.textContent = closedCount;

  if (shouldShow(data)) appendRow(data);
}

function shouldShow(r) {
  if (currentFilter === 'open' && r.status !== 'open') return false;
  if (currentFilter === 'closed' && r.status !== 'closed') return false;
  const q = searchInput.value.toLowerCase();
  if (q && !String(r.port).includes(q) && !r.service.toLowerCase().includes(q)) return false;
  return true;
}

function appendRow(r) {
  const tr = document.createElement('tr');
  if (r.status === 'open') tr.classList.add('open-row');
  tr.innerHTML = `
    <td>${r.port}</td>
    <td>${r.status === 'open'
      ? '<span class="status-open">OPEN</span>'
      : '<span class="status-closed">CLOSED</span>'
    }</td>
    <td>${r.service !== 'unknown'
      ? `<span class="service-tag">${escHtml(r.service)}</span>`
      : '<span class="service-unknown">—</span>'
    }</td>
    <td>${r.banner
      ? `<span class="banner-text" title="${escHtml(r.banner)}">${escHtml(r.banner)}</span>`
      : '<span class="service-unknown">—</span>'
    }</td>
  `;
  resultsBody.appendChild(tr);
}

function renderTable() {
  resultsBody.innerHTML = '';
  const filtered = allResults.filter(shouldShow);
  filtered.forEach(appendRow);
  emptyState.hidden = filtered.length > 0;
}

function updateProgress(scanned, total, elapsed) {
  const pct = total > 0 ? Math.round((scanned / total) * 100) : 0;
  progressBar.style.width = pct + '%';
  progressPct.textContent = pct + '%';
  statScanned.textContent = scanned;
  statTime.textContent = elapsed + 's';
}

function finishScan(data) {
  setScanningUI(false);
  exportBtn.hidden = false;

  if (data) {
    const openPorts = allResults.filter(r => r.status === 'open');
    summarySection.hidden = false;
    const grid = $('summaryGrid');
    grid.innerHTML = `
      <div class="summary-item">
        <div class="summary-item-label">TARGET</div>
        <div class="summary-item-value blue">${escHtml(scanTarget.textContent)}</div>
      </div>
      <div class="summary-item">
        <div class="summary-item-label">PORTS SCANNED</div>
        <div class="summary-item-value">${data.total.toLocaleString()}</div>
      </div>
      <div class="summary-item">
        <div class="summary-item-label">OPEN PORTS</div>
        <div class="summary-item-value green">${data.open_count}</div>
      </div>
      <div class="summary-item">
        <div class="summary-item-label">CLOSED PORTS</div>
        <div class="summary-item-value">${data.closed_count.toLocaleString()}</div>
      </div>
      <div class="summary-item">
        <div class="summary-item-label">ELAPSED TIME</div>
        <div class="summary-item-value">${data.elapsed}s</div>
      </div>
      <div class="summary-item">
        <div class="summary-item-label">SCAN RATE</div>
        <div class="summary-item-value">${Math.round(data.total / Math.max(data.elapsed, 0.1))}/s</div>
      </div>
      ${openPorts.length > 0 ? `
      <div class="summary-item" style="grid-column: 1/-1;">
        <div class="summary-item-label">OPEN PORTS LIST</div>
        <div class="summary-item-value green" style="font-size:0.9rem;word-break:break-all;">
          ${data.open_ports.join(', ') || '—'}
        </div>
      </div>` : ''}
    `;
  }
}

function setScanningUI(scanning) {
  scanBtn.disabled = scanning;
  btnText.textContent = scanning ? 'SCANNING...' : 'INITIATE SCAN';
  btnLoader.hidden = !scanning;
  stopBtn.hidden = !scanning;
  if (!scanning) stopBtn.hidden = true;
}

stopBtn.addEventListener('click', () => {
  aborted = true;
  if (eventSource) eventSource.close();
  setScanningUI(false);
  progressPct.textContent = 'ABORTED';
  progressBar.style.background = 'var(--red)';
});

exportBtn.addEventListener('click', () => {
  const lines = [
    '# PortScan Report',
    `# Target: ${scanTarget.textContent}`,
    `# Scanned: ${statScanned.textContent} ports`,
    `# Open: ${openCount} | Closed: ${closedCount}`,
    `# Elapsed: ${statTime.textContent}`,
    '',
    'PORT,STATUS,SERVICE,BANNER',
    ...allResults
      .filter(r => r.status === 'open')
      .sort((a, b) => a.port - b.port)
      .map(r => `${r.port},${r.status},${r.service || ''},${r.banner || ''}`)
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `portscan_${scanTarget.textContent}_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

function showError(msg) {
  resolvedLabel.textContent = '⚠ ' + msg;
  resolvedLabel.style.color = 'var(--red)';
  setTimeout(() => { resolvedLabel.textContent = ''; resolvedLabel.style.color = 'var(--accent2)'; }, 4000);
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}