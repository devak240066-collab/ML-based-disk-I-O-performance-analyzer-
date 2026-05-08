class DiskIOBackend {
  constructor() {
    this.metrics = {
      readSpeed: 0,
      writeSpeed: 0,
      iops: 0,
      latency: 0,
      throughput: 0,
      queueDepth: 0,
      cacheHitRate: 0,
      diskUsage: 0,
      temperature: 0,
      healthStatus: 'healthy'
    };
    this.history = { readSpeed: [], writeSpeed: [], iops: [], latency: [], throughput: [] };
    this.mlModel = {
      status: 'training',
      accuracy: 0,
      epochs: 0,
      predictions: [],
      anomalies: [],
      patterns: []
    };
    this.alerts = [];
    this.listeners = [];
    this.simulationInterval = null;
  }

  start() {
    this.simulationInterval = setInterval(() => this.tick(), 1000);
    return { status: 'started', timestamp: Date.now() };
  }

  stop() {
    if (this.simulationInterval) {
      clearInterval(this.simulationInterval);
      this.simulationInterval = null;
    }
    return { status: 'stopped', timestamp: Date.now() };
  }

  tick() {
    const now = Date.now();
    this.metrics.readSpeed = Math.random() * 500 + 100;
    this.metrics.writeSpeed = Math.random() * 400 + 50;
    this.metrics.iops = Math.floor(Math.random() * 15000 + 5000);
    this.metrics.latency = Math.random() * 10 + 0.5;
    this.metrics.throughput = this.metrics.readSpeed + this.metrics.writeSpeed;
    this.metrics.queueDepth = Math.floor(Math.random() * 8 + 1);
    this.metrics.cacheHitRate = Math.random() * 30 + 65;
    this.metrics.diskUsage = Math.random() * 100;
    this.metrics.temperature = Math.random() * 20 + 35;

    if (this.metrics.temperature > 50) this.metrics.healthStatus = 'warning';
    else if (this.metrics.temperature > 60) this.metrics.healthStatus = 'critical';
    else this.metrics.healthStatus = 'healthy';

    Object.keys(this.history).forEach(k => {
      this.history[k].push({ value: this.metrics[k], time: now });
      if (this.history[k].length > 60) this.history[k].shift();
    });

    if (this.mlModel.status === 'training') {
      this.mlModel.epochs++;
      this.mlModel.accuracy = Math.min(99.5, this.mlModel.accuracy + Math.random() * 2);
      if (this.mlModel.accuracy >= 99.5 && this.mlModel.epochs > 5) {
        this.mlModel.status = 'ready';
        this.mlModel.patterns = this.generatePatterns();
      }
    }

    if (this.mlModel.status === 'ready') {
      const pred = this.predictNext();
      this.mlModel.predictions.push({ ...pred, time: now });
      if (this.mlModel.predictions.length > 100) this.mlModel.predictions.shift();

      if (pred.isAnomaly) {
        this.mlModel.anomalies.push({ ...pred, time: now, detected: now });
        this.alerts.push({
          id: now,
          type: 'anomaly',
          message: `Anomaly detected: ${pred.metric} spike at ${pred.value.toFixed(1)}`,
          severity: pred.value > 80 ? 'critical' : 'warning',
          time: now
        });
      }
    }

    if (this.metrics.diskUsage > 90) {
      this.alerts.push({
        id: now,
        type: 'usage',
        message: `Disk usage critical: ${this.metrics.diskUsage.toFixed(1)}%`,
        severity: 'critical',
        time: now
      });
    }

    if (this.alerts.length > 50) this.alerts = this.alerts.slice(-50);
    this.notify();
  }

  generatePatterns() {
    return [
      { name: 'Sequential Read Spike', confidence: (Math.random() * 20 + 80).toFixed(1), time: Date.now() },
      { name: 'Random Write Pattern', confidence: (Math.random() * 15 + 82).toFixed(1), time: Date.now() },
      { name: 'Cache Thrashing', confidence: (Math.random() * 10 + 75).toFixed(1), time: Date.now() },
      { name: 'Queue Buildup', confidence: (Math.random() * 12 + 78).toFixed(1), time: Date.now() }
    ];
  }

  predictNext() {
    const metricKeys = ['readSpeed', 'writeSpeed', 'iops', 'latency', 'throughput'];
    const metric = metricKeys[Math.floor(Math.random() * metricKeys.length)];
    const baseValue = this.metrics[metric];
    const predicted = baseValue + (Math.random() - 0.5) * baseValue * 0.3;
    const isAnomaly = Math.random() < 0.08;
    return {
      metric,
      current: baseValue,
      predicted,
      isAnomaly,
      value: isAnomaly ? baseValue * (1 + Math.random() * 1.5) : predicted,
      confidence: (Math.random() * 15 + 82).toFixed(1)
    };
  }

  getMetrics() { return { ...this.metrics }; }
  getHistory() { return Object.fromEntries(Object.entries(this.history).map(([k, v]) => [k, [...v]])); }
  getMLStatus() { return { ...this.mlModel, patterns: [...this.mlModel.patterns], predictions: this.mlModel.predictions.slice(-20) }; }
  getAlerts() { return [...this.alerts]; }

  retrain() {
    this.mlModel.status = 'training';
    this.mlModel.accuracy = 0;
    this.mlModel.epochs = 0;
    this.mlModel.patterns = [];
    return { status: 'retraining_started' };
  }

  subscribe(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter(l => l !== fn); }; }
  notify() { this.listeners.forEach(fn => fn(this.getMetrics(), this.getMLStatus(), this.getAlerts())); }
}

window.DiskIOBackend = DiskIOBackend;
