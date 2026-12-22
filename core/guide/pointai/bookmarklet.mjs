// PointAI Bookmarklet
// Users drag this to their bookmarks bar, then click it on any external site to inject PointAI guidance.
// Works without browser extension by injecting a lightweight guidance overlay.

const BOOKMARKLET_CODE = `
javascript:(function(){
  if(window.__pointaiLoaded) return;
  window.__pointaiLoaded = true;

  // Configuration - point to your BusinessOS instance
  const POINT_AI_ORIGIN = window.location.origin.includes('localhost')
    ? 'http://localhost:4173'
    : window.location.origin;

  // Inject styles
  const style = document.createElement('style');
  style.textContent = \`
    .pointai-overlay {
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 2147483647;
      font-family: Inter, ui-sans-serif, system-ui, sans-serif;
    }
    .pointai-highlight {
      position: absolute;
      border: 3px solid #246bfe;
      border-radius: 6px;
      box-shadow: 0 0 0 9999px rgba(36, 107, 254, 0.15);
      pointer-events: auto;
      transition: all 0.2s ease;
      z-index: 2147483647;
    }
    .pointai-highlight:hover {
      box-shadow: 0 0 0 9999px rgba(36, 107, 254, 0.3);
    }
    .pointai-tooltip {
      position: absolute;
      background: #17212b;
      color: #e9eef4;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 13px;
      line-height: 1.5;
      max-width: 280px;
      box-shadow: 0 8px 28px rgba(23, 33, 43, 0.4);
      z-index: 2147483648;
      pointer-events: none;
      font-family: Inter, ui-sans-serif, system-ui, sans-serif;
    }
    .pointai-tooltip::before {
      content: '';
      position: absolute;
      width: 0;
      height: 0;
      border: 8px solid transparent;
    }
    .pointai-tooltip-top::before {
      bottom: -16px;
      left: 50%;
      margin-left: -8px;
      border-top-color: #17212b;
    }
    .pointai-tooltip-bottom::before {
      top: -16px;
      left: 50%;
      margin-left: -8px;
      border-bottom-color: #17212b;
    }
    .pointai-tooltip-left::before {
      right: -16px;
      top: 50%;
      margin-top: -8px;
      border-left-color: #17212b;
    }
    .pointai-tooltip-right::before {
      left: -16px;
      top: 50%;
      margin-top: -8px;
      border-right-color: #17212b;
    }
    .pointai-panel {
      position: fixed;
      bottom: 24px;
      right: 24px;
      width: 360px;
      background: #fff;
      border-radius: 12px;
      box-shadow: 0 20px 40px rgba(23,33,43,0.2);
      z-index: 2147483648;
      font-family: Inter, ui-sans-serif, system-ui, sans-serif;
      border: 1px solid #e8ecef;
      overflow: hidden;
    }
    .pointai-panel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 16px;
      border-bottom: 1px solid #e8ecef;
    }
    .pointai-panel-title {
      font-weight: 600;
      font-size: 14px;
      color: #17212b;
    }
    .pointai-panel-close {
      background: none;
      border: none;
      color: #77818b;
      cursor: pointer;
      padding: 4px;
      font-size: 18px;
      line-height: 1;
    }
    .pointai-panel-close:hover { color: #17212b; }
    .pointai-panel-body {
      padding: 16px;
      max-height: 400px;
      overflow-y: auto;
    }
    .pointai-step {
      padding: 12px 0;
      border-bottom: 1px solid #e8ecef;
    }
    .pointai-step:last-child { border-bottom: none; }
    .pointai-step-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: #246bfe;
      color: #fff;
      font-size: 11px;
      font-weight: 600;
      margin-right: 10px;
      flex-shrink: 0;
    }
    .pointai-step-content {
      display: inline-block;
      vertical-align: top;
      width: calc(100% - 42px);
    }
    .pointai-step-title {
      font-weight: 600;
      font-size: 13px;
      color: #17212b;
      margin-bottom: 4px;
    }
    .pointai-step-desc {
      font-size: 12px;
      color: #77818b;
      line-height: 1.5;
    }
    .pointai-step-selector {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 11px;
      color: #246bfe;
      background: #e8f0ff;
      padding: 2px 6px;
      border-radius: 4px;
      display: inline-block;
      margin-top: 4px;
      word-break: break-all;
    }
    .pointai-step-value {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 11px;
      color: #168a5b;
      background: #e8f8ee;
      padding: 2px 6px;
      border-radius: 4px;
      display: inline-block;
      margin-top: 4px;
      word-break: break-all;
    }
    .pointai-actions {
      display: flex;
      gap: 8px;
      padding-top: 12px;
      border-top: 1px solid #e8ecef;
      margin-top: 16px;
    }
    .pointai-btn {
      flex: 1;
      padding: 10px 16px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      border: none;
      transition: background 0.15s;
    }
    .pointai-btn-primary {
      background: #246bfe;
      color: #fff;
    }
    .pointai-btn-primary:hover { background: #1a5cd8; }
    .pointai-btn-secondary {
      background: #f0f0f0;
      color: #374151;
    }
    .pointai-btn-secondary:hover { background: #e0e0e0; }
    .pointai-progress {
      height: 4px;
      background: #e8ecef;
      border-radius: 2px;
      margin-bottom: 12px;
      overflow: hidden;
    }
    .pointai-progress-bar {
      height: 100%;
      background: #246bfe;
      border-radius: 2px;
      transition: width 0.3s ease;
    }
    .pointai-empty {
      text-align: center;
      padding: 32px 16px;
      color: #77818b;
    }
    .pointai-element-hint {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 11px;
      color: #246bfe;
      background: #e8f0ff;
      padding: 2px 6px;
      border-radius: 4px;
      display: inline-block;
      margin-top: 4px;
      word-break: break-all;
    }
    .pointai-hint-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: #e8f0ff;
      color: #246bfe;
      font-size: 10px;
      margin-right: 6px;
      flex-shrink: 0;
    }
    @keyframes pointai-pulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(36, 107, 254, 0.4); }
      50% { box-shadow: 0 0 0 8px rgba(36, 107, 254, 0); }
    }
    .pointai-pulse {
      animation: pointai-pulse 2s infinite;
    }
    .pointai-step-current {
      background: #f0f5ff;
    }
    .pointai-step-done {
      opacity: 0.6;
    }
    .pointai-step-done .pointai-step-num {
      background: #168a5b;
    }
  \`;
  document.head.appendChild(style);

  // Create overlay for highlighting elements
  const overlay = document.createElement('div');
  overlay.className = 'pointai-overlay';
  overlay.id = 'pointai-overlay';
  document.body.appendChild(overlay);

  // Create panel
  const panel = document.createElement('div');
  panel.className = 'pointai-panel';
  panel.id = 'pointai-panel';
  panel.innerHTML = \`
    <div class="pointai-panel-header">
      <span class="pointai-panel-title">PointAI Guide</span>
      <button class="pointai-panel-close" aria-label="Close">×</button>
    </div>
    <div class="pointai-panel-body" id="pointai-body">
      <div class="pointai-empty">Click "Start Guide" to begin</div>
    </div>
    <div class="pointai-progress" style="display: none;">
      <div class="pointai-progress-bar" style="width: 0%"></div>
    </div>
    <div class="pointai-actions" style="display: none;">
      <button class="pointai-btn pointai-btn-secondary" id="pointai-prev">Previous</button>
      <button class="pointai-btn pointai-btn-primary" id="pointai-next">Next</button>
    </div>
  \`;
  document.body.appendChild(panel);

  // State
  let currentPlaybook = null;
  let currentStep = 0;
  let currentHighlight = null;
  let sessionId = null;

  // Playbooks with detailed selectors and values
  const PLAYBOOKS = {
    'search-console': {
      title: 'Connect Google Search Console',
      url: 'https://search.google.com/search-console',
      host: 'search.google.com',
      steps: [
        {
          step: 1,
          title: 'Open Search Console',
          description: 'Open Google Search Console and choose the verified property for your website.',
          action: 'open',
          selector: null,
          url: 'https://search.google.com/search-console'
        },
        {
          step: 2,
          title: 'Open Settings',
          description: 'Click the gear icon (Settings) in the bottom-left sidebar.',
          action: 'click',
          selector: 'a[href*="/settings"] svg, [aria-label="Settings"] svg, [title="Settings"]',
          text: 'Settings'
        },
        {
          step: 3,
          title: 'Open Ownership Verification',
          description: 'In Settings, click "Ownership verification" in the left sidebar.',
          action: 'click',
          selector: 'a[href*="ownership"], [href*="verification"]',
          text: 'Ownership verification'
        },
        {
          step: 4,
          title: 'Verify Property',
          description: 'Confirm the property matches your website. Copy the HTML tag or DNS record if needed.',
          action: 'confirm',
          selector: '.verification-method, [data-testid="verification-method"]',
          text: 'HTML tag'
        },
        {
          step: 5,
          title: 'Return to BusinessOS',
          description: 'Return to BusinessOS and continue. Do not paste passwords or private keys into PointAI.',
          action: 'return',
          selector: null
        }
      ]
    },
    'search-console-oauth': {
      title: 'Connect Search Console via OAuth',
      url: 'https://search.google.com/search-console',
      host: 'search.google.com',
      steps: [
        {
          step: 1,
          title: 'Start OAuth in BusinessOS',
          description: 'In BusinessOS, go to AI & Connections → Search Console → Connect.',
          action: 'open',
          selector: null,
          url: null
        },
        {
          step: 2,
          title: 'Grant Permission',
          description: 'Google will ask for permission. Click "Allow" to grant BusinessOS access.',
          action: 'click',
          selector: 'button[data-approval="allow"], button[jsname="LgbsSe"]',
          text: 'Allow'
        },
        {
          step: 3,
          title: 'Select Property',
          description: 'Choose the verified Search Console property for your website.',
          action: 'click',
          selector: '[data-property-id], .property-selector',
          text: 'Select property'
        },
        {
          step: 3,
          title: 'Complete in BusinessOS',
          description: 'Return to BusinessOS - the connection will be saved automatically.',
          action: 'return',
          selector: null
        }
      ]
    },
    'wordpress': {
      title: 'Connect WordPress Staging',
      url: 'https://wordpress.com',
      host: 'wordpress.com',
      steps: [
        {
          step: 1,
          title: 'Open Staging Admin',
          description: 'Open your WordPress staging site admin (not production). URL should be like staging.yoursite.com/wp-admin.',
          action: 'open',
          selector: null,
          url: null
        },
        {
          step: 2,
          title: 'Open Application Passwords',
          description: 'Go to Users → Profile → Application Passwords. Create a new password named "BusinessOS".',
          action: 'click',
          selector: 'a[href*="profile.php"], #your-profile a[href*="profile"]',
          text: 'Profile'
        },
        {
          step: 3,
          title: 'Create Application Password',
          description: 'Click "Add New Application Password", name it "BusinessOS Connector", copy the generated password.',
          action: 'click',
          selector: 'button:contains("Add New"), #wpbody-content .button-primary',
          text: 'Add New Application Password'
        },
        {
          step: 4,
          title: 'Copy Password',
          description: "Copy the generated password (you won't see it again). It looks like: xxxx xxxx xxxx xxxx.",
          action: 'copy',
          selector: '.app-password-input, input[readonly]',
          value: 'Copy the generated password'
        },
        {
          step: 5,
          title: 'Verify Staging URL',
          description: 'Confirm the URL is a separate HTTPS staging origin from production (e.g., https://staging.yoursite.com).',
          action: 'confirm',
          selector: '#siteurl, input[name="siteurl"]',
          value: 'https://staging.yourdomain.com'
        },
        {
          step: 5,
          title: 'Return to BusinessOS',
          description: 'Paste the Application Password and Staging URL into BusinessOS Connections. PointAI never reads the field value.',
          action: 'return',
          selector: null
        }
      ]
    },
    'google-analytics': {
      title: 'Connect Google Analytics (GA4)',
      url: 'https://analytics.google.com',
      host: 'analytics.google.com',
      steps: [
        {
          step: 1,
          title: 'Open GA4 Admin',
          description: 'Open Google Analytics, click Admin (gear icon) at bottom left.',
          action: 'click',
          selector: '[data-test-id="navigation-admin"], a[href*="/admin"]',
          text: 'Admin'
        },
        {
          step: 2,
          title: 'Data Streams',
          description: 'In Property column, click "Data Streams". Click your web stream.',
          action: 'click',
          selector: 'a[href*="dataStreams"], td:contains("Data stream") a',
          text: 'Data Streams'
        },
        {
          step: 3,
          title: 'Measurement ID',
          description: 'Copy the Measurement ID (format: G-XXXXXXXXXX).',
          action: 'copy',
          selector: 'input[value^="G-"], .measurement-id',
          value: 'G-XXXXXXXXXX'
        },
        {
          step: 4,
          title: 'Enhanced Measurement',
          description: 'Ensure "Enhanced measurement" is ON (scroll down in stream details).',
          action: 'confirm',
          selector: '[aria-label="Enhanced measurement"]',
          value: 'ON'
        },
        {
          step: 5,
          title: 'Return to BusinessOS',
          description: 'Paste the Measurement ID into BusinessOS Connections → Google Analytics.',
          action: 'return',
          selector: null
        }
      ]
    },
    'meta-ads': {
      title: 'Connect Meta Ads (Facebook/Instagram)',
      url: 'https://business.facebook.com',
      host: 'business.facebook.com',
      steps: [
        {
          step: 1,
          title: 'Open Meta Business Suite',
          description: 'Open business.facebook.com and select your Business Account.',
          action: 'open',
          selector: null,
          url: 'https://business.facebook.com'
        },
        {
          step: 2,
          title: 'Go to Ad Accounts',
          description: 'In left sidebar, click "Ad Accounts" under Settings.',
          action: 'click',
          selector: 'a[href*="adaccounts"], [data-testid="ad_accounts_nav"]',
          text: 'Ad Accounts'
        },
        {
          step: 3,
          title: 'Copy Ad Account ID',
          description: 'Copy the Ad Account ID (format: act_123456789).',
          action: 'copy',
          selector: '[data-testid="ad_account_id"], td:contains("act_")',
          value: 'act_123456789'
        },
        {
          step: 4,
          title: 'Add BusinessOS as Partner',
          description: 'In Ad Account settings, add BusinessOS as a partner with "Manage ads" permission.',
          action: 'click',
          selector: 'button:contains("Add Partner"), [data-testid="add_partner"]',
          text: 'Add Partner'
        },
        {
          step: 5,
          title: 'Return to BusinessOS',
          description: 'Paste the Ad Account ID in BusinessOS Connections → Meta Ads.',
          action: 'return',
          selector: null
        }
      ]
    },
    'openai-ads': {
      title: 'Connect OpenAI Ads (ChatGPT Ads)',
      url: 'https://ads.openai.com',
      host: 'ads.openai.com',
      steps: [
        {
          step: 1,
          title: 'Open OpenAI Ads',
          description: 'Open ads.openai.com and sign in with your OpenAI account.',
          action: 'open',
          selector: null,
          url: 'https://ads.openai.com'
        },
        {
          step: 2,
          title: 'Get Advertiser ID',
          description: 'Copy your Advertiser ID from the top-right menu or URL.',
          action: 'copy',
          selector: '[data-advertiser-id], .advertiser-id',
          value: 'adv_123456789'
        },
        {
          step: 3,
          title: 'Create API Key',
          description: 'Go to Settings → API Keys → Create new key with "Ads Management" scope.',
          action: 'click',
          selector: 'a[href*="api-keys"], button:contains("Create Key")',
          text: 'Create API Key'
        },
        {
          step: 4,
          title: 'Copy API Key',
          description: "Copy the API key (starts with sk-). You won't see it again.",
          action: 'copy',
          selector: 'input[value^="sk-"], .api-key-display',
          value: 'sk-...'
        },
        {
          step: 5,
          title: 'Return to BusinessOS',
          description: 'Paste Advertiser ID and API Key in BusinessOS Connections → OpenAI Ads.',
          action: 'return',
          selector: null
        }
      ]
    },
    'gmail': {
      title: 'Connect Gmail / Google Workspace',
      url: 'https://myaccount.google.com',
      host: 'myaccount.google.com',
      steps: [
        {
          step: 1,
          title: 'Open Google Account',
          description: 'Open myaccount.google.com → Security → Third-party apps with account access.',
          action: 'open',
          selector: null,
          url: 'https://myaccount.google.com/security'
        },
        {
          step: 2,
          title: 'Manage Third-Party Access',
          description: 'Click "Manage third-party access" or "See all connections".',
          action: 'click',
          selector: 'a[href*="thirdparty"], button:contains("Manage")',
          text: 'Manage third-party access'
        },
        {
          step: 3,
          title: 'Add BusinessOS',
          description: 'Search for BusinessOS or add new connection with Gmail scopes.',
          action: 'click',
          selector: 'button:contains("Add"), [aria-label="Add"]',
          text: 'Add app'
        },
        {
          step: 4,
          title: 'Grant Scopes',
          description: 'Grant: https://www.googleapis.com/auth/gmail.send, https://www.googleapis.com/auth/gmail.readonly',
          action: 'confirm',
          selector: '[aria-label*="gmail.send"], [aria-label*="gmail.readonly"]',
          value: 'gmail.send, gmail.readonly'
        },
        {
          step: 5,
          title: 'Return to BusinessOS',
          description: 'Connection will be saved in BusinessOS Connections → Email.',
          action: 'return',
          selector: null
        }
      ]
    }
  };

  // Utility functions
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function getSelectorPath(element) {
    if (!element) return null;
    if (element.id) return '#' + element.id;
    let path = '';
    while (element && element.nodeType === Node.ELEMENT_NODE) {
      let selector = element.tagName.toLowerCase();
      if (element.className) {
        const classes = element.className.split(' ').filter(c => c && !c.startsWith('pointai-')).join('.');
        if (classes) selector += '.' + classes;
      }
      if (element.getAttribute('data-testid')) {
        selector += '[data-testid="' + element.getAttribute('data-testid') + '"]';
      } else if (element.getAttribute('aria-label')) {
        selector += '[aria-label="' + element.getAttribute('aria-label') + '"]';
      } else if (element.getAttribute('title')) {
        selector += '[title="' + element.getAttribute('title') + '"]';
      }
      if (element.getAttribute('href')) {
        selector += '[href*="' + element.getAttribute('href').substring(0, 50) + '"]';
      }
      if (element.getAttribute('role')) {
        selector += '[role="' + element.getAttribute('role') + '"]';
      }
      path = selector + (path ? ' > ' + path : '');
      element = element.parentElement;
    }
    return path;
  }

  function findElementBySelector(selector) {
    if (!selector) return null;
    try {
      // Try exact selector first
      let el = document.querySelector(selector);
      if (el) return el;
      // Try partial text match
      const textSelectors = ['a', 'button', 'span', 'div', 'span', 'h1', 'h2', 'h3', 'label', 'a[href]'];
      for (const tag of textSelectors) {
        const elements = document.querySelectorAll(tag);
        for (const el of elements) {
          if (el.textContent && el.textContent.trim().includes(selector.replace(/['"]/g, ''))) {
            return el;
          }
        }
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function highlightElement(element, step) {
    // Remove existing highlight
    if (currentHighlight) {
      currentHighlight.remove();
      currentHighlight = null;
    }
    if (!element) return;

    const rect = element.getBoundingClientRect();
    const highlight = document.createElement('div');
    highlight.className = 'pointai-highlight pointai-pulse';
    highlight.style.top = rect.top + window.scrollY + 'px';
    highlight.style.left = rect.left + window.scrollX + 'px';
    highlight.style.width = rect.width + 'px';
    highlight.style.height = rect.height + 'px';
    document.getElementById('pointai-overlay').appendChild(highlight);
    currentHighlight = highlight;

    // Scroll into view if needed
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function clearHighlight() {
    if (currentHighlight) {
      currentHighlight.remove();
      currentHighlight = null;
    }
  }

  function renderStep(step, index, total) {
    const body = document.getElementById('pointai-body');
    const progressBar = document.querySelector('.pointai-progress-bar');
    const prevBtn = document.getElementById('pointai-prev');
    const nextBtn = document.getElementById('pointai-next');
    const actions = document.querySelector('.pointai-actions');
    const progress = document.querySelector('.pointai-progress');

    if (!step) {
      body.innerHTML = '<div class="pointai-empty">Click "Start Guide" to begin</div>';
      document.querySelector('.pointai-progress').style.display = 'none';
      document.querySelector('.pointai-actions').style.display = 'none';
      return;
    }

    // Update progress
    const progressPercent = ((index) / total) * 100;
    if (progressBar) progressBar.style.width = progressPercent + '%';
    document.querySelector('.pointai-progress').style.display = 'block';

    // Update buttons
    if (prevBtn) {
      prevBtn.disabled = index === 0;
      prevBtn.style.opacity = index === 0 ? '0.4' : '1';
    }
    if (nextBtn) {
      if (index === total - 1) {
        nextBtn.textContent = 'Complete';
        nextBtn.onclick = completeGuide;
      } else {
        nextBtn.textContent = 'Next';
        nextBtn.onclick = nextStep;
      }
    }
    actions.style.display = 'flex';

    // Highlight element
    if (step.selector) {
      const element = findElementBySelector(step.selector);
      if (element) {
        highlightElement(element, step);
      }
    } else if (step.url) {
      // Navigate to URL
      if (confirm('Navigate to ' + step.url + '?')) {
        window.open(step.url, '_blank');
      }
    }

    // Build step HTML
    const actionLabels = {
      open: 'Open',
      click: 'Click',
      click: 'Click',
      copy: 'Copy Value',
      confirm: 'Confirm',
      return: 'Return to BusinessOS',
      open: 'Open'
    };

    let html = '<div class="pointai-step pointai-step-current" data-step="' + index + '">';
    html += '<div class="pointai-step-num">' + (index + 1) + '</div>';
    html += '<div class="pointai-step-content">';
    html += '<div class="pointai-step-title">' + escapeHtml(step.title) + '</div>';
    html += '<div class="pointai-step-desc">' + escapeHtml(step.description) + '</div>';

    if (step.selector) {
      html += '<div class="pointai-element-hint">Selector: ' + escapeHtml(step.selector) + '</div>';
    }
    if (step.value) {
      html += '<div class="pointai-step-value">Value to copy: ' + escapeHtml(step.value) + '</div>';
    }
    if (step.text) {
      html += '<div class="pointai-hint-icon">👉</div><span class="pointai-step-desc">Look for: <strong>' + escapeHtml(step.text) + '</strong></div>';
    }
    if (step.url) {
      html += '<div class="pointai-hint-icon">🔗</div><span class="pointai-step-desc">Navigate to: <a href="' + escapeHtml(step.url) + '" target="_blank" style="color: #246bfe;">' + escapeHtml(step.url) + '</a></span></div>';
    }

    html += '</div></div>';
    body.innerHTML = html;

    // Update progress bar
    if (progressBar) {
      progressBar.style.width = ((index + 1) / total) * 100 + '%';
    }
  }

  function nextStep() {
    if (currentStep < currentPlaybook.steps.length - 1) {
      currentStep++;
      renderStep(currentPlaybook.steps[currentStep], currentStep, currentPlaybook.steps.length);
    }
  }

  function prevStep() {
    if (currentStep > 0) {
      currentStep--;
      renderStep(currentPlaybook.steps[currentStep], currentStep, currentPlaybook.steps.length);
    }
  }

  function completeGuide() {
    // Save completion to BusinessOS
    if (sessionId) {
      fetch(POINT_AI_ORIGIN + '/api/pointai/external/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + localStorage.getItem('businessos.session')
        },
        body: JSON.stringify({ sessionId, playbookId: currentPlaybook.id })
      }).catch(() => {});
    }

    // Clean up
    clearHighlight();
    document.getElementById('pointai-overlay').remove();
    document.getElementById('pointai-panel').remove();
    document.getElementById('pointai-overlay-styles').remove();
    window.__pointaiLoaded = false;
    alert('Guide completed! Your progress has been saved.');
  }

  function startGuide(playbookId) {
    currentPlaybook = PLAYBOOKS[playbookId];
    if (!currentPlaybook) {
      alert('Playbook not found: ' + playbookId);
      return;
    }
    currentStep = 0;
    sessionId = 'pointai-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);

    // Create session on server
    fetch(POINT_AI_ORIGIN + '/api/pointai/external/start', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + localStorage.getItem('businessos.session')
      },
      body: JSON.stringify({ playbookId, url: window.location.href })
    }).then(r => r.json()).then(session => {
      sessionId = session.id;
      renderStep(currentPlaybook.steps[0], 0, currentPlaybook.steps.length);
    }).catch(e => {
      console.error('Failed to start session:', e);
      renderStep(currentPlaybook.steps[0], 0, currentPlaybook.steps.length);
    });
  }

  // UI Event Listeners
  document.getElementById('pointai-panel-close').onclick = () => {
    if (confirm('Close the guide? Progress will be saved.')) {
      clearHighlight();
      document.getElementById('pointai-overlay').remove();
      document.getElementById('pointai-panel').remove();
      document.getElementById('pointai-overlay-styles').remove();
      window.__pointaiLoaded = false;
    }
  };

  document.getElementById('pointai-next').onclick = nextStep;
  document.getElementById('pointai-prev').onclick = () => {
    if (currentStep > 0) {
      currentStep--;
      renderStep(currentPlaybook.steps[currentStep], currentStep, currentPlaybook.steps.length);
    }
  };

  // Initialize UI - show playbook selector
  const body = document.getElementById('pointai-body');
  body.innerHTML = '<h3 style="margin: 0 0 16px; font-size: 14px;">Choose a guide</h3>' +
    Object.entries(PLAYBOOKS).map(([id, pb]) =>
      '<button class="pointai-btn pointai-btn-secondary" style="width: 100%; text-align: left; margin-bottom: 8px; padding: 12px 16px;" onclick="startGuide(' + JSON.stringify(id) + ')">' +
      '<strong>' + escapeHtml(pb.title) + '</strong><br>' +
      '<small style="color: #77818b;">' + pb.steps.length + ' steps \u00b7 ' + pb.host + '</small>' +
      '</button>'
    ).join('');

  // Expose functions globally for inline onclick
  window.startGuide = startGuide;
  window.nextStep = nextStep;

  // Auto-detect playbook from URL
  const currentHost = window.location.hostname;
  const matchedPlaybook = Object.entries(PLAYBOOKS).find(([id, pb]) => pb.host && currentHost.includes(pb.host));
  if (matchedPlaybook) {
    // Auto-start after 2 seconds if on matching page
    setTimeout(() => {
      if (confirm('PointAI detected a guide for ' + matchedPlaybook[1].title + '. Start now?')) {
        startGuide(matchedPlaybook[0]);
      }
    }, 2000);
  }
})();
`;

// Export for use in dashboard
export const BOOKMARKLET = BOOKMARKLET_CODE;

// Generate bookmarklet URL. `origin` is the BusinessOS instance base URL the bookmarklet
// talks back to; it defaults to the current page's origin in a browser, or the configured
// BUSINESSOS_ORIGIN (or http://127.0.0.1:4173) in a server context where `window` is absent.
//
// The embedded source already wraps itself in an IIFE, so minification here is deliberately
// gentle: we only strip block comments and collapse leading/trailing blank-ish whitespace.
// Aggressive transforms are avoided because the bookmarklet contains string literals with
// URLs (//, %), JSX-like selectors and regexes that a naive `//`-stripper would corrupt.
export function generateBookmarklet(origin) {
  const base =
    origin ??
    ((typeof window !== "undefined" && window.location?.origin) ||
      process.env.BUSINESSOS_ORIGIN ||
      "http://127.0.0.1:4173");
  const code = BOOKMARKLET_CODE
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/POINT_AI_ORIGIN/g, base)
    .trim()
    .split("\n")
    .map((line) => line.replace(/^\s+/, "")) // only leading indent
    .join("\n");
  return "javascript:" + encodeURIComponent(code);
}
