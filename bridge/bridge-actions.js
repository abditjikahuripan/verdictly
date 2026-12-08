// The actions this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site, the bridge loads it in a hidden frame on this site's origin, which has
// no page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
//
// The bridge never imports the page script (app.js): the frame has no page, and the
// page's module would get a second, separate state there. The shared reads below use
// only public data — the Wikipedia API, the deterministic scoring engine (scoring.js,
// pure functions), and the public example-claims file — with a fresh fetch each time.
//
// callerOrigins decision (documented, 8 Dec 2026): every read shared here returns ONLY
// facts the public page already shows — Wikipedia articles anyone can read, deterministic
// scores computed from that public evidence, and the public example claims. Under the
// skill's "Share reads" rule that is the case for EVERY_SITE ("*"): the owner is asked
// at the checkpoint, and a read that returns only what the public page shows is the
// suggested "*" case. No visitor data is shared: save_check (personal history) and
// share_result (clipboard) are NOT shared. If the site owner later prefers exact
// origins, change EVERY_SITE below to the exact caller list and rebuild.
import "../scoring.js";

/**
 * Shares this site's reads with the partner sites that call its network.
 *
 * A partner's agent calls them from the partner's page. Each read runs here, in a hidden
 * frame on this site's origin, with this site's own code. Nothing here can see the page
 * or what one visitor did on it, such as their history.
 */
class BridgeActions {
  /**
   * Every site on the web, for reads that return only what the public page shows:
   * Wikipedia facts, deterministic scores from public evidence, public example claims.
   * Writes never use this.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.searchWikipediaAction());
    actions.register(BridgeActions.fetchArticleAction());
    actions.register(BridgeActions.verifyQuoteAction());
    actions.register(BridgeActions.scoreClaimAction());
    actions.register(BridgeActions.listExamplesAction());
  }

  static searchWikipediaAction() {
    return {
      // The page's own action has the same name and input, so the network's instructions
      // fit both.
      name: "search_wikipedia",
      description: "Search Wikipedia (English or Indonesian) for articles relevant to a claim or topic. Returns up to 5 results with title, URL and snippet. Call it first when you need evidence for a claim, before fetch_article. Live call to the public Wikipedia API; no key needed.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 1, maxLength: 500 },
          lang: { type: "string", enum: ["en", "id"], default: "en" },
        },
      },
      execute: BridgeActions.searchWikipedia,
    };
  }

  static async searchWikipedia(args) {
    const lang = args.lang || "en";
    const api = "https://" + (lang === "id" ? "id" : "en") + ".wikipedia.org/w/api.php";
    const url = api + "?action=query&list=search&srsearch=" + encodeURIComponent(args.query) +
      "&srlimit=5&format=json&origin=*";
    const r = await fetch(url);
    if (!r.ok) return { ok: false, reason: "Wikipedia search failed (" + r.status + ")" };
    const d = await r.json();
    const results = (d.query.search || []).map((s, i) => ({
      rank: i,
      title: s.title,
      url: "https://" + (lang === "id" ? "id" : "en") + ".wikipedia.org/wiki/" + encodeURIComponent(s.title.replace(/ /g, "_")),
      snippet: s.snippet.replace(/<[^>]+>/g, ""),
    }));
    return { ok: true, results };
  }

  static fetchArticleAction() {
    return {
      name: "fetch_article",
      description: "Fetch an article's summary text from Wikipedia by title and language. Call it with a title from website_search_wikipedia. Returns title, URL and extract. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["title"],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 200 },
          lang: { type: "string", enum: ["en", "id"], default: "en" },
        },
      },
      execute: BridgeActions.fetchArticle,
    };
  }

  static async fetchArticle(args) {
    const lang = args.lang || "en";
    const url = "https://" + (lang === "id" ? "id" : "en") + ".wikipedia.org/api/rest_v1/page/summary/" +
      encodeURIComponent(args.title.replace(/ /g, "_"));
    const r = await fetch(url);
    if (!r.ok) return { ok: false, reason: "Wikipedia article fetch failed (" + r.status + ")" };
    const d = await r.json();
    return { ok: true, article: { title: d.title, url: (d.content_urls && d.content_urls.desktop && d.content_urls.desktop.page) || "", extract: d.extract || "" } };
  }

  static verifyQuoteAction() {
    return {
      name: "verify_quote",
      description: "Check whether a quote appears verbatim (punctuation-normalised: curly quotes/dashes, whitespace, case) in article text. Call it with the quote and the article text from website_fetch_article before using any quote as evidence. Returns verified true/false; a failed quote must be discarded, never used.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["quote", "article_text"],
        properties: {
          quote: { type: "string", minLength: 1, maxLength: 280 },
          article_text: { type: "string", minLength: 1, maxLength: 20000 },
        },
      },
      execute: BridgeActions.verifyQuote,
    };
  }

  static verifyQuote(args) {
    if (args.quote.length > 280) return { ok: false, reason: "quote longer than 280 characters" };
    // One shared verifier (scoring.js): the same normalisation the page
    // actions and the evaluation script use, so a quote verifies identically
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
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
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
      execute: BridgeActions.scoreClaim,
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
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          topic: { type: "string", maxLength: 50 },
        },
      },
      execute: BridgeActions.listExamples,
    };
  }

  static async listExamples(args) {
    const r = await fetch(new URL("../data/claims_examples.json", import.meta.url).href);
    if (!r.ok) return { ok: false, reason: "Could not load example claims (" + r.status + ")" };
    const data = await r.json();
    let list = data.claims;
    if (args.topic) list = list.filter((c) => c.topic === args.topic);
    return {
      ok: true,
      examples: list.map((c) => ({
        id: c.id, lang: c.lang, topic: c.topic, claim: c.claim,
        dataset_verdict: c.dataset_verdict, sources: c.evidence.map((e) => e.url),
      })),
    };
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
