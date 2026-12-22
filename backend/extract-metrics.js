// Legacy entrypoint: use the canonical implementation without changing the
// repository-root scan and output location expected by existing callers.
const { runMetrics } = require('../examples/backend-services/extract-metrics');
runMetrics('repository');
