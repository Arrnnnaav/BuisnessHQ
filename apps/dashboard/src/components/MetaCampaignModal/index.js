// Meta Campaign Create Modal
class MetaCampaignModal extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.accountId = null;
  }

  connectedCallback() {
    this.render();
    this.attachListeners();
  }

  attachListeners() {
    this.shadowRoot.querySelector('#cancel-btn').addEventListener('click', () => this.remove());
    this.shadowRoot.querySelector('#submit-btn').addEventListener('click', () => this.submit());
    this.shadowRoot.querySelector('.modal-overlay').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.remove();
    });
  }

  async submit() {
    const formData = {
      name: this.shadowRoot.querySelector('#campaign-name').value,
      objective: this.shadowRoot.querySelector('#campaign-objective').value,
      budget_type: this.shadowRoot.querySelector('#budget-type').value,
      daily_budget: this.shadowRoot.querySelector('#daily-budget').value ? parseInt(this.shadowRoot.querySelector('#daily-budget').value) * 100 : null,
      lifetime_budget: this.shadowRoot.querySelector('#lifetime-budget').value ? parseInt(this.shadowRoot.querySelector('#lifetime-budget').value) * 100 : null,
      start_time: this.shadowRoot.querySelector('#start-time').value ? new Date(this.shadowRoot.querySelector('#start-time').value).toISOString() : null,
      end_time: this.shadowRoot.querySelector('#end-time').value ? new Date(this.shadowRoot.querySelector('#end-time').value).toISOString() : null,
    };

    if (!formData.name || !formData.objective) {
      alert('Name and objective are required');
      return;
    }

    if (this.onSubmit) await this.onSubmit(formData);
  }

  render() {
    this.shadowRoot.innerHTML = `
      <style>
        .modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000; }
        .modal { background: white; border-radius: 12px; padding: 24px; width: 100%; max-width: 480px; box-shadow: 0 20px 40px rgba(0,0,0,0.2); }
        .modal h3 { margin: 0 0 20px; }
        .form-group { margin-bottom: 16px; }
        label { display: block; margin-bottom: 6px; font-weight: 500; font-size: 14px; }
        input, select { width: 100%; padding: 10px 12px; border: 1px solid #ddd; border-radius: 6px; font-size: 14px; box-sizing: border-box; }
        .row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .actions { display: flex; justify-content: flex-end; gap: 12px; margin-top: 24px; }
        .btn { padding: 10px 20px; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; }
        .btn.primary { background: #0066ff; color: white; }
        .btn.secondary { background: #f0f0f0; color: #333; }
      </style>
      <div class="modal-overlay">
        <div class="modal">
          <h3>Create Meta Campaign</h3>
          <form id="campaign-form">
            <div class="form-group">
              <label>Campaign Name</label>
              <input type="text" id="campaign-name" placeholder="e.g., Jaipur Printing - Brochures" required>
            </div>
            <div class="form-group">
              <label>Objective</label>
              <select id="campaign-objective" required>
                <option value="OUTCOME_AWARENESS">Brand Awareness</option>
                <option value="OUTCOME_TRAFFIC">Traffic</option>
                <option value="OUTCOME_ENGAGEMENT">Engagement</option>
                <option value="OUTCOME_LEADS">Leads</option>
                <option value="OUTCOME_SALES">Sales (Conversions)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Budget Type</label>
              <select id="budget-type" onchange="document.getElementById('daily-budget-group').style.display = this.value === 'daily' ? 'block' : 'none'; document.getElementById('lifetime-budget-group').style.display = this.value === 'lifetime' ? 'block' : 'none';">
                <option value="daily">Daily Budget</option>
                <option value="lifetime">Lifetime Budget</option>
              </select>
            </div>
            <div class="row">
              <div class="form-group" id="daily-budget-group">
                <label>Daily Budget (₹)</label>
                <input type="number" id="daily-budget" placeholder="500" min="100" step="100">
              </div>
              <div class="form-group" id="lifetime-budget-group" style="display: none;">
                <label>Lifetime Budget (₹)</label>
                <input type="number" id="lifetime-budget" placeholder="10000" min="1000" step="1000">
              </div>
            </div>
            <div class="row">
              <div class="form-group">
                <label>Start Date</label>
                <input type="datetime-local" id="start-time">
              </div>
              <div class="form-group">
                <label>End Date (optional)</label>
                <input type="datetime-local" id="end-time">
              </div>
            </div>
          </form>
          <div class="actions">
            <button class="btn secondary" id="cancel-btn">Cancel</button>
            <button class="btn primary" id="submit-btn">Create (Needs Approval)</button>
          </div>
        </div>
      </div>
    `;
  }
}

customElements.define('meta-campaign-modal', MetaCampaignModal);