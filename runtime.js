/* Verdictly — minimal browser runtime (phase 2 stub).
 *
 * This is NOT the nsdeploy reference runtime. It implements the MVP 0.3
 * minimum runtime behaviour that the base site needs, locally and without
 * any LLM:
 *   - parse + validate the manifest and network definitions BEFORE any
 *     model call (malformed network, duplicate/missing agent, invalid front
 *     agent -> rejected, fail closed);
 *   - run the agent loop locally with bounded steps (max_steps from the
 *     network definition) and a per-call timeout;
 *   - resolve peer networks through links.json, require an exact-name
 *     match in the peer manifest, and run the peer locally with the
 *     CALLER's router/limits — the visitor's key is never sent to a peer;
 *   - consent: same-site peer calls are logged as same-site; any
 *     third-party origin requires explicit visitor consent first and is
 *     denied by default;
 *   - observable execution: every router choice, origin contacted, agent /
 *     tool call, consent decision, and error is logged to #runtime-log.
 *
 * LLM calls: there is NO LLM path in this phase. callLLM() fails closed
 * with a clear setup error (MVP 0.3 §4: a call that needs a key that is not
 * present MUST stop with a clear setup error). The assistant + LLM layer
 * arrive in phase 3 with the official agentify-website runtime copy.
 *
 * BYOK profile: stored in localStorage, origin-scoped, under
 * verdictly.byok.v1. The key is never put in a URL, manifest, network
 * definition, prompt, action argument, trace, or peer request. The visitor
 * can delete the stored profile at any time from the settings panel.
 */
(function (root) {
  'use strict';

  var MANIFEST_URL = 'agent-manifest.json';
  var LINKS_URL = 'links.json';
  var BYOK_KEY = 'verdictly.byok.v1';
  var CALL_TIMEOUT_MS = 12000;

  var manifest = null;
  var networks = {}; // name -> parsed network definition
  var links = null;
  var logLines = [];

  function log(event) {
    var line = new Date().toISOString() + '  ' + event;
    logLines.push(line);
    if (typeof console !== 'undefined') console.log('[Verdictly runtime] ' + event);
    var el = typeof document !== 'undefined' ? document.getElementById('runtime-log') : null;
    if (el) {
      var div = document.createElement('div');
      div.textContent = line;
      el.appendChild(div);
    }
  }

  function fetchJson(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('fetch failed (' + r.status + '): ' + url);
      return r.json();
    });
  }

  function withTimeout(promise, ms, label) {
    return Promise.race([
      promise,
      new Promise(function (_, reject) {
        setTimeout(function () { reject(new Error('timeout after ' + ms + 'ms: ' + label)); }, ms);
      })
    ]);
  }

  /* ---- BYOK profile (local only) ---- */
  function getByokProfile() {
    try {
      var raw = localStorage.getItem(BYOK_KEY);
      return raw ? JSON.parse(raw) : { router_base_url: '', model: '', key: '' };
    } catch (e) { return { router_base_url: '', model: '', key: '' }; }
  }

  function saveByokProfile(profile) {
    var clean = {
      router_base_url: String(profile.router_base_url || '').trim(),
      model: String(profile.model || '').trim(),
      key: String(profile.key || '')
    };
    try { localStorage.setItem(BYOK_KEY, JSON.stringify(clean)); } catch (e) { /* storage unavailable */ }
    log('BYOK profile saved (router=' + (clean.router_base_url || '(none)') + ', model=' + (clean.model || '(none)') + ', key ' + (clean.key ? 'set (never logged, never sent to peers)' : 'not set') + ')');
    return clean;
  }

  function clearByokProfile() {
    try { localStorage.removeItem(BYOK_KEY); } catch (e) { /* ignore */ }
    log('BYOK profile deleted by the visitor.');
  }

  function callLLM() {
    // Fail closed: no LLM path exists in phase 2. The assistant arrives in
    // phase 3 with the official runtime; until then the verdict path does
    // not need an LLM at all.
    return Promise.reject(new Error(
      'No LLM call in this phase. Verdicts are fully deterministic and need no key. ' +
      'The assistant (which explains results with an LLM) arrives in phase 3 — ' +
      'add your key in Settings then.'
    ));
  }

  /* ---- Validation (fail closed, before any model call) ---- */
  function validateNetwork(def) {
    if (!def || typeof def.name !== 'string' || !def.name) throw new Error('network has no name');
    if (!Array.isArray(def.tools) || def.tools.length === 0) throw new Error('network ' + def.name + ': no agents defined');
    var names = new Set();
    def.tools.forEach(function (agent) {
      if (!agent.name) throw new Error('network ' + def.name + ': agent without a name');
      if (names.has(agent.name)) throw new Error('network ' + def.name + ': duplicate agent name ' + agent.name);
      names.add(agent.name);
      if (!agent.function || !agent.function.description) throw new Error('network ' + def.name + ': agent ' + agent.name + ' has no function description');
    });
    return true;
  }

  function validateManifest(m) {
    if (!m || !Array.isArray(m.networks) || m.networks.length === 0) throw new Error('manifest: no networks');
    m.networks.forEach(function (n) {
      if (!n.name || !n.front_man || !n.hocon) throw new Error('manifest: network entry missing name/front_man/hocon');
    });
    return true;
  }

  function resolveHoconUrl(hocon) {
    if (/^https?:\/\//.test(hocon)) return hocon;
    return hocon.replace(/^\.\//, '');
  }

  function boot() {
    log('Booting Verdictly runtime (phase 2 stub — local execution, no LLM).');
    return fetchJson(MANIFEST_URL).then(function (m) {
      validateManifest(m);
      manifest = m;
      log('Manifest loaded: ' + m.networks.length + ' network(s): ' + m.networks.map(function (n) { return n.name; }).join(', '));
      return fetchJson(LINKS_URL).catch(function () { return { version: 1, networks: {} }; });
    }).then(function (l) {
      links = l;
      log('links.json loaded (version ' + (l.version || '?') + ').');
      var loads = manifest.networks.map(function (n) {
        return fetchJson(resolveHoconUrl(n.hocon)).then(function (def) {
          validateNetwork(def);
          var agentNames = def.tools.map(function (a) { return a.name; });
          if (agentNames.indexOf(n.front_man) === -1) {
            throw new Error('network ' + n.name + ': front_man "' + n.front_man + '" is not a defined agent');
          }
          networks[n.name] = def;
          log('Network "' + n.name + '" validated: ' + def.tools.length + ' agent(s), front agent "' + n.front_man + '", max_steps ' + (def.max_steps || 10) + '.');
        });
      });
      return Promise.all(loads);
    }).then(function () {
      var byok = getByokProfile();
      log('BYOK: ' + (byok.key ? 'key stored locally (never sent to peers)' : 'no key stored — deterministic path needs none') + '.');
      log('Runtime ready. Networks available: ' + Object.keys(networks).join(', ') + '.');
      return { manifest: manifest, networks: Object.keys(networks) };
    });
  }

  /* ---- Agent loop (local, deterministic — no LLM in this phase) ---- */
  function runNetwork(name, input) {
    var def = networks[name];
    if (!def) return Promise.reject(new Error('unknown network: ' + name + ' (fail closed)'));
    var maxSteps = def.max_steps || 10;
    var steps = 0;
    function step(label) {
      steps += 1;
      if (steps > maxSteps) throw new Error('execution budget exceeded in network ' + name + ' (max_steps ' + maxSteps + ')');
      log('[' + name + '] step ' + steps + '/' + maxSteps + ': ' + label);
    }

    if (name === 'fact_check') {
      step('front agent factcheck_front received the claim');
      return withTimeout(root.VerdictlyApp.page.checkClaim(input.claim || '', function (agent, msg) {
        step(agent + ': ' + msg);
      }), CALL_TIMEOUT_MS, 'fact_check').then(function (result) {
        log('[' + name + '] done. Verdict: ' + (result.matched ? result.verdict : 'no verdict — not in verified set') + '.');
        return result;
      });
    }

    if (name === 'source_library') {
      step('front agent source_library_front received the request');
      return withTimeout(root.VerdictlyApp.page.listExamples(input && input.topic), CALL_TIMEOUT_MS, 'source_library')
        .then(function (examples) {
          log('[' + name + '] done. Returned ' + examples.length + ' verified example claim(s).');
          return { examples: examples };
        });
    }

    return Promise.reject(new Error('no local executor for network: ' + name));
  }

  /* ---- Peer call (MVP 0.3 §3.2) ---- */
  function resolvePeerUrl(symbolicRef) {
    var nets = (links && links.networks && links.networks.verdictly) || {};
    var url = nets[symbolicRef];
    if (!url) throw new Error('peer reference not found in links.json: ' + symbolicRef + ' (fail closed)');
    return url;
  }

  function isSameSite(url) {
    try {
      var u = new URL(url, root.location.href);
      return u.origin === root.location.origin;
    } catch (e) { return false; }
  }

  function callPeer(symbolicRef, input, opts) {
    opts = opts || {};
    var url;
    try { url = resolvePeerUrl(symbolicRef); }
    catch (e) { return Promise.reject(e); }
    var sameSite = isSameSite(url);
    if (!sameSite && !opts.consentGiven) {
      log('Peer call to ' + url + ' needs visitor consent (third-party origin) — denied by default.');
      return Promise.reject(new Error(
        'Consent required before contacting third-party origin ' + url +
        '. The visitor must approve the consent card first.'
      ));
    }
    log('Peer call: ' + symbolicRef + ' -> ' + url + (sameSite ? ' (same site — no third-party contact)' : ' (third-party, consent given)'));
    // The peer network name is the last path component (MVP 0.3 §3.2 step 1).
    var peerName = url.replace(/\/+$/, '').split('/').pop();
    var base = url.replace(/\/[^/]*$/, '');
    var manifestUrl = base + '/agent-manifest.json';
    return fetchJson(manifestUrl).then(function (peerManifest) {
      var entry = (peerManifest.networks || []).filter(function (n) { return n.name === peerName; });
      if (entry.length === 0) {
        throw new Error('peer manifest has no network named exactly "' + peerName + '" (fail closed — refusing to pick another network)');
      }
      log('Peer manifest: exact match for network "' + peerName + '". Loading it locally with the caller\'s router and limits; the visitor key is never sent to the peer.');
      // Same-site peer in this phase: the definition is already loaded locally.
      if (networks[peerName]) return runNetwork(peerName, input);
      return fetchJson(resolveHoconUrl(entry[0].hocon)).then(function (def) {
        validateNetwork(def);
        networks[peerName] = def;
        return runNetwork(peerName, input);
      });
    });
  }

  root.VerdictlyRuntime = {
    boot: boot,
    runNetwork: runNetwork,
    callPeer: callPeer,
    callLLM: callLLM,
    getByokProfile: getByokProfile,
    saveByokProfile: saveByokProfile,
    clearByokProfile: clearByokProfile,
    getLog: function () { return logLines.slice(); },
    getManifest: function () { return manifest; }
  };
})(typeof self !== 'undefined' ? self : this);
