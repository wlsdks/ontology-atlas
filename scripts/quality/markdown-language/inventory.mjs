const NON_LATIN_SCRIPT = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

/*
 * Typed locale data in leading frontmatter, the one place Korean is authored rather than written
 * as contributor prose. `display_ko` names a node in the reader's language; `summary_<role>_<locale>`
 * does the same for one architecture role, and the locale is matched by shape (two letters) for
 * the same reason both profile parsers match it that way: a vault file outlives the locale list
 * this build happens to ship. Anything else is still counted as a violation.
 */
const TYPED_LOCALE_KEY = /^(?:display|summary_[a-z][a-z0-9-]*)_[a-z]{2}\s*:/;
/** `- Focused test: `path#title`` on an element's Evidence list, title quoted from a test file. */
const QUOTED_EVIDENCE_COORDINATE = /^\s*-\s*Focused test:\s*(`[^`\n]+#[^`\n]+`)\s*$/;

/** The starter vault in a reader's language; `en/` beside it is the English source. */
const LOCALE_TEMPLATE = /^templates\/(?:starter-vault|organization)\/(?!en\/)[a-z]{2}\//;

/** A bundled sample's overlay in a reader's language (`samples/storefront.ko/`); the sample itself is the English source. */
const LOCALE_SAMPLE = /^samples\/[a-z0-9-]+\.(?!en\/)[a-z]{2}\//;

/** Guide chapters in the reader's language, beside the English vault source in `docs/guide/`. */
const LOCALIZED_GUIDE = /^docs-i18n\/guide\/(?:ko|ja|zh)\/[a-z0-9-]+\.md$/;

const LOCALIZED_READMES = Object.freeze(['README.ko.md', 'README.ja.md', 'README.zh.md']);
const LANGUAGE_SWITCHER_LINK = /\[[^\]\n]{1,8}\]\((?:\.\/)?(README\.[a-z]{2}\.md)\)/gu;

const OPERATIONAL_PATHS = new Set([
  'AGENTS.md',
]);

const HISTORICAL_PATHS = new Set([
  'docs/DECISIONS.md',
  'docs/CHANGELOG.md',
  'mcp/CHANGELOG.md',
]);

const HISTORICAL_DOC_PREFIX = /^docs\/(?:archive|plans|audits|prototypes)\//;

function canonicalScope(path) {
  if (
    OPERATIONAL_PATHS.has(path)
    || path.startsWith('.claude/rules/')
    || path.startsWith('.claude/skills/')
    || path.startsWith('.claude/agents/')
    || path.startsWith('.agents/')
  ) {
    return 'operational';
  }
  if (HISTORICAL_PATHS.has(path) || HISTORICAL_DOC_PREFIX.test(path)) {
    return 'historical';
  }
  return 'current';
}

export function classifyMarkdownPath(path) {
  if (path.startsWith('public/docs-vault/')) {
    return { kind: 'generated', scope: null };
  }
  if (LOCALE_TEMPLATE.test(path)) {
    return { kind: 'locale-template', scope: null };
  }
  if (LOCALE_SAMPLE.test(path)) {
    return { kind: 'locale-sample', scope: null };
  }
  if (LOCALIZED_READMES.includes(path)) {
    return { kind: 'localized-readme', scope: null };
  }
  if (LOCALIZED_GUIDE.test(path)) {
    return { kind: 'localized-guide', scope: null };
  }
  return { kind: 'canonical', scope: canonicalScope(path) };
}

function isLanguageSwitcherLine(path, line) {
  if (path !== 'README.md') return false;
  const rest = line.replace(
    LANGUAGE_SWITCHER_LINK,
    (link, target) => (LOCALIZED_READMES.includes(target) ? '' : link),
  );
  return rest !== line && [...rest.matchAll(NON_LATIN_SCRIPT)].length === 0;
}

function emptyScopeSummary() {
  return {
    scannedFiles: 0,
    scannedBytes: 0,
    unexpectedFiles: 0,
    unexpectedLines: 0,
    unexpectedLanguageCodePoints: 0,
    quotedEvidenceLines: 0,
  };
}

export function auditMarkdownEntries(entries) {
  const result = {
    scannedFiles: 0,
    scannedBytes: 0,
    skippedFiles: 0,
    generatedFiles: 0,
    harnessFiles: { codex: 0, claude: 0 },
    localeTemplateFiles: 0,
    localeSampleFiles: 0,
    localizedReadmeFiles: 0,
    localizedGuideFiles: 0,
    languageSwitcherLines: 0,
    allowedLocaleLines: 0,
    quotedEvidenceLines: 0,
    unexpectedFiles: 0,
    unexpectedLines: 0,
    unexpectedLanguageCodePoints: 0,
    scopes: {
      operational: emptyScopeSummary(),
      current: emptyScopeSummary(),
      historical: emptyScopeSummary(),
    },
    violations: [],
  };

  for (const entry of entries) {
    const classification = classifyMarkdownPath(entry.path);
    if (classification.kind === 'generated') {
      result.generatedFiles += 1;
      result.skippedFiles += 1;
      continue;
    }
    if (classification.kind === 'locale-template') {
      result.localeTemplateFiles += 1;
      result.skippedFiles += 1;
      continue;
    }
    if (classification.kind === 'locale-sample') {
      result.localeSampleFiles += 1;
      result.skippedFiles += 1;
      continue;
    }
    if (classification.kind === 'localized-readme') {
      result.localizedReadmeFiles += 1;
      result.skippedFiles += 1;
      continue;
    }
    if (classification.kind === 'localized-guide') {
      result.localizedGuideFiles += 1;
      result.skippedFiles += 1;
      continue;
    }

    if (entry.path.startsWith('.agents/')) result.harnessFiles.codex += 1;
    if (entry.path.startsWith('.claude/')) result.harnessFiles.claude += 1;
    const scope = result.scopes[classification.scope];
    const bytes = Buffer.byteLength(entry.content);
    result.scannedFiles += 1;
    result.scannedBytes += bytes;
    scope.scannedFiles += 1;
    scope.scannedBytes += bytes;

    let inLeadingFrontmatter = false;
    let fileHasUnexpectedHangul = false;
    const lines = entry.content.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (index === 0 && line === '---') {
        inLeadingFrontmatter = true;
        continue;
      }
      if (inLeadingFrontmatter && line === '---') {
        inLeadingFrontmatter = false;
        continue;
      }

      const matches = [...line.matchAll(NON_LATIN_SCRIPT)];
      if (matches.length === 0) continue;
      if (inLeadingFrontmatter && TYPED_LOCALE_KEY.test(line)) {
        result.allowedLocaleLines += 1;
        continue;
      }
      if (!inLeadingFrontmatter && isLanguageSwitcherLine(entry.path, line)) {
        result.languageSwitcherLines += 1;
        continue;
      }
      // A focused-test coordinate quotes a test title from source; a Korean title is quoted evidence,
      // like the path beside it, not contributor prose. Only the exact bullet shape qualifies, only when
      // every Hangul code point is inside the backticks, and it is counted under its own ratchet.
      if (!inLeadingFrontmatter && QUOTED_EVIDENCE_COORDINATE.test(line)) {
        const quoted = line.match(QUOTED_EVIDENCE_COORDINATE)[1];
        const outside = line.replace(quoted, '');
        if (![...outside.matchAll(NON_LATIN_SCRIPT)].length) {
          result.quotedEvidenceLines += 1;
          scope.quotedEvidenceLines += 1;
          continue;
        }
      }

      fileHasUnexpectedHangul = true;
      result.unexpectedLines += 1;
      result.unexpectedLanguageCodePoints += matches.length;
      scope.unexpectedLines += 1;
      scope.unexpectedLanguageCodePoints += matches.length;
      result.violations.push({
        path: entry.path,
        line: index + 1,
        count: matches.length,
        scope: classification.scope,
        text: line.trim(),
      });
    }

    if (fileHasUnexpectedHangul) {
      result.unexpectedFiles += 1;
      scope.unexpectedFiles += 1;
    }
  }

  return result;
}
