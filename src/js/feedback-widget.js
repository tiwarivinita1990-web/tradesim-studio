(function () {
  'use strict';

  var OWNER = 'tiwarivinita1990-web';
  var STYLE_ID = 'cpfb-styles';
  var ROOT_ID = 'customer-feedback-section';

  var CATEGORIES = [
    { id: 'bug', labelEn: 'Bug / Something Broken', labelHi: 'बग / त्रुटि', shortEn: 'Bug', badgeBg: '#FEE2E2', badgeInk: '#991B1B' },
    { id: 'feature', labelEn: 'Missing Feature / Idea', labelHi: 'नया फ़ीचर / सुझाव', shortEn: 'Feature', badgeBg: '#DBEAFE', badgeInk: '#1E40AF' },
    { id: 'data', labelEn: 'Data / Speed / Accuracy', labelHi: 'डेटा / स्पीड / सटीकता', shortEn: 'Data/Speed', badgeBg: '#FEF3C7', badgeInk: '#92400E' },
    { id: 'ui', labelEn: 'UI / Mobile Experience', labelHi: 'डिज़ाइन / मोबाइल व्यू', shortEn: 'UI/Mobile', badgeBg: '#DCFCE7', badgeInk: '#166534' }
  ];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeJsonParse(raw, fallback) {
    try {
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      '.cpfb-section{--cpfb-bg:#FFFFFF;--cpfb-bg-alt:#F8FAFC;--cpfb-border:#CBD5E1;--cpfb-ink:#0F172A;--cpfb-muted:#475569;--cpfb-accent:#0D5C46;--cpfb-accent-ink:#FFFFFF;--cpfb-chip:#EEF2F6;color:var(--cpfb-ink);margin:28px auto;font-family:inherit;}',
      '.cpfb-section[data-theme="dark"],html[data-theme="dark"] .cpfb-section[data-theme="adaptive"],.cpfb-section.cpfb-is-dark{--cpfb-bg:#111B2E;--cpfb-bg-alt:#0B1220;--cpfb-border:#25344D;--cpfb-ink:#F1F5F9;--cpfb-muted:#94A3B8;--cpfb-accent:#10B981;--cpfb-accent-ink:#052E16;--cpfb-chip:#17253D;}',
      '.cpfb-card{background:var(--cpfb-bg);border:1px solid var(--cpfb-border);border-radius:14px;padding:22px;box-shadow:0 4px 20px rgba(15,23,42,0.06);}',
      '.cpfb-head{display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:12px;}',
      '.cpfb-title{margin:0;font-size:1.25rem;font-weight:800;line-height:1.3;color:var(--cpfb-ink);}',
      '.cpfb-sub{margin:4px 0 0;font-size:0.88rem;color:var(--cpfb-muted);max-width:68ch;}',
      '.cpfb-badges{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}',
      '.cpfb-pill{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;font-size:0.78rem;font-weight:700;background:var(--cpfb-chip);border:1px solid var(--cpfb-border);color:var(--cpfb-ink);}',
      '.cpfb-pulse-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 14px;border-radius:10px;background:var(--cpfb-bg-alt);border:1px solid var(--cpfb-border);margin-bottom:14px;}',
      '.cpfb-pulse-btns{display:flex;flex-wrap:wrap;gap:8px;}',
      '.cpfb-pulse-btn{border:1px solid var(--cpfb-border);background:var(--cpfb-bg);color:var(--cpfb-ink);border-radius:8px;padding:6px 12px;font-size:0.8rem;font-weight:700;cursor:pointer;font-family:inherit;}',
      '.cpfb-pulse-btn.is-active{border-color:var(--cpfb-accent);background:var(--cpfb-accent);color:var(--cpfb-accent-ink);}',
      '.cpfb-grid{display:grid;grid-template-columns:minmax(0,1.02fr) minmax(0,1fr);gap:20px;}',
      '@media(max-width:860px){.cpfb-grid{grid-template-columns:1fr;}}',
      '.cpfb-panel{background:var(--cpfb-bg-alt);border:1px solid var(--cpfb-border);border-radius:12px;padding:16px;}',
      '.cpfb-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;}',
      '@media(max-width:560px){.cpfb-row{grid-template-columns:1fr;}}',
      '.cpfb-field{display:flex;flex-direction:column;gap:5px;margin-bottom:10px;}',
      '.cpfb-label{font-size:0.8rem;font-weight:700;color:var(--cpfb-ink);}',
      '.cpfb-input,.cpfb-select,.cpfb-textarea{width:100%;box-sizing:border-box;background:var(--cpfb-bg);color:var(--cpfb-ink);border:1px solid var(--cpfb-border);border-radius:9px;padding:9px 11px;font:inherit;font-size:0.9rem;}',
      '.cpfb-input:focus,.cpfb-select:focus,.cpfb-textarea:focus{outline:2px solid var(--cpfb-accent);outline-offset:1px;}',
      '.cpfb-stars{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}',
      '.cpfb-star-btn{border:1px solid var(--cpfb-border);background:var(--cpfb-bg);color:var(--cpfb-muted);border-radius:8px;padding:5px 10px;cursor:pointer;font-weight:700;font-size:0.88rem;line-height:1.2;}',
      '.cpfb-star-btn.is-active{background:#FEF3C7;border-color:#F59E0B;color:#B45309;}',
      '.cpfb-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;align-items:center;}',
      '.cpfb-btn{border:none;border-radius:9px;padding:10px 15px;font-weight:700;font-size:0.86rem;cursor:pointer;display:inline-flex;align-items:center;gap:6px;text-decoration:none;font-family:inherit;}',
      '.cpfb-btn-primary{background:var(--cpfb-accent);color:var(--cpfb-accent-ink);}',
      '.cpfb-btn-outline{background:var(--cpfb-bg);color:var(--cpfb-ink);border:1px solid var(--cpfb-border);}',
      '.cpfb-btn-sm{padding:5px 10px;font-size:0.76rem;border-radius:7px;}',
      '.cpfb-status{margin-top:10px;font-size:0.83rem;font-weight:600;color:var(--cpfb-ink);display:none;padding:9px 11px;border-radius:8px;background:var(--cpfb-chip);border:1px solid var(--cpfb-border);}',
      '.cpfb-status.is-visible{display:block;}',
      '.cpfb-filters{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;}',
      '.cpfb-filter-btn{border:1px solid var(--cpfb-border);background:var(--cpfb-bg);color:var(--cpfb-muted);border-radius:999px;padding:4px 11px;font-size:0.76rem;font-weight:700;cursor:pointer;}',
      '.cpfb-filter-btn.is-active{background:var(--cpfb-accent);color:var(--cpfb-accent-ink);border-color:var(--cpfb-accent);}',
      '.cpfb-list{display:flex;flex-direction:column;gap:10px;max-height:420px;overflow-y:auto;padding-right:2px;}',
      '.cpfb-item{background:var(--cpfb-bg);border:1px solid var(--cpfb-border);border-radius:10px;padding:11px 13px;}',
      '.cpfb-item-top{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:5px;}',
      '.cpfb-cat-tag{display:inline-block;padding:2px 8px;border-radius:6px;font-size:0.72rem;font-weight:700;}',
      '.cpfb-state-tag{display:inline-block;padding:2px 7px;border-radius:6px;font-size:0.7rem;font-weight:700;background:var(--cpfb-chip);border:1px solid var(--cpfb-border);color:var(--cpfb-muted);}',
      '.cpfb-state-tag.is-shipped{background:#DCFCE7;border-color:#86EFAC;color:#166534;}',
      '.cpfb-meta{font-size:0.75rem;color:var(--cpfb-muted);}',
      '.cpfb-comment-body{margin:4px 0 8px;font-size:0.88rem;line-height:1.5;white-space:pre-wrap;word-break:break-word;}',
      '.cpfb-item-foot{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;}',
      '.cpfb-guide-empty{border-style:dashed;opacity:0.92;}'
    ].join('\n');
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
  }

  function detectApiBase(cfg) {
    if (cfg.apiBase) return cfg.apiBase.replace(/\/$/, '');
    try {
      var saved = localStorage.getItem('cpfb_api_base_' + cfg.repo) || '';
      if (saved) return saved.replace(/\/$/, '');
      if (cfg.repo === 'cricpulse-live') {
        var cpSaved = localStorage.getItem('cp_server_url') || '';
        if (cpSaved) return cpSaved.replace(/\/$/, '');
      }
      if (cfg.repo === 'tradesim-studio') {
        var tsSaved = localStorage.getItem('tradesim_server_url') || '';
        if (tsSaved) return tsSaved.replace(/\/$/, '');
      }
    } catch (_) {}

    if (cfg.apiPort && typeof window !== 'undefined' && window.location) {
      var host = window.location.hostname;
      var port = window.location.port;
      if ((host === '127.0.0.1' || host === 'localhost') && String(port) === String(cfg.apiPort)) {
        return '';
      }
    }
    return null;
  }

  function buildGithubIssueUrl(cfg, item) {
    var catObj = CATEGORIES.find(function (c) { return c.id === item.category; }) || CATEGORIES[0];
    var title = '[Feedback][' + catObj.shortEn + '] ' + item.comment.replace(/\s+/g, ' ').trim().slice(0, 72);
    var body = [
      '### Customer Feedback / Bug Report',
      '- **Project:** ' + cfg.projectName + ' (`' + cfg.repo + '`)',
      '- **Page Context:** `' + (item.pagePath || window.location.pathname) + '`',
      '- **Sentiment / Category:** ' + (item.sentiment || 'neutral') + ' / ' + catObj.labelEn,
      '- **Rating:** ' + item.rating + ' / 5 stars',
      '- **Viewport:** ' + window.innerWidth + 'x' + window.innerHeight,
      '- **Submitted By:** ' + (item.author || 'Guest User'),
      '',
      '### What Needs Improvement / Feedback Details',
      item.comment.trim(),
      '',
      '---',
      '_Submitted via in-app Customer Feedback section (`' + navigator.userAgent.slice(0, 120) + '`)_'
    ].join('\n');

    return (
      'https://github.com/' +
      OWNER +
      '/' +
      encodeURIComponent(cfg.repo) +
      '/issues/new?labels=feedback&title=' +
      encodeURIComponent(title) +
      '&body=' +
      encodeURIComponent(body)
    );
  }

  function mapGithubIssueCategory(issue) {
    var text = ((issue.title || '') + ' ' + (issue.labels || []).map(function (l) { return l.name; }).join(' ')).toLowerCase();
    if (text.indexOf('feature') !== -1 || text.indexOf('idea') !== -1) return 'feature';
    if (text.indexOf('data') !== -1 || text.indexOf('speed') !== -1) return 'data';
    if (text.indexOf('ui') !== -1 || text.indexOf('mobile') !== -1) return 'ui';
    return 'bug';
  }

  function initFeedbackWidget() {
    var root = document.getElementById(ROOT_ID);
    if (!root) return;

    var globalCfg = window.__CPFB_CONFIG__ || {};
    var cfg = {
      repo: root.getAttribute('data-repo') || globalCfg.repo || 'localvault-tools',
      projectName: root.getAttribute('data-project') || globalCfg.projectName || document.title || 'Project',
      apiPort: root.getAttribute('data-api-port') || globalCfg.apiPort || '',
      apiBase: root.getAttribute('data-api-base') || globalCfg.apiBase || '',
      lang: root.getAttribute('data-lang') || globalCfg.lang || (document.documentElement.lang === 'hi' ? 'hi' : 'en'),
      theme: root.getAttribute('data-theme') || globalCfg.theme || 'light'
    };

    injectStyles();
    if (cfg.theme === 'dark') {
      root.classList.add('cpfb-is-dark');
    } else if (cfg.theme === 'adaptive') {
      root.setAttribute('data-theme', 'adaptive');
    }

    var storageKey = 'cpfb_items_v1_' + cfg.repo;
    var isHi = cfg.lang === 'hi';
    var state = {
      rating: 5,
      sentiment: 'improve',
      filter: 'all',
      localItems: [],
      serverItems: [],
      githubItems: [],
      apiEndpoint: detectApiBase(cfg),
      serverOnline: false
    };

    try {
      state.localItems = safeJsonParse(localStorage.getItem(storageKey) || '[]', []);
      if (!Array.isArray(state.localItems)) state.localItems = [];
    } catch (_) {
      state.localItems = [];
    }

    root.innerHTML = [
      '<div class="cpfb-card">',
      '  <div class="cpfb-head">',
      '    <div>',
      '      <h2 class="cpfb-title">' + (isHi ? 'ग्राहक प्रतिक्रिया एवं सुझाव (Customer Feedback)' : 'Customer Comments &amp; Improvement Board · ग्राहक सुझाव') + '</h2>',
      '      <p class="cpfb-sub">' + (isHi ? 'इस सिस्टम में कोई कमी, बग या नया फ़ीचर चाहिए? यहाँ लिखें ताकि हमारे ऑटोमेटेड QA और इंजीनियरिंग अपडेट्स में इसे सुधारा जा सके।' : 'Spot a bug, missing calculation, or UI gap? Share feedback below — comments sync directly into our product upgrade queue.') + '</p>',
      '    </div>',
      '    <div class="cpfb-badges">',
      '      <span id="cpfb-stats-pill" class="cpfb-pill">★ <strong id="cpfb-avg-rating">5.0</strong> (<span id="cpfb-total-count">0</span>)</span>',
      '      <span id="cpfb-sync-pill" class="cpfb-pill">Local Vault + GitHub Queue</span>',
      '    </div>',
      '  </div>',
      '  <div class="cpfb-pulse-bar">',
      '    <span class="cpfb-label">' + (isHi ? 'इस पेज का अनुभव कैसा रहा?' : 'Quick Page Pulse (एक क्लिक में बताएं):') + '</span>',
      '    <div class="cpfb-pulse-btns">',
      '      <button type="button" class="cpfb-pulse-btn" id="cpfb-pulse-good" data-cpfb-pulse="good">👍 ' + (isHi ? 'अच्छा काम कर रहा है' : 'Working Great · अच्छा चला') + '</button>',
      '      <button type="button" class="cpfb-pulse-btn is-active" id="cpfb-pulse-flaw" data-cpfb-pulse="improve">👎 ' + (isHi ? 'कमी / बग सुधारें' : 'Needs Fix / Missing Feature · कमी बताएं') + '</button>',
      '    </div>',
      '  </div>',
      '  <div class="cpfb-grid">',
      '    <form id="cpfb-form" class="cpfb-panel">',
      '      <div class="cpfb-row">',
      '        <div class="cpfb-field" style="margin-bottom:0;">',
      '          <label class="cpfb-label" for="cpfb-author">' + (isHi ? 'आपका नाम (वैकल्पिक)' : 'Your Name (Optional)') + '</label>',
      '          <input id="cpfb-author" class="cpfb-input" type="text" maxlength="60" placeholder="' + (isHi ? 'जैसे: राहुल / मेहमान' : 'e.g. Rahul / Guest User') + '">',
      '        </div>',
      '        <div class="cpfb-field" style="margin-bottom:0;">',
      '          <label class="cpfb-label" for="cpfb-category">' + (isHi ? 'किस विषय पर फीडबैक है?' : 'Feedback Category') + '</label>',
      '          <select id="cpfb-category" class="cpfb-select">',
      CATEGORIES.map(function (c) {
        return '<option value="' + c.id + '">' + esc(c.labelEn + ' (' + c.labelHi + ')') + '</option>';
      }).join(''),
      '          </select>',
      '        </div>',
      '      </div>',
      '      <div class="cpfb-field" style="margin-top:10px;">',
      '        <span class="cpfb-label">' + (isHi ? 'रेटिंग चुनें (Rating)' : 'Experience Rating') + '</span>',
      '        <div class="cpfb-stars" role="group" aria-label="Rating">',
      [1, 2, 3, 4, 5].map(function (n) {
        return '<button type="button" class="cpfb-star-btn' + (n === 5 ? ' is-active' : '') + '" data-cpfb-star="' + n + '">' + n + ' ★</button>';
      }).join(''),
      '        </div>',
      '      </div>',
      '      <div class="cpfb-field">',
      '        <label class="cpfb-label" for="cpfb-comment">' + (isHi ? 'कमी, समस्या या नया सुझाव लिखें *' : 'What flaw, bug, or feature should we fix/build? *') + '</label>',
      '        <textarea id="cpfb-comment" class="cpfb-textarea" rows="3" maxlength="1500" required placeholder="' + (isHi ? 'यहाँ विस्तार से लिखें (जैसे: किसी डेटा में गड़बड़ी, नया टूल या मोबाइल लेआउट सुधार)...' : 'Share what needs improvement or what new feature you want next (English या हिंदी)...') + '"></textarea>',
      '      </div>',
      '      <div class="cpfb-actions">',
      '        <button type="submit" id="cpfb-submit-btn" class="cpfb-btn cpfb-btn-primary">' + (isHi ? 'फीडबैक सबमिट करें' : 'Post Feedback · सबमिट करें') + '</button>',
      '        <button type="button" id="cpfb-github-btn" class="cpfb-btn cpfb-btn-outline">' + (isHi ? 'डेवलपर क्यू (GitHub) में भेजें ↗' : 'Report to Dev Queue (GitHub) ↗') + '</button>',
      '        <button type="button" id="cpfb-export-btn" class="cpfb-btn cpfb-btn-outline cpfb-btn-sm">Export JSON</button>',
      '      </div>',
      '      <div id="cpfb-status" class="cpfb-status" role="status" aria-live="polite"></div>',
      '    </form>',
      '    <div class="cpfb-panel">',
      '      <div class="cpfb-filters" id="cpfb-filters">',
      '        <button type="button" class="cpfb-filter-btn is-active" data-cpfb-filter="all">' + (isHi ? 'सभी' : 'All') + '</button>',
      CATEGORIES.map(function (c) {
        return '<button type="button" class="cpfb-filter-btn" data-cpfb-filter="' + c.id + '">' + esc(isHi ? c.labelHi : c.shortEn) + '</button>';
      }).join(''),
      '      </div>',
      '      <div id="cpfb-list" class="cpfb-list"></div>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('\n');

    var formEl = root.querySelector('#cpfb-form');
    var authorEl = root.querySelector('#cpfb-author');
    var categoryEl = root.querySelector('#cpfb-category');
    var commentEl = root.querySelector('#cpfb-comment');
    var statusEl = root.querySelector('#cpfb-status');
    var listEl = root.querySelector('#cpfb-list');
    var syncPillEl = root.querySelector('#cpfb-sync-pill');
    var avgEl = root.querySelector('#cpfb-avg-rating');
    var totalEl = root.querySelector('#cpfb-total-count');

    function showStatus(htmlMsg) {
      statusEl.innerHTML = htmlMsg;
      statusEl.classList.add('is-visible');
    }

    function setRating(n) {
      state.rating = n;
      root.querySelectorAll('[data-cpfb-star]').forEach(function (b) {
        b.classList.toggle('is-active', Number(b.getAttribute('data-cpfb-star')) <= state.rating);
      });
    }

    root.querySelectorAll('[data-cpfb-pulse]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mode = btn.getAttribute('data-cpfb-pulse') || 'improve';
        state.sentiment = mode;
        root.querySelectorAll('[data-cpfb-pulse]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-cpfb-pulse') === mode);
        });
        if (mode === 'good') {
          categoryEl.value = 'feature';
          setRating(5);
          commentEl.placeholder = isHi
            ? 'क्या अच्छा लगा और आगे कौन-सा नया फ़ीचर जुड़वाना चाहेंगे?'
            : 'What worked best for you, or what bonus feature should we add next?';
        } else {
          categoryEl.value = 'bug';
          commentEl.placeholder = isHi
            ? 'किस सेक्शन में कमी, गलती या धीमी गति लगी? विस्तार से लिखें...'
            : 'Describe what failed, felt inaccurate, or needs fixing on this page...';
        }
        commentEl.focus();
      });
    });

    function mergedItems() {
      var all = [];
      state.serverItems.forEach(function (it) {
        all.push(Object.assign({ source: 'server', statusLabel: it.status || 'Open' }, it));
      });
      state.localItems.forEach(function (it) {
        var dup = state.serverItems.some(function (s) { return s.comment === it.comment && s.author === it.author; });
        if (!dup) all.push(Object.assign({ source: 'local', statusLabel: 'Logged' }, it));
      });
      state.githubItems.forEach(function (it) {
        all.push(Object.assign({ source: 'github', statusLabel: it.issueState === 'closed' ? 'Shipped' : 'Open' }, it));
      });
      all.sort(function (a, b) {
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
      return all;
    }

    function renderList() {
      var all = mergedItems();
      var rated = all.filter(function (x) { return Number(x.rating) >= 1; });
      totalEl.textContent = String(all.length);
      if (rated.length > 0) {
        var avg = rated.reduce(function (s, x) { return s + Number(x.rating); }, 0) / rated.length;
        avgEl.textContent = avg.toFixed(1);
      } else {
        avgEl.textContent = '5.0';
      }

      var filtered = state.filter === 'all' ? all : all.filter(function (x) { return x.category === state.filter; });
      if (filtered.length === 0) {
        listEl.innerHTML = [
          '<div class="cpfb-item cpfb-guide-empty">',
          '  <div class="cpfb-item-top"><strong>' + (isHi ? 'पहला सुझाव साझा करें' : 'Be the first to suggest an upgrade') + '</strong><span class="cpfb-meta">' + esc(cfg.projectName) + '</span></div>',
          '  <p class="cpfb-comment-body">' + (isHi ? 'अभी तक इस श्रेणी में कोई कमेंट नहीं है। बाईं ओर दिया फ़ॉर्म भरकर कोई कमी या नया आइडिया बताएं।' : 'No comments in this filter yet. Use the form to report a missing feature, data error, or UI improvement.') + '</p>',
          '</div>'
        ].join('');
        return;
      }

      listEl.innerHTML = filtered.map(function (it) {
        var cat = CATEGORIES.find(function (c) { return c.id === it.category; }) || CATEGORIES[0];
        var srcBadge = it.source === 'server'
          ? 'Synced DB'
          : (it.source === 'github' ? 'Dev Queue' : 'Saved Here');
        var stars = '★'.repeat(Math.max(1, Math.min(5, Number(it.rating || 5))));
        var dt = (it.createdAt || '').slice(0, 10) || 'Today';
        var stLabel = it.statusLabel || 'Open';
        var stClass = stLabel === 'Shipped' ? 'cpfb-state-tag is-shipped' : 'cpfb-state-tag';
        return [
          '<article class="cpfb-item" data-cpfb-id="' + esc(it.id) + '" data-cpfb-src="' + esc(it.source) + '">',
          '  <div class="cpfb-item-top">',
          '    <div>',
          '      <strong>' + esc(it.author || 'Guest User') + '</strong> ',
          '      <span style="color:#D97706;font-weight:700;">' + esc(stars) + '</span> ',
          '      <span class="cpfb-cat-tag" style="background:' + cat.badgeBg + ';color:' + cat.badgeInk + ';">' + esc(isHi ? cat.labelHi : cat.shortEn) + '</span> ',
          '      <span class="' + stClass + '">' + esc(stLabel) + '</span>',
          '    </div>',
          '    <span class="cpfb-meta">' + esc(srcBadge + ' · ' + dt) + '</span>',
          '  </div>',
          '  <p class="cpfb-comment-body">' + esc(it.comment || '') + '</p>',
          '  <div class="cpfb-item-foot">',
          '    <span class="cpfb-meta">' + (it.pagePath ? esc(it.pagePath) : '') + '</span>',
          '    <div style="display:flex;gap:6px;align-items:center;">',
          it.issueUrl
            ? '<a class="cpfb-btn cpfb-btn-outline cpfb-btn-sm" href="' + esc(it.issueUrl) + '" target="_blank" rel="noopener">View Ticket ↗</a>'
            : '<button type="button" class="cpfb-btn cpfb-btn-outline cpfb-btn-sm" data-cpfb-upvote="' + esc(it.id) + '" data-cpfb-src="' + esc(it.source) + '">👍 Helpful (' + Number(it.upvotes || 0) + ')</button>',
          it.source === 'local'
            ? '<button type="button" class="cpfb-btn cpfb-btn-outline cpfb-btn-sm" data-cpfb-delete="' + esc(it.id) + '">Delete</button>'
            : '',
          '    </div>',
          '  </div>',
          '</article>'
        ].join('\n');
      }).join('\n');
    }

    root.querySelectorAll('[data-cpfb-star]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setRating(Number(btn.getAttribute('data-cpfb-star') || 5));
      });
    });

    root.querySelectorAll('[data-cpfb-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.filter = btn.getAttribute('data-cpfb-filter') || 'all';
        root.querySelectorAll('[data-cpfb-filter]').forEach(function (b) {
          b.classList.toggle('is-active', b.getAttribute('data-cpfb-filter') === state.filter);
        });
        renderList();
      });
    });

    listEl.addEventListener('click', function (ev) {
      var upBtn = ev.target.closest('[data-cpfb-upvote]');
      if (upBtn) {
        var uid = upBtn.getAttribute('data-cpfb-upvote');
        var src = upBtn.getAttribute('data-cpfb-src');
        if (src === 'local') {
          state.localItems = state.localItems.map(function (it) {
            if (String(it.id) === String(uid)) it.upvotes = Number(it.upvotes || 0) + 1;
            return it;
          });
          try { localStorage.setItem(storageKey, JSON.stringify(state.localItems)); } catch (_) {}
          renderList();
        } else if (src === 'server' && state.apiEndpoint !== null) {
          fetch(state.apiEndpoint + '/api/feedback/' + encodeURIComponent(uid) + '/upvote', { method: 'POST' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function () { return loadServerFeedback(); })
            .catch(function () {});
        }
        return;
      }

      var delBtn = ev.target.closest('[data-cpfb-delete]');
      if (delBtn) {
        var did = delBtn.getAttribute('data-cpfb-delete');
        state.localItems = state.localItems.filter(function (it) { return String(it.id) !== String(did); });
        try { localStorage.setItem(storageKey, JSON.stringify(state.localItems)); } catch (_) {}
        renderList();
      }
    });

    formEl.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var txt = (commentEl.value || '').trim();
      if (!txt) {
        showStatus(esc(isHi ? 'कृपया पहले अपना कमेंट या सुझाव लिखें।' : 'Please enter your feedback comment first.'));
        return;
      }
      var item = {
        id: 'loc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        project: cfg.repo,
        pagePath: window.location.pathname || '/',
        pageTitle: document.title || cfg.projectName,
        author: (authorEl.value || '').trim() || 'Guest User',
        category: categoryEl.value || 'bug',
        sentiment: state.sentiment,
        rating: state.rating || 5,
        comment: txt,
        upvotes: 0,
        createdAt: new Date().toISOString()
      };

      state.localItems.unshift(item);
      if (state.localItems.length > 50) state.localItems = state.localItems.slice(0, 50);
      try { localStorage.setItem(storageKey, JSON.stringify(state.localItems)); } catch (_) {}
      commentEl.value = '';
      renderList();

      var ghUrl = buildGithubIssueUrl(cfg, item);
      if (state.apiEndpoint !== null && state.serverOnline) {
        fetch(state.apiEndpoint + '/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item)
        })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (saved) {
            if (saved && saved.item) {
              loadServerFeedback();
              showStatus((isHi ? 'फीडबैक सर्वर डेटाबेस में सेव हो गया! ' : 'Saved to Server Database &amp; displayed live! ') +
                '<a href="' + esc(ghUrl) + '" target="_blank" rel="noopener" style="text-decoration:underline;font-weight:800;">Also log on GitHub Tracker ↗</a>');
            }
          })
          .catch(function () {});
      }

      showStatus(
        (isHi ? 'आपका कमेंट सेव हो गया और नीचे जुड़ गया है! ' : 'Feedback posted! ') +
        '<a href="' + esc(ghUrl) + '" target="_blank" rel="noopener" style="text-decoration:underline;font-weight:800;">' +
        (isHi ? 'डेवलपर फिक्स क्यू (GitHub Issue) में भी भेजें ↗' : 'Also submit to Developer Fix Queue (GitHub Issue) ↗') +
        '</a>'
      );
    });

    root.querySelector('#cpfb-github-btn').addEventListener('click', function () {
      var txt = (commentEl.value || '').trim();
      if (!txt) {
        commentEl.focus();
        showStatus(esc(isHi ? 'पहले टेक्स्ट बॉक्स में कमी या सुझाव लिखें, फिर GitHub पर भेजें।' : 'Write your suggestion/issue in the comment box first, then click Report to Dev Queue.'));
        return;
      }
      var item = {
        author: (authorEl.value || '').trim() || 'Guest User',
        category: categoryEl.value || 'bug',
        sentiment: state.sentiment,
        rating: state.rating || 5,
        comment: txt,
        pagePath: window.location.pathname || '/'
      };
      var url = buildGithubIssueUrl(cfg, item);
      window.open(url, '_blank', 'noopener');
    });

    root.querySelector('#cpfb-export-btn').addEventListener('click', function () {
      var payload = {
        exportedAt: new Date().toISOString(),
        project: cfg.projectName,
        repo: cfg.repo,
        comments: mergedItems()
      };
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = cfg.repo + '-feedback.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });

    function loadServerFeedback() {
      if (state.apiEndpoint === null) return Promise.resolve();
      return fetch(state.apiEndpoint + '/api/feedback?project=' + encodeURIComponent(cfg.repo))
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (data) {
          state.serverOnline = true;
          state.serverItems = Array.isArray(data.items) ? data.items : [];
          syncPillEl.textContent = 'Synced Server DB + GitHub';
          renderList();
        })
        .catch(function () {
          state.serverOnline = false;
        });
    }

    function loadGithubIssues() {
      if (typeof window === 'undefined' || window.location.protocol !== 'https:' || navigator.onLine === false) return;
      var cacheKey = 'cpfb_gh_cache_' + cfg.repo;
      try {
        var cached = safeJsonParse(sessionStorage.getItem(cacheKey) || 'null', null);
        if (cached && Date.now() - Number(cached.ts || 0) < 600000) {
          state.githubItems = cached.items || [];
          renderList();
          return;
        }
      } catch (_) {}

      fetch('https://api.github.com/repos/' + OWNER + '/' + encodeURIComponent(cfg.repo) + '/issues?labels=feedback&state=all&per_page=8')
        .then(function (r) { return r.ok ? r.json() : []; })
        .then(function (issues) {
          if (!Array.isArray(issues)) return;
          var mapped = issues.map(function (iss) {
            return {
              id: 'gh_' + iss.number,
              author: (iss.user && iss.user.login) ? iss.user.login : 'Community',
              category: mapGithubIssueCategory(iss),
              rating: 5,
              comment: iss.title + (iss.body ? '\n' + iss.body.replace(/\r/g, '').slice(0, 260) : ''),
              pagePath: '#' + iss.number,
              issueState: iss.state,
              issueUrl: iss.html_url,
              createdAt: iss.created_at
            };
          });
          state.githubItems = mapped;
          try { sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), items: mapped })); } catch (_) {}
          renderList();
        })
        .catch(function () {});
    }

    renderList();
    loadServerFeedback();
    loadGithubIssues();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFeedbackWidget);
  } else {
    initFeedbackWidget();
  }
})();
