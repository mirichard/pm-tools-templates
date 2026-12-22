// Legacy entrypoint: use the canonical implementation without changing the
// repository-root scan and output location expected by existing callers.
const path = require('node:path');
const { runMetrics } = require('../examples/backend-services/extract-metrics');
runMetrics(path.join(__dirname, '..')).catch(error => { console.error(error.message); process.exitCode = 1; });
