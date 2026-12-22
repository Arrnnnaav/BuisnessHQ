// OpenAI Ads Workspace Component
// Renders the OpenAI Ads dashboard with campaigns, insights, audiences, creatives, billing

class OpenAIAdsWorkspace extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.campaigns = [];
    this.insights = null;
    this.audiences = [];
    this.creatives = [];
    this.billing = null;
    this.advertisers = [];
    this.activeTab = 'campaigns';
    this.selectedAdvertiserId = null;
    this.dateRange = 'last_30_days';
  }

  connectedCallback() {
    this.render();
    this.attachListeners();
    this.loadAdvertisers();
  }

  attachListeners() {
    const tabs = this.shadowRoot.querySelectorAll('.tab-btn');
    tabs.forEach(btn => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab;
        this.render();
        this.attachListeners();
        this.loadTabData();
      });
    });

    const advertiserSelect = this.shadowRoot.querySelector('#advertiser-select');
    if (advertiserSelect) {
      advertiserSelect.addEventListener('change', (e) => {
        this.selectedAdvertiserId = e.target.value;
        this.loadTabData();
      });
    }

    const dateSelect = this.shadowRoot.querySelector('#date-range-select');
    if (dateSelect) {
      dateSelect.addEventListener('change', (e) => {
        this.dateRange = e.target.value;
        this.loadTabData();
      });
    }

    const createBtn = this.shadowRoot.querySelector('#create-campaign-btn');
    if (createBtn) {
      createBtn.addEventListener('click', () => this.showCreateCampaignModal());
    }

    this.shadowRoot.querySelectorAll('.refresh-btn').forEach(btn => {
      btn.addEventListener('click', () => this.loadTabData());
    });
  }

  async loadAdvertisers() {
    try {
      const res = await fetch('/api/openai-ads/advertisers', { credentials: 'include' });
      if (res.ok) {
        this.advertisers = (await res.json()).advertisers ?? await res.json();
        if (this.advertisers.length && !this.selectedAdvertiserId) {
          this.selectedAdvertiserId = this.advertisers[0].id;
        }
        this.render();
        this.attachListeners();
        this.loadTabData();
      }
    } catch (e) {
      console.error('Failed to load advertisers:', e);
    }
  }

  async loadTabData() {
    if (!this.selectedAdvertiserId) return;

    try {
      if (this.activeTab === 'campaigns') {
        const res = await fetch(`/api/openai-ads/campaigns?advertiserId=${this.selectedAdvertiserId}`, { credentials: 'include' });
        if (res.ok) this.campaigns = (await res.json()).data ?? await res.json();
      } else if (this.activeTab === 'insights') {
        const res = await fetch(`/api/openai-ads/insights?advertiserId=${this.selectedAdvertiserId}&dateRange=${this.dateRange}&level=campaign`, { credentials: 'include' });
        if (res.ok) this.insights = await res.json();
      } else if (this.activeTab === 'audiences') {
        const res = await fetch(`/api/openai-ads/audiences?advertiserId=${this.selectedAdvertiserId}`, { credentials: 'include' });
        if (res.ok) this.audiences = (await res.json()).data ?? await res.json();
      } else if (this.activeTab === 'creatives') {
        const res = await fetch(`/api/openai-ads/creatives?advertiserId=${this.selectedAdvertiserId}`, { credentials: 'include' });
        if (res.ok) this.creatives = (await res.json()).data ?? await res.json();
      } else if (this.activeTab === 'billing') {
        const res = await fetch(`/api/openai-ads/billing?advertiserId=${this.selectedAdvertiserId}&dateRange=${this.dateRange}`, { credentials: 'include' });
        if (res.ok) this.billing = await res.json();
      }
      this.render();
      this.attachListeners();
    } catch (e) {
      console.error('Failed to load tab data:', e);
    }
  }

  async showCreateCampaignModal() {
    const modal = document.createElement('openai-campaign-modal');
    modal.advertiserId = this.selectedAdvertiserId;
    modal.onSubmit = async (data) => {
      const res = await fetch('/api/openai-ads/campaigns', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ advertiserId: this.selectedAdvertiserId, ...data })
      });
      if (res.ok) {
        this.loadTabData();
        modal.remove();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to create campaign');
      }
    };
    document.body.appendChild(modal);
  }

  formatCurrency(val, currency = 'INR') {
    if (val == null) return '—';
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(val);
  }

  formatNumber(val) {
    if (val == null) return '—';
    return new Intl.NumberFormat('en-IN').format(val);
  }

  renderTabContent() {
    switch (this.activeTab) {
      case 'campaigns': return this.renderCampaignsTab();
      case 'insights': return this.renderInsightsTab();
      case 'audiences': return this.renderAudiencesTab();
      case 'creatives': return this.renderCreativesTab();
      case 'billing': return this.renderBillingTab();
      default: return '<div class="empty">Select a tab</div>';
    }
  }

  renderCampaignsTab() {
    if (!this.campaigns.length) {
      return `<div class="empty">No campaigns found. <button id="create-campaign-btn" class="primary">Create Campaign</button></div>`;
    }
    return `
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Objective</th>
              <th>Status</th>
              <th>Budget</th>
              <th>Spend</th>
              <th>Impressions</th>
              <th>CTR</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${this.campaigns.map(c => `
              <tr>
                <td>${c.name}</td>
                <td>${c.objective}</td>
                <td><span class="status-badge ${c.status?.toLowerCase()}">${c.status}</span></td>
                <td>${this.formatCurrency(c.daily_budget ? c.daily_budget / 100 : (c.lifetime_budget ? c.lifetime_budget / 100 : 0))} ${c.budget_type === 'daily' ? '/day' : '/lifetime'}</td>
                <td>${this.formatCurrency((c.spend ?? 0) / 100)}</td>
                <td>${this.formatNumber(c.impressions)}</td>
                <td>${c.ctr ? c.ctr.toFixed(2) + '%' : '—'}</td>
                <td>
                  ${c.status === 'PAUSED' ? `<button class="icon-btn activate-campaign" data-id="${c.id}" data-advertiser="${this.selectedAdvertiserId}" title="Activate (needs approval)">▶</button>` : ''}
                  <button class="icon-btn edit-campaign" data-id="${c.id}" title="Edit">✎</button>
                  <button class="icon-btn view-insights" data-id="${c.id}" title="View Insights">📊</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderInsightsTab() {
    if (!this.insights?.data?.length) {
      return `<div class="empty">No insights data for this period.</div>`;
    }
    return `
      <div class="metrics-grid">
        ${this.insights.data.map(c => `
          <div class="metric-card">
            <h4>${c.campaign_name ?? c.campaign_id}</h4>
            <div class="metric-row"><span>Spend</span><strong>${this.formatCurrency((c.spend ?? 0) / 100)}</strong></div>
            <div class="metric-row"><span>Impressions</span><strong>${this.formatNumber(c.impressions)}</strong></div>
            <div class="metric-row"><span>Clicks</span><strong>${this.formatNumber(c.clicks)}</strong></div>
            <div class="metric-row"><span>CTR</span><strong>${c.ctr ? c.ctr.toFixed(2) + '%' : '—'}</strong></div>
            <div class="metric-row"><span>CPC</span><strong>${this.formatCurrency((c.cpc ?? 0) / 100)}</strong></div>
            <div class="metric-row"><span>CPM</span><strong>${this.formatCurrency((c.cpm ?? 0) / 100)}</strong></div>
            <div class="metric-row"><span>Conversions</span><strong>${this.formatNumber(c.conversions)}</strong></div>
            <div class="metric-row"><span>Cost/Conv</span><strong>${this.formatCurrency((c.cost_per_conversion ?? 0) / 100)}</strong></div>
            <div class="metric-row"><span>ROAS</span><strong>${c.roas ? c.roas.toFixed(2) + 'x' : '—'}</strong></div>
          </div>
        `).join('')}
      </div>
    `;
  }

  renderAudiencesTab() {
    if (!this.audiences.length) {
      return `<div class="empty">No audiences found.</div>`;
    }
    return `
      <div class="table-container">
        <table>
          <thead><tr><th>Name</th><th>Type</th><th>Status</th><th>Size</th><th>Created</th></tr></thead>
          <tbody>
            ${this.audiences.map(a => `
              <tr>
                <td>${a.name}</td>
                <td>${a.type}</td>
                <td><span class="status-badge ${a.status?.toLowerCase()}">${a.status}</span></td>
                <td>${this.formatNumber(a.size)}</td>
                <td>${new Date(a.created_time * 1000).toLocaleDateString()}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderCreativesTab() {
    if (!this.creatives.length) {
      return `<div class="empty">No creatives found.</div>`;
    }
    return `
      <div class="creatives-grid">
        ${this.creatives.map(c => `
          <div class="creative-card">
            ${c.image_url ? `<img src="${c.image_url}" alt="${c.name}" loading="lazy">` : ''}
            <div class="creative-info">
              <strong>${c.name}</strong>
              <span>Type: ${c.type}</span>
              <span>ID: ${c.id}</span>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  renderBillingTab() {
    if (!this.billing) {
      return `<div class="empty">No billing data for this period.</div>`;
    }
    return `
      <div class="metrics-grid">
        <div class="metric-card">
          <h4>Billing Summary</h4>
          <div class="metric-row"><span>Total Spend</span><strong>${this.formatCurrency(this.billing.total_spend ?? 0)}</strong></div>
          <div class="metric-row"><span>Currency</span><strong>${this.billing.currency ?? 'INR'}</strong></div>
          <div class="metric-row"><span>Period</span><strong>${this.billing.period ?? this.dateRange}</strong></div>
          <div class="metric-row"><span>Payment Method</span><strong>${this.billing.payment_method ?? '—'}</strong></div>
        </div>
        <div class="metric-card">
          <h4>Transactions</h4>
          ${(this.billing.transactions ?? []).map(t => `
            <div class="metric-row"><span>${new Date(t.date * 1000).toLocaleDateString()}</span><strong>${this.formatCurrency(t.amount)}</strong></div>
          `).join('') || '<div class="empty">No transactions</div>'}
        </div>
      </div>
    `;
  }

  render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; padding: 16px; font-family: system-ui, sans-serif; }
        .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
        .tabs { display: flex; gap: 8px; margin-bottom: 16px; border-bottom: 1px solid var(--border, #e0e0e0); padding-bottom: 8px; }
        .tab-btn { padding: 8px 16px; border: none; background: transparent; cursor: pointer; border-radius: 4px; font-size: 14px; }
        .tab-btn.active { background: var(--primary, #0066ff); color: white; }
        .controls { display: flex; gap: 12px; align-items: center; margin-bottom: 16px; flex-wrap: wrap; }
        .select { padding: 8px 12px; border: 1px solid var(--border, #ddd); border-radius: 4px; background: white; }
        .btn { padding: 8px 16px; border: none; border-radius: 4px; cursor: pointer; font-size: 14px; }
        .btn.primary { background: var(--primary, #0066ff); color: white; }
        .btn.icon { padding: 8px; }
        .table-container { overflow-x: auto; }
        table { width: 100%; border-collapse: collapse; font-size: 13px; }
        th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--border, #eee); }
        th { background: var(--bg-secondary, #f5f5f5); font-weight: 600; }
        .status-badge { padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 600; text-transform: uppercase; }
        .status-badge.active { background: #e8f5e9; color: #2e7d32; }
        .status-badge.paused { background: #fff3e0; color: #ef6c00; }
        .status-badge.draft { background: #f5f5f5; color: #757575; }
        .metric-card { background: var(--card-bg, white); border: 1px solid var(--border, #eee); border-radius: 8px; padding: 16px; }
        .metric-card h4 { margin: 0 0 12px; font-size: 14px; }
        .metric-row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 13px; }
        .metric-row span { color: #666; }
        .metric-row strong { color: #111; }
        .metrics-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
        .creatives-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; }
        .creative-card { border: 1px solid var(--border, #eee); border-radius: 8px; overflow: hidden; background: white; }
        .creative-card img { width: 100%; aspect-ratio: 1; object-fit: cover; }
        .creative-info { padding: 8px; font-size: 12px; }
        .empty { text-align: center; padding: 40px; color: #666; }
        .empty .btn { margin-top: 12px; }
      </style>
      <div class="header">
        <h2>OpenAI Ads</h2>
        <div class="controls">
          <select id="advertiser-select" class="select">
            ${this.advertisers.map(a => `<option value="${a.id}" ${a.id === this.selectedAdvertiserId ? 'selected' : ''}>${a.name} (${a.id})</option>`).join('')}
          </select>
          <button id="create-campaign-btn" class="btn primary">+ Create Campaign</button>
        </div>
      </div>
      <div class="tabs">
        <button class="tab-btn ${this.activeTab === 'campaigns' ? 'active' : ''}" data-tab="campaigns">Campaigns</button>
        <button class="tab-btn ${this.activeTab === 'insights' ? 'active' : ''}" data-tab="insights">Insights</button>
        <button class="tab-btn ${this.activeTab === 'audiences' ? 'active' : ''}" data-tab="audiences">Audiences</button>
        <button class="tab-btn ${this.activeTab === 'creatives' ? 'active' : ''}" data-tab="creatives">Creatives</button>
        <button class="tab-btn ${this.activeTab === 'billing' ? 'active' : ''}" data-tab="billing">Billing</button>
      </div>
      <div class="controls">
        <select id="date-range-select" class="select">
          <option value="today" ${this.dateRange === 'today' ? 'selected' : ''}>Today</option>
          <option value="yesterday" ${this.dateRange === 'yesterday' ? 'selected' : ''}>Yesterday</option>
          <option value="last_7_days" ${this.dateRange === 'last_7_days' ? 'selected' : ''}>Last 7 Days</option>
          <option value="last_30_days" ${this.dateRange === 'last_30_days' ? 'selected' : ''}>Last 30 Days</option>
          <option value="last_90_days" ${this.dateRange === 'last_90_days' ? 'selected' : ''}>Last 90 Days</option>
          <option value="this_month" ${this.dateRange === 'this_month' ? 'selected' : ''}>This Month</option>
          <option value="last_month" ${this.dateRange === 'last_month' ? 'selected' : ''}>Last Month</option>
        </select>
        <button class="btn refresh-btn">↻ Refresh</button>
      </div>
      ${this.renderTabContent()}
    `;
  }
}

customElements.define('openai-ads-workspace', OpenAIAdsWorkspace);