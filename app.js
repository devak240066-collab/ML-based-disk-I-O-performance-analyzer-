(function () {
  'use strict';

  // ===================== State =====================
  const state = {
    running: false,
    theme: localStorage.getItem('theme') || 'dark',
    alerts: [],
    history: { readSpeed: [], writeSpeed: [], iops: [], latency: [], throughput: [] },
    sparkData: { read: [], write: [], iops: [], latency: [], throughput: [] },
    chartData: { labels: [], read: [], write: [] },
    anomalyData: { labels: [], scores: [] },
    accuracyData: { labels: [], values: [] },
    metrics: null,
    mlStatus: null
  };

  // ===================== Backend =====================
  const backend = new DiskIOBackend();
  let animFrameId = null;
  let updateCounter = 0;

  // ===================== DOM Refs =====================
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

  // ===================== Theme =====================
  function setTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }

  function toggleTheme() {
    setTheme(state.theme === 'dark' ? 'light' : 'dark');
  }

  // ===================== Helpers =====================
  function fmt(v, d = 1) { return Number(v).toFixed(d); }

  function timeAgo(ts) {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 5) return 'just now';
    if (s < 60) return s + 's ago';
    const m = Math.floor(s / 60);
    return m + 'm ago';
  }

  // ===================== Canvas Helpers =====================
  function setupCanvas(canvas) {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = rect.width || canvas.width;
    const h = rect.height || canvas.height;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    return { ctx, w, h };
  }

  function isDark() { return state.theme === 'dark'; }

  function colors() {
    const d = isDark();
    return {
      text: d ? '#8b949e' : '#656d76',
      accent: '#58a6ff',
      green: '#3fb950',
      red: '#f85149',
      orange: '#d29922',
      purple: '#bc8cff',
      cyan: '#56d4dd',
      grid: d ? '#21262d' : '#e8ecf0',
      bg: d ? '#1c2128' : '#ffffff'
    };
  }

  // ===================== Sparklines =====================
  const sparkCtx = {};

  function initSpark(id, key) {
    const canvas = document.getElementById(id);
    if (!canvas) return;
    sparkCtx[key] = { canvas, data: [] };
  }

  function drawSpark(key, value) {
    const s = sparkCtx[key];
    if (!s || !s.canvas) return;
    s.data.push(value);
    if (s.data.length > 60) s.data.shift();
    const { ctx, w, h } = setupCanvas(s.canvas);
    const c = colors();
    ctx.clearRect(0, 0, w, h);
    if (s.data.length < 2) return;

    const min = Math.min(...s.data);
    const max = Math.max(...s.data);
    const range = max - min || 1;
    const pad = 2;

    ctx.beginPath();
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';

    s.data.forEach((v, i) => {
      const x = (i / (s.data.length - 1)) * (w - pad * 2) + pad;
      const y = h - pad - ((v - min) / range) * (h - pad * 2);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    const fill = ctx.createLinearGradient(0, 0, 0, h);
    fill.addColorStop(0, c.accent + '30');
    fill.addColorStop(1, c.accent + '05');
    ctx.lineTo(w - pad, h);
    ctx.lineTo(pad, h);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  // ===================== Main Chart =====================
  function drawMainChart() {
    const canvas = document.getElementById('mainChart');
    if (!canvas) return;
    const { ctx, w, h } = setupCanvas(canvas);
    const c = colors();
    ctx.clearRect(0, 0, w, h);

    const pad = { top: 20, right: 20, bottom: 30, left: 50 };
    const pw = w - pad.left - pad.right;
    const ph = h - pad.top - pad.bottom;

    // Grid
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + (i / 4) * ph;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = c.text;
      ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText((400 - i * 100).toString(), pad.left - 8, y + 4);
    }

    if (state.chartData.labels.length < 2) {
      ctx.fillStyle = c.text;
      ctx.font = '13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Collecting data...', w / 2, h / 2);
      return;
    }

    const maxVal = 500;
    const drawLine = (data, color, label) => {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      data.forEach((v, i) => {
        const x = pad.left + (i / (data.length - 1)) * pw;
        const y = pad.top + ph - (v / maxVal) * ph;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Fill under
      const lastX = pad.left + ((data.length - 1) / (data.length - 1)) * pw;
      ctx.lineTo(lastX, pad.top + ph);
      ctx.lineTo(pad.left, pad.top + ph);
      ctx.closePath();
      const fill = ctx.createLinearGradient(0, pad.top, 0, pad.top + ph);
      fill.addColorStop(0, color + '25');
      fill.addColorStop(1, color + '02');
      ctx.fillStyle = fill;
      ctx.fill();

      // Label
      const lx = pad.left + (data.length - 1) / (data.length - 1) * pw;
      const ly = pad.top + ph - (data[data.length - 1] / maxVal) * ph;
      ctx.fillStyle = color;
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, lx + 6, ly + 4);
    };

    drawLine(state.chartData.read, c.accent, 'Read');
    drawLine(state.chartData.write, c.orange, 'Write');

    // X axis labels
    ctx.fillStyle = c.text;
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'center';
    const step = Math.max(1, Math.floor(state.chartData.labels.length / 6));
    for (let i = 0; i < state.chartData.labels.length; i += step) {
      const x = pad.left + (i / (state.chartData.labels.length - 1)) * pw;
      ctx.fillText(state.chartData.labels[i], x, h - 6);
    }
  }

  // ===================== Anomaly Chart =====================
  function drawAnomalyChart() {
    const canvas = document.getElementById('anomalyChart');
    if (!canvas) return;
    const { ctx, w, h } = setupCanvas(canvas);
    const c = colors();
    ctx.clearRect(0, 0, w, h);

    const pad = { top: 20, right: 20, bottom: 30, left: 40 };
    const pw = w - pad.left - pad.right;
    const ph = h - pad.top - pad.bottom;

    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = pad.top + (i / 3) * ph;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
    }

    if (state.anomalyData.scores.length < 2) {
      ctx.fillStyle = c.text;
      ctx.font = '13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for ML predictions...', w / 2, h / 2);
      return;
    }

    const scores = state.anomalyData.scores;
    const maxScore = 100;

    scores.forEach((score, i) => {
      const x = pad.left + (i / (scores.length - 1 || 1)) * pw;
      const bh = (score / maxScore) * ph;
      const isHigh = score > 70;
      ctx.fillStyle = isHigh ? c.red : c.accent;
      const barW = Math.max(4, pw / scores.length * 0.7);
      ctx.beginPath();
      ctx.roundRect(x - barW / 2, pad.top + ph - bh, barW, bh, [2, 2, 0, 0]);
      ctx.fill();
    });

    // Threshold line
    ctx.strokeStyle = c.red + '60';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    const thY = pad.top + ph - (70 / maxScore) * ph;
    ctx.beginPath();
    ctx.moveTo(pad.left, thY);
    ctx.lineTo(w - pad.right, thY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = c.red + '80';
    ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Threshold (70)', w - pad.right - 80, thY - 4);
  }

  // ===================== Accuracy Chart =====================
  function drawAccuracyChart() {
    const canvas = document.getElementById('accuracyChart');
    if (!canvas) return;
    const { ctx, w, h } = setupCanvas(canvas);
    const c = colors();
    ctx.clearRect(0, 0, w, h);

    const pad = { top: 20, right: 20, bottom: 30, left: 40 };
    const pw = w - pad.left - pad.right;
    const ph = h - pad.top - pad.bottom;

    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + (i / 4) * ph;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = c.text;
      ctx.font = '9px Inter, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText((100 - i * 25).toString(), pad.left - 6, y + 3);
    }

    const data = state.accuracyData.values;
    if (data.length < 2) {
      ctx.fillStyle = c.text;
      ctx.font = '13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Training in progress...', w / 2, h / 2);
      return;
    }

    ctx.beginPath();
    ctx.strokeStyle = c.green;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    data.forEach((v, i) => {
      const x = pad.left + (i / (data.length - 1)) * pw;
      const y = pad.top + ph - (v / 100) * ph;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Fill
    const lx = pad.left + ((data.length - 1) / (data.length - 1)) * pw;
    ctx.lineTo(lx, pad.top + ph);
    ctx.lineTo(pad.left, pad.top + ph);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, pad.top, 0, pad.top + ph);
    fill.addColorStop(0, c.green + '25');
    fill.addColorStop(1, c.green + '02');
    ctx.fillStyle = fill;
    ctx.fill();

    // Current value
    const last = data[data.length - 1];
    const lvx = pad.left + ((data.length - 1) / (data.length - 1)) * pw;
    const lvy = pad.top + ph - (last / 100) * ph;
    ctx.beginPath();
    ctx.arc(lvx, lvy, 4, 0, Math.PI * 2);
    ctx.fillStyle = c.green;
    ctx.fill();

    ctx.fillStyle = c.green;
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(last.toFixed(1) + '%', lvx + 8, lvy + 4);

    ctx.fillStyle = c.text;
    ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Epochs', w / 2, h - 6);
  }

  // ===================== Neural Network Viz =====================
  let networkParticles = [];

  function initNetworkViz() {
    const canvas = document.getElementById('networkCanvas');
    if (!canvas) return;
    const { ctx, w, h } = setupCanvas(canvas);
    const dpr = window.devicePixelRatio || 1;

    // Create nodes
    const layers = [
      { count: 8, label: 'Input', color: '#58a6ff' },
      { count: 12, label: 'LSTM 128', color: '#bc8cff' },
      { count: 8, label: 'LSTM 64', color: '#56d4dd' },
      { count: 4, label: 'Dense', color: '#d29922' },
      { count: 2, label: 'Output', color: '#3fb950' }
    ];

    const nodeRadius = 6;
    const layerGap = w / (layers.length + 1);
    let nodes = [];

    layers.forEach((layer, li) => {
      const vGap = h / (layer.count + 1);
      for (let ni = 0; ni < layer.count; ni++) {
        nodes.push({
          x: layerGap * (li + 1),
          y: vGap * (ni + 1),
          layer: li,
          index: ni,
          color: layer.color,
          pulse: Math.random() * Math.PI * 2,
          value: 0
        });
      }
    });

    networkParticles = nodes;

    // Animate
    function drawNetwork() {
      const { ctx: c2, w: w2, h: h2 } = setupCanvas(canvas);
      c2.clearRect(0, 0, w2, h2);

      const c = colors();

      // Draw connections (between adjacent layers)
      nodes.forEach((n1) => {
        nodes.forEach((n2) => {
          if (n2.layer === n1.layer + 1) {
            const alpha = 0.05 + Math.random() * 0.1;
            c2.beginPath();
            c2.moveTo(n1.x, n1.y);
            c2.lineTo(n2.x, n2.y);
            c2.strokeStyle = n1.color + Math.floor(alpha * 255).toString(16).padStart(2, '0');
            c2.lineWidth = 0.5;
            c2.stroke();
          }
        });
      });

      // Draw nodes
      nodes.forEach((n) => {
        n.pulse += 0.02;
        n.value = 0.3 + Math.sin(n.pulse) * 0.3;

        const glow = c2.createRadialGradient(n.x, n.y, 0, n.x, n.y, nodeRadius * 3);
        glow.addColorStop(0, n.color + '40');
        glow.addColorStop(1, n.color + '00');
        c2.fillStyle = glow;
        c2.beginPath();
        c2.arc(n.x, n.y, nodeRadius * 3, 0, Math.PI * 2);
        c2.fill();

        c2.beginPath();
        c2.arc(n.x, n.y, nodeRadius, 0, Math.PI * 2);
        c2.fillStyle = n.color + Math.floor(n.value * 255).toString(16).padStart(2, '0');
        c2.fill();

        c2.beginPath();
        c2.arc(n.x, n.y, nodeRadius * 0.4, 0, Math.PI * 2);
        c2.fillStyle = '#ffffff' + Math.floor(n.value * 200).toString(16).padStart(2, '0');
        c2.fill();
      });

      // Layer labels
      layers.forEach((layer, li) => {
        const lx = layerGap * (li + 1);
        c2.fillStyle = c.text;
        c2.font = '10px Inter, sans-serif';
        c2.textAlign = 'center';
        c2.fillText(layer.label, lx, h2 - 8);
      });

      animFrameId = requestAnimationFrame(drawNetwork);
    }

    drawNetwork();
  }

  // ===================== Update UI =====================
  function updateMetrics(metrics, mlStatus, alerts) {
    state.metrics = metrics;
    state.mlStatus = mlStatus;
    state.alerts = alerts;

    // Metric cards
    document.getElementById('metricReadSpeed').textContent = fmt(metrics.readSpeed);
    document.getElementById('metricWriteSpeed').textContent = fmt(metrics.writeSpeed);
    document.getElementById('metricIOPS').textContent = Math.round(metrics.iops).toLocaleString();
    document.getElementById('metricLatency').textContent = fmt(metrics.latency, 2);
    document.getElementById('metricThroughput').textContent = fmt(metrics.throughput);
    document.getElementById('metricCacheHit').textContent = fmt(metrics.cacheHitRate, 0);
    document.getElementById('metricDiskUsage').textContent = fmt(metrics.diskUsage, 0);
    document.getElementById('metricTemp').textContent = fmt(metrics.temperature, 0);

    // Bars
    document.getElementById('barCacheHit').style.width = metrics.cacheHitRate + '%';
    document.getElementById('barDiskUsage').style.width = metrics.diskUsage + '%';
    document.getElementById('barTemp').style.width = ((metrics.temperature - 30) / 30 * 100) + '%';

    // Her stats
    document.getElementById('heroLatency').textContent = fmt(metrics.latency, 1) + 'ms';
    document.getElementById('heroIOPS').textContent = Math.round(metrics.iops).toLocaleString();
    document.getElementById('heroAccuracy').textContent = fmt(mlStatus.accuracy, 1) + '%';

    // ML Status
    const statusBadge = document.getElementById('mlStatus');
    const dot = statusBadge.querySelector('.status-dot');
    statusBadge.innerHTML = `<span class="status-dot ${mlStatus.status === 'ready' ? 'ready' : ''}"></span>Model: ${mlStatus.status.charAt(0).toUpperCase() + mlStatus.status.slice(1)}`;
    document.getElementById('accuracyBadge').textContent = mlStatus.status === 'ready' ? 'Ready' : 'Training';
    document.getElementById('accuracyBadge').style.color = mlStatus.status === 'ready' ? 'var(--green)' : 'var(--orange)';

    // ML Metrics
    document.getElementById('mlAccuracy').textContent = fmt(mlStatus.accuracy, 1) + '%';
    document.getElementById('mlPrecision').textContent = fmt(Math.min(98, mlStatus.accuracy - Math.random() * 5), 1) + '%';
    document.getElementById('mlRecall').textContent = fmt(Math.min(97, mlStatus.accuracy - Math.random() * 8), 1) + '%';
    document.getElementById('mlF1').textContent = fmt(Math.min(97.5, mlStatus.accuracy - Math.random() * 3), 1) + '%';
    document.getElementById('mlEpochs').textContent = mlStatus.epochs;

    // Patterns
    const patternsList = document.getElementById('patternsList');
    if (mlStatus.patterns.length > 0) {
      patternsList.innerHTML = mlStatus.patterns.map(p =>
        `<div class="pattern-item">
          <span class="pattern-name">${p.name}</span>
          <span class="pattern-conf">${p.confidence}% confidence</span>
        </div>`
      ).join('');
    }

    // Sparklines
    drawSpark('read', metrics.readSpeed);
    drawSpark('write', metrics.writeSpeed);
    drawSpark('iops', metrics.iops);
    drawSpark('latency', metrics.latency);
    drawSpark('throughput', metrics.throughput);

    // Chart data (every other tick)
    updateCounter++;
    if (updateCounter % 2 === 0) {
      const now = new Date();
      const label = now.getSeconds() + 's';
      state.chartData.labels.push(label);
      state.chartData.read.push(metrics.readSpeed);
      state.chartData.write.push(metrics.writeSpeed);
      if (state.chartData.labels.length > 30) {
        state.chartData.labels.shift();
        state.chartData.read.shift();
        state.chartData.write.shift();
      }

      state.anomalyData.labels.push(label);
      const score = Math.random() * 40 + (mlStatus.accuracy > 50 ? 10 : 50);
      state.anomalyData.scores.push(score);
      if (state.anomalyData.labels.length > 30) {
        state.anomalyData.labels.shift();
        state.anomalyData.scores.shift();
      }

      if (mlStatus.status === 'training') {
        state.accuracyData.labels.push('E' + mlStatus.epochs);
        state.accuracyData.values.push(mlStatus.accuracy);
      } else if (state.accuracyData.values.length > 0 && mlStatus.accuracy > state.accuracyData.values[state.accuracyData.values.length - 1]) {
        state.accuracyData.labels.push('E' + mlStatus.epochs);
        state.accuracyData.values.push(mlStatus.accuracy);
      }
      if (state.accuracyData.labels.length > 50) {
        state.accuracyData.labels.shift();
        state.accuracyData.values.shift();
      }

      drawMainChart();
      drawAnomalyChart();
      drawAccuracyChart();
    }

    // Alerts
    updateAlerts(alerts);
  }

  function updateAlerts(alerts) {
    const alertsList = document.getElementById('alertsList');
    if (alerts.length === 0) {
      alertsList.innerHTML = '<div class="alert-empty">No alerts yet. Start monitoring to detect anomalies.</div>';
      return;
    }
    const recent = alerts.slice(-10).reverse();
    alertsList.innerHTML = recent.map(a => {
      const icon = a.severity === 'critical' ? '🔴' : '⚠️';
      return `<div class="alert-item ${a.severity}">
        <span class="alert-icon">${icon}</span>
        <span class="alert-msg">${a.message}</span>
        <span class="alert-time">${timeAgo(a.time)}</span>
      </div>`;
    }).join('');
    document.getElementById('alertCount').textContent = alerts.length;
  }

  // ===================== Search =====================
  function setupSearch() {
    const input = document.getElementById('searchInput');
    if (!input) return;
    const docs = [
      'Getting Started Guide', 'API Reference', 'ML Model Configuration',
      'Real-Time Monitoring Setup', 'Anomaly Detection Configuration',
      'Dashboard Customization', 'Disk Health Scoring', 'Alert Configuration',
      'Multi-Disk Setup', 'Performance Tuning', 'LSTM Model Training',
      'Pattern Recognition', 'Data Export Options', 'REST API Endpoints'
    ];

    input.addEventListener('focus', () => {
      const overlay = document.createElement('div');
      overlay.className = 'search-overlay';
      overlay.innerHTML = `<div class="search-modal">
        <input type="text" placeholder="Search documentation..." id="searchOverlayInput" autofocus>
        <div class="search-results" id="searchResults">
          ${docs.map(d => `<div class="search-result-item">${d}</div>`).join('')}
        </div>
      </div>`;
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.remove();
      });
      document.body.appendChild(overlay);
      overlay.classList.add('active');

      const overlayInput = document.getElementById('searchOverlayInput');
      const results = document.getElementById('searchResults');
      overlayInput.addEventListener('input', () => {
        const q = overlayInput.value.toLowerCase();
        const filtered = docs.filter(d => d.toLowerCase().includes(q));
        results.innerHTML = filtered.map(d =>
          `<div class="search-result-item">${d}</div>`
        ).join('');
      });

      document.addEventListener('keydown', function escHandler(e) {
        if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', escHandler); }
      });
    });
  }

  // ===================== Init =====================
  function init() {
    // Theme
    setTheme(state.theme);
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);

    // Sparklines
    initSpark('sparkRead', 'read');
    initSpark('sparkWrite', 'write');
    initSpark('sparkIOPS', 'iops');
    initSpark('sparkLatency', 'latency');
    initSpark('sparkThroughput', 'throughput');

    // Backend subscription
    backend.subscribe(updateMetrics);

    // Controls
    document.getElementById('btnStart').addEventListener('click', () => {
      backend.start();
      state.running = true;
    });

    document.getElementById('btnStop').addEventListener('click', () => {
      backend.stop();
      state.running = false;
    });

    document.getElementById('btnRetrain').addEventListener('click', () => {
      backend.retrain();
    });

    // Auto-start
    backend.start();
    state.running = true;

    // Network viz
    initNetworkViz();

    // Search
    setupSearch();

    // Handle resize
    window.addEventListener('resize', () => {
      if (state.chartData.labels.length > 0) {
        drawMainChart();
        drawAnomalyChart();
        drawAccuracyChart();
      }
    });

    // Smooth scroll for nav links
    $$('.nav-links a, .hero-actions a').forEach(link => {
      link.addEventListener('click', (e) => {
        const href = link.getAttribute('href');
        if (href && href.startsWith('#')) {
          e.preventDefault();
          const el = document.querySelector(href);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          $$('.nav-links a').forEach(a => a.classList.remove('active'));
          link.classList.add('active');
        }
      });
    });

    // Intersection Observer for active nav
    const sections = $$('section[id]');
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          $$('.nav-links a').forEach(a => {
            a.classList.toggle('active', a.getAttribute('href') === '#' + entry.target.id);
          });
        }
      });
    }, { threshold: 0.3 });
    sections.forEach(s => observer.observe(s));

    console.log('%c⚛ React Disk I/O Analyzer v3.0.0', 'font-size:20px; font-weight:bold; color:#58a6ff;');
    console.log('%cML-based disk I/O performance analysis engine initialized.', 'color:#8b949e;');
    console.log('%cBackend: Dummy simulation | Model: LSTM + Attention', 'color:#8b949e;');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
