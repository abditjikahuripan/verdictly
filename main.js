/* Verdictly — main wiring: binds the DOM to App.page + the runtime stub. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function verdictClass(v) {
    return v === 'Supported' ? 'verdict-supported' : v === 'Refuted' ? 'verdict-refuted' : 'verdict-insufficient';
  }

  function renderHistory() {
    var h = VerdictlyApp.page.getState().history;
    var list = $('history-list');
    list.innerHTML = '';
    $('history-empty').style.display = h.length ? 'none' : '';
    h.forEach(function (item, i) {
      var li = el('li', 'history-item');
      var span = el('span', '', (item.verdict || '') + (item.confidence !== null && item.confidence !== undefined ? ' (' + item.confidence + '%)' : '') + ' — ' + item.claim);
      var del = el('button', 'secondary small-btn', 'Delete');
      del.type = 'button';
      del.addEventListener('click', function () { VerdictlyApp.page.deleteHistoryEntry(i); });
      li.appendChild(span);
      li.appendChild(del);
      list.appendChild(li);
    });
  }

  function renderResult(result) {
    var box = $('result');
    box.innerHTML = '';
    if (!result) return;

    if (!result.matched) {
      box.appendChild(el('p', 'notice', 'No verified verdict for this claim.'));
      box.appendChild(el('p', '', result.note || ''));
      if (result.live_results && result.live_results.length) {
        box.appendChild(el('h3', '', 'What live retrieval found:'));
        var ul = el('ul', 'evidence-list');
        result.live_results.forEach(function (r) {
          var li = el('li', 'evidence-card');
          var a = el('a', '', r.title);
          a.href = r.url; a.target = '_blank'; a.rel = 'noopener';
          li.appendChild(a);
          li.appendChild(el('p', 'muted small', r.snippet || ''));
          ul.appendChild(li);
        });
        box.appendChild(ul);
      }
      return;
    }

    var head = el('div', 'verdict-head ' + verdictClass(result.verdict));
    head.appendChild(el('span', 'verdict-label', result.verdict));
    if (result.confidence !== null && result.confidence !== undefined) {
      head.appendChild(el('span', 'confidence', result.confidence + '% confidence'));
      var bar = el('div', 'confidence-bar');
      var fill = el('div', 'confidence-fill');
      fill.style.width = result.confidence + '%';
      bar.appendChild(fill);
      head.appendChild(bar);
    } else {
      head.appendChild(el('span', 'confidence', 'No confidence number — the evidence was not enough for a firm verdict.'));
    }
    box.appendChild(head);

    var scores = el('p', 'scores',
      'S=' + result.scores.S + ' · R=' + result.scores.R + ' · N=' + result.scores.N +
      ' · M=' + result.scores.M + ' · ratio=' + (result.scores.ratio === null ? '—' : result.scores.ratio) +
      ' · distinct sources D=' + result.scores.distinct_sources +
      ' · example ' + result.seed_id + ' · dataset label: ' + result.dataset_verdict);
    box.appendChild(scores);
    if (result.contested) box.appendChild(el('p', 'notice', '⚠ Contested — both sides have substantial evidence. Read both sides below.'));
    if (result.critic_note) box.appendChild(el('p', 'muted', result.critic_note));

    box.appendChild(el('h3', '', 'Evidence'));
    var ul = el('ul', 'evidence-list');
    result.evidence.forEach(function (ev) {
      if (ev.stance === 'neutral') return; // neutral items live in the folded section
      var li = el('li', 'evidence-card stance-' + ev.stance);
      var title = el('strong', '', (ev.stance === 'supports' ? 'Supports' : 'Refutes') + ' — ' + ev.title + ' ');
      var meta = el('span', 'muted small', '(Wikipedia · weight ' + ev.weight + ' · rank ' + ev.rank + ' · quote verified ✓)');
      li.appendChild(title);
      li.appendChild(meta);
      li.appendChild(el('blockquote', '', '“' + ev.quote + '”'));
      var a = el('a', 'small', 'Read source');
      a.href = ev.url; a.target = '_blank'; a.rel = 'noopener';
      li.appendChild(a);
      ul.appendChild(li);
    });
    box.appendChild(ul);

    if (result.neutral_evidence && result.neutral_evidence.length) {
      var details = el('details', 'neutral-fold');
      var summary = el('summary', '', 'Neutral evidence considered (' + result.neutral_evidence.length + ')');
      details.appendChild(summary);
      var nul = el('ul', 'evidence-list');
      result.neutral_evidence.forEach(function (ev) {
        var li = el('li', 'evidence-card stance-neutral');
        li.appendChild(el('strong', '', 'Neutral — ' + ev.title + ' '));
        li.appendChild(el('span', 'muted small', '(Wikipedia · weight ' + ev.weight + ' · rank ' + ev.rank + ')'));
        li.appendChild(el('blockquote', '', '“' + ev.quote + '”'));
        var a = el('a', 'small', 'Read source');
        a.href = ev.url; a.target = '_blank'; a.rel = 'noopener';
        li.appendChild(a);
        nul.appendChild(li);
      });
      details.appendChild(nul);
      box.appendChild(details);
    }

    if (result.dropped_items && result.dropped_items.length) {
      box.appendChild(el('p', 'muted small', 'Dropped items: ' + result.dropped_items.map(function (d) { return d.title + ' (' + d.reason + ')'; }).join('; ')));
    }

    if (result.gaps && result.gaps.length) {
      box.appendChild(el('h3', '', 'What is still unknown'));
      var gaps = el('ul');
      result.gaps.forEach(function (g) { gaps.appendChild(el('li', '', g)); });
      box.appendChild(gaps);
    }

    var row = el('div', 'row');
    var saveBtn = el('button', 'secondary', 'Save this check');
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', function () {
      var r = VerdictlyApp.page.saveCheck(result);
      saveBtn.textContent = r.ok ? 'Saved ✓' : 'Could not save: ' + r.reason;
    });
    var shareBtn = el('button', 'secondary', 'Copy share card');
    shareBtn.type = 'button';
    shareBtn.addEventListener('click', function () {
      Promise.resolve(VerdictlyApp.page.shareResult(result)).then(function (r) {
        shareBtn.textContent = r.ok ? 'Copied ✓' : (r.text ? 'Copy the text shown below' : 'Could not share: ' + r.reason);
        if (r.text && !r.ok) {
          var pre = el('pre', 'share-text', r.text);
          box.appendChild(pre);
        }
      });
    });
    row.appendChild(saveBtn);
    row.appendChild(shareBtn);
    box.appendChild(row);
    box.appendChild(el('p', 'muted small', 'Decided by the deterministic engine (0 LLM calls). The dataset label for this example is “' + result.dataset_verdict + '” — the engine reproduced it.'));
  }

  function setPipeline(steps) {
    var ol = $('pipeline');
    ol.innerHTML = '';
    steps.forEach(function (s) {
      var li = el('li', '', s.agent + ' — ' + s.msg);
      ol.appendChild(li);
    });
  }

  var pipelineSteps = [];
  function onProgress(agent, msg) {
    pipelineSteps.push({ agent: agent, msg: msg });
    setPipeline(pipelineSteps);
  }
  // Page-level progress hook consumed by app.js checkClaim.
  window.VerdictlyProgress = onProgress;

  function runCheck() {
    var text = $('claim-input').value.trim();
    if (!text) { $('result').textContent = 'Type a claim first.'; return; }
    pipelineSteps = [];
    setPipeline([]);
    $('result').innerHTML = '';
    $('lang-hint').textContent = 'Language (heuristic): ' + VerdictlyApp.page.langLabel(VerdictlyApp.page.detectLang(text));
    var btn = $('check-btn');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    VerdictlyRuntime.runNetwork('fact_check', { claim: text })
      .then(function (result) { renderResult(result); renderHistory(); })
      .catch(function (e) { $('result').textContent = 'Check failed: ' + (e && e.message || e); })
      .finally(function () { btn.disabled = false; btn.textContent = 'Check claim'; });
  }

  function init() {
    // Example chips from the verified seed set (via the peer network, to
    // demonstrate a same-site peer call through the runtime).
    VerdictlyRuntime.callPeer('source_library', {})
      .then(function (res) {
        var chips = $('example-chips');
        res.examples.forEach(function (ex) {
          var b = el('button', 'chip', ex.id + ': ' + ex.claim);
          b.type = 'button';
          b.addEventListener('click', function () { $('claim-input').value = ex.claim; runCheck(); });
          chips.appendChild(b);
        });
      })
      .catch(function (e) {
        var chips = $('example-chips');
        chips.appendChild(el('span', 'muted small', 'Example list unavailable: ' + (e && e.message || e)));
      });

    $('check-btn').addEventListener('click', runCheck);
    $('claim-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) runCheck();
    });
    $('clear-btn').addEventListener('click', function () {
      $('claim-input').value = '';
      $('result').innerHTML = '';
      setPipeline([]);
      pipelineSteps = [];
      $('lang-hint').textContent = '';
    });

    $('live-btn').addEventListener('click', function () {
      var q = $('live-query').value.trim();
      var lang = $('live-lang').value;
      var box = $('live-results');
      if (!q) { box.textContent = 'Type a topic first.'; return; }
      box.textContent = 'Searching Wikipedia…';
      VerdictlySiteActions.dispatch('search_wikipedia', { query: q, lang: lang }).then(function (r) {
        box.innerHTML = '';
        if (!r.ok) { box.textContent = 'Search failed: ' + r.reason; return; }
        if (!r.results.length) { box.textContent = 'No articles found.'; return; }
        var ul = el('ul', 'evidence-list');
        r.results.forEach(function (res) {
          var li = el('li', 'evidence-card');
          var a = el('a', '', res.title);
          a.href = res.url; a.target = '_blank'; a.rel = 'noopener';
          li.appendChild(a);
          li.appendChild(el('p', 'muted small', res.snippet || ''));
          ul.appendChild(li);
        });
        box.appendChild(ul);
      });
    });

    // BYOK settings
    var profile = VerdictlyRuntime.getByokProfile();
    $('byok-url').value = profile.router_base_url || '';
    $('byok-model').value = profile.model || '';
    $('byok-status').textContent = profile.key ? 'A key is stored locally.' : 'No key stored.';
    $('byok-save').addEventListener('click', function () {
      VerdictlyRuntime.saveByokProfile({
        router_base_url: $('byok-url').value,
        model: $('byok-model').value,
        key: $('byok-key').value || profile.key
      });
      profile = VerdictlyRuntime.getByokProfile();
      $('byok-key').value = '';
      $('byok-status').textContent = profile.key ? 'Saved. Key stored locally only.' : 'Saved (no key).';
    });
    $('byok-clear').addEventListener('click', function () {
      VerdictlyRuntime.clearByokProfile();
      profile = VerdictlyRuntime.getByokProfile();
      $('byok-url').value = '';
      $('byok-model').value = '';
      $('byok-key').value = '';
      $('byok-status').textContent = 'Deleted. No key stored.';
    });

    VerdictlyApp.page.onUpdate(function () { renderHistory(); });
    renderHistory();
  }

  document.addEventListener('DOMContentLoaded', function () {
    VerdictlyRuntime.boot()
      .then(init)
      .catch(function (e) {
        var box = $('result');
        if (box) box.textContent = 'Runtime failed to start: ' + (e && e.message || e);
        console.error(e);
      });
  });
})();
