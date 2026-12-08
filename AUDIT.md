# AUDIT — Verdictly (Open Agentic Web Challenge)

**Auditor independen** (bukan builder). **Tanggal:** 8 Des 2026 ~21:52 WIB.
**Ruang lingkup:** kode lokal `verdictly/`, repo `abditjikahuripan/verdictly`, situs live
https://abditjikahuripan.github.io/verdictly/, dokumen `README.md`, `PROGRESS.md`,
`EVALUATION.md`, `evaluation_results*.json`, `BUILD_PLAN.md`, `SPEC_STUDY.md`.
**Aturan audit:** tidak ada kode yang diubah, tidak ada commit/push, tidak ada submit Devpost.

## Putusan: MASIH ADA YANG HARUS DIPERBAIKI

Bukan karena situsnya rusak — situs jalan, tes hijau, angka evaluasi terverifikasi —
melainkan karena ada **2 temuan MODERATE** (F1: "verifier" browser tidak pernah
memverifikasi kutipan secara live; F2: `build_network.mjs --check` tidak bisa
dijalankan ulang karena skill-nya sudah tidak ada di mesin ini) plus 6 temuan MINOR
yang murah diperbaiki. Tidak ada temuan KRITIS. Blocker submit yang sesungguhnya
tetap yang sudah diketahui: video narasi manusia (Abdi) + verifikasi browser
assistant/peer-call dengan key milik Abdi.

## Yang terverifikasi BERSIH (dengan bukti)

- **Verifikasi diulang penuh:** `node --test` **31/31 lolos**; `node
  tests/validate_manifest.mjs` **0 error, 0 warning**; `node --check` semua file JS
  lolos (app.js, main.js, scoring.js, site-actions.js, site.js,
  bridge/bridge-actions.js, scripts/evaluate.mjs, tests/*.mjs).
- **Semua angka evaluasi dihitung ulang secara independen** dari data per-baris
  ketiga file JSON (bukan dari metrik tersimpan) — **cocok persis** dengan
  `EVALUATION.md` dan `PROGRESS.md`:
  - v1: 32/60 = 53,3%, firm 24/29 = 82,8%, S↔R 1, abstain 31, recall
    95,8/4,2/66,7, EN 16/30, ID 16/30, Run B 56/60 = 93,3%.
  - v2: 34/60 = 56,7%, firm 23/24 = 95,8%, S↔R 0, abstain 36, recall
    87,5/8,3/91,7, EN 18/30, ID 16/30, Run B 56/60 = 93,3%.
  - v3: 37/60 = 61,7%, firm 27/29 = 93,1%, S↔R 0, abstain 31, recall
    95,8/16,7/83,3, EN 18/30, ID 19/30, bucket 85–100 16/17 = 94,1%,
    Run B 59/60 = 98,3%, firm 47/47, abstain 13, EN 29/30, ID 30/30.
  - Confusion matrix (keseluruhan + EN + ID, Run A dan Run B) cocok dengan
    metrik tersimpan di semua run.
  - Tabel per-klaim `EVALUATION.md`: **60/60 baris cocok** dengan JSON
    (verdict A/B, confidence, S/R/M/D, jumlah item). Tabel error-analysis:
    **23/23 id, cause, S/R/M/D, dan jumlah item cocok**.
  - Konsistensi skor→verdict: **0 anomali** di 60 baris × 3 run (verdict
    dihitung ulang dari S/R/M/D dengan threshold v1; confidence null untuk
    Insufficient dan 50–100 untuk firm; tidak ada firm verdict dengan D<2;
    M = S+R dalam toleransi pembulatan).
  - Baseline beku tidak berubah: v1 `evaluated_at 2026-12-08T14:09`,
    v2 `14:30`, v3 `14:47` — tiga file berbeda dengan metrik berbeda,
    sesuai urutan run.
- **Evaluasi diuji ulang secara independen** (subset 6 klaim: EN-03, EN-12,
  ID-02, ID-14, EN-17, ID-27 — dijalankan di salinan `/tmp`, bukan di repo):
  5/6 direproduksi **persis** (verdict, confidence, S/R/M/D, jumlah item).
  ID-27 verdict sama (Refuted), item sama (4), tapi skor berbeda (73% vs 81%)
  karena drift retrieval live — perilaku yang sudah didokumentasikan, verdict
  stabil. Run B subset 5/6 (hanya EN-17 yang gagal, sama seperti v3).
- **Semua 12 seed quote terverifikasi verbatim** terhadap artikel Wikipedia
  live saat audit (EN-03, ID-01, EN-02, ID-02, EN-13, ID-14 — kedua bukti
  tiap klaim).
- **Tidak ada secret di repo** (grep pola API key/token/password di seluruh
  repo kecuali `runtime/` — bersih). Runtime berisi host yang wajar saja
  (otari.ai, openrouter.ai, api.openai.com, langchain docs, json-schema.org);
  tidak ada host asing.
- **Situs live:** index HTTP 200 + judul benar, `agent-manifest.json` HTTP 200
  `application/json` + `Access-Control-Allow-Origin: *`, `site.js` HTTP 200,
  `EVALUATION.md` (raw GitHub) HTTP 200, `fact_check.network.json` live cocok
  dengan repo + CORS `*`. Manifest live bentuk fase 3: 2 network
  (fact_check:factcheck_front, source_library:source_library_front),
  8 agentTools, router Otari, peer policy closed,
  `allowed_peers ["https://abditjikahuripan.github.io"]`, `agent_mcp`
  `available:false` dengan alasan yang benar.
- **Manifest/network/links konsisten:** 4 agen fact_check + 2 agen
  source_library; front agent memanggil retriever/verifier/critic + peer URL
  `https://abditjikahuripan.github.io/verdictly/source_library` (juga di
  `link_labels`); `links.json` kosong dengan penjelasan yang benar (peer
  dinamai URL penuh, bukan link slot); bridge membagikan **tepat 5 read**
  (`search_wikipedia`, `fetch_article`, `verify_quote`, `score_claim`,
  `list_examples`) dengan `callerOrigins ["*"]`, tanpa write yang dibagikan;
  tidak ada TODO/placeholder di file hasil generate.
- **Tes agentified benar-benar memakai runtime asli** (kernel + runner +
  ScriptedModel), bukan stub runtime: validasi network, pencocokan
  manifest/action, aturan bridge, satu run agent penuh, perilaku write,
  kata-kata dialog, perilaku fokus consent card — semuanya diuji.
- **`site.js` benar:** GREETING terisi, `DIALOGS = {}` (tepat — tidak ada
  action irreversible), `review()` mendelegasikan ke dialog runtime untuk
  action partner, `consent()` meneruskan jawaban kartu apa adanya.
  Markup mount ada di `index.html` (`#assistant-status`, `#agent-app`,
  `<script type="module" src="site.js">`).

## TEMUAN

### MODERATE

- **F1 — "Verifier" di browser tidak pernah memverifikasi kutipan secara live.**
  `app.js` `checkClaim` (langkah verifier): satu-satunya cek adalah
  `ev.quote_verified === true && quote.length > 0 && quote.length <= 280`
  pada flag statis di `data/claims_examples.json` — artikel tidak pernah
  di-fetch, substring kutipan tidak pernah dicek. UI menampilkan
  "quote verified ✓" dan README menyatakan halaman "verifies every quote
  verbatim". Saat audit, ke-12 seed quote memang masih verbatim di artikel
  live (dicek satu per satu), jadi tidak ada tampilan yang salah hari ini —
  tetapi mekanismenya tidak bisa mendeteksi perubahan artikel atau seed yang
  salah. Bukti kedua jalur bisa berbeda: kutipan dataset ID-02 gagal
  verifikasi live di evaluasi (`quote_not_found` — lead artikel kini
  mengandung parenthetical "Candi Borobudur (bahasa Jawa: …) adalah…"
  sehingga substring persis "Candi Borobudur adalah…" tidak ditemukan),
  sementara seed ID-02 (kutipan lebih pendek, mulai dari "adalah…") lolos.
  **Perbaikan:** (a) verifier browser benar-benar fetch artikel dan cek
  substring kutipan (pakai `fetchArticleLive` + `verifyQuote` yang sudah
  ada), atau (b) ubah wording UI/README menjadi jujur: kutipan
  "pre-verified 2026-12-08" (bukan "verified" live). Opsi (a) lebih kuat
  untuk juri.
- **F2 — `build_network.mjs --check` tidak bisa dijalankan ulang.**
  Direktori skill `/tmp/agentic-web` sudah tidak ada di mesin ini
  (pencarian seluruh filesystem: tidak ditemukan; tidak ada di
  `custom-skills/` maupun `/opt/muse/skills/`). Klaim builder "--check:
  generated files up to date, no warnings" tidak bisa diverifikasi ulang,
  dan perubahan `.hocon` di masa depan tidak bisa di-rebuild tanpa
  mengunduh ulang skill. File hasil generate sendiri lolos
  `validate_manifest.mjs` + pengecekan manual audit (tidak ada TODO,
  manifest↔network konsisten), jadi ini gap reproduksibilitas/proses,
  bukan bukti build yang buruk. **Perbaikan:** simpan salinan skill
  `agentify-website` (minimal `scripts/` + `runtime/` + `templates/` +
  `references/`) di lokasi durable, mis.
  `~/workspace/goals/open-agentic-web-2026/agentify-website-skill/`,
  dan catat hash/commit-nya; jalankan `--check` sekali lagi dari salinan itu.

### MINOR

- **F3 — `items_dropped_quote_not_found` menghitung dua alasan berbeda.**
  `scripts/evaluate.mjs` menghitung `quote_not_found` **ATAU**
  `no_verifiable_quote`: 4 + 2 = 6. Judul metrik di `EVALUATION.md` dan
  baris kriteria 7 menyebut keenamnya "quote_not_found". Status lolos/gagal
  tidak berubah (6/590 = 1,0% ≤ 20%), dan bagian Method menjelaskan kedua
  alasan — tetapi nama field dan baris kriteria salah label untuk 2 item
  (ID-28, ID-29 — catatan tanpa fragmen kutipan, sifat dataset, bukan
  kegagalan verifikasi). **Perbaikan:** hitung hanya `quote_not_found`
  murni (4/590 = 0,7%) atau ganti nama metrik menjadi "quote-related drops".
- **F4 — README melebih-lebihkan cakupan cek interoperabilitas §6.**
  "The 7 interoperability checks in MVP 0.3 §6 were verified by the local
  tests above instead." Tes lokal sungguh mencakup validasi network,
  aturan action/bridge, perilaku kartu consent (DOM stub), dan satu run
  agent dengan model scripted — tetapi TIDAK mendemonstrasikan cek 2 (jalan
  di browser dengan default router), 4 (load network bernama dari origin
  kedua setelah consent), 5 (key tidak pernah sampai ke situs kedua),
  6 (private context), 7 (hentikan network tidak valid / cycle /
  over-budget / origin ditolak). `PROGRESS.md` jujur menyebut verifikasi
  browser masih pending; kalimat README sebaiknya "partially covered;
  browser checks pending".
- **F5 — `verify_quote` situs vs evaluasi tidak konsisten.**
  `site-actions.js` + `bridge/bridge-actions.js` hanya menormalisasi
  whitespace; `evaluate.mjs` menormalisasi tanda baca + case. Kutipan yang
  disalin dengan karakter kutip berbeda (curly vs straight) akan gagal di
  situs tapi lolos di evaluasi. Dampak praktis rendah (retriever
  diinstruksikan menyalin verbatim), tapi satu fungsi verifikasi sebaiknya
  dipakai di kedua tempat.
- **F6 — `saveCheck`/`deleteHistoryEntry` tidak defensif terhadap
  localStorage rusak.** `getHistory()` menangkap JSON yang gagal parse
  tetapi tidak memvalidasi tipe: bila nilainya bukan array (mis. string
  hasil tampering), `h.unshift`/`h.splice` melempar TypeError tanpa
  tertangkap, bukan mengembalikan `{ok:false}`. Hanya bisa dicapai lewat
  storage yang diutak-atik; severity rendah. **Perbaikan:** kembalikan `[]`
  bila hasil parse bukan array.
- **F7 — Konvensi persentil latensi tidak didokumentasikan.**
  `evaluate.mjs` memakai indeks `floor(p*n)` (p95 = indeks 57 dari 60),
  sehingga p95 13,7 dtk vs 13,4 dtk dengan nearest-rank, dan p50 10,1 dtk
  vs 10,0 dtk. Nilainya deterministik dan metodenya ada di kode, tetapi
  laporan tidak menyebut konvensinya. Trivial — tambahkan satu baris di
  `EVALUATION.md`.
- **F8 — "24/24 public files" sudah basi.** Angka itu benar pada saat fase 3;
  repo kini punya file publik tambahan (`EVALUATION*.md`,
  `evaluation_results*.json`). File-file kunci yang dicek audit semuanya
  HTTP 200 live. Trivial — perbarui hitungan atau hapus angkanya.

## Yang masih tertunda di luar audit ini (sudah diketahui, bukan temuan baru)

- Render mount assistant + satu chat turn melawan provider sungguhan di
  browser (butuh key low-limit milik Abdi — tidak pernah lewat chat/file
  publik).
- Peer call `fact_check` → `source_library` end-to-end di browser (perilaku
  consent card origin pihak ketiga).
- Script validasi resmi repo spesifikasi belum muncul (cek ulang sebelum
  submit; HEAD terakhir yang diverifikasi builder: `7fe6586`).
- Video demo <2 menit, narasi manusia oleh Abdi (5–8 Jan) + screenshot.
- ID-17 (Jakarta) harus dicek ulang sebelum evaluasi Januari (status
  politiknya fluid).
