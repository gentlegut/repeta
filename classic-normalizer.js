// classic-normalizer.js - Pre-normalizer for classic / Project Gutenberg / Wikisource theater HTML

const ROMAN_NUMERAL_REGEX = '(?=[IVXLCDM])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})';
const SECTION_ORDINALS_REGEX = 'PREMI[ÈE]RE?|DEUXI[ÈE]ME|SECONDE?|TROISI[ÈE]ME|QUATRI[ÈE]ME|CINQUI[ÈE]ME|SIXI[ÈE]ME|SEPTI[ÈE]ME|HUITI[ÈE]ME|NEUVI[ÈE]ME|DIXI[ÈE]ME|UN|UNE|DEUX|TROIS|QUATRE|CINQ|SIX|SEPT|HUIT|NEUF|DIX|UNIQUE|FINALE?';
const SECTION_MARKER_AFTER_SPACE = new RegExp(
  `^(?:(?:\\d+|${ROMAN_NUMERAL_REGEX}|${SECTION_ORDINALS_REGEX})(?![\\p{L}\\p{N}'’])|[:\\-—–.])`,
  'iu'
);
const ACT_KEYWORD_REGEX = /^ACTE([\s\S]*)$/i;
const SCENE_KEYWORD_REGEX = /^SC[ÈE]NE([\s\S]*)$/i;
const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const WRAPPER_TAGS = new Set(['DIV', 'SECTION', 'ARTICLE', 'MAIN']);

// Classic inline separators: ".--", ".—", ".–", " — ", " -- ", ": "
const CLASSIC_SEPARATOR_REGEX = /\.\s*(?:--|—|–)\s*|\s+(?:--|—|–)\s+|\s*:\s+/;

// Project Gutenberg French footnote pattern: "Note 1: (retour) ..."
const GUTENBERG_FOOTNOTE_REGEX = /^(Note\s+\d+)\s*:\s*(?:\(retour\)\s*)?([\s\S]+)$/i;

// End-of-act / end-of-play standalone markers
const END_OF_ACT_REGEX = /^FIN(?:\s+(?:DU|DE\s+L['’]|DE\s+LA)\s+[\p{L}\p{N}\s'-]+)?\.?$/iu;

const FORBIDDEN_NAME_PREFIXES = /^(?:ACTE|SC[ÈE]NE|FIN\s+DU|FIN\s+DE)\b/i;

function cleanText(raw) {
  return String(raw || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\u00A0/g, ' ');
}

function matchesSectionKeyword(rawLine, keywordPattern) {
  const match = rawLine.trim().match(keywordPattern);
  if (!match) return false;
  const rest = match[1];
  if (!rest) return true;
  if (!/^\s/.test(rest)) return false;
  return SECTION_MARKER_AFTER_SPACE.test(rest.trimStart());
}

function isSectionBlock(el, trimmedText) {
  if (trimmedText.startsWith('@')) return false;
  if (trimmedText.startsWith('#')) return true;
  if (HEADING_TAGS.has(el.nodeName)) return true;
  const firstLineUpper = trimmedText.split(/\r?\n/)[0].trim().toUpperCase();
  return (
    matchesSectionKeyword(trimmedText, ACT_KEYWORD_REGEX) ||
    matchesSectionKeyword(firstLineUpper, SCENE_KEYWORD_REGEX)
  );
}

/**
 * Returns true if the entire trimmed text is enclosed in a single outer pair of parentheses,
 * e.g. "(Fanfares.)" or "(Sortent le roi, la reine et Suffolk.)".
 */
function isStandaloneParenthesized(trimmedText) {
  if (!trimmedText.startsWith('(') || !trimmedText.endsWith(')') || trimmedText.length < 3) {
    return false;
  }
  let depth = 0;
  for (let i = 0; i < trimmedText.length; i++) {
    const ch = trimmedText[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0 && i < trimmedText.length - 1) return false;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

/**
 * Splits a classic inline header (text before ".--", "—", or ":") into an uppercase character name
 * and optional inline stage directions. Returns null if not a valid classic character header.
 * @param {string} rawText
 * @returns {{ name: string, directions: string, replicaStartOffset: number } | null}
 */
export function parseClassicInlineHeader(rawText) {
  const cleaned = cleanText(rawText);
  const leadingWsMatch = cleaned.match(/^\s*/);
  const leadingWsLen = leadingWsMatch ? leadingWsMatch[0].length : 0;
  const trimmed = cleaned.slice(leadingWsLen);

  const sepMatch = CLASSIC_SEPARATOR_REGEX.exec(trimmed);
  if (!sepMatch || sepMatch.index === undefined) return null;

  const sepStart = sepMatch.index;
  const sepEnd = sepStart + sepMatch[0].length;
  const headerPart = trimmed.slice(0, sepStart).trim();
  const replicaTail = trimmed.slice(sepEnd).trim();

  if (!replicaTail) return null;
  if (headerPart.length < 2 || headerPart.length > 120) return null;
  if (/[!?«»"]/.test(headerPart)) return null;

  let rawName = headerPart;
  let rawDirections = '';

  const commaIdx = headerPart.indexOf(',');
  const bracketMatch = headerPart.match(/[(\[]/);
  const bracketIdx = bracketMatch ? bracketMatch.index : -1;

  if (commaIdx !== -1 && (bracketIdx === -1 || commaIdx < bracketIdx)) {
    rawName = headerPart.slice(0, commaIdx);
    rawDirections = headerPart.slice(commaIdx + 1);
  } else if (bracketIdx !== -1) {
    rawName = headerPart.slice(0, bracketIdx);
    rawDirections = headerPart.slice(bracketIdx);
  } else {
    const lowerMatch = headerPart.match(/[a-zàâäéèêëîïôöùûüçœæ]/);
    if (lowerMatch && lowerMatch.index !== undefined) {
      let splitIdx = lowerMatch.index;
      while (splitIdx > 0 && /\p{Lu}/u.test(headerPart.charAt(splitIdx - 1))) {
        splitIdx--;
      }
      rawName = headerPart.slice(0, splitIdx);
      rawDirections = headerPart.slice(splitIdx);
    }
  }

  const name = rawName.trim().replace(/[.,:;\-\s]+$/, '').trim();
  const directions = rawDirections.trim().replace(/^[.,:;\-\s]+/, '').trim();

  if (name.length < 2 || name.length > 60) return null;
  if (name !== name.toUpperCase()) return null;
  if (!/[A-ZÀ-ÖØ-ßŒ]/.test(name)) return null;
  if (/[;!?«»"]/.test(name)) return null;
  if (FORBIDDEN_NAME_PREFIXES.test(name)) return null;

  return {
    name,
    directions,
    replicaStartOffset: leadingWsLen + sepEnd
  };
}

/**
 * Clones the DOM subtree of `el` starting from character offset `startOffset` (in cleaned text),
 * preserving inline tags such as `<em>`, `<i>`, and `<br>`.
 */
function sliceElementFromOffset(el, startOffset, ownerDoc) {
  let offset = 0;

  function cloneSlice(node) {
    if (node.nodeType === 3) {
      const val = cleanText(node.textContent);
      const len = val.length;
      const nodeStart = offset;
      const nodeEnd = offset + len;
      offset = nodeEnd;

      if (nodeEnd <= startOffset) return null;
      const textSlice = nodeStart < startOffset ? val.slice(startOffset - nodeStart) : val;
      return textSlice.length > 0 ? ownerDoc.createTextNode(textSlice) : null;
    }

    if (node.nodeType !== 1) return null;

    if (node.nodeName === 'BR') {
      return offset >= startOffset ? ownerDoc.createElement('br') : null;
    }

    const clone = ownerDoc.createElement(node.nodeName.toLowerCase());
    let hasChildren = false;
    node.childNodes.forEach((child) => {
      const slicedChild = cloneSlice(child);
      if (slicedChild) {
        clone.appendChild(slicedChild);
        hasChildren = true;
      }
    });
    return hasChildren ? clone : null;
  }

  const replicaP = ownerDoc.createElement('p');
  el.childNodes.forEach((child) => {
    const sliced = cloneSlice(child);
    if (sliced) replicaP.appendChild(sliced);
  });
  return replicaP;
}

/**
 * Normalizes a classic / Gutenberg / Wikisource theater HTML document into standard
 * REPETA HTML (bold uppercase character headers + separate replica paragraphs,
 * italicized standalone parenthesized stage directions, and collapsible Gutenberg footnotes).
 *
 * Returns `{ html, convertedCount }` where `convertedCount` is the number of inline character
 * lines converted.
 * @param {string} htmlContent
 * @returns {{ html: string, convertedCount: number }}
 */
export function normalizeClassicTheaterHtml(htmlContent) {
  const doc = new DOMParser().parseFromString(htmlContent, 'text/html');
  const body = doc.body;
  if (!body) return { html: htmlContent, convertedCount: 0 };

  const outBody = doc.createElement('div');
  let firstSectionFound = false;
  let convertedCount = 0;

  const processNode = (el) => {
    if (el.nodeType !== 1) return;

    if (WRAPPER_TAGS.has(el.nodeName)) {
      Array.from(el.children).forEach(processNode);
      return;
    }

    const rawText = cleanText(el.textContent);
    const trimmed = rawText.trim();

    if (!trimmed) return;

    if (isSectionBlock(el, trimmed)) {
      firstSectionFound = true;
      outBody.appendChild(el.cloneNode(true));
      return;
    }

    // Keep titles/front-matter before the first Act/Scene untouched
    if (!firstSectionFound || el.nodeName !== 'P' || trimmed.startsWith('@')) {
      outBody.appendChild(el.cloneNode(true));
      return;
    }

    // 1. Project Gutenberg footnotes: "Note 1: (retour) ..." -> collapsible @@ free block
    const noteMatch = trimmed.match(GUTENBERG_FOOTNOTE_REGEX);
    if (noteMatch) {
      const openP = doc.createElement('p');
      openP.textContent = `@@ ${noteMatch[1]}`;
      const sepP = doc.createElement('p');
      sepP.textContent = '---';
      const bodyP = doc.createElement('p');
      bodyP.textContent = noteMatch[2].trim();
      const closeP = doc.createElement('p');
      closeP.textContent = '@@';
      outBody.appendChild(openP);
      outBody.appendChild(sepP);
      outBody.appendChild(bodyP);
      outBody.appendChild(closeP);
      return;
    }

    // 2. Standalone end-of-act markers: "FIN DU PREMIER ACTE." -> didascalie
    if (END_OF_ACT_REGEX.test(trimmed)) {
      const p = doc.createElement('p');
      const em = doc.createElement('em');
      em.textContent = trimmed;
      p.appendChild(em);
      outBody.appendChild(p);
      return;
    }

    // 3. Standalone parenthesized stage directions without italics: "(Fanfares.)", "(Il sort.)"
    if (isStandaloneParenthesized(trimmed)) {
      const p = doc.createElement('p');
      const em = doc.createElement('em');
      em.textContent = trimmed;
      p.appendChild(em);
      outBody.appendChild(p);
      return;
    }

    // 4. Inline character + replica: "LE ROI.--Texte" / "SUFFOLK, à part.--Texte"
    const header = parseClassicInlineHeader(rawText);
    if (header) {
      const charP = doc.createElement('p');
      const strong = doc.createElement('strong');
      strong.textContent = header.name;
      charP.appendChild(strong);
      if (header.directions) {
        charP.appendChild(doc.createTextNode(' '));
        const em = doc.createElement('em');
        em.textContent = header.directions;
        charP.appendChild(em);
      }

      const replicaP = sliceElementFromOffset(el, header.replicaStartOffset, doc);
      if (cleanText(replicaP.textContent).trim().length > 0) {
        outBody.appendChild(charP);
        outBody.appendChild(replicaP);
        convertedCount++;
        return;
      }
    }

    outBody.appendChild(el.cloneNode(true));
  };

  Array.from(body.children).forEach(processNode);

  return {
    html: outBody.innerHTML,
    convertedCount
  };
}
