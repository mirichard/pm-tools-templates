document.addEventListener('DOMContentLoaded', () => {
    let metricsData = null;
    let templatesData = [];
    
    // Fetch curation metrics data
    async function fetchCurationData() {
        try {
            const response = await fetch('../public/metrics/curation-metrics.json');
            if (!response.ok) throw new Error('Failed to fetch curation data');
            
            metricsData = await response.json();
            templatesData = metricsData.templates.map(template => ({
                templateName: template.name,
                overallScore: template.overallScore,
                tier: template.tier,
                categoryScores: template.categoryScores,
                lastUpdated: new Date(template.lastUpdated).toLocaleDateString()
            }));
            
            updateDashboard();
        } catch (error) {
            console.error('Error fetching curation data:', error);
            showError('Failed to load template data. Please refresh the page.');
        }
    }
    
    function showError(message) {
        const errorDiv = document.createElement('div');
        errorDiv.className = 'fixed top-4 right-4 bg-red-500 text-white p-4 rounded-lg shadow-lg z-50';
        errorDiv.textContent = message;
        document.body.appendChild(errorDiv);
        
        setTimeout(() => {
            if (errorDiv.parentNode) {
                errorDiv.parentNode.removeChild(errorDiv);
            }
        }, 5000);
    }
    
    function updateDashboard() {
        if (!metricsData) return;
        
        // Update summary cards
        updateSummaryCards();
        
        // Update charts
        updateCharts();
        
        // Update templates table
        renderTemplatesTable(templatesData);
        
        // Update last updated timestamp
        document.getElementById('lastUpdated').textContent = 
            new Date(metricsData.lastGenerated).toLocaleString();
    }
    
    function updateSummaryCards() {
        if (!metricsData) return;
        
        document.getElementById('premiumCount').textContent = metricsData.totals.premium;
        document.getElementById('featuredCount').textContent = metricsData.totals.featured;
        document.getElementById('recommendedCount').textContent = metricsData.totals.recommended;
        document.getElementById('standardCount').textContent = metricsData.totals.standard;
        document.getElementById('communityCount').textContent = metricsData.totals.community;
    }
    
    let scoreChart = null;
    let tierChart = null;
    
    function updateCharts() {
        if (!metricsData) return;
        
        // Score Distribution Chart
        const scoreCtx = document.getElementById('scoreChart').getContext('2d');
        if (scoreChart) scoreChart.destroy();
        
        scoreChart = new Chart(scoreCtx, {
            type: 'bar',
            data: {
                labels: metricsData.scoreBuckets.map(bucket => bucket.range),
                datasets: [{
                    label: 'Number of Templates',
                    data: metricsData.scoreBuckets.map(bucket => bucket.count),
                    backgroundColor: 'rgba(59, 130, 246, 0.6)',
                    borderColor: 'rgba(59, 130, 246, 1)',
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            stepSize: 1
                        }
                    }
                }
            }
        });
        
        // Tier Distribution Chart
        const tierCtx = document.getElementById('tierChart').getContext('2d');
        if (tierChart) tierChart.destroy();
        
        const tierData = [
            metricsData.totals.premium,
            metricsData.totals.featured,
            metricsData.totals.recommended,
            metricsData.totals.standard,
            metricsData.totals.community
        ];
        
        tierChart = new Chart(tierCtx, {
            type: 'doughnut',
            data: {
                labels: ['Premium', 'Featured', 'Recommended', 'Standard', 'Community'],
                datasets: [{
                    data: tierData,
                    backgroundColor: [
                        '#9333ea', // Purple for Premium
                        '#3b82f6', // Blue for Featured
                        '#10b981', // Green for Recommended
                        '#f59e0b', // Orange for Standard
                        '#6b7280'  // Gray for Community
                    ]
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom'
                    }
                }
            }
        });
    }

    function renderTemplatesTable(data) {
        const tableBody = document.getElementById('templatesTableBody');
        tableBody.replaceChildren();

        function cell(row, text, className = 'px-6 py-4') {
            const td = document.createElement('td');
            td.className = className;
            td.textContent = text;
            row.appendChild(td);
            return td;
        }

        const tiers = new Set(['premium', 'featured', 'recommended', 'standard', 'community']);
        data.forEach(template => {
            const row = document.createElement('tr');
            cell(row, template.templateName, 'px-6 py-4 whitespace-nowrap');
            const tierCell = cell(row, '');
            const badge = document.createElement('span');
            const tier = String(template.tier ?? '').toLowerCase();
            badge.className = tiers.has(tier) ? 'tier-badge tier-' + tier : 'tier-badge';
            badge.textContent = String(template.tier ?? '');
            tierCell.appendChild(badge);
            const overall = typeof template.overallScore === 'number' && Number.isFinite(template.overallScore)
                ? template.overallScore.toFixed(1) : 'N/A';
            cell(row, overall);

            const scores = template.categoryScores ?? {};
            cell(row, [
                'Quality: ' + (scores.quality ?? ''),
                'Community: ' + (scores.community ?? ''),
                'Engagement: ' + (scores.engagement ?? ''),
                'Maintenance: ' + (scores.maintenance ?? ''),
                'Innovation: ' + (scores.innovation ?? '')
            ].join(', '));
            cell(row, template.lastUpdated);
            const detailsCell = cell(row, '');
            const button = document.createElement('button');
            button.className = 'text-blue-600 hover:text-blue-900';
            button.textContent = 'Details';
            detailsCell.appendChild(button);
            tableBody.appendChild(row);
        });
    }

    function setupEventListeners() {
        document.getElementById('refreshBtn').addEventListener('click', () => {
            fetchCurationData(); // Refresh data from source
        });
    }

    function initDashboard() {
        setupEventListeners();
        fetchCurationData(); // Initial data load
    }

    initDashboard();
});
