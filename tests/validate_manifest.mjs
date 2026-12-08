/* Verdictly manifest validator (phase 2).
 * Checks the public spec files against MVP 0.3 §3.3 minimum requirements:
 *   - agent-manifest.json parses; >= 1 network; each has name/front_man/hocon
 *   - each hocon file exists, parses, has unique agent names, and its
 *     front_man names a defined agent
 *   - links.json parses; every peer reference resolves to a network that
 *     exists in the manifest (exact-name match rule, §3.2 step 5)
 *   - every action named in the manifest exists in site-actions.js
 *   - no secret-looking value (key/token/password) appears in any public file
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
      const hoconPath = n.hocon.replace(/^\.\//, '');
      if (!existsSync(join(root, hoconPath))) { err('hocon file missing: ' + hoconPath); continue; }
      const def = loadJson(hoconPath);
      if (!def) continue;
      if (!Array.isArray(def.tools) || def.tools.length === 0) { err(hoconPath + ': no agents'); continue; }
      const names = def.tools.map((a) => a.name);
      if (new Set(names).size !== names.length) err(hoconPath + ': duplicate agent names');
      if (!names.includes(n.front_man)) { err(hoconPath + ': front_man "' + n.front_man + '" is not a defined agent'); continue; }
      ok(hoconPath + ': ' + names.length + ' agent(s), front agent "' + n.front_man + '"');
      for (const a of def.tools) {
        if (!a.function || !a.function.description) err(hoconPath + ': agent ' + a.name + ' has no function description');
        if (!a.function || !a.function.parameters) warn(hoconPath + ': agent ' + a.name + ' has no parameters schema');
      }
    }
  }
  if (!manifest.llm) warn('manifest: no llm router metadata');
  if (!manifest.peer_policy || manifest.peer_policy.require_consent_for_third_party !== true) {
    warn('manifest: peer_policy does not require consent for third-party contact');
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

// Actions named in the manifest must exist in site-actions.js
if (manifest && Array.isArray(manifest.actions)) {
  const siteActionsSrc = readFileSync(join(root, 'site-actions.js'), 'utf8');
  for (const a of manifest.actions) {
    if (!siteActionsSrc.includes(a.name + ':') && !siteActionsSrc.includes(a.name + ' :')) {
      err('manifest action "' + a.name + '" not found in site-actions.js');
    }
  }
  ok('manifest actions: ' + manifest.actions.map((a) => a.name).join(', '));
}

// No secrets in any public file
const SECRET_RE = /(api[_-]?key|secret|password|token)\s*[:=]\s*["'][A-Za-z0-9_\-]{8,}["']/i;
for (const f of readdirSync(root)) {
  if (!/\.(json|js|html|css)$/.test(f)) continue;
  const src = readFileSync(join(root, f), 'utf8');
  if (SECRET_RE.test(src)) err(f + ': looks like it contains a secret value');
}
for (const f of readdirSync(join(root, 'data'))) {
  const src = readFileSync(join(root, 'data', f), 'utf8');
  if (SECRET_RE.test(src)) err('data/' + f + ': looks like it contains a secret value');
}
ok('no secret-looking values in public files');

console.log(`\nvalidate_manifest: ${errors} error(s), ${warnings} warning(s)`);
process.exit(errors > 0 ? 1 : 0);
