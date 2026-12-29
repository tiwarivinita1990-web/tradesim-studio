(function () {
  'use strict';

  var OWNER = 'tiwarivinita1990-web';
  var STYLE_ID = 'cpfb-styles';
  var ROOT_ID = 'customer-feedback-section';

  var CATEGORIES = [
    { id: 'bug', label: 'Bug / त्रुटि' },
    { id: 'feature', label: 'Idea / सुझाव' },
    { id: 'data', label: 'Data / स्पीड' },
    { id: 'ui', label: 'UI / मोबाइल' }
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
    try { return JSON.parse(raw); } catch (_) { return fallback; }
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      '.cpfb-fab-root{margin:0!important;padding:0!important;height:0!important;min-height:0!important;border:none!important;background:transparent!important;box-shadow:none!important;}',
      '.cpfb-fab{position:fixed;right:14px;bottom:14px;z-index:9990;display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid rgba(15,23,42,0.16);background:rgba(15,23,42,0.88);color:#F8FAFC;font:600 12px/1.1 system-ui,-apple-system,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(15,23,42,0.22);backdrop-filter:blur(6px);transition:transform .15s ease,opacity .15s ease;opacity:0.86;}',
      '.cpfb-fab:hover{opacity:1;transform:translateY(-1px);}',
      '.cpfb-fab-dark{background:rgba(16,185,129,0.92);color:#052E16;border-color:rgba(16,185,129,0.5);}',
      '.cpfb-popover{position:fixed;right:14px;bottom:54px;z-index:9991;width:min(330px,calc(100vw - 28px));max-height:72vh;overflow-y:auto;background:#FFFFFF;color:#0F172A;border:1px solid #CBD5E1;border-radius:12px;padding:12px;box-shadow:0 12px 32px rgba(15,23,42,0.24);font:12.5px/1.4 system-ui,-apple-system,sans-serif;display:none;}',
      '.cpfb-popover.is-open{display:block;}',
      '.cpfb-popover.is-dark{background:#111B2E;color:#F1F5F9;border-color:#25344D;}',
      '.cpfb-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;}',
      '.cpfb-title{margin:0;font-size:13px;font-weight:800;}',
      '.cpfb-x{border:none;background:transparent;color:inherit;font-size:16px;line-height:1;cursor:pointer;opacity:0.7;padding:2px 6px;}',
      '.cpfb-x:hover{opacity:1;}',
      '.cpfb-row{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;}',
      '.cpfb-input,.cpfb-select,.cpfb-textarea{width:100%;box-sizing:border-box;border:1px solid #CBD5E1;border-radius:7px;padding:6px 8px;font:inherit;font-size:12px;background:#F8FAFC;color:#0F172A;}',
      '.cpfb-popover.is-dark .cpfb-input,.cpfb-popover.is-dark .cpfb-select,.cpfb-popover.is-dark .cpfb-textarea{background:#0B1220;color:#F1F5F9;border-color:#334155;}',
      '.cpfb-stars{display:flex;gap:4px;margin:6px 0;}',
      '.cpfb-star{border:1px solid #CBD5E1;background:transparent;color:inherit;border-radius:6px;padding:2px 7px;font-size:11px;font-weight:700;cursor:pointer;opacity:0.65;}',
      '.cpfb-star.is-active{background:#FEF3C7;border-color:#F59E0B;color:#92400E;opacity:1;}',
      '.cpfb-actions{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;}',
      '.cpfb-btn{border:none;border-radius:7px;padding:6px 10px;font:700 11.5px/1.1 system-ui,sans-serif;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:4px;}',
      '.cpfb-btn-pri{background:#0D5C46;color:#FFFFFF;}',
      '.cpfb-popover.is-dark .cpfb-btn-pri{background:#10B981;color:#052E16;}',
      '.cpfb-btn-sec{background:transparent;color:inherit;border:1px solid #94A3B8;}',
      '.cpfb-status{margin-top:7px;font-size:11.5px;display:none;padding:6px 8px;border-radius:6px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);}',
      '.cpfb-status.is-visible{display:block;}',
      '.cpfb-recent{margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.35);display:flex;flex-direction:column;gap:5px;}',
      '.cpfb-item{font-size:11.5px;padding:5px 7px;border-radius:6px;background:rgba(148,163,184,0.12);word-break:break-word;}'
    ].join('\n');
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
  }

  function buildGithubIssueUrl(cfg, item) {
    var title = '[Feedback][' + item.category + '] ' + item.comment.replace(/\s+/g, ' ').trim().slice(0, 68);
    var body = [
      '### Feedback Report',
      '- **Project:** ' + cfg.projectName + ' (`' + cfg.repo + '`)',
      '- **Page:** `' + (window.location.pathname || '/') + '`',
      '- **Category:** ' + item.category + ' | **Rating:** ' + item.rating + '/5',
      '- **By:** ' + (item.author || 'Guest'),
      '',
      item.comment.trim()
    ].join('\n');
    return 'https://github.com/' + OWNER + '/' + encodeURIComponent(cfg.repo) +
      '/issues/new?labels=feedback&title=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(body);
  }

  function initFeedbackWidget() {
    var host = document.getElementById(ROOT_ID);
    if (!host) return;

    var cfg = {
      repo: host.getAttribute('data-repo') || 'localvault-tools',
      projectName: host.getAttribute('data-project') || document.title || 'App',
      apiPort: host.getAttribute('data-api-port') || '',
      lang: host.getAttribute('data-lang') || (document.documentElement.lang === 'hi' ? 'hi' : 'en'),
      theme: host.getAttribute('data-theme') || 'light'
    };
    var isHi = cfg.lang === 'hi';
    var isDark = cfg.theme === 'dark' || (cfg.theme === 'adaptive' && document.documentElement.getAttribute('data-theme') !== 'light');
    var storageKey = 'cpfb_items_v1_' + cfg.repo;
    var state = { rating: 5, open: false, items: safeJsonParse(localStorage.getItem(storageKey) || '[]', []) };
    if (!Array.isArray(state.items)) state.items = [];

    injectStyles();
    // Keep the anchor element invisible/zero-height so page layout & footer are completely clean
    host.className = 'cpfb-fab-root';
    host.setAttribute('aria-label', 'Customer Feedback');
    host.innerHTML = '';

    var fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'cpfb-toggle-btn';
    fab.className = 'cpfb-fab' + (isDark ? ' cpfb-fab-dark' : '');
    fab.setAttribute('aria-expanded', 'false');
    fab.setAttribute('aria-controls', 'cpfb-popover');
    fab.innerHTML = '<span>💬</span><span>' + (isHi ? 'सुझाव' : 'Feedback') + '</span>';

    var pop = document.createElement('div');
    pop.id = 'cpfb-popover';
    pop.className = 'cpfb-popover' + (isDark ? ' is-dark' : '');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', isHi ? 'सुझाव भेजें' : 'Send Feedback');
    pop.innerHTML = [
      '<div class="cpfb-head">',
      '  <h3 class="cpfb-title">' + (isHi ? 'छोटा सुझाव / बग रिपोर्ट' : 'Quick Feedback · सुझाव') + '</h3>',
      '  <button type="button" class="cpfb-x" id="cpfb-close-btn" aria-label="Close">×</button>',
      '</div>',
      '<form id="cpfb-form">',
      '  <div class="cpfb-row">',
      '    <input id="cpfb-author" class="cpfb-input" type="text" maxlength="50" placeholder="' + (isHi ? 'नाम (वैकल्पिक)' : 'Name (optional)') + '">',
      '    <select id="cpfb-category" class="cpfb-select">' + CATEGORIES.map(function (c) { return '<option value="' + c.id + '">' + esc(c.label) + '</option>'; }).join('') + '</select>',
      '  </div>',
      '  <div class="cpfb-stars">' + [1, 2, 3, 4, 5].map(function (n) {
        return '<button type="button" class="cpfb-star' + (n <= 5 ? ' is-active' : '') + '" data-cpfb-star="' + n + '">' + n + '★</button>';
      }).join('') + '</div>',
      '  <textarea id="cpfb-comment" class="cpfb-textarea" rows="3" maxlength="1000" required placeholder="' + (isHi ? 'कोई कमी या नया सुझाव लिखें...' : 'Spot a bug or idea? Tell us...') + '"></textarea>',
      '  <div class="cpfb-actions">',
      '    <button type="submit" id="cpfb-submit-btn" class="cpfb-btn cpfb-btn-pri">' + (isHi ? 'भेजें' : 'Send') + '</button>',
      '    <button type="button" id="cpfb-github-btn" class="cpfb-btn cpfb-btn-sec">GitHub ↗</button>',
      '  </div>',
      '  <div id="cpfb-status" class="cpfb-status" role="status"></div>',
      '</form>',
      '<div id="cpfb-recent" class="cpfb-recent" style="display:none;"></div>'
    ].join('');

    document.body.appendChild(pop);
    document.body.appendChild(fab);

    var closeBtn = pop.querySelector('#cpfb-close-btn');
    var formEl = pop.querySelector('#cpfb-form');
    var authorEl = pop.querySelector('#cpfb-author');
    var catEl = pop.querySelector('#cpfb-category');
    var commentEl = pop.querySelector('#cpfb-comment');
    var statusEl = pop.querySelector('#cpfb-status');
    var recentEl = pop.querySelector('#cpfb-recent');

    function setOpen(val) {
      state.open = val;
      pop.classList.toggle('is-open', val);
      fab.setAttribute('aria-expanded', val ? 'true' : 'false');
      if (val) commentEl.focus();
    }

    function renderRecent() {
      if (!state.items.length) {
        recentEl.style.display = 'none';
        return;
      }
      recentEl.style.display = 'flex';
      recentEl.innerHTML = state.items.slice(0, 3).map(function (it) {
        return '<div class="cpfb-item"><strong>' + esc(it.author || 'Guest') + '</strong> · ' +
          esc(String(it.rating || 5)) + '★ · ' + esc(it.comment || '') + '</div>';
      }).join('');
    }

    fab.addEventListener('click', function () { setOpen(!state.open); });
    closeBtn.addEventListener('click', function () { setOpen(false); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && state.open) setOpen(false); });

    pop.querySelectorAll('[data-cpfb-star]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.rating = Number(btn.getAttribute('data-cpfb-star') || 5);
        pop.querySelectorAll('[data-cpfb-star]').forEach(function (b) {
          b.classList.toggle('is-active', Number(b.getAttribute('data-cpfb-star')) <= state.rating);
        });
      });
    });

    formEl.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var txt = (commentEl.value || '').trim();
      if (!txt) return;
      var item = {
        id: 'loc_' + Date.now(),
        project: cfg.repo,
        pagePath: window.location.pathname || '/',
        author: (authorEl.value || '').trim() || 'Guest',
        category: catEl.value || 'bug',
        rating: state.rating || 5,
        comment: txt,
        createdAt: new Date().toISOString()
      };
      state.items.unshift(item);
      if (state.items.length > 20) state.items = state.items.slice(0, 20);
      try { localStorage.setItem(storageKey, JSON.stringify(state.items)); } catch (_) {}
      commentEl.value = '';
      renderRecent();

      var ghUrl = buildGithubIssueUrl(cfg, item);
      if (cfg.apiPort && (location.hostname === '127.0.0.1' || location.hostname === 'localhost') && String(location.port) === String(cfg.apiPort)) {
        fetch('/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item)
        }).catch(function () {});
      }

      statusEl.innerHTML = (isHi ? 'धन्यवाद! सेव हो गया। ' : 'Thanks! Saved. ') +
        '<a href="' + esc(ghUrl) + '" target="_blank" rel="noopener" style="text-decoration:underline;font-weight:700;color:inherit;">GitHub ↗</a>';
      statusEl.classList.add('is-visible');
    });

    pop.querySelector('#cpfb-github-btn').addEventListener('click', function () {
      var txt = (commentEl.value || '').trim();
      if (!txt) { commentEl.focus(); return; }
      window.open(buildGithubIssueUrl(cfg, {
        author: (authorEl.value || '').trim() || 'Guest',
        category: catEl.value || 'bug',
        rating: state.rating || 5,
        comment: txt
      }), '_blank', 'noopener');
    });

    renderRecent();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFeedbackWidget);
  } else {
    initFeedbackWidget();
  }
})();
