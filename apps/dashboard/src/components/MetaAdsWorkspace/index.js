// Meta Ads Workspace Component
// Renders the Meta Ads dashboard with campaigns, insights, leads, creatives, audiences

class MetaAdsWorkspace extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.campaigns = [];
    this.insights = null;
    this.leads = [];
    this.creatives = [];
    this.audiences = [];
    this.adAccounts = [];
    this.activeTab = 'campaigns';
    this.selectedAccountId = null;
    this.dateRange = 'last_30d';
  }

  connectedCallback() {
    this.render();
    this.attachListeners();
    this.loadAdAccounts();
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

    const accountSelect = this.shadowRoot.querySelector('#ad-account-select');
    if (accountSelect) {
      accountSelect.addEventListener('change', (e) => {
        this.selectedAccountId = e.target.value;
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

    // Create campaign button
    const createBtn = this.shadowRoot.querySelector('#create-campaign-btn');
    if (createBtn) {
      createBtn.addEventListener('click', () => this.showCreateCampaignModal());
    }

    // Refresh buttons
    this.shadowRoot.querySelectorAll('.refresh-btn').forEach(btn => {
      btn.addEventListener('click', () => this.loadTabData());
    });
  }

  async loadAdAccounts() {
    try {
      const res = await fetch('/api/meta/adaccounts', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        this.adAccounts = data.data ?? data;
        if (this.adAccounts.length && !this.selectedAccountId) {
          this.selectedAccountId = this.adAccounts[0].id;
        }
        this.render();
        this.attachListeners();
        this.loadTabData();
      }
    } catch (e) {
      console.error('Failed to load ad accounts:', e);
    }
  }

  async loadTabData() {
    if (!this.selectedAccountId) return;

    try {
      if (this.activeTab === 'campaigns') {
        const res = await fetch(`/api/meta/campaigns?accountId=${this.selectedAccountId}`, { credentials: 'include' });
        if (res.ok) this.campaigns = (await res.json()).data ?? await res.json();
      } else if (this.activeTab === 'insights') {
        const res = await fetch(`/api/meta/insights?accountId=${this.selectedAccountId}&datePreset=${this.dateRange}&level=campaign`, { credentials: 'include' });
        if (res.ok) this.insights = await res.json();
      } else if (this.activeTab === 'leads') {
        const res = await fetch(`/api/meta/leads?pageId=${this.selectedAccountId}`, { credentials: 'include' });
        if (res.ok) this.leads = (await res.json()).data ?? await res.json();
      } else if (this.activeTab === 'creatives') {
        const res = await fetch(`/api/meta/creatives?accountId=${this.selectedAccountId}`, { credentials: 'include' });
        if (res.ok) this.creatives = (await res.json()).data ?? await res.json();
      } else if (this.activeTab === 'audiences') {
        const res = await fetch(`/api/meta/audiences?accountId=${this.selectedAccountId}`, { credentials: 'include' });
        if (res.ok) this.audiences = (await res.json()).data ?? await res.json();
      }
      this.render();
      this.attachListeners();
    } catch (e) {
      console.error('Failed to load tab data:', e);
    }
  }

  async showCreateCampaignModal() {
    const modal = document.createElement('meta-campaign-modal');
    modal.accountId = this.selectedAccountId;
    modal.onSubmit = async (data) => {
      const res = await fetch('/api/meta/campaigns', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: this.selectedAccountId, ...data })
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

  formatCurrency(val) {
    if (val == null) return '—';
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);
  }

  formatNumber(val) {
    if (val == null) return '—';
    return new Intl.NumberFormat('en-IN').format(val);
  }

  renderTabContent() {
    switch (this.activeTab) {
      case 'campaigns':
        return this.renderCampaignsTab();
      case 'insights':
        return this.renderInsightsTab();
      case 'leads':
        return this.renderLeadsTab();
      case 'creatives':
        return this.renderCreativesTab();
      case 'audiences':
        return this.renderAudiencesTab();
      default:
        return '<div class="empty">Select a tab</div>';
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
                <td><span class="status-badge ${c.effective_status ?? c.status}">${c.effective_status ?? c.status}</span></td>
                <td>${this.formatCurrency(c.daily_budget ? c.daily_budget / 100 : (c.lifetime_budget ? c.lifetime_budget / 100 : 0))} ${c.daily_budget ? '/day' : '/lifetime'}</td>
                <td>${this.formatCurrency((c.spend ?? 0) / 100)}</td>
                <td>${this.formatNumber(c.impressions)}</td>
                <td>${c.ctr ? c.ctr.toFixed(2) + '%' : '—'}</td>
                <td>
                  ${c.status === 'PAUSED' ? `
                    <button class="icon-btn activate-campaign" data-id="${c.id}" title="Activate (needs approval)">▶</button>
                  ` : ''}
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

  renderLeadsTab() {
    if (!this.leads.length) {
      return `<div class="empty">No leads found.</div>`;
    }
    return `
      <div class="table-container">
        <table>
          <thead>
            <tr><th>Form</th><th>Name</th><th>Email</th><th>Phone</th><th>Created</th></tr>
          </thead>
          <tbody>
            ${this.leads.map(l => `
              <tr>
                <td>${l.formName ?? l.form_id}</td>
                <td>${l.field_data?.find(f => f.name === 'full_name')?.values?.[0] ?? l.field_data?.find(f => f.name === 'name')?.values?.[0] ?? '—'}</td>
                <td>${l.field_data?.find(f => f.name === 'email')?.values?.[0] ?? '—'}</td>
                <td>${l.field_data?.find(f => f.name === 'phone_number')?.values?.[0] ?? '—'}</td>
                <td>${new Date(l.created_time * 1000).toLocaleString()}</td>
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
            ${c.video_id ? `<video src="https://www.facebook.com/ads/library/video/?id=${c.video_id}" controls></video>` : ''}
            <div class="creative-info">
              <strong>${c.name}</strong>
              <span>ID: ${c.id}</span>
            </div>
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
          <thead><tr><th>Name</th><th>Status</th><th>Size</th><th>Created</th></tr></thead>
          <tbody>
            ${this.audiences.map(a => `
              <tr>
                <td>${a.name}</td>
                <td><span class="status-badge ${a.delivery_status?.toLowerCase()}">${a.delivery_status}</span></td>
                <td>${this.formatNumber(a.approximate_count)}</td>
                <td>${new Date(a.time_created * 1000).toLocaleDateString()}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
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
        .status-badge.pending_review { background: #e3f2fd; color: #1565c0; }
        .status-badge.draft { background: #f5f5f5; color: #757575; }
        .status-badge.active, .status-badge.paused, .status-badge.pending_review, .status-badge.draft { }
        .metric-card { background: var(--card-bg, white); border: 1px solid var(--border, #eee); border-radius: 8px; padding: 16px; }
        .metric-card h4 { margin: 0 0 12px; font-size: 14px; }
        .metric-row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 13px; }
        .metric-row span { color: #666; }
        .metric-row strong { color: #111; }
        .metrics-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
        .creatives-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; }
        .creative-card { border: 1px solid var(--border, #eee); border-radius: 8px; overflow: hidden; background: white; }
        .creative-card img, .creative-card video { width: 100%; aspect-ratio: 1; object-fit: cover; }
        .creative-info { padding: 8px; font-size: 12px; }
        .empty { text-align: center; padding: 40px; color: #666; }
        .empty .btn { margin-top: 12px; }
      </style>
      <div class="header">
        <h2>Meta Ads</h2>
        <div class="controls">
          <select id="ad-account-select" class="select">
            ${this.adAccounts.map(a => `<option value="${a.id}" ${a.id === this.selectedAccountId ? 'selected' : ''}>${a.name} (${a.id})</option>`).join('')}
          </select>
          <button id="create-campaign-btn" class="btn primary">+ Create Campaign</button>
        </div>
      </div>
      <div class="tabs">
        <button class="tab-btn ${this.activeTab === 'campaigns' ? 'active' : ''}" data-tab="campaigns">Campaigns</button>
        <button class="tab-btn ${this.activeTab === 'insights' ? 'active' : ''}" data-tab="insights">Insights</button>
        <button class="tab-btn ${this.activeTab === 'leads' ? 'active' : ''}" data-tab="leads">Leads</button>
        <button class="tab-btn ${this.activeTab === 'creatives' ? 'active' : ''}" data-tab="creatives">Creatives</button>
        <button class="tab-btn ${this.activeTab === 'audiences' ? 'active' : ''}" data-tab="audiences">Audiences</button>
      </div>
      <div class="controls">
        <select id="date-range-select" class="select">
          <option value="today" ${this.dateRange === 'today' ? 'selected' : ''}>Today</option>
          <option value="yesterday" ${this.dateRange === 'yesterday' ? 'selected' : ''}>Yesterday</option>
          <option value="last_7d" ${this.dateRange === 'last_7d' ? 'selected' : ''}>Last 7 Days</option>
          <option value="last_30d" ${this.dateRange === 'last_30d' ? 'selected' : ''}>Last 30 Days</option>
          <option value="last_90d" ${this.dateRange === 'last_90d' ? 'selected' : ''}>Last 90 Days</option>
          <option value="this_month" ${this.dateRange === 'this_month' ? 'selected' : ''}>This Month</option>
          <option value="last_month" ${this.dateRange === 'last_month' ? 'selected' : ''}>Last Month</option>
        </select>
        <button class="btn refresh-btn">↻ Refresh</button>
      </div>
      ${this.renderTabContent()}
    `;
  }
}

customElements.define('meta-ads-workspace', MetaAdsWorkspace);