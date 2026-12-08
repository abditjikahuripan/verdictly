/* Verdictly — registered site actions (website_* tools).
 *
 * Each action wraps one App.page operation. The runtime offers them to the
 * model as tools named website_<action>. Arguments are validated against the
 * JSON Schema before the handler runs; write/irreversible actions would
 * require a browser confirmation first (none of the current actions is
 * irreversible — save_check is undoable by deleting the history entry).
 * Business rules stay in app.js / scoring.js, never in instructions.
 */
(function (root) {
  'use strict';

  function needString(args, field) {
    if (!args || typeof args[field] !== 'string' || args[field].trim() === '') {
      return { ok: false, reason: 'missing or invalid argument: ' + field };
    }
    return null;
  }

  var actions = {
    search_wikipedia: {
      description: 'Search Wikipedia (EN + ID) for articles relevant to a claim or topic.',
      effect: 'read',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query.' },
          lang: { type: 'string', enum: ['en', 'id'], description: 'Wikipedia language.' }
        },
        required: ['query']
      },
      handler: function (args) {
        var err = needString(args, 'query');
        if (err) return Promise.resolve(err);
        return root.VerdictlyApp.page.searchWikipediaLive(args.query, args.lang || 'en')
          .then(function (results) { return { ok: true, results: results }; })
          .catch(function (e) { return { ok: false, reason: String(e && e.message || e) }; });
      }
    },

    fetch_article: {
      description: 'Fetch article text (summary extract) from Wikipedia.',
      effect: 'read',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Article title.' },
          lang: { type: 'string', enum: ['en', 'id'], description: 'Wikipedia language.' }
        },
        required: ['title']
      },
      handler: function (args) {
        var err = needString(args, 'title');
        if (err) return Promise.resolve(err);
        return root.VerdictlyApp.page.fetchArticleLive(args.title, args.lang || 'en')
          .then(function (article) { return { ok: true, article: article }; })
          .catch(function (e) { return { ok: false, reason: String(e && e.message || e) }; });
      }
    },

    verify_quote: {
      description: 'Check whether a quote appears verbatim (whitespace-normalised) in the article text. Failing quotes are discarded.',
      effect: 'read',
      parameters: {
        type: 'object',
        properties: {
          quote: { type: 'string', description: 'Quote to verify (max 280 characters).' },
          article_text: { type: 'string', description: 'Full article text to search in.' }
        },
        required: ['quote', 'article_text']
      },
      handler: function (args) {
        var err = needString(args, 'quote') || needString(args, 'article_text');
        if (err) return Promise.resolve(err);
        if (args.quote.length > 280) return Promise.resolve({ ok: false, reason: 'quote longer than 280 characters' });
        var norm = function (s) { return s.replace(/\s+/g, ' ').trim(); };
        var found = norm(args.article_text).indexOf(norm(args.quote)) !== -1;
        return Promise.resolve(found
          ? { ok: true, verified: true }
          : { ok: true, verified: false, reason: 'quote_not_found' });
      }
    },

    score_claim: {
      description: 'Compute the deterministic verdict from verified evidence items.',
      effect: 'read',
      parameters: {
        type: 'object',
        properties: {
          evidence: { type: 'array', description: 'Verified evidence items (stance, source_tier, rank, url, quote).', items: { type: 'object' } }
        },
        required: ['evidence']
      },
      handler: function (args) {
        if (!args || !Array.isArray(args.evidence)) return Promise.resolve({ ok: false, reason: 'evidence must be an array' });
        var result = root.VerdictlyScoring.scoreEvidence(args.evidence);
        return Promise.resolve({ ok: true, result: result });
      }
    },

    save_check: {
      description: 'Save a check result to the visitor\'s local history (browser localStorage). Undoable by deleting the entry.',
      effect: 'write',
      parameters: {
        type: 'object',
        properties: {
          result: { type: 'object', description: 'The check result object to save.' }
        },
        required: ['result']
      },
      handler: function (args) {
        return Promise.resolve(root.VerdictlyApp.page.saveCheck(args && args.result));
      }
    },

    share_result: {
      description: 'Generate a shareable text card of the verdict + top evidence.',
      effect: 'read',
      parameters: {
        type: 'object',
        properties: {
          result: { type: 'object', description: 'The check result object to share.' }
        },
        required: ['result']
      },
      handler: function (args) {
        return Promise.resolve(root.VerdictlyApp.page.shareResult(args && args.result));
      }
    }
  };

  /* Validate arguments against the declared JSON Schema (minimal subset:
   * required fields + string types + enums). The runtime refuses to dispatch
   * a call that fails validation (fail closed, MVP 0.3 §3.1). */
  function validateArgs(action, args) {
    var schema = action.parameters || {};
    var a = args || {};
    (schema.required || []).forEach(function (field) {
      if (a[field] === undefined || a[field] === null || a[field] === '') {
        throw new Error('missing required argument: ' + field);
      }
    });
    Object.keys(schema.properties || {}).forEach(function (field) {
      if (a[field] === undefined) return;
      var prop = schema.properties[field];
      if (prop.type === 'string' && typeof a[field] !== 'string') throw new Error('argument ' + field + ' must be a string');
      if (prop.type === 'array' && !Array.isArray(a[field])) throw new Error('argument ' + field + ' must be an array');
      if (prop.enum && prop.enum.indexOf(a[field]) === -1) throw new Error('argument ' + field + ' must be one of: ' + prop.enum.join(', '));
    });
  }

  function dispatch(name, args) {
    var action = actions[name];
    if (!action) return Promise.resolve({ ok: false, reason: 'unknown action: ' + name });
    try { validateArgs(action, args); }
    catch (e) { return Promise.resolve({ ok: false, reason: String(e.message) }); }
    return Promise.resolve().then(function () { return action.handler(args || {}); });
  }

  root.VerdictlySiteActions = {
    actions: actions,
    dispatch: dispatch,
    validateArgs: validateArgs,
    toolNames: Object.keys(actions).map(function (n) { return 'website_' + n; })
  };
})(typeof self !== 'undefined' ? self : this);
