// Captures what the app's TypeScript matchers answer, for `tests/parity.rs`:
//   node src-tauri/crates/name-match/tests/corpus/write-corpus.mjs
// writes `tests/fixtures/parity-corpus.json` and `src/shared/lib/open-vault/search-parity-fixture.json`.
// With `--keystrokes <folder>` it instead writes nodes and a keystroke script to
// `<folder>/keystroke-script.json` and prints the TypeScript time per keystroke: 20,000 nodes, or with
// `--vault` only this repository's vault.
// The names come from `docs/ontology`, `templates/starter-vault/ko` and a seeded synthetic set; the
// matchers are imported read-only. Hangul is built from code points, and every non-ASCII character
// in the fixture is written as a `\u` escape.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { register } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";

const here = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(here, "../../../../..");
register(pathToFileURL(join(here, "resolve-app-modules.mjs")).href);

const appModule = (path) => import(pathToFileURL(join(repositoryRoot, path)).href);
const { matchOntologyNodes, matchProjects } = await appModule("src/widgets/global-search/lib/match.ts");
const { rankProjectMatches } = await appModule("src/entities/project/lib/match-projects.ts");
const { findHangulMatch } = await appModule("src/shared/lib/search-match/hangul-match.ts");
const { findSimilarNodeByTitle } = await appModule("src/shared/lib/search-match/similar-node-title.ts");
const { normalizeForMatch } = await appModule("src/shared/lib/search-match/node-name-match.ts");
const { knowledgeNodeMatchesQuery } = await appModule("src/entities/knowledge-graph/lib/ontology-tree/filter-tree.ts");
const { matchesDocsTreeQuery } = await appModule("src/widgets/docs-vault/lib/tree-query.ts");
const { readDisplayLocales } = await appModule("src/shared/lib/locale-text/locale-display-name.ts");
const { deriveOntologyFromVault } = await appModule("src/entities/docs-vault/lib/derive-ontology-from-vault.ts");
const { buildMdEntry, createMetadataStringPool } = await appModule("src/entities/docs-vault/lib/local-manifest/md-entry.ts");

const QUERY_COUNT = 2000;
const SIMILAR_COUNT = 300;
const INDEX_SET_COUNT = 300;
const DOCUMENT_SET_COUNT = 300;
const RESULT_LIMIT = 20;
const KEYSTROKE_NODE_COUNT = 20000;

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = seeded(20261130);
const pick = (items) => items[Math.floor(random() * items.length)];
const chance = (share) => random() < share;
const between = (low, high) => low + Math.floor(random() * (high - low + 1));

// Hangul by numbers: syllable = 0xAC00 + (cho * 21 + jung) * 28 + jong.
const SYLLABLE_FIRST = 0xac00;
const CHO = [0x3131, 0x3132, 0x3134, 0x3137, 0x3138, 0x3139, 0x3141, 0x3142, 0x3143, 0x3145,
  0x3146, 0x3147, 0x3148, 0x3149, 0x314a, 0x314b, 0x314c, 0x314d, 0x314e];
const JONG = [0, 0x3131, 0x3132, 0x3133, 0x3134, 0x3135, 0x3136, 0x3137, 0x3139, 0x313a, 0x313b,
  0x313c, 0x313d, 0x313e, 0x313f, 0x3140, 0x3141, 0x3142, 0x3144, 0x3145, 0x3146, 0x3147, 0x3148,
  0x314a, 0x314b, 0x314c, 0x314d, 0x314e];
// A compound vowel and its first key's vowel index; a cluster final and its first key's final index.
const VOWEL_FIRST = { 9: 8, 10: 8, 11: 8, 14: 13, 15: 13, 16: 13, 19: 18 };
const FINAL_FIRST = { 3: 1, 5: 4, 6: 4, 9: 8, 10: 8, 11: 8, 12: 8, 13: 8, 14: 8, 15: 8, 18: 17 };
const syllable = (cho, jung, jong) => String.fromCharCode(SYLLABLE_FIRST + (cho * 21 + jung) * 28 + jong);
const isSyllable = (character) => {
  const code = character.charCodeAt(0);
  return code >= SYLLABLE_FIRST && code <= 0xd7a3;
};
const partsOf = (character) => {
  const index = character.charCodeAt(0) - SYLLABLE_FIRST;
  return { cho: Math.floor(index / 588), jung: Math.floor(index / 28) % 21, jong: index % 28 };
};
const finalIndexOfInitial = (cho) => JONG.indexOf(CHO[cho]);

/** What a two-set IME shows while the person is typing `character`, last state = the character. */
function typingStates(character, next) {
  if (!isSyllable(character)) return [character];
  const { cho, jung, jong } = partsOf(character);
  const states = [String.fromCharCode(CHO[cho])];
  if (VOWEL_FIRST[jung] !== undefined) states.push(syllable(cho, VOWEL_FIRST[jung], 0));
  states.push(syllable(cho, jung, 0));
  if (jong > 0 && FINAL_FIRST[jong] !== undefined) states.push(syllable(cho, jung, FINAL_FIRST[jong]));
  if (jong > 0) states.push(syllable(cho, jung, jong));
  else if (next && isSyllable(next)) {
    const borrowed = finalIndexOfInitial(partsOf(next).cho);
    if (borrowed > 0) states.push(syllable(cho, jung, borrowed));
  }
  return states;
}

function frontmatterOf(text) {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!match) return null;
  const fields = {};
  for (const line of match[1].split("\n")) {
    const field = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (field) fields[field[1]] = field[2].replace(/^"(.*)"$/, "$1");
  }
  const paragraph = match[2].split(/\n\s*\n/).map((part) => part.trim())
    .find((part) => part !== "" && !part.startsWith("#") && !part.startsWith("@"));
  return { fields, summary: paragraph ? paragraph.replace(/\s+/g, " ").slice(0, 160) : undefined };
}

function markdownFiles(folder) {
  const files = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) files.push(...markdownFiles(path));
    else if (entry.name.endsWith(".md")) files.push(path);
  }
  return files.sort();
}

const PROJECT_IDS = ["atlas", "shop", "ledger", "studio"];

function vaultNodes(folder) {
  const nodes = [];
  for (const path of markdownFiles(join(repositoryRoot, folder))) {
    const parsed = frontmatterOf(readFileSync(path, "utf8"));
    const slug = relative(join(repositoryRoot, folder), path).replace(/\.md$/, "");
    const fields = parsed?.fields ?? {};
    const kind = fields.kind || slug.split("/")[0] || "note";
    const displayLocales = Object.entries(fields)
      .filter(([key]) => key.startsWith("display_"))
      .map(([key, value]) => [key.slice("display_".length), value]);
    nodes.push({
      id: `${kind}:${fields.slug || slug}`,
      kind,
      title: fields.title || slug.split("/").pop(),
      ...(displayLocales.length > 0 ? { displayLocales } : {}),
      ...(parsed?.summary ? { summary: parsed.summary } : {}),
      projectIds: [pick(PROJECT_IDS)],
    });
  }
  return nodes;
}

const LATIN_WORDS = ["order", "flow", "graph", "search", "index", "agent", "vault", "map", "layout",
  "Review", "Billing", "Checkout", "API", "gateway", "Cache", "token", "Diff", "staleness", "MCP",
  "path", "query", "node", "Edge", "domain", "element", "Capability", "sync", "import", "export"];
const KINDS = ["domain", "capability", "element", "project", "note"];

function randomSyllable() {
  return syllable(between(0, 18), between(0, 20), chance(0.45) ? between(0, 27) : 0);
}

function hangulWord(pool) {
  if (pool.length > 0 && chance(0.7)) return pick(pool);
  return Array.from({ length: between(1, 4) }, randomSyllable).join("");
}

function syntheticTitle(hangulPool) {
  const words = Array.from({ length: between(1, 4) }, () =>
    chance(0.55) ? hangulWord(hangulPool) : pick(LATIN_WORDS));
  let title = words.join(chance(0.85) ? " " : "");
  if (chance(0.05)) title = `src/${pick(LATIN_WORDS).toLowerCase()}/${title.replace(/ /g, "-")}.${pick(["ts", "rs", "md", "tsx"])}`;
  if (chance(0.08)) title = title.normalize("NFD");
  if (chance(0.05)) title = `  ${title}\t`;
  if (chance(0.04)) title = title.toUpperCase();
  return title;
}

function syntheticNodes(count, hangulPool, startAt) {
  return Array.from({ length: count }, (_, offset) => {
    const kind = pick(KINDS);
    const title = syntheticTitle(hangulPool);
    const slug = `${kind}s/item-${startAt + offset}`;
    const node = {
      id: chance(0.05) ? `${kind}:` : chance(0.05) ? slug : `${kind}:${slug}`,
      kind,
      title,
      projectIds: chance(0.1) ? [] : [pick(PROJECT_IDS)],
    };
    if (chance(0.3)) node.display = chance(0.3) ? title.trim().toLowerCase() : syntheticTitle(hangulPool);
    if (chance(0.3)) node.displayLocales = [["ko", syntheticTitle(hangulPool)], ["en", syntheticTitle(hangulPool)]];
    if (chance(0.5)) node.summary = Array.from({ length: between(3, 10) }, () =>
      chance(0.5) ? hangulWord(hangulPool) : pick(LATIN_WORDS)).join(" ");
    return node;
  });
}

function hangulWordsOf(nodes) {
  const words = new Set();
  for (const node of nodes) {
    for (const name of [node.title, ...(node.displayLocales ?? []).map(([, value]) => value)]) {
      for (const word of name.normalize("NFC").split(/\s+/)) {
        if (word && [...word].every(isSyllable)) words.add(word);
      }
    }
  }
  return [...words].sort();
}

const asAppNode = (node) => ({
  id: node.id,
  kind: node.kind,
  title: node.title,
  ...(node.display !== undefined ? { display: node.display } : {}),
  ...(node.displayLocales ? { displayLocales: Object.fromEntries(node.displayLocales) } : {}),
  ...(node.summary !== undefined ? { summary: node.summary } : {}),
  projectIds: node.projectIds,
  evidenceIds: [],
  lastApprovedAt: new Date(0),
  lastApprovedBy: "human",
});

function namesOf(node) {
  return [node.title, node.display, ...(node.displayLocales ?? []).map(([, value]) => value)]
    .filter((name) => typeof name === "string" && name.trim() !== "");
}

function hangulTypingQuery(name) {
  const text = name.normalize("NFC").trim();
  const characters = [...text];
  const start = chance(0.6) ? 0 : between(0, Math.max(0, characters.length - 1));
  const finished = between(0, Math.min(3, characters.length - start - 1));
  const head = characters.slice(start, start + finished).join("");
  const target = characters[start + finished] ?? "";
  const states = typingStates(target, characters[start + finished + 1]);
  let query = head + pick(states);
  if (chance(0.1)) query = query.normalize("NFD");
  if (chance(0.05)) query = ` ${query} `;
  return { query, haystack: name };
}

function initialsQuery(name) {
  const characters = [...name.normalize("NFC").trim()];
  const start = chance(0.6) ? 0 : between(0, Math.max(0, characters.length - 1));
  const slice = characters.slice(start, start + between(1, 5));
  const keepSpaces = chance(0.3);
  const query = slice
    .map((character) => isSyllable(character) ? String.fromCharCode(CHO[partsOf(character).cho]) : character)
    .filter((character) => keepSpaces || character !== " ")
    .join("");
  return { query, haystack: name };
}

function latinQuery(node) {
  const name = pick(namesOf(node));
  const roll = random();
  if (roll < 0.3) return name.slice(0, between(1, Math.max(1, name.length)));
  if (roll < 0.5) {
    const start = between(0, Math.max(0, name.length - 2));
    return name.slice(start, start + between(1, 6));
  }
  if (roll < 0.6) return chance(0.5) ? name.toUpperCase() : `  ${name.replace(/ /g, "\t ")} `;
  if (roll < 0.72 && node.summary) {
    const words = node.summary.split(" ");
    return words.slice(0, between(1, 2)).join(" ");
  }
  if (roll < 0.85) {
    const id = node.id;
    const colon = id.indexOf(":");
    return chance(0.4) && colon > 0 ? id.slice(Math.max(0, colon - 3), colon + 4) : id.slice(colon + 1, colon + 1 + between(2, 8));
  }
  return Array.from({ length: between(1, 3) }, () => String.fromCharCode(97 + between(0, 25))).join("");
}

const EDGE_QUERIES = [
  "", " ", "\t\n", "a", "A", ":", "s:", "ㄱ", "ㅏ", "ㄱ ㄴ", "ㄲㄱ",
  "Ä", "İ", "Σ", "😀", "ＡＰＩ", "가a", "a가",
  "가", "한", "ㅇㅇㅇㅇㅇㅇ", "src/", ".ts",
];

function chooseQuery(nodes, hangulNames) {
  const roll = random();
  if (roll < 0.36) return { query: latinQuery(pick(nodes)) };
  if (roll < 0.76 && hangulNames.length > 0) return hangulTypingQuery(pick(hangulNames));
  if (roll < 0.97 && hangulNames.length > 0) return initialsQuery(pick(hangulNames));
  return { query: pick(EDGE_QUERIES) };
}

function chooseFilter(kinds) {
  const filter = {};
  if (chance(0.15)) filter.kinds = [...new Set([pick(kinds), ...(chance(0.4) ? [pick(kinds)] : [])])].sort();
  if (chance(0.08)) filter.projectIds = [pick(PROJECT_IDS)];
  return filter;
}

function projectsFrom(nodes, hangulPool) {
  const base = new Date("2026-11-01T00:00:00Z").getTime();
  return Array.from({ length: 40 }, (_, index) => {
    const node = nodes[(index * 37) % nodes.length];
    const nameEn = chance(0.6) ? (chance(0.2) ? node.title.trim() : syntheticTitle([])) : undefined;
    const project = {
      slug: `project-${index}-${pick(LATIN_WORDS).toLowerCase()}`,
      name: chance(0.5) ? node.title : syntheticTitle(hangulPool),
      ...(nameEn !== undefined ? { nameEn } : {}),
      ...(chance(0.4) ? { displayNames: [["ko", syntheticTitle(hangulPool)]] } : {}),
      description: chance(0.8) ? (node.summary ?? syntheticTitle(hangulPool)) : "",
      tags: Array.from({ length: between(0, 3) }, () => pick(LATIN_WORDS).toLowerCase()),
      stack: Array.from({ length: between(0, 2) }, () => pick(["Rust", "TypeScript", "React", "Tauri"])),
      ...(chance(0.7) ? { category: pick(["service", "library", "서비스"]) } : {}),
      updatedAt: base + between(0, 5) * 86400000,
    };
    return project;
  });
}

const asAppProject = (project) => ({
  ...project,
  ...(project.displayNames ? { displayNames: Object.fromEntries(project.displayNames) } : {}),
  updatedAt: new Date(project.updatedAt),
});

/** Rows name their evidence text by its index in one shared table, which keeps the fixture small. */
const texts = [];
const textIndex = new Map();
function textId(text) {
  if (text === undefined) return null;
  if (!textIndex.has(text)) {
    textIndex.set(text, texts.length);
    texts.push(text);
  }
  return textIndex.get(text);
}

const FIELD_CODES = { name: 0, summary: 1, id: 2 };
const fieldCode = (field) => (field === undefined ? null : FIELD_CODES[field]);

function expectedFor(query, appNodes, nodeIndex, appProjects, filter, kinds) {
  const page = matchOntologyNodes(query, appNodes, RESULT_LIMIT, {
    ...(filter.kinds ? { kinds: new Set(filter.kinds) } : {}),
    ...(filter.projectIds ? { projectIds: new Set(filter.projectIds) } : {}),
  });
  const projectPage = matchProjects(query, appProjects, RESULT_LIMIT);
  const projectIndex = new Map(appProjects.map((project, index) => [project, index]));
  return {
    total: page.total,
    byKind: Object.entries(page.totalByKind).map(([kind, count]) => [kinds.indexOf(kind), count]),
    rows: page.results.map((row) => [nodeIndex.get(row.node), row.score, fieldCode(row.matched?.field), textId(row.matched?.text)]),
    projectTotal: projectPage.total,
    projectRows: projectPage.results.map((row) => [projectIndex.get(row.project), row.score, fieldCode(row.matched?.field), textId(row.matched?.text)]),
  };
}

function similarProbe(nodes) {
  const position = Math.floor(random() * nodes.length);
  const node = nodes[position];
  const words = node.title.split(/\s+/).filter(Boolean);
  const roll = random();
  let title = node.title;
  if (roll < 0.3 && words.length > 1) title = words.slice(0, words.length - 1).join(" ");
  else if (roll < 0.6) title = `${node.title} ${pick(LATIN_WORDS)}`;
  else if (roll < 0.75) title = node.title.toUpperCase();
  else if (roll < 0.9) title = syntheticTitle([]);
  const kind = chance(0.85) ? node.kind : pick(KINDS);
  const exclude = chance(0.1) ? String(position) : undefined;
  const minScore = chance(0.2) ? pick([0.3, 0.5, 1]) : undefined;
  return { title, kind, ...(exclude ? { exclude } : {}), ...(minScore !== undefined ? { minScore } : {}) };
}

/** Every character outside ASCII as `\uXXXX`, so the fixture is plain ASCII. */
function asciiJson(value) {
  return JSON.stringify(value).replace(/[\u0080-￿]/g, (unit) =>
    `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** Documents as the documents tree matches them: slug, path, title and every `display_<locale>`. */
function vaultDocuments(folder) {
  return markdownFiles(join(repositoryRoot, folder)).map((path) => {
    const parsed = frontmatterOf(readFileSync(path, "utf8"));
    const relativePath = relative(join(repositoryRoot, folder), path).split("\\").join("/");
    const slug = relativePath.replace(/\.md$/, "");
    const fields = parsed?.fields ?? {};
    return { slug, path: relativePath, title: fields.title || slug.split("/").pop(), frontmatter: fields };
  });
}

function syntheticDocuments(nodes, startAt) {
  return nodes.map((node, offset) => {
    const slug = `${node.kind}s/note-${startAt + offset}`;
    const frontmatter = Object.fromEntries((node.displayLocales ?? []).map(([locale, value]) => [`display_${locale}`, value]));
    return { slug, path: `${slug}.md`, title: node.title, frontmatter };
  });
}

/** What the tree matches of a document, the names in the order `matchesDocsTreeQuery` reads them. */
const asCorpusDocument = (doc) => ({
  slug: doc.slug,
  path: doc.path,
  names: [doc.title, ...Object.values(readDisplayLocales(doc.frontmatter) ?? {})],
});

// Inputs the general queries never produce, built from code points: an astral character before a
// Hangul run (UTF-16 offsets after it), names in NFD, half-width jamo, and conjoining jamo that do
// not compose into a syllable.
const ROCKET = String.fromCodePoint(0x1f680);
const GRIN = String.fromCodePoint(0x1f600);
const JUMUN = "\uc8fc\ubb38";
const HEUREUM = "\ud750\ub984";
const HANGUL_WORD = "\ud55c\uae00";
const BAEPO = "\ubc30\ud3ec";
const CHWISO = "\ucde8\uc18c";
const GYEOLJE = "\uacb0\uc81c";
const ADDED_NAMES = [
  `${ROCKET} ${JUMUN} ${HEUREUM}`,
  `${GRIN}${HANGUL_WORD} map`,
  `Deploy ${ROCKET}${BAEPO}`,
  `${JUMUN} ${CHWISO}`.normalize("NFD"),
  `${GYEOLJE} flow`.normalize("NFD"),
  "\uffa1\uffc2\uffa4 halfwidth",
  "\u1100\u1100 jamo",
  "\u1113\u1161\u11a8 old",
];

function addedNodes(startAt) {
  return ADDED_NAMES.map((title, offset) => ({
    id: `element:elements/added-${startAt + offset}`,
    kind: "element",
    title,
    ...(offset === 3 ? { displayLocales: [["ko", `${GYEOLJE}`.normalize("NFD")]] } : {}),
    projectIds: [PROJECT_IDS[offset % PROJECT_IDS.length]],
  }));
}

const nfd = (text) => text.normalize("NFD");
/** Each query with the name its range is read in, or none. */
const ADDED_QUERIES = [
  ["\u1100", ADDED_NAMES[6]],
  ["\u1100\u1100", ADDED_NAMES[6]],
  ["\u1100\u11a8", undefined],
  ["\u1113\u1161", ADDED_NAMES[7]],
  ["\u115f\u1161", undefined],
  ["\u1100\u1161\u11a8\u1100", undefined],
  ["\uffa1", ADDED_NAMES[5]],
  ["\uffa1\uffc2", ADDED_NAMES[5]],
  ["\uffa4 half", ADDED_NAMES[5]],
  [JUMUN, ADDED_NAMES[0]],
  ["\u3148\u3141", ADDED_NAMES[0]],
  ["\ud750\ub974", ADDED_NAMES[0]],
  [`${GRIN}\ud55c`, ADDED_NAMES[1]],
  ["\ud55c\u3131", ADDED_NAMES[1]],
  ["\u314e\u3131", ADDED_NAMES[1]],
  ["\ubc30\u314d", ADDED_NAMES[2]],
  [`${ROCKET} \uc8fc`, ADDED_NAMES[0]],
  [`${ROCKET}`, ADDED_NAMES[2]],
  [nfd(`${JUMUN} \ucde8`), ADDED_NAMES[3]],
  [nfd("\uc8fc\ubb34"), ADDED_NAMES[3]],
  [nfd("\uacb0"), ADDED_NAMES[4]],
  [nfd(`${GYEOLJE} f`), ADDED_NAMES[4]],
  [`${JUMUN} ${CHWISO}`, ADDED_NAMES[3]],
];

function indexMatches(query, appNodes) {
  const normalized = normalizeForMatch(query);
  return appNodes.flatMap((node, position) => (knowledgeNodeMatchesQuery(node, normalized) ? [position] : []));
}

function documentMatches(query, documents) {
  const normalized = normalizeForMatch(query);
  return documents.flatMap((doc, position) => (matchesDocsTreeQuery(doc, normalized) ? [position] : []));
}

function documentQuery(documents, nodes, hangulNames) {
  if (chance(0.15)) {
    const { path } = pick(documents);
    const start = between(0, Math.max(0, path.length - 2));
    return path.slice(start, start + between(1, 12));
  }
  return chooseQuery(nodes, hangulNames).query;
}

function corpusInputs() {
  const vault = [...vaultNodes("docs/ontology"), ...vaultNodes("templates/starter-vault/ko")];
  const hangulPool = hangulWordsOf(vault);
  const synthetic = syntheticNodes(500, hangulPool, 0);
  const added = addedNodes(0);
  const nodes = [...vault, ...synthetic, ...added];
  const documents = [
    ...vaultDocuments("docs/ontology"),
    ...vaultDocuments("templates/starter-vault/ko"),
    ...syntheticDocuments([...synthetic, ...added], 0),
  ];
  return { nodes, hangulPool, documents };
}

function writeParityCorpus() {
  const { nodes, hangulPool, documents } = corpusInputs();
  const appNodes = nodes.map(asAppNode);
  const nodeIndex = new Map(appNodes.map((node, index) => [node, index]));
  const projects = projectsFrom(nodes, hangulPool);
  const appProjects = projects.map(asAppProject);
  const kinds = [...new Set(nodes.map((node) => node.kind))].sort();
  const hangulNames = nodes.flatMap(namesOf).filter((name) => /[가-힣]/.test(name));

  const queries = Array.from({ length: QUERY_COUNT }, () => {
    const { query, haystack } = chooseQuery(nodes, hangulNames);
    const filter = chooseFilter(kinds);
    const range = haystack === undefined ? undefined : findHangulMatch(haystack, query);
    return {
      query,
      ...filter,
      ...expectedFor(query, appNodes, nodeIndex, appProjects, filter, kinds),
      ...(haystack === undefined ? {} : { haystack: textId(haystack), range: range ? [range.start, range.end] : null }),
    };
  });
  const addedQueries = ADDED_QUERIES.map(([query, haystack]) => {
    const range = haystack === undefined ? undefined : findHangulMatch(haystack, query);
    return {
      query,
      ...expectedFor(query, appNodes, nodeIndex, appProjects, {}, kinds),
      ...(haystack === undefined ? {} : { haystack: textId(haystack), range: range ? [range.start, range.end] : null }),
    };
  });
  // Slugs are positions, so the one found names its candidate even where two ids are equal.
  const candidates = nodes.map((node, position) => ({ slug: String(position), title: node.title, kind: node.kind }));
  const similar = Array.from({ length: SIMILAR_COUNT }, () => {
    const probe = similarProbe(nodes);
    const found = findSimilarNodeByTitle(probe.title, probe.kind, candidates, {
      ...(probe.exclude ? { excludeSlug: probe.exclude } : {}),
      ...(probe.minScore !== undefined ? { minScore: probe.minScore } : {}),
    });
    return { ...probe, found: found ? [Number(found.slug), found.score] : null };
  });

  const corpusDocuments = documents.map(asCorpusDocument);
  const addedInputs = ADDED_QUERIES.map(([query]) => query);
  const indexSets = [
    ...Array.from({ length: INDEX_SET_COUNT }, () => chooseQuery(nodes, hangulNames).query),
    ...addedInputs,
  ].map((query) => ({ query, matches: indexMatches(query, appNodes) }));
  const documentSets = [
    ...Array.from({ length: DOCUMENT_SET_COUNT }, () => documentQuery(documents, nodes, hangulNames)),
    ...addedInputs,
  ].map((query) => ({ query, matches: documentMatches(query, documents) }));

  const out = join(here, "../fixtures/parity-corpus.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${asciiJson({
    nodes, projects, kinds, texts, queries, addedQueries, similar,
    documents: corpusDocuments, indexSets, documentSets,
  })}\n`);
  const matched = queries.filter((entry) => entry.total > 0).length;
  const counted = (sets) => `${sets.length} (${sets.filter((entry) => entry.matches.length > 0).length} with a match)`;
  console.log(`${relative(repositoryRoot, out)}: ${nodes.length} nodes, ${documents.length} documents, ${queries.length} queries (${matched} with a hit), ${addedQueries.length} added Hangul inputs, ${similar.length} near-title probes, ${counted(indexSets)} INDEX sets, ${counted(documentSets)} documents sets`);
}

// The palette's kind chips (`MEANINGFUL_ONTOLOGY_KINDS`); every subset is a filter it can send.
const CHIP_KINDS = ["domain", "capability", "element", "unknown"];
const NOT_DRAWN_KINDS = new Set(["document", "vault-readme"]);
const SEARCH_LOCALE = "ko";

/** One folder's manifest documents as the app reads them, and the concepts it derives. */
function derivedVault(folder, extraFiles) {
  const internMetadata = createMetadataStringPool();
  const files = markdownFiles(join(repositoryRoot, folder)).map((path) => ({
    relativePath: relative(join(repositoryRoot, folder), path).split("\\").join("/"),
    raw: readFileSync(path, "utf8"),
  }));
  const docs = [...files, ...extraFiles].map(({ relativePath, raw }) =>
    buildMdEntry({ relativePath, handle: null }, raw, 0, internMetadata).doc);
  const derivation = deriveOntologyFromVault({ version: "1", generatedAt: "", docs, tree: [], backlinksDetail: {}, tags: {} });
  // The search fields of `derivationToInsight`; projects are left out, since no chip filters by them.
  const concepts = derivation.nodes.map((stub) => ({
    id: stub.id,
    kind: stub.kind,
    title: stub.title,
    display: stub.displayLocales?.[SEARCH_LOCALE] || stub.display,
    ...(stub.displayLocales ? { displayLocales: stub.displayLocales } : {}),
    ...(stub.summary !== undefined ? { summary: stub.summary } : {}),
    projectIds: [],
  }));
  const documents = docs.map((doc) => ({
    slug: doc.slug,
    path: doc.path,
    title: doc.title,
    frontmatter: Object.fromEntries(Object.entries(doc.frontmatter).filter(([key]) => key.startsWith("display_"))),
  }));
  return { concepts, documents };
}

// A custom kind, and relations to concepts no file defines, which the derivation keeps as kind `unknown`.
const SEARCH_EXTRA_FILES = [
  { relativePath: "glossary/ledger-term.md", raw: "---\nkind: glossary\ntitle: Ledger term\ndisplay_ko: \uc6d0\uc7a5 \uc6a9\uc5b4\n---\n\nA word the ledger team uses.\n" },
  { relativePath: "capabilities/order-audit.md", raw: "---\nkind: capability\ntitle: Order audit\nrelates:\n  - Missing settlement\n  - \uc815\uc0b0 \uae30\ub85d\n---\n\nChecks every order against its settlement.\n" },
];

function searchParityQueries(concepts) {
  const queries = ["", "zzqx", "order", "Order a", "capabilities", "element:", "settle", "missing", "ledger term", "\uc6d0\uc7a5", "\uc815\uc0b0", "\u3148\u3145", "\uc815\uc0ac"];
  const named = concepts.filter((concept) => concept.title.trim() !== "");
  for (let position = 0; position < named.length; position += Math.ceil(named.length / 14)) {
    const concept = named[position];
    const name = concept.displayLocales?.[SEARCH_LOCALE] ?? concept.title;
    const characters = [...name.normalize("NFC").trim()];
    queries.push(characters.slice(0, 3).join(""));
    if (/[가-힣]/.test(name)) {
      queries.push(characters.slice(0, 1).join("") + typingStates(characters[1] ?? "", characters[2])[0]);
      queries.push(characters.filter((character) => character !== " ").slice(0, 3)
        .map((character) => (isSyllable(character) ? String.fromCharCode(CHO[partsOf(character).cho]) : character)).join(""));
    }
    if (concept.summary) queries.push(concept.summary.split(" ").slice(1, 3).join(" "));
  }
  return [...new Set(queries)];
}

function chipSets() {
  return Array.from({ length: 1 << CHIP_KINDS.length }, (_, mask) => CHIP_KINDS.filter((_, bit) => mask & (1 << bit)));
}

// The project palette filters its cards by layer before it ranks them and keeps twenty after
// (`SearchPalette.tsx`): the hubs are newer, so unfiltered they fill the first twenty.
const LEDGER = "원장";
function layerProjects() {
  const base = Date.UTC(2026, 10, 1);
  return Array.from({ length: 60 }, (_, index) => {
    const isHub = index < 36;
    const billing = !isHub && index % 3 === 0;
    return {
      slug: `project-${index}`,
      name: isHub ? `Ledger hub ${index}` : billing ? `Billing ${index}` : `Ledger lane ${index}`,
      ...(index % 4 === 0 ? { nameEn: `Ledger ${index} (en)` } : {}),
      ...(index % 5 === 0 ? { displayNames: { ko: `${LEDGER} ${index}` } } : {}),
      description: billing ? "Posts every charge to the ledger." : "",
      tags: index % 7 === 0 ? ["ledger"] : [],
      stack: index % 2 === 0 ? ["Rust"] : [],
      ...(index % 6 === 0 ? { category: "service" } : {}),
      updatedAt: base + (isHub ? 100 + index : index % 9) * 86400000,
      isHub,
    };
  });
}
const PROJECT_QUERIES = ["ledger", "Ledger hub", "lane", LEDGER, "ㅇㅈ", "rust", "charge", "project-4", "service", ""];
const PROJECT_LAYERS = [["all", () => true], ["hub", (project) => project.isHub], ["non-hub", (project) => !project.isHub]];

function projectLayerCases() {
  const projects = layerProjects();
  const appProjects = projects.map((project) => ({ ...project, updatedAt: new Date(project.updatedAt) }));
  const cases = PROJECT_QUERIES.map((query) => ({
    query,
    layers: Object.fromEntries(PROJECT_LAYERS.map(([layer, keep]) => [
      layer,
      rankProjectMatches(appProjects.filter(keep), query).slice(0, RESULT_LIMIT)
        .map((row) => [appProjects.indexOf(row.project), row.score, row.source, row.text]),
    ])),
  }));
  return { projects, cases };
}

function writeSearchParityFixture() {
  const ontology = derivedVault("docs/ontology", SEARCH_EXTRA_FILES);
  const storefront = derivedVault("samples/storefront.ko", []);
  const concepts = [...ontology.concepts, ...storefront.concepts];
  const documents = [...ontology.documents, ...storefront.documents];
  const appNodes = concepts.map((concept) => ({ ...concept, evidenceIds: [], lastApprovedAt: new Date(0), lastApprovedBy: "human" }));
  const position = new Map(appNodes.map((node, at) => [node, at]));
  const drawnNodes = appNodes.filter((node) => !NOT_DRAWN_KINDS.has(node.kind));
  const fixtureTexts = [];
  const fixtureTextIndex = new Map();
  const fixtureTextId = (text) => {
    if (text === undefined) return null;
    if (!fixtureTextIndex.has(text)) {
      fixtureTextIndex.set(text, fixtureTexts.length);
      fixtureTexts.push(text);
    }
    return fixtureTextIndex.get(text);
  };
  const chips = chipSets();
  const queries = searchParityQueries(concepts).map((query) => ({
    query,
    pages: chips.map((kinds) => {
      const page = matchOntologyNodes(query, drawnNodes, RESULT_LIMIT, { kinds: new Set(kinds), projectIds: new Set() });
      return {
        total: page.total,
        totalByKind: Object.entries(page.totalByKind),
        rows: page.results.map((row) => [position.get(row.node), row.score, fieldCode(row.matched?.field), fixtureTextId(row.matched?.text)]),
      };
    }),
    concepts: indexMatches(query, appNodes),
    documents: documentMatches(query, documents),
  }));
  const candidates = concepts.map((concept, at) => ({ slug: String(at), title: concept.title, kind: concept.kind }));
  const similar = candidates.filter((_, at) => at % 9 === 0).flatMap((candidate) =>
    ["domain", "capability", "element", "unknown"].includes(candidate.kind)
      ? [candidate.title, `${candidate.title} draft`, candidate.title.split(/\s+/)[0] ?? ""].map((title) => {
          const found = findSimilarNodeByTitle(title, candidate.kind, candidates);
          return { title, kind: candidate.kind, found: found ? [Number(found.slug), found.score] : null };
        })
      : []);
  const kindsSeen = [...new Set(concepts.map((concept) => concept.kind))].sort();
  const out = join(repositoryRoot, "src/shared/lib/open-vault/search-parity-fixture.json");
  const projectLayers = projectLayerCases();
  writeFileSync(out, `${asciiJson({
    chipKinds: CHIP_KINDS, resultLimit: RESULT_LIMIT, concepts, documents, texts: fixtureTexts, queries, similar,
    projects: projectLayers.projects, projectCases: projectLayers.cases,
  })}\n`);
  console.log(`${relative(repositoryRoot, out)}: ${concepts.length} concepts of kinds ${kindsSeen.join(", ")}, ${documents.length} documents, ${queries.length} queries x ${chips.length} chip sets, ${similar.length} near-title probes`);
}

/** Latin typed letter by letter, Hangul typed key state by key state, then initials. */
function keystrokeScript(names) {
  const keystrokes = [];
  for (const name of names) {
    const text = name.normalize("NFC");
    let typed = "";
    const characters = [...text];
    characters.forEach((character, index) => {
      for (const state of typingStates(character, characters[index + 1])) keystrokes.push(typed + state);
      typed += character;
    });
    if (/[가-힣]/.test(text)) {
      const initials = characters.filter((character) => character !== " ")
        .map((character) => isSyllable(character) ? String.fromCharCode(CHO[partsOf(character).cho]) : character);
      initials.forEach((_, index) => keystrokes.push(initials.slice(0, index + 1).join("")));
    }
  }
  return keystrokes;
}

function quantile(sorted, share) {
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
}

function writeKeystrokes(folder, vaultOnly) {
  const vault = [...vaultNodes("docs/ontology"), ...vaultNodes("templates/starter-vault/ko")];
  const hangulPool = hangulWordsOf(vault);
  const nodes = vaultOnly ? vault : [...vault, ...syntheticNodes(KEYSTROKE_NODE_COUNT - vault.length, hangulPool, 0)];
  const typedNames = [
    "Order flow review", "MCP tool server", "staleness",
    ...vault.flatMap(namesOf).filter((name) => /[가-힣]/.test(name)).slice(0, 6),
  ];
  const keystrokes = keystrokeScript(typedNames);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "keystroke-script.json"), asciiJson({ nodes, keystrokes }));

  const appNodes = nodes.map(asAppNode);
  const build = performance.now();
  for (const query of keystrokes) matchOntologyNodes(query, appNodes, RESULT_LIMIT);
  const firstPassMs = performance.now() - build;
  const timings = [];
  for (let round = 0; round < 3; round += 1) {
    for (const query of keystrokes) {
      const start = performance.now();
      matchOntologyNodes(query, appNodes, RESULT_LIMIT);
      timings.push(performance.now() - start);
    }
  }
  timings.sort((a, b) => a - b);
  const ms = (value) => value.toFixed(3);
  console.log(`TypeScript, ${nodes.length} nodes, ${keystrokes.length} keystrokes x 3 rounds after a warm pass (${ms(firstPassMs)} ms, names prepared on first use):`);
  console.log(`  p50 ${ms(quantile(timings, 0.5))} ms, p95 ${ms(quantile(timings, 0.95))} ms, max ${ms(timings[timings.length - 1])} ms`);
}

const keystrokeFolder = process.argv.indexOf("--keystrokes");
if (keystrokeFolder === -1) {
  writeParityCorpus();
  writeSearchParityFixture();
} else writeKeystrokes(resolve(process.argv[keystrokeFolder + 1]), process.argv.includes("--vault"));
