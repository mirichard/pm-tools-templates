#!/usr/bin/env node

const path = require('path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');

function usage(total, free) {
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(free) || free < 0 || free > total) return null;
  return (total - free) / total;
}

function percentage(value) {
  return Number.isFinite(value) ? Math.round(value * 100) + '%' : 'unknown';
}

const chalk = require('chalk');
const cron = require('node-cron');
const express = require('express');
const { exec } = require('child_process');
const util = require('util');
const execAsync = util.promisify(exec);
require('dotenv').config({ quiet: true });
const { LOOPBACK_HOST, localRequestGuard } = require('./local-request-guard');
const { sampleMarkdown, inspectAnalytics, inspectTemplateIntegrity, inspectRequiredDirectories } = require('./health-file-checks');
const { createProjectDirectory, readTemplate, writeProjectComponents } = require('./safe-project-files');

/**
 * Enterprise Health Monitoring System
 * 
 * Monitors ecosystem health and performance:
 * - System resource utilization
 * - Service availability and response times
 * - Data integrity and consistency
 * - Template repository health
 * - Integration endpoint status
 * - Performance metrics and trends
 */
class HealthMonitor {
  constructor() {
    this.app = express();
    this.port = process.env.HEALTH_MONITOR_PORT || 3002;
    
    // Monitoring configuration
    this.config = {
      checkInterval: process.env.HEALTH_CHECK_INTERVAL || '*/2 * * * *', // Every 2 minutes
      alertThresholds: {
        responseTime: 5000, // 5 seconds
        errorRate: 0.05,    // 5%
        diskUsage: 0.85,    // 85%
        memoryUsage: 0.90,  // 90%
        cpuUsage: 0.80      // 80%
      },
      services: [
        { name: 'AI Service', url: 'http://localhost:3001/api/ai/health', port: 3001 },
        { name: 'Dashboard', url: 'http://localhost:3000/api/dashboard/health', port: 3000 }
      ]
    };
    
    // Health state
    this.healthData = {
      overall: { status: 'unknown', score: null },
      system: {},
      services: {},
      repository: {},
      performance: {},
      alerts: [],
      trends: {},
      lastCheck: null
    };
    
    // Data persistence
    this.persistenceRoot = path.resolve(__dirname, '..');
    
    this.setupRoutes();
    this.setupMonitoring();
  }

  setupRoutes() {
    this.app.use(localRequestGuard);
    this.app.use(express.json({ limit: '16kb' }));
    this.app.use((error, req, res, next) => {
      if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
      if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
      return next(error);
    });
    
    // Health dashboard endpoints
    this.app.get('/api/health/overview', this.getHealthOverview.bind(this));
    this.app.get('/api/health/system', this.getSystemHealth.bind(this));
    this.app.get('/api/health/services', this.getServiceHealth.bind(this));
    this.app.get('/api/health/repository', this.getRepositoryHealth.bind(this));
    this.app.get('/api/health/performance', this.getPerformanceMetrics.bind(this));
    this.app.get('/api/health/alerts', this.getActiveAlerts.bind(this));
    this.app.get('/api/health/trends', this.getHealthTrends.bind(this));
    
    // Control endpoints
    this.app.post('/api/health/check', this.performHealthCheck.bind(this));
    this.app.post('/api/health/alert', this.createHttpAlert.bind(this));
    this.app.delete('/api/health/alert/:id', this.dismissAlert.bind(this));
    
    // Main health status
    this.app.get('/health', (req, res) => {
      res.json({
        status: this.healthData.overall.status,
        score: this.healthData.overall.score,
        timestamp: this.healthData.lastCheck,
        services: Object.keys(this.healthData.services).map(name => ({
          name,
          status: this.healthData.services[name]?.status || 'unknown'
        }))
      });
    });
  }

  async setupMonitoring() {
    createProjectDirectory(this.persistenceRoot, 'health-data');
    createProjectDirectory(this.persistenceRoot, 'logs');
    
    // Load historical health data
    await this.loadHealthHistory();
    
    // Perform initial health check
    await this.performComprehensiveHealthCheck();
    
    // Schedule periodic health checks
    cron.schedule(this.config.checkInterval, () => {
      console.log(chalk.dim('🔍 Performing scheduled health check...'));
      this.performComprehensiveHealthCheck();
    });
    
    // Schedule daily health summary
    cron.schedule('0 9 * * *', () => {
      console.log(chalk.blue('📊 Generating daily health summary...'));
      this.generateDailyHealthSummary();
    });
  }

  async performComprehensiveHealthCheck() {
    console.log(chalk.blue('🔍 Performing comprehensive health check...'));
    
    try {
      const startTime = Date.now();
      
      // Run all health checks in parallel
      const [
        systemHealth,
        serviceHealth,
        repositoryHealth,
        performanceMetrics
      ] = await Promise.all([
        this.checkSystemHealth(),
        this.checkServiceHealth(),
        this.checkRepositoryHealth(),
        this.collectPerformanceMetrics()
      ]);
      
      // Update health data
      this.healthData.system = systemHealth;
      this.healthData.services = serviceHealth;
      this.healthData.repository = repositoryHealth;
      this.healthData.performance = performanceMetrics;
      this.healthData.lastCheck = new Date().toISOString();
      
      // Calculate overall health score
      this.healthData.overall = this.calculateOverallHealth();
      
      // Check for alerts
      await this.checkAlertConditions();
      
      // Save health data
      await this.saveHealthData();
      
      const duration = Date.now() - startTime;
      console.log(chalk.green(`✅ Health check completed in ${duration}ms - Overall score: ${percentage(this.healthData.overall.score)}`));
      
    } catch (error) {
      console.error(chalk.red('❌ Health check failed:'), error);
      
      this.healthData.overall = {
        status: 'critical',
        score: 0,
        error: error.message
      };
      
      await this.createAlert('system', 'Health check system failure', 'critical', {
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }
  }

  async checkSystemHealth() {
    console.log(chalk.dim('  🖥️  Checking system resources...'));
    
    const health = {
      cpu: await this.getCPUUsage(),
      memory: await this.getMemoryUsage(),
      disk: await this.getDiskUsage(),
      network: await this.getNetworkStatus(),
      uptime: this.getSystemUptime(),
      loadAverage: await this.getLoadAverage()
    };
    
    // Calculate system health score
    health.score = this.calculateSystemHealthScore(health);
    health.status = this.getHealthStatus(health.score);
    
    return health;
  }

  async checkServiceHealth() {
    console.log(chalk.dim('  🔧 Checking service availability...'));
    
    const serviceHealth = {};
    
    for (const service of this.config.services) {
      try {
        const startTime = Date.now();
        
        // Check if port is listening
        const isListening = await this.checkPortListening(service.port);
        
        if (isListening) {
          // Check service health endpoint
          const response = await this.checkServiceEndpoint(service.url);
          const responseTime = Date.now() - startTime;
          
          serviceHealth[service.name] = {
            status: response.success ? 'healthy' : 'unhealthy',
            responseTime,
            lastCheck: new Date().toISOString(),
            details: response.data,
            score: response.success ? 1.0 : 0.0
          };
        } else {
          serviceHealth[service.name] = {
            status: 'unavailable',
            responseTime: null,
            lastCheck: new Date().toISOString(),
            details: { error: 'Service not listening on port' },
            score: 0.0
          };
        }
        
      } catch (error) {
        serviceHealth[service.name] = {
          status: 'error',
          responseTime: null,
          lastCheck: new Date().toISOString(),
          details: { error: error.message },
          score: 0.0
        };
      }
    }
    
    return serviceHealth;
  }

  async checkRepositoryHealth() {
    console.log(chalk.dim('  📁 Checking repository integrity...'));
    
    // Repository root two levels up from src directory
    const repoPath = path.resolve(__dirname, '../..');
    
    const health = {
      gitStatus: await this.checkGitStatus(repoPath),
      templateIntegrity: await this.checkTemplateIntegrity(repoPath),
      linkHealth: await this.checkLinkHealth(repoPath),
      fileStructure: await this.checkFileStructure(repoPath),
      dataIntegrity: await this.checkDataIntegrity()
    };
    
    // Calculate repository health score
    health.score = this.calculateRepositoryHealthScore(health);
    health.status = this.getHealthStatus(health.score);
    
    return health;
  }

  async collectPerformanceMetrics() {
    console.log(chalk.dim('  ⚡ Collecting performance metrics...'));
    
    const metrics = {
      ecosystem: await this.measureEcosystemPerformance(),
      templates: await this.measureTemplatePerformance(),
      analytics: await this.measureAnalyticsPerformance(),
      responseTimes: await this.measureResponseTimes()
    };
    
    return metrics;
  }

  // System monitoring methods
  async getCPUUsage() {
    try {
      // Measure changes in CPU time over a short interval, not since boot.
      const before = os.cpus();
      await delay(100);
      const after = os.cpus();
      if (!before.length || before.length !== after.length) return null;
      let total = 0;
      let idle = 0;
      for (let i = 0; i < after.length; i++) {
        for (const key of ['user', 'nice', 'sys', 'idle', 'irq']) {
          const delta = after[i].times[key] - before[i].times[key];
          if (!Number.isFinite(delta) || delta < 0) return null;
          total += delta;
          if (key === 'idle') idle += delta;
        }
      }
      return usage(total, idle);
    } catch {
      return null;
    }
  }

  async getMemoryUsage() {
    try {
      return usage(os.totalmem(), os.freemem());
    } catch {
      return null;
    }
  }

  async getDiskUsage() {
    try {
      const { blocks, bfree } = await fs.statfs(this.persistenceRoot);
      return usage(blocks, bfree);
    } catch {
      return null;
    }
  }

  async getNetworkStatus() {
    try {
      await execAsync('ping -c 1 google.com', { timeout: 5000 });
      return { status: 'connected', details: 'Ping to google.com succeeded' };
    } catch {
      // A missing ping utility or blocked ICMP cannot establish an outage.
      return { status: 'unknown', details: 'Ping unavailable or unsuccessful' };
    }
  }

  getSystemUptime() {
    try {
      const seconds = os.uptime();
      return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
    } catch {
      return null;
    }
  }

  async getLoadAverage() {
    try {
      // Windows reports three placeholder zeroes for this Unix metric.
      if (os.platform() === 'win32') return null;
      const loads = os.loadavg();
      if (loads.length !== 3 || !loads.every(value => Number.isFinite(value) && value >= 0)) return null;
      return { '1min': loads[0], '5min': loads[1], '15min': loads[2] };
    } catch {
      return null;
    }
  }

  async checkPortListening(port) {
    try {
      const { stdout } = await execAsync(`lsof -i :${port}`);
      return stdout.trim().length > 0;
    } catch (error) {
      return false;
    }
  }

  async checkServiceEndpoint(url) {
    try {
      const axios = require('axios');
      const response = await axios.get(url, { timeout: 5000 });
      return { success: true, data: response.data };
    } catch (error) {
      return { success: false, data: { error: error.message } };
    }
  }

  // Repository health checks
  async checkGitStatus(repoPath) {
    try {
      const { stdout: status } = await execAsync('git status --porcelain', { cwd: repoPath });
      const { stdout: branch } = await execAsync('git rev-parse --abbrev-ref HEAD', { cwd: repoPath });
      
      return {
        branch: branch.trim(),
        uncommittedChanges: status.trim().split('\n').filter(line => line.trim()).length,
        clean: status.trim().length === 0
      };
    } catch (error) {
      return { error: error.message };
    }
  }

  async checkTemplateIntegrity(repoPath) {
    try {
      return inspectTemplateIntegrity(repoPath);
    } catch (error) {
      return { error: error.message };
    }
  }

  async checkLinkHealth(repoPath) {
    try {
      const { filesWithLinks } = sampleMarkdown(repoPath, 10);

      return {
        filesWithLinks,
        status: 'checked',
        note: 'Subset check - full link validation available separately'
      };
    } catch (error) {
      return { error: error.message };
    }
  }

  async checkFileStructure(repoPath) {
    try {
      return inspectRequiredDirectories(repoPath);
    } catch (error) {
      return { error: error.message };
    }
  }

  async checkDataIntegrity() {
    try {
      return inspectAnalytics(this.persistenceRoot);
    } catch (error) {
      return { error: error.message };
    }
  }

  // Performance measurement methods
  async measureEcosystemPerformance() {
    const startTime = Date.now();
    
    try {
      // Simulate ecosystem operations
      const { EcosystemGateway } = require('./ecosystem-gateway');
      const gateway = new EcosystemGateway();
      
      const testAssessment = {
        projectName: 'Health Check Test',
        industry: 'information_technology',
        teamSize: 'medium',
        complexity: 'moderate'
      };
      
      await gateway.discoverEcosystemCapabilities();
      
      return {
        responseTime: Date.now() - startTime,
        status: 'operational'
      };
    } catch (error) {
      return {
        responseTime: Date.now() - startTime,
        status: 'error',
        error: error.message
      };
    }
  }

  async measureTemplatePerformance() {
    const startTime = Date.now();
    
    try {
      // Measure template access time
      const templatesPath = path.resolve(__dirname, '../..');
      const { templatesAccessed } = sampleMarkdown(templatesPath, 5);

      return {
        responseTime: Date.now() - startTime,
        templatesAccessed,
        status: 'operational'
      };
    } catch (error) {
      return {
        responseTime: Date.now() - startTime,
        status: 'error',
        error: error.message
      };
    }
  }

  async measureAnalyticsPerformance() {
    const startTime = Date.now();
    
    try {
      // Measure the same bounded, verified file reads as the integrity check.
      inspectAnalytics(this.persistenceRoot, { limit: 3, failOnInvalid: true });

      return {
        responseTime: Date.now() - startTime,
        status: 'operational'
      };
    } catch (error) {
      return {
        responseTime: Date.now() - startTime,
        status: 'error',
        error: error.message
      };
    }
  }

  async measureResponseTimes() {
    const measurements = {};
    
    for (const service of this.config.services) {
      try {
        const startTime = Date.now();
        await this.checkServiceEndpoint(service.url);
        measurements[service.name] = Date.now() - startTime;
      } catch (error) {
        measurements[service.name] = -1; // Indicates failure
      }
    }
    
    return measurements;
  }

  // Health calculation methods
  calculateSystemHealthScore(health) {
    if (![health.cpu, health.memory, health.disk].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
      return null;
    }
    const weights = {
      cpu: 0.25,
      memory: 0.25,
      disk: 0.25,
      network: 0.25
    };
    
    let score = 0;
    
    // CPU score (lower usage is better)
    score += weights.cpu * Math.max(0, 1 - health.cpu / this.config.alertThresholds.cpuUsage);
    
    // Memory score (lower usage is better)
    score += weights.memory * Math.max(0, 1 - health.memory / this.config.alertThresholds.memoryUsage);
    
    // Disk score (lower usage is better)
    score += weights.disk * Math.max(0, 1 - health.disk / this.config.alertThresholds.diskUsage);
    
    // Network score
    score += weights.network * (health.network.status === 'connected' ? 1 : 0);
    
    return Math.max(0, Math.min(1, score));
  }

  calculateRepositoryHealthScore(health) {
    let score = 0;
    let factors = 0;
    
    // Git status
    if (health.gitStatus && !health.gitStatus.error) {
      score += health.gitStatus.clean ? 1 : 0.7;
      factors++;
    }
    
    // Template integrity
    if (health.templateIntegrity && !health.templateIntegrity.error) {
      score += health.templateIntegrity.integrity === 'good' ? 1 : 0.5;
      factors++;
    }
    
    // File structure
    if (health.fileStructure && !health.fileStructure.error) {
      score += health.fileStructure.structure === 'complete' ? 1 : 0.5;
      factors++;
    }
    
    // Data integrity
    if (health.dataIntegrity && !health.dataIntegrity.error) {
      score += health.dataIntegrity.integrity === 'good' ? 1 : 0.5;
      factors++;
    }
    
    return factors > 0 ? score / factors : 0;
  }

  calculateOverallHealth() {
    if (!Number.isFinite(this.healthData.system.score)) return { score: null, status: 'unknown' };
    const weights = {
      system: 0.3,
      services: 0.4,
      repository: 0.3
    };
    
    let overallScore = 0;
    
    // System health
    if (this.healthData.system.score !== undefined) {
      overallScore += weights.system * this.healthData.system.score;
    }
    
    // Service health (average of all services)
    const serviceScores = Object.values(this.healthData.services).map(s => s.score || 0);
    if (serviceScores.length > 0) {
      const avgServiceScore = serviceScores.reduce((sum, score) => sum + score, 0) / serviceScores.length;
      overallScore += weights.services * avgServiceScore;
    }
    
    // Repository health
    if (this.healthData.repository.score !== undefined) {
      overallScore += weights.repository * this.healthData.repository.score;
    }
    
    return {
      score: overallScore,
      status: this.getHealthStatus(overallScore)
    };
  }

  getHealthStatus(score) {
    if (!Number.isFinite(score)) return 'unknown';
    if (score >= 0.8) return 'healthy';
    if (score >= 0.6) return 'warning';
    if (score >= 0.3) return 'degraded';
    return 'critical';
  }

  // Alert management
  async checkAlertConditions() {
    // Check system thresholds
    if (this.healthData.system.cpu > this.config.alertThresholds.cpuUsage) {
      await this.createAlert('system', `High CPU usage: ${Math.round(this.healthData.system.cpu * 100)}%`, 'warning');
    }
    
    if (this.healthData.system.memory > this.config.alertThresholds.memoryUsage) {
      await this.createAlert('system', `High memory usage: ${Math.round(this.healthData.system.memory * 100)}%`, 'warning');
    }
    
    if (this.healthData.system.disk > this.config.alertThresholds.diskUsage) {
      await this.createAlert('system', `High disk usage: ${Math.round(this.healthData.system.disk * 100)}%`, 'critical');
    }
    
    // Check service availability
    Object.entries(this.healthData.services).forEach(([name, health]) => {
      if (health.status === 'unavailable' || health.status === 'error') {
        this.createAlert('service', `Service ${name} is ${health.status}`, 'critical');
      } else if (health.responseTime > this.config.alertThresholds.responseTime) {
        this.createAlert('performance', `Service ${name} slow response: ${health.responseTime}ms`, 'warning');
      }
    });
    
    // Check overall health
    if (Number.isFinite(this.healthData.overall.score) && this.healthData.overall.score < 0.5) {
      await this.createAlert('system', `Overall system health degraded: ${percentage(this.healthData.overall.score)}`, 'critical');
    }
  }

  recordAlert(type, message, severity, metadata = {}) {
    const alert = {
      id: `alert-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type,
      message,
      severity,
      metadata,
      timestamp: new Date().toISOString(),
      status: 'active'
    };
    
    // Add to active alerts
    this.healthData.alerts = this.healthData.alerts || [];
    this.healthData.alerts.push(alert);
    
    // Keep only last 100 alerts
    if (this.healthData.alerts.length > 100) {
      this.healthData.alerts = this.healthData.alerts.slice(-100);
    }
    
    return alert;
  }

  async createAlert(type, message, severity, metadata = {}) {
    const alert = this.recordAlert(type, message, severity, metadata);
    console.log(chalk.red(`🚨 ALERT [${severity.toUpperCase()}]: ${message}`));
    return alert;
  }

  // API handlers
  async getHealthOverview(req, res) {
    res.json({
      overall: this.healthData.overall,
      lastCheck: this.healthData.lastCheck,
      summary: {
        system: this.healthData.system?.status || 'unknown',
        services: Object.keys(this.healthData.services).length,
        activeAlerts: this.healthData.alerts?.filter(a => a.status === 'active').length || 0
      }
    });
  }

  async getSystemHealth(req, res) {
    res.json(this.healthData.system);
  }

  async getServiceHealth(req, res) {
    res.json(this.healthData.services);
  }

  async getRepositoryHealth(req, res) {
    res.json(this.healthData.repository);
  }

  async getPerformanceMetrics(req, res) {
    res.json(this.healthData.performance);
  }

  async getActiveAlerts(req, res) {
    const activeAlerts = this.healthData.alerts?.filter(a => a.status === 'active') || [];
    res.json(activeAlerts);
  }

  async getHealthTrends(req, res) {
    res.json(this.healthData.trends || {});
  }

  async performHealthCheck(req, res) {
    // Unlike alert creation, this expensive command requires no body. A legacy
    // browser could submit a simple form without Origin or Fetch Metadata.
    // Require non-simple request intent: JSON media type or an explicit header.
    const mediaType = req.get('Content-Type');
    const explicitJson = typeof mediaType === 'string' &&
      mediaType.split(';', 1)[0].trim().toLowerCase() === 'application/json';
    if (!explicitJson && req.get('X-PM-Tools-Request') !== '1') {
      return res.status(403).json({ error: 'Explicit health-check request required' });
    }
    await this.performComprehensiveHealthCheck();
    res.json({ success: true, timestamp: this.healthData.lastCheck });
  }

  async createHttpAlert(req, res) {
    // Keep the Express request/response objects out of the internal state.
    // Only the bounded, validated alert data crosses into recordAlert.
    const body = req.body;
    const plainObject = value => value !== null && typeof value === 'object' &&
      !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
    const validText = (value, maxLength) => typeof value === 'string' &&
      value.trim().length > 0 && value.length <= maxLength &&
      !/[\x00-\x1f\x7f]/.test(value);
    if (!plainObject(body)) return res.status(400).json({ error: 'Invalid alert' });
    const { type, message, severity, metadata = {} } = body;
    if (!validText(type, 64) || !validText(message, 1024) ||
        !['info', 'notice', 'warning', 'error', 'critical'].includes(severity) ||
        !plainObject(metadata)) {
      return res.status(400).json({ error: 'Invalid alert' });
    }
    // Metadata is JSON data only and must fit within the persisted-state budget.
    try {
      if (Buffer.byteLength(JSON.stringify(metadata)) > 4096) {
        return res.status(400).json({ error: 'Invalid alert' });
      }
    } catch {
      return res.status(400).json({ error: 'Invalid alert' });
    }
    const alert = this.recordAlert(type.trim(), message.trim(), severity, metadata);
    // Do not place caller-supplied alert text or metadata in operational logs.
    console.log(chalk.red('🚨 HTTP health alert recorded'));
    return res.status(201).json({ success: true, alertId: alert.id });
  }

  async dismissAlert(req, res) {
    const alertId = req.params.id;
    const alert = this.healthData.alerts?.find(a => a.id === alertId);
    
    if (alert) {
      alert.status = 'dismissed';
      alert.dismissedAt = new Date().toISOString();
      res.json({ success: true });
    } else {
      res.status(404).json({ error: 'Alert not found' });
    }
  }

  // Data persistence
  async saveHealthData() {
    try {
      // Health data is package-local, not an arbitrary filesystem destination.
      // Reuse the project-file boundary for checked directories and opened inodes.
      const state = JSON.stringify(this.healthData, null, 2) + '\n';
      if (Buffer.byteLength(state) > 4 * 1024 * 1024) throw new Error('Health state exceeds 4 MiB');
      const timestamp = new Date().toISOString().split('T')[0];
      const trend = JSON.stringify({
        timestamp: this.healthData.lastCheck,
        overall: this.healthData.overall,
        system: this.healthData.system,
        services: this.healthData.services
      }, null, 2) + '\n';
      if (Buffer.byteLength(trend) > 4 * 1024 * 1024) throw new Error('Health trend exceeds 4 MiB');
      writeProjectComponents(this.persistenceRoot, ['health-data', 'health-state.json'], state);
      writeProjectComponents(this.persistenceRoot, ['health-data', `health-${timestamp}.json`], trend);
    } catch (error) {
      console.error('Failed to save health data:', error);
    }
  }

  async loadHealthHistory() {
    try {
      const content = readTemplate(this.persistenceRoot, 'health-data/health-state.json');
      if (content !== null) {
        const savedData = JSON.parse(content.toString('utf8').replace(/^\uFEFF/, ''));
        if (!savedData || typeof savedData !== 'object' || Array.isArray(savedData)) throw new Error('Invalid health state');
        this.healthData = { ...this.healthData, ...savedData };
      }
    } catch (error) {
      console.log(chalk.yellow('Warning: Could not load health history:', error.message));
    }
  }

  async generateDailyHealthSummary() {
    // Generate and log daily health summary
    const summary = {
      date: new Date().toISOString().split('T')[0],
      overallScore: this.healthData.overall.score,
      systemHealth: this.healthData.system?.score,
      serviceAvailability: Object.values(this.healthData.services).filter(s => s.status === 'healthy').length,
      totalAlerts: this.healthData.alerts?.filter(a => a.timestamp.startsWith(new Date().toISOString().split('T')[0])).length || 0
    };
    
    console.log(chalk.blue('📊 Daily Health Summary:'));
    console.log(chalk.white(`  Overall Score: ${percentage(summary.overallScore)}`));
    console.log(chalk.white(`  System Health: ${percentage(summary.systemHealth)}`));
    console.log(chalk.white(`  Service Availability: ${summary.serviceAvailability}/${this.config.services.length}`));
    console.log(chalk.white(`  Today's Alerts: ${summary.totalAlerts}`));
  }

  start() {
    this.app.listen(this.port, LOOPBACK_HOST, () => {
      console.log(chalk.green(`🔍 Health Monitor running on port ${this.port}`));
      console.log(chalk.blue(`   Health Dashboard: http://localhost:${this.port}/health`));
      console.log(chalk.dim(`   API Overview: http://localhost:${this.port}/api/health/overview`));
    });
  }
}

// CLI Integration
if (require.main === module) {
  const monitor = new HealthMonitor();
  monitor.start();
}

module.exports = { HealthMonitor };
