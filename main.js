/* Verdictly — main wiring: binds the DOM to App.page.
 *
 * ES module. The deterministic check path runs without the assistant and
 * without any LLM key: checkClaim() calls App.page directly (the phase-2
 * runtime stub that used to sit between the page and the pipeline is gone —
 * the official agentify-website runtime now lives in runtime/ and is booted
 * by site.js). The assistant is an explanation layer on top; the page keeps
 * working when it fails to boot.
 */
import { App } from "./app.js";

(function () {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function verdictClass(v) {
    return v === 'Supported' ? 'verdict-supported' : v === 'Refuted' ? 'verdict-refuted' : 'verdict-insufficient';
  }

  function renderHistory() {
    const h = App.page.getState().history;
    const list = $('history-list');
    list.innerHTML = '';
    $('history-empty').style.display = h.length ? 'none' : '';
    h.forEach(function (item, i) {
      const li = el('li', 'history-item');
      const span = el('span', '', (item.verdict || '') + (item.confidence !== null && item.confidence !== undefined ? ' (' + item.confidence + '%)' : '') + ' — ' + item.claim);
      const del = el('button', 'secondary small-btn', 'Delete');
      del.type = 'button';
      del.addEventListener('click', function () { App.page.deleteHistoryEntry(i); });
      li.appendChild(span);
      li.appendChild(del);
      list.appendChild(li);
    });
  }

  function renderResult(result) {
    const box = $('result');
    box.innerHTML = '';
    if (!result) return;

    if (!result.matched) {
      box.appendChild(el('p', 'notice', 'No verified verdict for this claim.'));
      box.appendChild(el('p', '', result.note || ''));
      if (result.live_results && result.live_results.length) {
        box.appendChild(el('h3', '', 'What live retrieval found:'));
        const ul = el('ul', 'evidence-list');
        result.live_results.forEach(function (r) {
          const li = el('li', 'evidence-card');
          const a = el('a', '', r.title);
          a.href = r.url; a.target = '_blank'; a.rel = 'noopener';
          li.appendChild(a);
          li.appendChild(el('p', 'muted small', r.snippet || ''));
          ul.appendChild(li);
        });
        box.appendChild(ul);
      }
      return;
    }

    const head = el('div', 'verdict-head ' + verdictClass(result.verdict));
    head.appendChild(el('span', 'verdict-label', result.verdict));
    if (result.confidence !== null && result.confidence !== undefined) {
      head.appendChild(el('span', 'confidence', result.confidence + '% confidence'));
      const bar = el('div', 'confidence-bar');
      const fill = el('div', 'confidence-fill');
      fill.style.width = result.confidence + '%';
      bar.appendChild(fill);
      head.appendChild(bar);
    } else {
      head.appendChild(el('span', 'confidence', 'No confidence number — the evidence was not enough for a firm verdict.'));
    }
    box.appendChild(head);

    const scores = el('p', 'scores',
      'S=' + result.scores.S + ' · R=' + result.scores.R + ' · N=' + result.scores.N +
      ' · M=' + result.scores.M + ' · ratio=' + (result.scores.ratio === null ? '—' : result.scores.ratio) +
      ' · distinct sources D=' + result.scores.distinct_sources +
      ' · example ' + result.seed_id + ' · dataset label: ' + result.dataset_verdict);
    box.appendChild(scores);
    if (result.meta && result.meta.verification && result.meta.verification !== 'live') {
      box.appendChild(el('p', 'muted small', 'Verification: ' + result.meta.verification + '.'));
    }
    if (result.contested) box.appendChild(el('p', 'notice', '⚠ Contested — both sides have substantial evidence. Read both sides below.'));
    if (result.critic_note) box.appendChild(el('p', 'muted', result.critic_note));

    box.appendChild(el('h3', '', 'Evidence'));
    const ul = el('ul', 'evidence-list');
    result.evidence.forEach(function (ev) {
      if (ev.stance === 'neutral') return; // neutral items live in the folded section
      const li = el('li', 'evidence-card stance-' + ev.stance);
      const title = el('strong', '', (ev.stance === 'supports' ? 'Supports' : 'Refutes') + ' — ' + ev.title + ' ');
      // The label says HOW the quote was verified: live against the article
      // as it stands now, or pre-verified on 2026-12-08 when the live check
      // was unavailable (see app.js verifier).
      const verifiedLabel = ev.verification === 'live' ? 'quote verified live ✓'
        : ev.verification === 'pre-verified' ? 'quote pre-verified 2026-12-08'
        : 'quote verified ✓';
      const meta = el('span', 'muted small', '(Wikipedia · weight ' + ev.weight + ' · rank ' + ev.rank + ' · ' + verifiedLabel + ')');
      li.appendChild(title);
      li.appendChild(meta);
      li.appendChild(el('blockquote', '', '“' + ev.quote + '”'));
      const a = el('a', 'small', 'Read source');
      a.href = ev.url; a.target = '_blank'; a.rel = 'noopener';
      li.appendChild(a);
      ul.appendChild(li);
    });
    box.appendChild(ul);

    if (result.neutral_evidence && result.neutral_evidence.length) {
      const details = el('details', 'neutral-fold');
      const summary = el('summary', '', 'Neutral evidence considered (' + result.neutral_evidence.length + ')');
      details.appendChild(summary);
      const nul = el('ul', 'evidence-list');
      result.neutral_evidence.forEach(function (ev) {
        const li = el('li', 'evidence-card stance-neutral');
        li.appendChild(el('strong', '', 'Neutral — ' + ev.title + ' '));
        li.appendChild(el('span', 'muted small', '(Wikipedia · weight ' + ev.weight + ' · rank ' + ev.rank + ')'));
        li.appendChild(el('blockquote', '', '“' + ev.quote + '”'));
        const a = el('a', 'small', 'Read source');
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
      const gaps = el('ul');
      result.gaps.forEach(function (g) { gaps.appendChild(el('li', '', g)); });
      box.appendChild(gaps);
    }

    const row = el('div', 'row');
    const saveBtn = el('button', 'secondary', 'Save this check');
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', function () {
      const r = App.page.saveCheck(result);
      saveBtn.textContent = r.ok ? 'Saved ✓' : 'Could not save: ' + r.reason;
    });
    const shareBtn = el('button', 'secondary', 'Copy share card');
    shareBtn.type = 'button';
    shareBtn.addEventListener('click', function () {
      Promise.resolve(App.page.shareResult(result)).then(function (r) {
        shareBtn.textContent = r.ok ? 'Copied ✓' : (r.text ? 'Copy the text shown below' : 'Could not share: ' + r.reason);
        if (r.text && !r.ok) {
          const pre = el('pre', 'share-text', r.text);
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
    const ol = $('pipeline');
    ol.innerHTML = '';
    steps.forEach(function (s) {
      const li = el('li', '', s.agent + ' — ' + s.msg);
      ol.appendChild(li);
    });
  }

  const pipelineSteps = [];
  function onProgress(agent, msg) {
    pipelineSteps.push({ agent: agent, msg: msg });
    setPipeline(pipelineSteps);
  }
  // Page-level progress hook consumed by app.js checkClaim.
  window.VerdictlyProgress = onProgress;

  function runCheck() {
    const text = $('claim-input').value.trim();
    if (!text) { $('result').textContent = 'Type a claim first.'; return; }
    pipelineSteps.length = 0;
    setPipeline([]);
    $('result').innerHTML = '';
    $('lang-hint').textContent = 'Language (heuristic): ' + App.page.langLabel(App.page.detectLang(text));
    const btn = $('check-btn');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    App.page.checkClaim(text)
      .then(function (result) { renderResult(result); renderHistory(); })
      .catch(function (e) { $('result').textContent = 'Check failed: ' + (e && e.message || e); })
      .finally(function () { btn.disabled = false; btn.textContent = 'Check claim'; });
  }

  function init() {
    // Example chips from the verified seed set (the assistant reaches the same
    // list through the source_library peer network).
    App.page.listExamples()
      .then(function (examples) {
        const chips = $('example-chips');
        examples.forEach(function (ex) {
          const b = el('button', 'chip', ex.id + ': ' + ex.claim);
          b.type = 'button';
          b.addEventListener('click', function () { $('claim-input').value = ex.claim; runCheck(); });
          chips.appendChild(b);
        });
      })
      .catch(function (e) {
        const chips = $('example-chips');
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
      pipelineSteps.length = 0;
      $('lang-hint').textContent = '';
    });

    $('live-btn').addEventListener('click', function () {
      const q = $('live-query').value.trim();
      const lang = $('live-lang').value;
      const box = $('live-results');
      if (!q) { box.textContent = 'Type a topic first.'; return; }
      box.textContent = 'Searching Wikipedia…';
      App.page.searchWikipediaLive(q, lang).then(function (results) {
        box.innerHTML = '';
        if (!results.length) { box.textContent = 'No articles found.'; return; }
        const ul = el('ul', 'evidence-list');
        results.forEach(function (res) {
          const li = el('li', 'evidence-card');
          const a = el('a', '', res.title);
          a.href = res.url; a.target = '_blank'; a.rel = 'noopener';
          li.appendChild(a);
          li.appendChild(el('p', 'muted small', res.snippet || ''));
          ul.appendChild(li);
        });
        box.appendChild(ul);
      }).catch(function (e) {
        box.textContent = 'Search failed: ' + (e && e.message || e);
      });
    });

    App.page.onUpdate(function () { renderHistory(); });
    renderHistory();
  }

  document.addEventListener('DOMContentLoaded', function () {
    try {
      init();
    } catch (e) {
      const box = $('result');
      if (box) box.textContent = 'Page failed to start: ' + (e && e.message || e);
      console.error(e);
    }
  });
})();
