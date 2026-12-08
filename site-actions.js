// Registers Verdictly's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a function the page already uses, so the assistant and the manual
// UI share one set of rules. The runtime validates arguments against inputSchema before
// execute runs. "read" and "write" tools run without a dialog; only "irreversible"
// actions ask the visitor first — this site has none (save_check is undoable by
// deleting the history entry). Business rules stay in app.js / scoring.js, never in
// agent instructions.
// Import the page script by the same URL the page uses (no ?v= query), or the actions
// get a second, separate copy of the page state.
import { App } from "./app.js";

/**
 * Describes the site's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getSiteStateAction());
    actions.register(SiteActions.searchWikipediaAction());
    actions.register(SiteActions.fetchArticleAction());
    actions.register(SiteActions.verifyQuoteAction());
    actions.register(SiteActions.scoreClaimAction());
    actions.register(SiteActions.listExamplesAction());
    actions.register(SiteActions.saveCheckAction());
    actions.register(SiteActions.shareResultAction());
  }

  static getSiteStateAction() {
    return {
      name: "get_site_state",
      description: "Read this page's current state: the latest check result (or none) and the visitor's saved check history. Call it before answering about a result or the history, and again in each turn that needs it: the visitor can also use the page. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getSiteState,
    };
  }

  static getSiteState() {
    return App.page.getState();
  }

  static searchWikipediaAction() {
    return {
      name: "search_wikipedia",
      description: "Search Wikipedia (English or Indonesian) for articles relevant to a claim or topic. Returns up to 5 results with title, URL and snippet. Call it first when you need evidence for a claim, before fetch_article. Live call to the public Wikipedia API; no key needed.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: {
            type: "string",
            minLength: 1,
            maxLength: 500,
          },
          lang: {
            type: "string",
            enum: ["en", "id"],
            default: "en",
          },
        },
      },
      execute: SiteActions.searchWikipedia,
    };
  }

  static async searchWikipedia(args) {
    try {
      const results = await App.page.searchWikipediaLive(args.query, args.lang || "en");
      return { ok: true, results };
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e) };
    }
  }

  static fetchArticleAction() {
    return {
      name: "fetch_article",
      description: "Fetch an article's summary text from Wikipedia by title and language. Call it with a title from website_search_wikipedia. Returns title, URL and extract. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["title"],
        properties: {
          title: {
            type: "string",
            minLength: 1,
            maxLength: 200,
          },
          lang: {
            type: "string",
            enum: ["en", "id"],
            default: "en",
          },
        },
      },
      execute: SiteActions.fetchArticle,
    };
  }

  static async fetchArticle(args) {
    try {
      const article = await App.page.fetchArticleLive(args.title, args.lang || "en");
      return { ok: true, article };
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e) };
    }
  }

  static verifyQuoteAction() {
    return {
      name: "verify_quote",
      description: "Check whether a quote appears verbatim (punctuation-normalised: curly quotes/dashes, whitespace, case) in article text. Call it with the quote and the article text from website_fetch_article before using any quote as evidence. Returns verified true/false; a failed quote must be discarded, never used.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["quote", "article_text"],
        properties: {
          quote: {
            type: "string",
            minLength: 1,
            maxLength: 280,
          },
          article_text: {
            type: "string",
            minLength: 1,
            maxLength: 20000,
          },
        },
      },
      execute: SiteActions.verifyQuote,
    };
  }

  static verifyQuote(args) {
    if (args.quote.length > 280) return { ok: false, reason: "quote longer than 280 characters" };
    // One shared verifier (scoring.js): the same normalisation the bridge
    // and the evaluation script use, so a quote verifies identically
    // everywhere.
    const v = globalThis.VerdictlyScoring.verifyQuote(args.quote, args.article_text);
    return v.verified
      ? { ok: true, verified: true }
      : { ok: true, verified: false, reason: "quote_not_found" };
  }

  static scoreClaimAction() {
    return {
      name: "score_claim",
      description: "Compute the deterministic verdict from verified evidence items: weights, S/R/N/M, ratio, distinct sources D, thresholds, confidence. The engine decides the verdict — never the LLM. Call it only with evidence whose quotes passed website_verify_quote. Returns the verdict, scores and dropped items.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["evidence"],
        properties: {
          evidence: {
            type: "array",
            maxItems: 20,
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                title: { type: "string" },
                url: { type: "string" },
                quote: { type: "string", maxLength: 280 },
                stance: { type: "string", enum: ["supports", "refutes", "neutral"] },
                source_tier: { type: "string", enum: ["wikipedia", "trusted_media", "other"] },
                rank: { type: "integer", minimum: 0 },
                lang: { type: "string", enum: ["en", "id"] },
                quote_location: { type: "string" },
                quote_verified: { type: "boolean" },
                verified_at: { type: "string" },
                weight: { type: "number" },
              },
            },
          },
        },
      },
      execute: SiteActions.scoreClaim,
    };
  }

  static scoreClaim(args) {
    if (!Array.isArray(args.evidence)) return { ok: false, reason: "evidence must be an array" };
    const result = globalThis.VerdictlyScoring.scoreEvidence(args.evidence);
    return { ok: true, result };
  }

  static listExamplesAction() {
    return {
      name: "list_examples",
      description: "List the verified example claims this site can demonstrate, with id, language, claim text, dataset verdict and source URLs. Call it when the visitor asks what this site can check. Reads data/claims_examples.json; changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          topic: {
            type: "string",
            maxLength: 50,
          },
        },
      },
      execute: SiteActions.listExamples,
    };
  }

  static async listExamples(args) {
    try {
      const examples = await App.page.listExamples(args.topic);
      return { ok: true, examples };
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e) };
    }
  }

  // The check-result object, as returned by website_score_claim or
  // website_get_site_state — slimmed to the fields these actions actually use.
  // The runtime rejects any key not listed here, so the description tells the
  // model to pass only these fields; the page already holds the full result.
  // (saveCheck stores claim/seed_id/verdict/confidence; shareResult reads
  // matched/verdict/confidence/claim/scores. Nothing else is consumed.)
  // Nullable confidence must be OMITTED when null: this schema subset has no
  // null type. Confidence is null for 'Insufficient evidence' results.
  static checkResultSchema() {
    return {
      type: "object",
      additionalProperties: false,
      description: "The check result to save or share. Pass only the fields listed here; leave out evidence, meta, and the rest — the page already holds the full result. Omit confidence when it is null.",
      properties: {
        matched: { type: "boolean" },
        claim: { type: "string" },
        seed_id: { type: "string" },
        lang: { type: "string", enum: ["en", "id"] },
        verdict: { type: "string" },
        confidence: { type: "number" },
        scores: {
          type: "object",
          additionalProperties: false,
          properties: {
            S: { type: "number" },
            R: { type: "number" },
            M: { type: "number" },
            distinct_sources: { type: "integer", minimum: 0 },
          },
        },
      },
    };
  }

  static saveCheckAction() {
    return {
      name: "save_check",
      description: "Save a check result to the visitor's local history (browser localStorage). Call it only when the visitor asks. The visitor can undo it by deleting the entry on the page. Returns ok true/false; it refuses a result with no verified check.",
      // "write" runs immediately. Use it only for changes the visitor can undo on the page.
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["result"],
        properties: {
          result: SiteActions.checkResultSchema(),
        },
      },
      execute: SiteActions.saveCheck,
    };
  }

  static saveCheck(args) {
    return App.page.saveCheck(args && args.result);
  }

  static shareResultAction() {
    return {
      name: "share_result",
      description: "Generate a shareable text card of a verdict with its top evidence. Call it only when the visitor asks to share. Returns the card text; the page copies it to the clipboard.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["result"],
        properties: {
          result: SiteActions.checkResultSchema(),
        },
      },
      execute: SiteActions.shareResult,
    };
  }

  static async shareResult(args) {
    return App.page.shareResult(args && args.result);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
