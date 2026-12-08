/* Verdictly manifest validator (phase 3, agentified).
 * Checks the public spec files against MVP 0.3 §3.3 minimum requirements:
 *   - agent-manifest.json parses; >= 1 network; each has name/front_man/hocon
 *   - each generated network JSON exists, parses, has unique agent names, and its
 *     front_man names a defined agent; the source .hocon file also exists
 *   - manifest sample_queries match the generated network's metadata sample_queries
 *   - links.json parses; every peer reference resolves to a network that
 *     exists in the manifest (exact-name match rule, §3.2 step 5)
 *   - every action in manifest actions.agentTools exists in site-actions.js
 *   - manifest has llm_router (not llm), closed peer policy with allowed_peers,
 *     and agent_mcp pointing at the fact_check front agent
 *   - generated build outputs exist (agent-mcp.json, .well-known/, bridge/)
 *   - no secret-looking value (key/token/password) appears in any public file,
 *     including bridge/, .well-known/ and site.js
 * Run: node tests/validate_manifest.mjs   (exit 1 on any ERROR)
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
let warnings = 0;
const err = (m) => { errors += 1; console.error('ERROR: ' + m); };
const warn = (m) => { warnings += 1; console.warn('WARNING: ' + m); };
const ok = (m) => console.log('ok: ' + m);

function loadJson(rel) {
  try {
    return JSON.parse(readFileSync(join(root, rel), 'utf8'));
  } catch (e) {
    err(rel + ' does not parse as JSON: ' + e.message);
    return null;
  }
}

const manifest = loadJson('agent-manifest.json');
const links = loadJson('links.json');

if (manifest) {
  if (!Array.isArray(manifest.networks) || manifest.networks.length === 0) {
    err('agent-manifest.json: no networks');
  } else {
    ok('manifest: ' + manifest.networks.length + ' network(s)');
    for (const n of manifest.networks) {
      if (!n.name || !n.front_man || !n.hocon) { err('manifest network entry missing name/front_man/hocon: ' + JSON.stringify(n)); continue; }
      const netPath = n.hocon.replace(/^\.\//, '');
      if (!existsSync(join(root, netPath))) { err('generated network JSON missing: ' + netPath + ' (run build_network.mjs)'); continue; }
      const def = loadJson(netPath);
      if (!def) continue;
      if (!Array.isArray(def.tools) || def.tools.length === 0) { err(netPath + ': no agents'); continue; }
      const names = def.tools.map((a) => a.name);
      if (new Set(names).size !== names.length) err(netPath + ': duplicate agent names');
      if (!names.includes(n.front_man)) { err(netPath + ': front_man "' + n.front_man + '" is not a defined agent'); continue; }
      ok(netPath + ': ' + names.length + ' agent(s), front agent "' + n.front_man + '"');
      for (const a of def.tools) {
        if (!a.function || !a.function.description) err(netPath + ': agent ' + a.name + ' has no function description');
        if (!a.function || !a.function.parameters) warn(netPath + ': agent ' + a.name + ' has no parameters schema');
      }
      // Source .hocon must exist (the generated JSON is never hand-edited).
      const srcHocon = n.name + '.hocon';
      if (!existsSync(join(root, srcHocon))) warn(srcHocon + ': source hocon missing (generated JSON cannot be regenerated)');
      // Sample queries must match the manifest (build enforces this too).
      const metaQ = def.metadata && def.metadata.sample_queries;
      if (Array.isArray(metaQ) && Array.isArray(n.sample_queries)) {
        if (JSON.stringify(metaQ) !== JSON.stringify(n.sample_queries)) {
          err(netPath + ': metadata.sample_queries do not match manifest sample_queries');
        } else {
          ok(netPath + ': sample_queries match manifest (' + n.sample_queries.length + ')');
        }
      } else if (!Array.isArray(metaQ)) {
        warn(netPath + ': generated network has no metadata.sample_queries to compare');
      }
    }
  }
  if (!manifest.llm_router || !manifest.llm_router.base_url) warn('manifest: no llm_router base_url');
  else ok('manifest: llm_router ' + manifest.llm_router.base_url);
  if (manifest.llm) warn('manifest: legacy "llm" key still present (use llm_router)');
  if (!manifest.peer_policy || manifest.peer_policy.mode !== 'closed') {
    err('manifest: peer_policy.mode is not "closed"');
  } else if (!Array.isArray(manifest.peer_policy.allowed_peers) && !Array.isArray(manifest.allowed_peers)) {
    err('manifest: closed peer policy without allowed_peers');
  } else {
    ok('manifest: peer policy closed, allowed_peers ' + JSON.stringify(manifest.allowed_peers || manifest.peer_policy.allowed_peers));
  }
  if (!manifest.agent_mcp || manifest.agent_mcp.network !== 'fact_check' || manifest.agent_mcp.front_man !== 'factcheck_front') {
    warn('manifest: agent_mcp does not point at fact_check / factcheck_front');
  } else {
    ok('manifest: agent_mcp -> fact_check / factcheck_front');
  }
  // Build outputs (generated by build_network.mjs; never hand-edited).
  for (const rel of ['agent-mcp.json', '.well-known/nsdeploy.json', '.well-known/nsdeploy-agent.json', 'bridge/action-bridge.html', 'bridge/agent-manifest.json']) {
    if (!existsSync(join(root, rel))) err('build output missing: ' + rel + ' (run build_network.mjs)');
    else ok('build output present: ' + rel);
  }
}

if (links) {
  if (links.version !== 1) warn('links.json: version is not 1');
  const refs = links.networks || {};
  for (const [scope, map] of Object.entries(refs)) {
    for (const [symbolic, url] of Object.entries(map)) {
      const peerName = String(url).replace(/\/+$/, '').split('/').pop();
      const known = (manifest && manifest.networks || []).some((n) => n.name === peerName);
      if (!known) err('links.json: peer "' + symbolic + '" -> "' + url + '" does not match any manifest network (exact-name rule)');
      else ok('links.json: "' + symbolic + '" -> peer network "' + peerName + '" (exact match)');
    }
  }
}

// Actions in manifest actions.agentTools must exist in site-actions.js
if (manifest && manifest.actions && Array.isArray(manifest.actions.agentTools)) {
  const siteActionsSrc = readFileSync(join(root, 'site-actions.js'), 'utf8');
  for (const name of manifest.actions.agentTools) {
    // Actions are declared as name: "<name>" strings in site-actions.js.
    if (!siteActionsSrc.includes('"' + name + '"')) {
      err('manifest action "' + name + '" not found in site-actions.js');
    }
  }
  ok('manifest actions.agentTools: ' + manifest.actions.agentTools.join(', '));
  if (!manifest.actions.module || !manifest.actions.bridge) warn('manifest actions: missing module or bridge path');
} else if (manifest) {
  err('manifest: actions.agentTools missing (expected an object with agentTools array)');
}

// No secrets in any public file (root + data/ + bridge/ + .well-known/)
const SECRET_RE = /(api[_-]?key|secret|password|token)\s*[:=]\s*["'][A-Za-z0-9_\-]{8,}["']/i;
function scanDir(rel, label) {
  const dir = join(root, rel);
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (!/\.(json|js|html|css)$/.test(f)) continue;
    const src = readFileSync(p, 'utf8');
    if (SECRET_RE.test(src)) err((label || rel) + f + ': looks like it contains a secret value');
  }
}
scanDir('', '');
scanDir('data/', 'data/');
scanDir('bridge/', 'bridge/');
scanDir('.well-known/', '.well-known/');
ok('no secret-looking values in public files');

console.log(`\nvalidate_manifest: ${errors} error(s), ${warnings} warning(s)`);
process.exit(errors > 0 ? 1 : 0);
