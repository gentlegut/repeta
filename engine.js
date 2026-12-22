// engine.js - Core logic for REPETA
// Author: gentlegut | License: MIT | https://github.com/gentlegut/repeta
import { normalizeClassicTheaterHtml } from './classic-normalizer.js';

// Configurable exceptions where an apostrophe-joined word collapses to a single initial (R4)
const INITIALS_APOSTROPHE_EXCEPTIONS = ["aujourd'hui"];

// R8: Collapse spelled-out single-letter sequences ("T/O/I" -> "T/", "t/o/i" -> "t/")
function collapseSpelledWords(text) {
  return text.replace(
    /(?<![\p{L}\p{N}\/])(\p{L})(?:\/\p{L})+(?![\p{L}\p{N}\/])/gu,
    (_, firstLetter) => `${firstLetter}/`
  );
}

// R7: Strip all quote characters (« » " " “ ” „ ‟) and horizontal spaces inside against them
function stripQuotesWithInnerSpaces(text) {
  let result = text
    .replace(/«[ \t\u00A0]*([^«»\r\n]*?)[ \t\u00A0]*»/g, '$1')
    .replace(/“[ \t\u00A0]*([^“”\r\n]*?)[ \t\u00A0]*”/g, '$1')
    .replace(/„[ \t\u00A0]*([^„”‟\r\n]*?)[ \t\u00A0]*[”‟]/g, '$1')
    .replace(/"[ \t\u00A0]*([^"\r\n]*?)[ \t\u00A0]*"/g, '$1');

  // Fallback for unmatched or multi-line quote characters
  return result
    .replace(/[«“„][ \t\u00A0]*/g, '')
    .replace(/[ \t\u00A0]*[»”‟]/g, '')
    .replace(/"/g, '');
}

// R4 exception: Replace configured apostrophe words (e.g., "aujourd'hui") with a single initial preserving case
function applyApostropheExceptions(text) {
  let result = text;
  for (const word of INITIALS_APOSTROPHE_EXCEPTIONS) {
    const escaped = word
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/['’]/g, "['’]");
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu');
    result = result.replace(pattern, (match) => Array.from(match)[0] || '');
  }
  return result;
}

// R1 & R5: Keep digit-prefixed tokens whole, otherwise reduce word to its first letter preserving case
function formatBaseWord(word) {
  if (/^\p{N}/u.test(word)) return word;
  return Array.from(word)[0] || '';
}

// R6 + R1..R5: Reduce words while keeping R6 inclusive suffixes (.e, ·e·s, .r) in lowercase
function formatWordsAndInclusive(text) {
  const withExceptions = applyApostropheExceptions(text);

  // Branch 1: Base word ending in a letter followed by one or more R6 inclusive segments (.e, ·r, .e.s)
  // Branch 2: Standard word (letters and/or digits)
  const tokenRegex = /([\p{L}\p{N}]*\p{L})((?:[.·]\p{Ll}\p{L}*)+)|([\p{L}\p{N}]+)/gu;

  return withExceptions.replace(tokenRegex, (_, incBase, incTail, plainWord) => {
    if (plainWord !== undefined) {
      return formatBaseWord(plainWord);
    }
    const reducedTail = incTail.replace(/([.·])(\p{Ll})\p{L}*/gu, '$1$2');
    return formatBaseWord(incBase) + reducedTail;
  });
}

/**
 * Converts French theatrical text into initials following rules R8 -> R7 -> R6 -> R1..R5,
 * preserving punctuation, spaces, hyphens, apostrophes, and line breaks.
 * @param {string} text
 * @returns {string}
 */
export function convertTextToInitials(text) {
  if (!text) return '';
  // Normalize to NFC so combining diacritics stay attached to the base character
  const normalized = text.normalize('NFC');
  const afterR8 = collapseSpelledWords(normalized);
  const afterR7 = stripQuotesWithInnerSpaces(afterR8);
  return formatWordsAndInclusive(afterR7);
}

/**
 * Returns true when the active mode hides or abbreviates the user's own role lines.
 * @param {string} [mode=state.mode]
 * @returns {boolean}
 */
export function isLearningMode(mode = state.mode) {
  return mode === 'learning' || mode === 'initials';
}

/**
 * Lazily computes and caches initials for a spoken replica text part without mutating part.content.
 * @param {{ type: string, content: string, initials?: string }} part
 * @param {string} [mode=state.mode]
 * @returns {string}
 */
export function getPartDisplayText(part, mode = state.mode) {
  if (!part) return '';
  if (mode !== 'initials' || part.type !== 'text') return part.content;
  if (part.initials === undefined) {
    part.initials = convertTextToInitials(part.content);
  }
  return part.initials;
}

export function matchesSelectedRole(characterOrName) {
  if (!characterOrName || !state.selectedRole) return false;
  const target = state.selectedRole.trim().toUpperCase();
  if (typeof characterOrName === 'object') {
    const roles = Array.isArray(characterOrName.roles)
      ? characterOrName.roles
      : Array.isArray(characterOrName.characterRoles)
        ? characterOrName.characterRoles
        : null;
    if (roles) {
      return roles.some(r => r.trim().toUpperCase() === target);
    }
    return matchesSelectedRole(characterOrName.text || characterOrName.character || '');
  }
  const name = characterOrName.trim().toUpperCase();
  if (name === target) return true;
  if (name.includes('+')) {
    const parts = name.split('+').map(p => p.trim());
    return parts.includes(target);
  }
  return false;
}

const SMART_SKIP_STORAGE_KEY = 'smartSkipEnabled';
const SILENCE_MULTIPLIER_STORAGE_KEY = 'silenceMultiplier';
const SELECTED_ROLE_STORAGE_KEY = 'selectedRole';
const SELECTED_VOICE_STORAGE_KEY = 'selectedVoiceId';
const MIN_SILENCE_MULTIPLIER = 0.5;
const MAX_SILENCE_MULTIPLIER = 2.5;
const MIN_FONT_SIZE = 12;
const MAX_FONT_SIZE = 48;

function readStorage(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(value));
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function loadSilenceMultiplierPreference() {
  const raw = readStorage(SILENCE_MULTIPLIER_STORAGE_KEY);
  return raw === null ? 1.0 : clampNumber(raw, MIN_SILENCE_MULTIPLIER, MAX_SILENCE_MULTIPLIER, 1.0);
}

export function loadFontSizePreference(storageKey, defaultSize = 18) {
  const raw = readStorage(storageKey);
  return raw === null ? defaultSize : Math.round(clampNumber(raw, MIN_FONT_SIZE, MAX_FONT_SIZE, defaultSize));
}

export function saveFontSizePreference(storageKey, size) {
  const clamped = Math.round(clampNumber(size, MIN_FONT_SIZE, MAX_FONT_SIZE, 18));
  writeStorage(storageKey, clamped);
  return clamped;
}

export function setSilenceMultiplier(value) {
  state.silenceMultiplier = clampNumber(value, MIN_SILENCE_MULTIPLIER, MAX_SILENCE_MULTIPLIER, 1.0);
  writeStorage(SILENCE_MULTIPLIER_STORAGE_KEY, state.silenceMultiplier);
}

export function setSelectedRole(role) {
  state.selectedRole = role || '';
  writeStorage(SELECTED_ROLE_STORAGE_KEY, state.selectedRole);
}

/**
 * Returns the index of the first spoken replica for the currently selected role,
 * or -1 if no role is selected or the role has no spoken replica.
 * @returns {number}
 */
export function getFirstRoleReplicaIndex() {
  if (!state.selectedRole) return -1;
  return state.elements.findIndex(
    (el, idx) => el.type === 'character' && matchesSelectedRole(el) && hasSpokenText(idx)
  );
}

/**
 * Switches the active role. When a role is selected, moves the playhead and scrolls
 * to that role's first spoken replica; when cleared, keeps the current position in place.
 */
export function changeRole(role) {
  setSelectedRole(role);
  if (!state.selectedRole && state.mode === 'initials') {
    state.mode = 'learning';
  }

  const firstRoleIdx = getFirstRoleReplicaIndex();
  if (firstRoleIdx !== -1) {
    clearPlaybackTimers();
    cancelSpeech();
    pendingTtsDelayMs = 0;
    state.currentElementIndex = firstRoleIdx;
    state.lastSpokenBlockIndex = -1;
    hooks.onStateChange(false, false);
    return;
  }

  if (state.isPlaying || state.ttsEnabled) {
    clearPlaybackTimers();
    cancelSpeech();
    pendingTtsDelayMs = 0;
    state.lastSpokenBlockIndex = -1;
  }
  hooks.onStateChange(false, true);
}

export function setSelectedVoice(voice) {
  state.selectedVoice = voice || null;
  const voiceId = voice ? (voice.voiceURI || voice.name || '') : '';
  writeStorage(SELECTED_VOICE_STORAGE_KEY, voiceId);
}

export const state = {
  revealPassed: false,
  ttsEnabled: false,
  prePlayTtsEnabled: false,
  isPlaying: false,
  isSilencing: false,
  silenceProgress: 0,
  silenceMultiplier: loadSilenceMultiplierPreference(),
  lastSpokenBlockIndex: -1,
  elements: [],
  characters: [],
  scenes: [],
  selectedRole: readStorage(SELECTED_ROLE_STORAGE_KEY) || '',
  currentElementIndex: -1,
  mode: 'learning',
  voices: [],
  selectedVoice: null,
  smartSkip: readStorage(SMART_SKIP_STORAGE_KEY) === 'true'
};

const SMART_SKIP_CUE_WORDS = 20;
const SMART_SKIP_SFX_DELAY_MS = 320;
const SMART_SKIP_SFX_MIN_BLOCKS = 2;
const SMART_SKIP_SFX_MIN_WORDS = 30;

export let silenceTimeout = null;
export let silenceInterval = null;
let ttsDelayTimeout = null;
let pendingTtsDelayMs = 0;
let activeUtteranceToken = 0;

function cancelSpeech() {
  activeUtteranceToken++;
  window.speechSynthesis.cancel();
}

// Callback hooks for UI updates
export const hooks = {
  onStateChange: () => { },
  onPlayStateChange: () => { },
  onSilenceProgress: () => { },
  onVoicesLoaded: () => { },
  onSmartSkipJump: () => false
};

export function setHooks(newHooks) {
  Object.assign(hooks, newHooks);
}

export function hasSpokenText(charIndex) {
  if (charIndex < 0 || charIndex >= state.elements.length) return false;
  if (state.elements[charIndex].type !== 'character') return false;

  for (let i = charIndex + 1; i < state.elements.length; i++) {
    const el = state.elements[i];
    if (el.type === 'character' || el.type === 'scene' || el.type === 'act') break;
    if (el.type === 'replique') {
      const hasVisibleText = el.parts.some(p => p.type === 'text' && p.content.trim().length > 0);
      if (hasVisibleText) return true;
    }
  }
  return false;
}

function cleanCharacterName(rawName) {
  return rawName.trim().replace(/[.,:;\-\(\[\{\s]+$/, '').trim();
}

function cleanCharacterDirections(rawDirections) {
  return rawDirections.trim().replace(/^[.,\s:\-]+/, '').trim();
}

/**
 * Splits a character line into uppercase character name and trailing stage directions.
 * Handles capitalized words inside directions (e.g. "(Michèle)") and trailing periods ("LAURENT.").
 */
export function extractCharacterParts(originalText) {
  const text = originalText.trim();
  let baseName = text;
  let directions = '';

  // Find the index of the first French lowercase character
  const lowerMatch = text.match(/[a-zàâäéèêëîïôöùûüçœæ]/);

  if (lowerMatch && lowerMatch.index !== undefined) {
    let splitIdx = lowerMatch.index;

    // Backtrack over leading uppercase letters of the same word (e.g. "M" in "Michèle")
    while (splitIdx > 0 && /\p{Lu}/u.test(text.charAt(splitIdx - 1))) {
      splitIdx--;
    }

    // Include an opening bracket right before that word if present, plus preceding separators
    while (splitIdx > 0 && /[\(\[\{\s.,:\-]/.test(text.charAt(splitIdx - 1))) {
      if (/[\(\[\{]/.test(text.charAt(splitIdx - 1))) {
        splitIdx--;
        break;
      }
      splitIdx--;
    }

    baseName = text.substring(0, splitIdx);
    directions = text.substring(splitIdx);
  }

  const cleanedName = cleanCharacterName(baseName);
  const cleanedDirections = cleanCharacterDirections(directions);

  return {
    name: cleanedName || cleanCharacterName(text) || text,
    directions: cleanedDirections,
  };
}

const BRACKET_PAIRS = { '(': ')', '[': ']', '{': '}' };

// Punctuation allowed outside <em>/<i> for a paragraph to still count as a standalone didascalie
const STANDALONE_DIDASCALIE_PUNCT_ONLY = /^[\s()\[\]{}.,;:!?…\-—–«»"“”„‟'’]*$/;

// Punctuation allowed between two italic fragments in a replique when merging them
const INTER_DIDASCALIE_BRIDGE = /^[\s,;:\-—–.]+$/;

function cleanScriptText(raw) {
  return raw.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\u00A0/g, ' ');
}

/**
 * Recursively collects styled runs ({ type: 'text' | 'didascalie', content, isBold, isItalic }) from a DOM node.
 * @param {Node} node
 * @param {boolean} [inItalic=false]
 * @param {boolean} [inBold=false]
 * @param {Array<{ type: string, content: string, isBold: boolean, isItalic: boolean }>} [out=[]]
 * @returns {Array<{ type: string, content: string, isBold: boolean, isItalic: boolean }>}
 */
function collectStyledRuns(node, inItalic = false, inBold = false, out = []) {
  if (node.nodeType === 3) {
    const content = cleanScriptText(node.textContent);
    if (content.length > 0) {
      out.push({
        type: inItalic ? 'didascalie' : 'text',
        content,
        isBold: inBold,
        isItalic: inItalic,
      });
    }
    return out;
  }

  if (node.nodeName === 'BR') {
    out.push({
      type: inItalic ? 'didascalie' : 'text',
      content: '\n',
      isBold: inBold,
      isItalic: inItalic,
    });
    return out;
  }

  const nextItalic = inItalic || node.nodeName === 'EM' || node.nodeName === 'I';
  const nextBold = inBold || node.nodeName === 'STRONG' || node.nodeName === 'B';
  node.childNodes.forEach(child => collectStyledRuns(child, nextItalic, nextBold, out));
  return out;
}

/**
 * Extracts character name and directions using HTML bold/italic boundaries first,
 * falling back to text-based splitting when formatting is mixed inside bold tags.
 */
function extractCharacterPartsFromRuns(runs, fullText) {
  const firstBoldIdx = runs.findIndex(r => r.isBold && r.content.trim().length > 0);
  const firstItalicIdx = runs.findIndex(r => r.isItalic && r.content.trim().length > 0);

  if (firstBoldIdx !== -1 && firstItalicIdx > firstBoldIdx) {
    const beforeItalic = runs.slice(0, firstItalicIdx);
    const hasUnboldedWordsBeforeItalic = beforeItalic.some(
      r => !r.isBold && /[\p{L}\p{N}]/u.test(r.content)
    );
    if (!hasUnboldedWordsBeforeItalic) {
      let nameSection = beforeItalic.map(r => r.content).join('');
      let italicSection = runs.slice(firstItalicIdx).map(r => r.content).join('');

      // Preserve unitalicized opening bracket(s) immediately before <em>/<i> (e.g. "(<em>tout bas</em>)")
      const trailingBracket = nameSection.match(/([(\[{][ \t]*)$/);
      if (trailingBracket) {
        nameSection = nameSection.slice(0, nameSection.length - trailingBracket[0].length);
        italicSection = trailingBracket[0] + italicSection;
      }

      const parsedName = extractCharacterParts(nameSection);
      const italicDirs = cleanCharacterDirections(italicSection);
      const combinedDirs = [parsedName.directions, italicDirs].filter(Boolean).join(' ');
      return { name: parsedName.name, directions: combinedDirs };
    }
  }

  return extractCharacterParts(fullText);
}

const ALIAS_BLOCK_REGEX = /\[\s*=\s*([^\[\]]+?)\s*\]/g;
const ALIAS_PLACEHOLDER_BASE = 0xE000;
const ALIAS_PLACEHOLDER_REGEX = /[\uE000-\uE0FF]/g;

/**
 * Replaces flat `[=...]` alias blocks inside styled runs with single private-use placeholders
 * using offsets computed directly on `runs` so leading spaces or `<br>` never shift slices.
 */
function maskAliasBlocksInRuns(runs) {
  const runsText = runs.map(r => r.content).join('');
  const ranges = [];
  const aliases = [];
  ALIAS_BLOCK_REGEX.lastIndex = 0;
  let match;
  while ((match = ALIAS_BLOCK_REGEX.exec(runsText)) !== null) {
    if (aliases.length >= 256) break;
    const idx = aliases.length;
    aliases.push(match[1]);
    ranges.push({
      start: match.index,
      end: match.index + match[0].length,
      placeholder: String.fromCharCode(ALIAS_PLACEHOLDER_BASE + idx)
    });
  }

  if (ranges.length === 0) {
    const hasMalformedAlias = /\[\s*=/.test(runsText);
    return { maskedRuns: runs, maskedText: runsText, aliases, hasMalformedAlias };
  }

  const maskedRuns = [];
  let cursor = 0;
  let rangeIdx = 0;
  let placeholderEmitted = false;

  for (const run of runs) {
    const runStart = cursor;
    const runEnd = cursor + run.content.length;
    cursor = runEnd;

    let pos = runStart;
    while (pos < runEnd) {
      while (rangeIdx < ranges.length && ranges[rangeIdx].end <= pos) {
        rangeIdx++;
        placeholderEmitted = false;
      }

      const active = ranges[rangeIdx];
      if (!active || active.start >= runEnd) {
        const slice = run.content.slice(pos - runStart);
        if (slice) maskedRuns.push({ ...run, content: slice });
        pos = runEnd;
      } else if (pos < active.start) {
        const slice = run.content.slice(pos - runStart, active.start - runStart);
        if (slice) maskedRuns.push({ ...run, content: slice });
        pos = active.start;
      } else {
        if (!placeholderEmitted) {
          maskedRuns.push({ ...run, content: active.placeholder });
          placeholderEmitted = true;
        }
        pos = Math.min(runEnd, active.end);
      }
    }
  }

  const maskedText = maskedRuns.map(r => r.content).join('');
  const hasMalformedAlias = /\[\s*=/.test(maskedText);
  return { maskedRuns, maskedText, aliases, hasMalformedAlias };
}

/**
 * Resolves display name and canonical role targets from masked character terms (e.g. "L'INCONNU \uE000 + ALICE").
 */
function resolveCharacterAliases(rawNameWithPlaceholders, rawDirections, aliases) {
  let directions = rawDirections;
  const trailingAliasIndices = [];
  if (directions && ALIAS_PLACEHOLDER_REGEX.test(directions)) {
    directions = directions.replace(ALIAS_PLACEHOLDER_REGEX, (ch) => {
      trailingAliasIndices.push(ch.charCodeAt(0) - ALIAS_PLACEHOLDER_BASE);
      return '';
    });
    directions = cleanCharacterDirections(directions);
  }

  const rawTerms = rawNameWithPlaceholders.split('+');
  const displayTerms = [];
  const rolesSet = new Set();
  let usedAlias = false;

  rawTerms.forEach((term, termIdx) => {
    const termAliasIndices = [];
    const displayTermRaw = term.replace(ALIAS_PLACEHOLDER_REGEX, (ch) => {
      termAliasIndices.push(ch.charCodeAt(0) - ALIAS_PLACEHOLDER_BASE);
      return '';
    });

    if (termIdx === rawTerms.length - 1 && trailingAliasIndices.length > 0) {
      termAliasIndices.push(...trailingAliasIndices);
    }

    const displayTerm = cleanCharacterName(displayTermRaw.replace(/\s{2,}/g, ' '));
    if (!displayTerm) return;

    displayTerms.push(displayTerm);

    if (termAliasIndices.length > 0) {
      usedAlias = true;
      let resolvedAnyTarget = false;
      termAliasIndices.forEach(idx => {
        const rawTargetList = aliases[idx] || '';
        rawTargetList.split('+').forEach(t => {
          const cleanTarget = cleanCharacterName(t.replace(/\s{2,}/g, ' ')).toUpperCase();
          if (cleanTarget) {
            rolesSet.add(cleanTarget);
            resolvedAnyTarget = true;
          }
        });
      });
      if (!resolvedAnyTarget) {
        rolesSet.add(displayTerm.toUpperCase());
      }
    } else {
      rolesSet.add(displayTerm.toUpperCase());
    }
  });

  return {
    displayName: displayTerms.join(' + '),
    roles: Array.from(rolesSet),
    directions,
    hasAlias: usedAlias
  };
}

function mergeAdjacentSameType(runs) {
  const merged = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last && last.type === run.type) {
      last.content += run.content;
    } else {
      merged.push({ type: run.type, content: run.content });
    }
  }
  return merged;
}

/**
 * Determines whether a paragraph represents a standalone didascalie:
 * no non-empty bold text, at least one italic run, and non-italic parts are punctuation/spaces only.
 */
function isStandaloneDidascalie(runs, boldEl) {
  const hasBoldText = Boolean(boldEl && cleanScriptText(boldEl.textContent).trim().length > 0);
  if (hasBoldText) return false;

  const hasItalicText = runs.some(r => r.type === 'didascalie' && r.content.trim().length > 0);
  if (!hasItalicText) return false;

  return runs.every(r => r.type === 'didascalie' || STANDALONE_DIDASCALIE_PUNCT_ONLY.test(r.content));
}

/**
 * Normalizes inline replique runs so unitalicized enclosing brackets and directly attached
 * punctuation around <em>/<i> are absorbed into the didascalie span.
 */
function normalizeRepliqueParts(rawRuns) {
  let parts = mergeAdjacentSameType(rawRuns);

  // Merge didascalies separated only by spaces and light bridge punctuation (e.g. "<em>il rit</em>, <em>gêné</em>")
  const bridged = [];
  for (let i = 0; i < parts.length; i++) {
    const cur = parts[i];
    const prev = bridged[bridged.length - 1];
    const next = parts[i + 1];
    if (
      cur.type === 'text' &&
      prev?.type === 'didascalie' &&
      next?.type === 'didascalie' &&
      INTER_DIDASCALIE_BRIDGE.test(cur.content)
    ) {
      prev.content += cur.content + next.content;
      i++;
    } else {
      bridged.push({ ...cur });
    }
  }
  parts = bridged;

  // Absorb matching enclosing brackets "(", "[", "{" and trailing directly-attached punctuation
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].type !== 'didascalie') continue;

    const prev = parts[i - 1];
    const next = parts[i + 1];
    if (prev?.type === 'text' && next?.type === 'text') {
      const openMatch = prev.content.match(/([(\[{])([ \t]*)$/);
      const closeMatch = next.content.match(/^([ \t]*)([)\]}])/);
      if (openMatch && closeMatch && BRACKET_PAIRS[openMatch[1]] === closeMatch[2]) {
        parts[i].content = openMatch[0] + parts[i].content + closeMatch[0];
        prev.content = prev.content.slice(0, prev.content.length - openMatch[0].length);
        next.content = next.content.slice(closeMatch[0].length);
      }
    }

    if (next?.type === 'text') {
      const punctMatch = next.content.match(/^[.,;:!?…]+/);
      if (punctMatch) {
        parts[i].content += punctMatch[0];
        next.content = next.content.slice(punctMatch[0].length);
      }
    }
  }

  const cleaned = parts.filter(p => p.content.length > 0);
  if (cleaned.length > 0) {
    cleaned[0].content = cleaned[0].content.replace(/^\n+/, '');
    const last = cleaned[cleaned.length - 1];
    last.content = last.content.replace(/\n+$/, '');
  }
  return cleaned.filter(p => p.content.length > 0);
}

/**
 * Splits a scene block into its main title (first line, without leading '##')
 * and optional subtitle (subsequent Shift+Enter lines within the same block).
 * @param {string} rawTextWithBreaks
 * @returns {{ title: string, subtitle: string }}
 */
function splitSceneTitleAndSubtitle(rawTextWithBreaks) {
  const normalized = rawTextWithBreaks.trim().replace(/^##\s*/, '').replace(/\r\n?/g, '\n');
  const newlineIdx = normalized.indexOf('\n');
  if (newlineIdx === -1) {
    return { title: normalized.trim(), subtitle: '' };
  }

  const title = normalized.slice(0, newlineIdx).trim();
  const subtitle = normalized
    .slice(newlineIdx + 1)
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n');

  if (!title && subtitle) {
    return { title: subtitle, subtitle: '' };
  }
  return { title, subtitle };
}

const ROMAN_NUMERAL_REGEX = '(?=[IVXLCDM])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})';
const SECTION_ORDINALS_REGEX = 'PREMI[ÈE]RE?|DEUXI[ÈE]ME|SECONDE?|TROISI[ÈE]ME|QUATRI[ÈE]ME|CINQUI[ÈE]ME|SIXI[ÈE]ME|SEPTI[ÈE]ME|HUITI[ÈE]ME|NEUVI[ÈE]ME|DIXI[ÈE]ME|UN|UNE|DEUX|TROIS|QUATRE|CINQ|SIX|SEPT|HUIT|NEUF|DIX|UNIQUE|FINALE?';
const SECTION_MARKER_AFTER_SPACE = new RegExp(
  `^(?:(?:\\d+|${ROMAN_NUMERAL_REGEX}|${SECTION_ORDINALS_REGEX})(?![\\p{L}\\p{N}'’])|[:\\-—–.])`,
  'iu'
);
const ACT_KEYWORD_REGEX = /^ACTE([\s\S]*)$/i;
const SCENE_KEYWORD_REGEX = /^SC[ÈE]NE([\s\S]*)$/i;
const H2_ACTE_WORD_REGEX = /(?<![\p{L}])ACTE(?![\p{L}])/iu;

/**
 * Checks whether a line starts with a theatrical section keyword ("ACTE", "SCÈNE", "SCENE")
 * followed either by end-of-line or by a numbering/ordinal/separator token, avoiding prose false positives.
 */
function matchesSectionKeyword(rawLine, keywordPattern) {
  const match = rawLine.trim().match(keywordPattern);
  if (!match) return false;
  const rest = match[1];
  if (!rest) return true;
  if (!/^\s/.test(rest)) return false;
  return SECTION_MARKER_AFTER_SPACE.test(rest.trimStart());
}

const ROMAN_TABLE = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
  [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
];

/**
 * Converts a positive integer into uppercase Roman numerals, falling back to base-10 string if out of range.
 */
function toRoman(num) {
  if (!Number.isInteger(num) || num < 1 || num > 3999) return String(num);
  let remaining = num;
  let result = '';
  for (const [value, symbol] of ROMAN_TABLE) {
    while (remaining >= value) {
      result += symbol;
      remaining -= value;
    }
  }
  return result;
}

const FREE_BLOCK_ALLOWED_TAGS = new Set([
  'P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL',
  'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'BLOCKQUOTE', 'SUP', 'SUB', 'HR', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'SPAN'
]);
const FREE_BLOCK_DROPPED_TAGS = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT'
]);
const FREE_BLOCK_SEPARATOR_LINE_REGEX = /^-{3,}$/;
const PARAGRAPH_SELECTOR = 'h1, h2, h3, h4, h5, h6, p, li';
const DIRECT_PARAGRAPH_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'LI']);
const FREE_BLOCK_CONTAINER_WRAPPER_TAGS = new Set(['DIV', 'SECTION', 'ARTICLE', 'MAIN']);

function collectTextNodes(root, out = []) {
  for (const child of root.childNodes) {
    if (child.nodeType === 3) {
      out.push(child);
    } else if (child.nodeType === 1) {
      collectTextNodes(child, out);
    }
  }
  return out;
}

function removeLeadingEmptyInlineAndBr(root) {
  let removedBr = false;
  while (root.firstChild) {
    const first = root.firstChild;
    if (first.nodeType === 3) {
      if (cleanScriptText(first.textContent).trim().length === 0) {
        root.removeChild(first);
        continue;
      }
      break;
    }
    if (first.nodeType === 1) {
      if (first.nodeName === 'BR') {
        if (!removedBr) {
          root.removeChild(first);
          removedBr = true;
          continue;
        }
        break;
      }
      if (!first.querySelector('br, hr') && cleanScriptText(first.textContent).trim().length === 0) {
        root.removeChild(first);
        continue;
      }
      if (!removedBr) {
        removeLeadingEmptyInlineAndBr(first);
      }
    }
    break;
  }
}

function removeTrailingEmptyInlineAndBr(root) {
  let removedBr = false;
  while (root.lastChild) {
    const last = root.lastChild;
    if (last.nodeType === 3) {
      if (cleanScriptText(last.textContent).trim().length === 0) {
        root.removeChild(last);
        continue;
      }
      break;
    }
    if (last.nodeType === 1) {
      if (last.nodeName === 'BR') {
        if (!removedBr) {
          root.removeChild(last);
          removedBr = true;
          continue;
        }
        break;
      }
      if (!last.querySelector('br, hr') && cleanScriptText(last.textContent).trim().length === 0) {
        root.removeChild(last);
        continue;
      }
      if (!removedBr) {
        removeTrailingEmptyInlineAndBr(last);
      }
    }
    break;
  }
}

/**
 * Strips the opening `@@` marker (and immediate horizontal spaces / leading `<br>`)
 * from a cloned DOM block while preserving surrounding inline formatting.
 */
function stripLeadingFreeMarker(node) {
  const textNodes = collectTextNodes(node);
  let remainingAt = 2;
  let stripSpaces = false;

  for (const tn of textNodes) {
    let val = cleanScriptText(tn.textContent);
    if (remainingAt === 2) {
      const trimmed = val.trimStart();
      if (trimmed.length === 0) {
        tn.textContent = '';
        continue;
      }
      val = trimmed;
    }

    if (remainingAt > 0) {
      let i = 0;
      while (i < val.length && remainingAt > 0 && val[i] === '@') {
        i++;
        remainingAt--;
      }
      val = val.slice(i);
      if (remainingAt === 0) {
        stripSpaces = true;
      }
    }

    if (stripSpaces) {
      val = val.replace(/^[ \t]+/, '');
      if (val.length > 0) {
        stripSpaces = false;
      }
    }

    tn.textContent = val;
    if (remainingAt === 0 && !stripSpaces) break;
  }

  removeLeadingEmptyInlineAndBr(node);
}

/**
 * Strips the closing `@@` marker (and immediate preceding horizontal spaces / trailing `<br>`)
 * from a cloned DOM block while preserving surrounding inline formatting.
 */
function stripTrailingFreeMarker(node) {
  const textNodes = collectTextNodes(node).reverse();
  let remainingAt = 2;
  let stripSpaces = false;

  for (const tn of textNodes) {
    let val = cleanScriptText(tn.textContent);
    if (remainingAt === 2) {
      const trimmed = val.trimEnd();
      if (trimmed.length === 0) {
        tn.textContent = '';
        continue;
      }
      val = trimmed;
    }

    if (remainingAt > 0) {
      let end = val.length;
      while (end > 0 && remainingAt > 0 && val[end - 1] === '@') {
        end--;
        remainingAt--;
      }
      val = val.slice(0, end);
      if (remainingAt === 0) {
        stripSpaces = true;
      }
    }

    if (stripSpaces) {
      val = val.replace(/[ \t]+$/, '');
      if (val.length > 0) {
        stripSpaces = false;
      }
    }

    tn.textContent = val;
    if (remainingAt === 0 && !stripSpaces) break;
  }

  removeTrailingEmptyInlineAndBr(node);
}

function hasMeaningfulFreeNode(node) {
  if (!node) return false;
  if (node.nodeName === 'HR') return true;
  if (cleanScriptText(node.textContent).trim().length > 0) return true;
  return Boolean(node.querySelector && node.querySelector('hr'));
}

/**
 * Walks `doc.body` in document order, isolating raw `@@ ... @@` free blocks with priority
 * (including `<br>`-separated lines and nested containers) while preserving legacy
 * `h1..h6, p, li` extraction everywhere else.
 */
function tokenizeDocumentBlocks(body) {
  const ownerDoc = body.ownerDocument;
  const tokens = [];
  let freeBuffer = null;

  const closeFreeBlock = () => {
    if (freeBuffer) {
      tokens.push({ kind: 'freeBlock', nodes: freeBuffer });
      freeBuffer = null;
    }
  };

  const processBrSplitParagraph = (el) => {
    const tag = DIRECT_PARAGRAPH_TAGS.has(el.nodeName) ? el.nodeName : 'P';
    const lines = splitElementByBrLines(el, ownerDoc);
    let normalLines = [];
    let freeLines = [];

    const flushNormalLines = () => {
      if (normalLines.length === 0) return;
      const node = buildParagraphFromLines(normalLines, tag, ownerDoc);
      if (node) tokens.push({ kind: 'paragraph', node });
      normalLines = [];
    };

    const flushFreeLines = () => {
      if (freeLines.length === 0 || freeBuffer === null) return;
      const node = buildParagraphFromLines(freeLines, tag, ownerDoc);
      if (node && hasMeaningfulFreeNode(node)) freeBuffer.push(node);
      freeLines = [];
    };

    for (const frag of lines) {
      const lineText = cleanScriptText(frag.textContent);

      if (freeBuffer === null) {
        if (lineText.trimStart().startsWith('@@')) {
          flushNormalLines();
          freeBuffer = [];
          const temp = ownerDoc.createElement(tag.toLowerCase());
          temp.appendChild(frag);
          stripLeadingFreeMarker(temp);
          const afterOpen = cleanScriptText(temp.textContent);
          if (afterOpen.trimEnd().endsWith('@@')) {
            stripTrailingFreeMarker(temp);
            if (hasMeaningfulFreeNode(temp)) freeBuffer.push(temp);
            closeFreeBlock();
          } else if (hasMeaningfulFreeNode(temp)) {
            const cleanFrag = ownerDoc.createDocumentFragment();
            while (temp.firstChild) cleanFrag.appendChild(temp.firstChild);
            freeLines.push(cleanFrag);
          }
        } else {
          normalLines.push(frag);
        }
      } else {
        if (lineText.trim() === '@@') {
          flushFreeLines();
          closeFreeBlock();
        } else if (lineText.trimEnd().endsWith('@@')) {
          const temp = ownerDoc.createElement(tag.toLowerCase());
          temp.appendChild(frag);
          stripTrailingFreeMarker(temp);
          if (hasMeaningfulFreeNode(temp)) {
            const cleanFrag = ownerDoc.createDocumentFragment();
            while (temp.firstChild) cleanFrag.appendChild(temp.firstChild);
            freeLines.push(cleanFrag);
          }
          flushFreeLines();
          closeFreeBlock();
        } else {
          freeLines.push(frag);
        }
      }
    }

    flushNormalLines();
    flushFreeLines();
  };

  const processParagraphNode = (el) => {
    const cleaned = cleanScriptText(el.textContent);

    if (cleaned.includes('@@') && el.querySelector && el.querySelector('br')) {
      processBrSplitParagraph(el);
      return;
    }

    if (freeBuffer !== null) {
      if (cleaned.trim() === '@@') {
        closeFreeBlock();
        return;
      }
      if (cleaned.trimEnd().endsWith('@@')) {
        const clone = el.cloneNode(true);
        stripTrailingFreeMarker(clone);
        if (hasMeaningfulFreeNode(clone)) {
          freeBuffer.push(clone);
        }
        closeFreeBlock();
        return;
      }
      freeBuffer.push(el.cloneNode(true));
      return;
    }

    if (cleaned.trimStart().startsWith('@@')) {
      freeBuffer = [];
      const clone = el.cloneNode(true);
      stripLeadingFreeMarker(clone);
      const afterOpen = cleanScriptText(clone.textContent);
      if (afterOpen.trimEnd().endsWith('@@')) {
        stripTrailingFreeMarker(clone);
        if (hasMeaningfulFreeNode(clone)) {
          freeBuffer.push(clone);
        }
        closeFreeBlock();
      } else if (hasMeaningfulFreeNode(clone)) {
        freeBuffer.push(clone);
      }
      return;
    }

    tokens.push({ kind: 'paragraph', node: el });
  };

  const processElement = (el) => {
    if (freeBuffer !== null) {
      const cleaned = cleanScriptText(el.textContent);
      if (DIRECT_PARAGRAPH_TAGS.has(el.nodeName) && cleaned.includes('@@') && el.querySelector && el.querySelector('br')) {
        processBrSplitParagraph(el);
        return;
      }
      if (cleaned.trim() === '@@') {
        closeFreeBlock();
        return;
      }
      if (cleaned.trimEnd().endsWith('@@')) {
        const clone = el.cloneNode(true);
        stripTrailingFreeMarker(clone);
        if (hasMeaningfulFreeNode(clone)) {
          freeBuffer.push(clone);
        }
        closeFreeBlock();
        return;
      }
      freeBuffer.push(el.cloneNode(true));
      return;
    }

    if (DIRECT_PARAGRAPH_TAGS.has(el.nodeName)) {
      processParagraphNode(el);
      return;
    }

    if (FREE_BLOCK_CONTAINER_WRAPPER_TAGS.has(el.nodeName)) {
      Array.from(el.children).forEach(processElement);
      return;
    }

    const nestedParagraphs = Array.from(el.querySelectorAll(PARAGRAPH_SELECTOR));
    nestedParagraphs.forEach(processParagraphNode);
  };

  Array.from(body.children).forEach(processElement);
  closeFreeBlock();
  return tokens;
}

/**
 * Splits a block element's children into logical lines separated by `<br>` (including `<br>` nested inside inline tags).
 */
function splitElementByBrLines(el, ownerDoc) {
  const lines = [ownerDoc.createDocumentFragment()];

  const walk = (node, tagStack) => {
    if (node.nodeType === 3) {
      let target = lines[lines.length - 1];
      for (const tag of tagStack) {
        const wrapper = ownerDoc.createElement(tag);
        target.appendChild(wrapper);
        target = wrapper;
      }
      target.appendChild(ownerDoc.createTextNode(node.textContent));
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.nodeName === 'BR') {
      lines.push(ownerDoc.createDocumentFragment());
      return;
    }
    const nextStack = FREE_BLOCK_ALLOWED_TAGS.has(node.nodeName)
      ? [...tagStack, node.nodeName.toLowerCase()]
      : tagStack;
    node.childNodes.forEach(child => walk(child, nextStack));
  };

  el.childNodes.forEach(child => walk(child, []));
  return lines;
}

function buildParagraphFromLines(lines, tagName, ownerDoc) {
  const nonEmpty = lines.filter((frag, idx) => {
    const hasText = cleanScriptText(frag.textContent).trim().length > 0;
    return hasText || (idx > 0 && idx < lines.length - 1);
  });
  while (nonEmpty.length > 0 && cleanScriptText(nonEmpty[0].textContent).trim().length === 0) {
    nonEmpty.shift();
  }
  while (nonEmpty.length > 0 && cleanScriptText(nonEmpty[nonEmpty.length - 1].textContent).trim().length === 0) {
    nonEmpty.pop();
  }
  if (nonEmpty.length === 0) return null;

  const wrapper = ownerDoc.createElement(tagName.toLowerCase());
  nonEmpty.forEach((frag, idx) => {
    if (idx > 0) wrapper.appendChild(ownerDoc.createElement('br'));
    wrapper.appendChild(frag);
  });
  return wrapper;
}

/**
 * Splits raw free-block nodes at the first internal separator (`<hr>`, standalone `---` block,
 * or `---` line separated by `<br>`). Subsequent separators stay inside the collapsible body.
 */
function splitFreeBlockNodes(nodes, ownerDoc) {
  const headerNodes = [];
  const bodyNodes = [];
  let separatorFound = false;

  for (const node of nodes) {
    if (separatorFound) {
      bodyNodes.push(node);
      continue;
    }

    if (node.nodeName === 'HR') {
      separatorFound = true;
      continue;
    }

    if (DIRECT_PARAGRAPH_TAGS.has(node.nodeName) || node.nodeName === 'DIV') {
      const trimmed = cleanScriptText(node.textContent).trim();
      if (FREE_BLOCK_SEPARATOR_LINE_REGEX.test(trimmed)) {
        separatorFound = true;
        continue;
      }

      if (node.querySelector && node.querySelector('br')) {
        const lines = splitElementByBrLines(node, ownerDoc);
        const sepIdx = lines.findIndex(frag =>
          FREE_BLOCK_SEPARATOR_LINE_REGEX.test(cleanScriptText(frag.textContent).trim())
        );
        if (sepIdx !== -1) {
          separatorFound = true;
          const tag = DIRECT_PARAGRAPH_TAGS.has(node.nodeName) ? node.nodeName : 'P';
          const beforeNode = buildParagraphFromLines(lines.slice(0, sepIdx), tag, ownerDoc);
          const afterNode = buildParagraphFromLines(lines.slice(sepIdx + 1), tag, ownerDoc);
          if (beforeNode) headerNodes.push(beforeNode);
          if (afterNode) bodyNodes.push(afterNode);
          continue;
        }
      }
    }

    headerNodes.push(node);
  }

  return { headerNodes, bodyNodes, separatorFound };
}

function sanitizeFreeNode(node, ownerDoc) {
  if (node.nodeType === 3) {
    const cleaned = cleanScriptText(node.textContent);
    return cleaned.length > 0 ? ownerDoc.createTextNode(cleaned) : null;
  }
  if (node.nodeType !== 1) return null;
  if (FREE_BLOCK_DROPPED_TAGS.has(node.nodeName)) return null;

  if (FREE_BLOCK_ALLOWED_TAGS.has(node.nodeName)) {
    const el = ownerDoc.createElement(node.nodeName.toLowerCase());
    node.childNodes.forEach(child => {
      const cleanChild = sanitizeFreeNode(child, ownerDoc);
      if (cleanChild) el.appendChild(cleanChild);
    });
    return el;
  }

  const frag = ownerDoc.createDocumentFragment();
  node.childNodes.forEach(child => {
    const cleanChild = sanitizeFreeNode(child, ownerDoc);
    if (cleanChild) frag.appendChild(cleanChild);
  });
  return frag;
}

function serializeSanitizedNodes(nodes, ownerDoc) {
  const container = ownerDoc.createElement('div');
  nodes.forEach(node => {
    const clean = sanitizeFreeNode(node, ownerDoc);
    if (clean) container.appendChild(clean);
  });
  const hasVisibleContent = cleanScriptText(container.textContent).trim().length > 0 || Boolean(container.querySelector('hr'));
  return {
    html: hasVisibleContent ? container.innerHTML.trim() : '',
    text: cleanScriptText(container.textContent).trim()
  };
}

function buildFreeBlockElement(rawNodes, ownerDoc) {
  const { headerNodes, bodyNodes } = splitFreeBlockNodes(rawNodes, ownerDoc);
  const header = serializeSanitizedNodes(headerNodes, ownerDoc);
  const body = serializeSanitizedNodes(bodyNodes, ownerDoc);

  if (!header.html && !body.html) return null;

  const headerHtml = header.html || '<p>Note</p>';
  const summaryText = header.text || 'Note';

  return {
    type: 'event',
    text: summaryText,
    isFreeBlock: true,
    headerHtml,
    bodyHtml: body.html,
    isExpanded: false
  };
}

const KNOWN_LANG_CODES = new Set([
  'fr', 'en', 'es', 'it', 'de', 'pt', 'nl', 'ru', 'pl', 'sv', 'no', 'da', 'fi',
  'cs', 'sk', 'hu', 'ro', 'el', 'tr', 'ar', 'he', 'zh', 'ja', 'ko', 'hi', 'uk',
  'ca', 'eu', 'ga', 'la'
]);
const INLINE_LANG_TAG_REGEX = /\[(\/)?([a-z]{2}(?:-[a-zA-Z]{2})?)\]/g;

function normalizeLangTag(rawTag) {
  const [base, region] = rawTag.split('-');
  const lowerBase = base.toLowerCase();
  if (!KNOWN_LANG_CODES.has(lowerBase)) return null;
  return region ? `${lowerBase}-${region.toUpperCase()}` : lowerBase;
}

/**
 * Strips inline `[en]...[/en]` language tags from spoken replique parts and annotates
 * each spoken segment with its active `lang` (null = default voice).
 * Preserves didascalie parts untouched and carries `activeLang` across paragraphs of the same character.
 */
function applyInlineLanguageTags(parts, initialLang = null) {
  let activeLang = initialLang;
  const out = [];

  for (const part of parts) {
    if (part.type !== 'text') {
      out.push(part);
      continue;
    }

    const text = part.content;
    INLINE_LANG_TAG_REGEX.lastIndex = 0;
    let lastIdx = 0;
    let match;

    while ((match = INLINE_LANG_TAG_REGEX.exec(text)) !== null) {
      const isClosing = Boolean(match[1]);
      const normalized = normalizeLangTag(match[2]);
      if (!normalized) continue;

      const isValidClose = isClosing && activeLang !== null && getBaseLang(normalized) === getBaseLang(activeLang);
      const isValidOpen = !isClosing;
      if (!isValidOpen && !isValidClose) continue;

      const before = text.slice(lastIdx, match.index);
      if (before.length > 0) {
        out.push(activeLang ? { type: 'text', content: before, lang: activeLang } : { type: 'text', content: before });
      }

      activeLang = isValidClose ? null : normalized;
      lastIdx = match.index + match[0].length;
    }

    const tail = text.slice(lastIdx);
    if (tail.length > 0) {
      out.push(activeLang ? { type: 'text', content: tail, lang: activeLang } : { type: 'text', content: tail });
    }
  }

  return { parts: out, activeLang };
}

function parseHtmlIntoScript(htmlContent) {
  const elementsList = [];
  const charactersSet = new Set();
  const navigationPoints = [];
  let currentCharacter = null;
  let currentCharacterRoles = [];
  let activeRepliqueLang = null;
  let currentActTitle = "";
  let currentActIndex = 0;
  let currentActRoman = "";
  let repliqueId = 0;
  let firstSectionFound = false;

  const doc = new DOMParser().parseFromString(htmlContent, 'text/html');
  const tokens = tokenizeDocumentBlocks(doc.body);

  tokens.forEach((token) => {
    if (token.kind === 'freeBlock') {
      const freeBlockEl = buildFreeBlockElement(token.nodes, doc);
      if (freeBlockEl) {
        elementsList.push(freeBlockEl);
      }
      return;
    }

    const p = token.node;
    let text = cleanScriptText(p.textContent).trim();
    if (!text) return;

    const isEvent = text.startsWith('@');
    const runs = isEvent ? [] : collectStyledRuns(p);
    const rawTextWithBreaks = isEvent ? text : runs.map(r => r.content).join('');
    const firstLineUpper = rawTextWithBreaks.trim().split(/\r?\n/)[0].trim().toUpperCase();

    const hasDoubleHash = text.startsWith('##');
    const hasSingleHash = text.startsWith('#') && !hasDoubleHash;
    const isHeading = /^H[1-6]$/.test(p.nodeName);
    const isSceneKeyword = matchesSectionKeyword(firstLineUpper, SCENE_KEYWORD_REGEX);
    const isActKeyword = matchesSectionKeyword(text, ACT_KEYWORD_REGEX);

    // Explicit markdown prefixes (# = act, ## = scene) take priority over H1-H6 tags and keywords; @ events never match
    const isAct = !isEvent && (
      hasSingleHash || (
        !hasDoubleHash && (
          p.nodeName === 'H1' ||
          (p.nodeName === 'H2' && H2_ACTE_WORD_REGEX.test(text) && !isSceneKeyword) ||
          isActKeyword
        )
      )
    );

    const isScene = !isEvent && (
      hasDoubleHash || (
        !isAct && (
          isHeading ||
          isSceneKeyword
        )
      )
    );

    const boldEl = p.querySelector('strong, b');
    const isItalicOnly = !isEvent && isStandaloneDidascalie(runs, boldEl);

    let isCharacter = false;
    let charName = "";
    let charRoles = [];
    let charHasAlias = false;
    let charDirections = "";

    if (firstSectionFound && !isEvent && !isItalicOnly && boldEl && text.length < 500) {
      const { maskedRuns, maskedText, aliases, hasMalformedAlias } = maskAliasBlocksInRuns(runs);
      const visibleLength = maskedText.replace(ALIAS_PLACEHOLDER_REGEX, '').replace(/\s{2,}/g, ' ').trim().length;

      if (!hasMalformedAlias && visibleLength < 100) {
        const pParts = extractCharacterPartsFromRuns(maskedRuns, maskedText);
        const resolved = resolveCharacterAliases(pParts.name, pParts.directions, aliases);
        const nameCandidate = resolved.displayName.trim();

        // Candidate must be non-empty and in uppercase (has capital letters, no lowercase letters)
        const isCandidateUppercase = nameCandidate.length >= 2 &&
          nameCandidate === nameCandidate.toUpperCase() &&
          /[A-ZÀ-ÖØ-ßŒ]/.test(nameCandidate);

        if (isCandidateUppercase && resolved.roles.length > 0) {
          const boldText = maskedRuns
            .filter(r => r.isBold)
            .map(r => r.content)
            .join('')
            .replace(ALIAS_PLACEHOLDER_REGEX, '')
            .replace(/\s{2,}/g, ' ')
            .trim();
          const lowerBold = boldText.toLowerCase();
          const lowerName = nameCandidate.toLowerCase();

          // Ensure the candidate name overlaps or each '+' term is covered by bold formatting
          const boldCoversTerms = nameCandidate.includes('+') &&
            nameCandidate.split('+').every(term => {
              const t = term.trim().toLowerCase();
              return t.length > 0 && lowerBold.includes(t);
            });

          if (boldText && (lowerBold.includes(lowerName) || lowerName.includes(lowerBold) || boldCoversTerms)) {
            isCharacter = true;
            charName = nameCandidate;
            charRoles = resolved.roles;
            charHasAlias = resolved.hasAlias;
            charDirections = resolved.directions;
          }
        }
      }
    }

    if (isAct) {
      firstSectionFound = true;
      currentActTitle = text.replace(/^#\s*/, '');
      currentActIndex++;
      currentActRoman = toRoman(currentActIndex);
      elementsList.push({ type: 'act', text: currentActTitle });
      navigationPoints.push({
        displayTitle: currentActTitle,
        actRoman: currentActRoman,
        type: 'act',
        elementIndex: elementsList.length - 1,
        characters: []
      });
      currentCharacter = null;
      currentCharacterRoles = [];
      activeRepliqueLang = null;
    }
    else if (isScene) {
      firstSectionFound = true;
      const { title: sceneTitle, subtitle: sceneSubtitle } = splitSceneTitleAndSubtitle(rawTextWithBreaks);
      elementsList.push({ type: 'scene', text: sceneTitle, subtitle: sceneSubtitle });
      navigationPoints.push({
        displayTitle: sceneTitle,
        subtitle: sceneSubtitle,
        type: 'scene',
        parentAct: currentActTitle,
        parentActRoman: currentActRoman,
        elementIndex: elementsList.length - 1,
        characters: []
      });
      currentCharacter = null;
      currentCharacterRoles = [];
      activeRepliqueLang = null;
    }
    else if (isEvent) {
      const eventText = text.replace(/^@\s*/, '').trim();
      if (eventText) {
        elementsList.push({ type: 'event', text: eventText });
      }
    }
    else if (!firstSectionFound) {
      elementsList.push({ type: 'title', text: text });
    }
    else if (isCharacter) {
      currentCharacter = charName;
      currentCharacterRoles = charRoles;
      activeRepliqueLang = null;
      charRoles.forEach(role => charactersSet.add(role));
      elementsList.push({
        type: 'character',
        text: charName,
        roles: charRoles,
        hasAlias: charHasAlias,
        directions: charDirections
      });
    }
    else if (isItalicOnly) {
      elementsList.push({ type: 'didascalie', text: text });
    }
    else if (currentCharacter) {
      const rawParts = normalizeRepliqueParts(runs);
      const baseParts = rawParts.length > 0 ? rawParts : [{ type: 'text', content: text }];
      const { parts, activeLang } = applyInlineLanguageTags(baseParts, activeRepliqueLang);
      activeRepliqueLang = activeLang;

      const hasVisiblePart = parts.some(p => p.content.trim().length > 0);
      if (hasVisiblePart) {
        elementsList.push({
          type: 'replique',
          character: currentCharacter,
          characterRoles: currentCharacterRoles,
          parts: parts,
          repliqueId: repliqueId++
        });
      }
    }
    else {
      // Non-italic or mixed-format text between a section header and the first character
      const parts = normalizeRepliqueParts(runs);
      elementsList.push({
        type: 'note',
        text: text,
        parts: parts.length > 0 ? parts : [{ type: 'text', content: text }]
      });
    }
  });

  let currentNavPoint = null;
  elementsList.forEach((el, index) => {
    if (el.type === 'act' || el.type === 'scene') {
      currentNavPoint = navigationPoints.find(n => n.elementIndex === index);
    } else if (el.type === 'character' && currentNavPoint) {
      const elRoles = Array.isArray(el.roles) && el.roles.length > 0
        ? el.roles
        : el.text.split('+').map(p => p.trim()).filter(Boolean);
      elRoles.forEach(role => {
        if (role && !currentNavPoint.characters.includes(role)) {
          currentNavPoint.characters.push(role);
        }
      });
    }
  });

  return {
    elementsList,
    characters: Array.from(charactersSet),
    navigationPoints
  };
}

export function parseScriptFromHtml(htmlContent) {
  clearPlaybackTimers();
  cancelSpeech();
  pendingTtsDelayMs = 0;
  if (state.isPlaying) {
    state.isPlaying = false;
    state.ttsEnabled = state.prePlayTtsEnabled;
    hooks.onPlayStateChange();
  }
  state.lastSpokenBlockIndex = -1;

  let parsed = parseHtmlIntoScript(htmlContent);

  // Automatic 2nd-pass fallback for classic / Gutenberg / Wikisource inline theater scripts
  if (parsed.characters.length === 0 && parsed.navigationPoints.length > 0) {
    const normalized = normalizeClassicTheaterHtml(htmlContent);
    if (normalized.convertedCount > 0) {
      const fallbackParsed = parseHtmlIntoScript(normalized.html);
      if (fallbackParsed.characters.length > 0) {
        parsed = fallbackParsed;
      }
    }
  }

  state.elements = parsed.elementsList;
  state.characters = parsed.characters;
  state.scenes = parsed.navigationPoints;

  if (state.selectedRole && !state.characters.includes(state.selectedRole)) {
    state.selectedRole = '';
    writeStorage(SELECTED_ROLE_STORAGE_KEY, '');
  }
  if (!state.selectedRole && state.mode === 'initials') {
    state.mode = 'learning';
  }

  hooks.onStateChange(true); // populate
}

/**
 * Returns the initial focus index after loading a script, preferring the
 * saved/selected role's first spoken replica when present.
 */
export function getInitialFocusIndex() {
  const roleIdx = getFirstRoleReplicaIndex();
  if (roleIdx !== -1) return roleIdx;
  const firstIdx = state.elements.findIndex(
    (el, idx) => el.type === 'character' && hasSpokenText(idx)
  );
  return firstIdx !== -1 ? firstIdx : 0;
}

function getSystemLanguageTag() {
  if (typeof navigator === 'undefined') return 'fr-FR';
  return navigator.language || (Array.isArray(navigator.languages) && navigator.languages[0]) || 'fr-FR';
}

function getBaseLang(langTag) {
  if (!langTag) return '';
  return String(langTag).trim().replace(/_/g, '-').split('-')[0].toLowerCase();
}

function getLanguageDisplayName(baseLang, uiLang) {
  if (!baseLang) return 'Autre';
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const display = new Intl.DisplayNames([uiLang || 'fr'], { type: 'language' }).of(baseLang);
      if (display) {
        return display.charAt(0).toLocaleUpperCase(uiLang || 'fr') + display.slice(1);
      }
    }
  } catch {
    // Fallback to uppercase language code
  }
  return baseLang.toUpperCase();
}

/**
 * Returns available TTS voices grouped by language, with the system language first
 * and all other languages sorted alphabetically by localized display name.
 * @returns {Array<{ baseLang: string, label: string, isSystem: boolean, voices: Array<{ voice: SpeechSynthesisVoice, index: number }> }>}
 */
export function getGroupedVoices() {
  const sysTag = getSystemLanguageTag();
  const sysBase = getBaseLang(sysTag);
  const groupsMap = new Map();

  state.voices.forEach((voice, index) => {
    const baseLang = getBaseLang(voice.lang) || 'other';
    if (!groupsMap.has(baseLang)) {
      groupsMap.set(baseLang, {
        baseLang,
        label: getLanguageDisplayName(baseLang, sysTag),
        isSystem: baseLang === sysBase,
        voices: []
      });
    }
    groupsMap.get(baseLang).voices.push({ voice, index });
  });

  return Array.from(groupsMap.values()).sort((a, b) => {
    if (a.isSystem !== b.isSystem) return a.isSystem ? -1 : 1;
    return a.label.localeCompare(b.label, sysTag);
  });
}

function selectBestVoiceForLang(langTag, voicesList = state.voices) {
  if (!langTag || !Array.isArray(voicesList) || voicesList.length === 0) return null;
  const targetTag = String(langTag).replace(/_/g, '-').toLowerCase();
  const targetBase = getBaseLang(targetTag);
  const matching = voicesList.filter(o => getBaseLang(o.lang) === targetBase);
  if (matching.length === 0) return null;

  const isPreferredName = (name) => /Google|Thomas|Amelie|Samantha|Natural/i.test(name || '');
  return (
    matching.find(o => isPreferredName(o.name) && (o.lang || '').replace(/_/g, '-').toLowerCase() === targetTag) ||
    matching.find(o => isPreferredName(o.name)) ||
    matching.find(o => o.default && (o.lang || '').replace(/_/g, '-').toLowerCase() === targetTag) ||
    matching.find(o => (o.lang || '').replace(/_/g, '-').toLowerCase() === targetTag) ||
    matching.find(o => o.default) ||
    matching[0]
  );
}

export function loadVoices() {
  const rawVoices = window.speechSynthesis.getVoices();
  if (rawVoices.length === 0) return;

  const sysTag = getSystemLanguageTag().replace(/_/g, '-').toLowerCase();
  const sysBase = getBaseLang(sysTag);

  state.voices = rawVoices.slice().sort((a, b) => {
    const aLang = (a.lang || '').replace(/_/g, '-').toLowerCase();
    const bLang = (b.lang || '').replace(/_/g, '-').toLowerCase();
    const aSys = getBaseLang(aLang) === sysBase;
    const bSys = getBaseLang(bLang) === sysBase;
    if (aSys !== bSys) return aSys ? -1 : 1;
    if (aSys && bSys) {
      const aExact = aLang === sysTag;
      const bExact = bLang === sysTag;
      if (aExact !== bExact) return aExact ? -1 : 1;
    }
    if (aLang !== bLang) return aLang.localeCompare(bLang);
    return (a.name || '').localeCompare(b.name || '');
  });

  if (state.voices.length > 0) {
    const savedVoiceId = readStorage(SELECTED_VOICE_STORAGE_KEY);
    const savedIdx = savedVoiceId
      ? state.voices.findIndex(o => (o.voiceURI && o.voiceURI === savedVoiceId) || o.name === savedVoiceId)
      : -1;
    if (savedIdx !== -1) {
      state.selectedVoice = state.voices[savedIdx];
    } else {
      state.selectedVoice =
        selectBestVoiceForLang(sysTag, state.voices) ||
        state.voices.find(o => o.default) ||
        state.voices[0];
    }
  }

  hooks.onVoicesLoaded();
}

const HAS_TERMINAL_PUNCT = /[.,;:!?…—\-][\s"»”’)\]]*$/;

function appendPauseIfMissing(segment, pauseMark) {
  const trimmed = segment.trim();
  if (!trimmed) return '';
  return HAS_TERMINAL_PUNCT.test(trimmed) ? trimmed : `${trimmed}${pauseMark}`;
}

function formatRepliqueForTts(parts) {
  const spokenChunks = [];
  let hasInlineBreak = false;

  for (const part of parts) {
    if (part.type !== 'text') {
      if (spokenChunks.length > 0) hasInlineBreak = true;
      continue;
    }

    const partLang = part.lang || null;
    const lines = part.content.split(/\n+/);
    for (let l = 0; l < lines.length; l++) {
      const lineTrimmed = lines[l].trim();
      if (!lineTrimmed) {
        if (l > 0 && spokenChunks.length > 0) hasInlineBreak = true;
        continue;
      }

      // Insert a soft comma pause at <br> line breaks or across inline didascalies
      if (spokenChunks.length > 0 && (hasInlineBreak || l > 0)) {
        const lastIdx = spokenChunks.length - 1;
        spokenChunks[lastIdx].text = appendPauseIfMissing(spokenChunks[lastIdx].text, ',');
      }
      spokenChunks.push({ text: lineTrimmed, lang: partLang });
      hasInlineBreak = false;
    }
  }

  if (spokenChunks.length === 0) return { ttsText: '', wordCount: 0, segments: [] };

  // End each <p> replique with a period pause if no punctuation is already present
  const lastChunk = spokenChunks[spokenChunks.length - 1];
  lastChunk.text = appendPauseIfMissing(lastChunk.text, '.');

  const segments = [];
  for (const chunk of spokenChunks) {
    const prev = segments[segments.length - 1];
    if (prev && prev.lang === chunk.lang) {
      prev.text += ' ' + chunk.text;
    } else {
      segments.push({ text: chunk.text, lang: chunk.lang });
    }
  }

  const ttsText = segments.map(s => s.text).join(' ');
  const wordCount = ttsText.split(/\s+/).filter(w => w.length > 0).length;
  return { ttsText, wordCount, segments };
}

export function getCharacterSpeechData(charIndex) {
  let fullText = "";
  let wordCount = 0;
  const segments = [];
  for (let j = charIndex + 1; j < state.elements.length; j++) {
    let el = state.elements[j];
    if (el.type === 'character' || el.type === 'scene' || el.type === 'act') break;
    if (el.type === 'replique') {
      const { ttsText, wordCount: lineWords, segments: lineSegments } = formatRepliqueForTts(el.parts);
      if (ttsText.length > 0) {
        fullText += ttsText + " ";
        wordCount += lineWords;
        for (const seg of lineSegments) {
          const prev = segments[segments.length - 1];
          if (prev && prev.lang === seg.lang) {
            prev.text += ' ' + seg.text;
          } else {
            segments.push({ text: seg.text, lang: seg.lang });
          }
        }
      }
    }
  }
  return { fullText, wordCount, segments };
}

function getNextSpokenCharacterIndex(fromIndex) {
  for (let i = fromIndex + 1; i < state.elements.length; i++) {
    if (state.elements[i].type === 'character' && hasSpokenText(i)) {
      return i;
    }
  }
  return -1;
}

function getSkippedSpeechStats(fromIndex, toIndex) {
  const lo = Math.min(fromIndex, toIndex);
  const hi = Math.max(fromIndex, toIndex);
  let blockCount = 0;
  let wordCount = 0;
  for (let i = lo + 1; i < hi; i++) {
    if (state.elements[i].type === 'character' && hasSpokenText(i)) {
      blockCount++;
      wordCount += getCharacterSpeechData(i).wordCount;
    }
  }
  return { blockCount, wordCount };
}

function findRoleReplicaIndex(fromIndex, direction) {
  if (!state.selectedRole) return -1;
  for (let i = fromIndex + direction; i >= 0 && i < state.elements.length; i += direction) {
    if (state.elements[i].type === 'character' && matchesSelectedRole(state.elements[i]) && hasSpokenText(i)) {
      return i;
    }
  }
  return -1;
}

function getCueLandingIndexForRoleReplica(roleIdx, minIndexExclusive = -1) {
  let targetIdx = roleIdx;
  let charactersFound = 0;
  for (let i = roleIdx - 1; i > minIndexExclusive; i--) {
    const el = state.elements[i];
    if (el.type === 'character' && hasSpokenText(i)) {
      if (matchesSelectedRole(el)) break;
      charactersFound++;
      targetIdx = i;

      if (charactersFound === 1) {
        const { wordCount } = getCharacterSpeechData(i);
        if (wordCount >= SMART_SKIP_CUE_WORDS) break;
      } else if (charactersFound === 2) {
        break;
      }
    }
  }
  return targetIdx;
}

function clearPlaybackTimers() {
  clearTimeout(silenceTimeout);
  clearInterval(silenceInterval);
  clearTimeout(ttsDelayTimeout);
  state.isSilencing = false;
}

function getSmartSkipCueWordLimit(charIndex) {
  if (!state.smartSkip || !state.isPlaying || !state.selectedRole) return 0;
  const el = state.elements[charIndex];
  if (!el || el.type !== 'character' || matchesSelectedRole(el)) return 0;

  let nextRoleIdx = -1;
  for (let i = charIndex + 1; i < state.elements.length; i++) {
    if (state.elements[i].type === 'character' && matchesSelectedRole(state.elements[i]) && hasSpokenText(i)) {
      nextRoleIdx = i;
      break;
    }
  }
  if (nextRoleIdx === -1) return 0;

  let blocksBeforeRole = 0;
  let firstCueWords = 0;
  for (let i = nextRoleIdx - 1; i >= charIndex; i--) {
    if (state.elements[i].type === 'character' && hasSpokenText(i)) {
      blocksBeforeRole++;
      if (blocksBeforeRole === 1) {
        firstCueWords = getCharacterSpeechData(i).wordCount;
        if (i === charIndex) return SMART_SKIP_CUE_WORDS;
        if (firstCueWords >= SMART_SKIP_CUE_WORDS) return 0;
      } else if (blocksBeforeRole === 2) {
        if (i === charIndex) return Math.max(1, SMART_SKIP_CUE_WORDS - firstCueWords);
        return 0;
      }
    }
  }
  return 0;
}

function triggerSmartSkipFeedback(fromIndex, toIndex, includeFrom = false) {
  const { blockCount, wordCount } = getSkippedSpeechStats(
    includeFrom ? fromIndex - 1 : fromIndex,
    toIndex
  );
  const isSignificantJump =
    blockCount >= SMART_SKIP_SFX_MIN_BLOCKS ||
    (blockCount >= 1 && wordCount >= SMART_SKIP_SFX_MIN_WORDS);
  if (!isSignificantJump) {
    pendingTtsDelayMs = 0;
    return;
  }
  const hookResult = hooks.onSmartSkipJump(blockCount);
  if (typeof hookResult === 'number' && hookResult > 0) {
    pendingTtsDelayMs = hookResult;
  } else if (hookResult) {
    pendingTtsDelayMs = SMART_SKIP_SFX_DELAY_MS;
  } else {
    pendingTtsDelayMs = 0;
  }
}

export function getSmartSkipTarget(currentIndex) {
  if (!state.smartSkip || !state.selectedRole) return -1;
  const nextRoleIdx = findRoleReplicaIndex(currentIndex, 1);
  if (nextRoleIdx === -1) return -1;
  return getCueLandingIndexForRoleReplica(nextRoleIdx, currentIndex);
}

/**
 * Navigates to the previous (-1) or next (+1) replica of the selected role.
 * When Play + Smart Jump are active, lands ~20 words before the target replica.
 */
export function stepRoleReplica(direction) {
  if (!state.selectedRole || (direction !== 1 && direction !== -1)) return false;

  const isSmartPlay = state.isPlaying && state.smartSkip;
  let targetIdx = -1;

  if (!isSmartPlay) {
    targetIdx = findRoleReplicaIndex(state.currentElementIndex, direction);
  } else if (direction === 1) {
    const nextRoleIdx = findRoleReplicaIndex(state.currentElementIndex, 1);
    if (nextRoleIdx !== -1) {
      targetIdx = getCueLandingIndexForRoleReplica(nextRoleIdx);
      if (targetIdx <= state.currentElementIndex) {
        targetIdx = nextRoleIdx;
      }
    }
  } else {
    const prevRoleIdx = findRoleReplicaIndex(state.currentElementIndex, -1);
    if (prevRoleIdx !== -1) {
      targetIdx = getCueLandingIndexForRoleReplica(prevRoleIdx);
    }
  }

  if (targetIdx === -1 || targetIdx === state.currentElementIndex) return false;

  clearPlaybackTimers();
  cancelSpeech();
  if (isSmartPlay) {
    triggerSmartSkipFeedback(state.currentElementIndex, targetIdx);
  } else {
    pendingTtsDelayMs = 0;
  }
  state.currentElementIndex = targetIdx;
  state.lastSpokenBlockIndex = -1;
  hooks.onStateChange(false);
  return true;
}

/**
 * Focuses a clicked/tapped replica block. In Play + Smart Jump mode, clicking
 * another character's block before the 20-word cue zone accelerates to that cue.
 */
export function selectReplicaBlock(charIndex) {
  if (charIndex < 0 || charIndex >= state.elements.length) return;

  const clickedEl = state.elements[charIndex];
  const isSmartPlay = state.isPlaying && state.smartSkip && state.selectedRole;
  let targetIdx = charIndex;
  let didAccelerate = false;

  if (isSmartPlay && clickedEl?.type === 'character' && !matchesSelectedRole(clickedEl)) {
    const nextRoleIdx = findRoleReplicaIndex(charIndex, 1);
    if (nextRoleIdx !== -1) {
      const cueIdx = getCueLandingIndexForRoleReplica(nextRoleIdx, charIndex - 1);
      if (charIndex < cueIdx) {
        targetIdx = cueIdx;
        didAccelerate = true;
      }
    }
  }

  clearPlaybackTimers();
  cancelSpeech();
  if (didAccelerate) {
    triggerSmartSkipFeedback(charIndex, targetIdx, true);
  } else {
    pendingTtsDelayMs = 0;
  }
  state.currentElementIndex = targetIdx;
  state.lastSpokenBlockIndex = -1;
  hooks.onStateChange(false);
}

/**
 * Jumps playback/focus directly to an exact element index while clearing active playback timers and speech.
 * @param {number} index
 * @param {{ preventScroll?: boolean }} [options]
 * @returns {boolean}
 */
export function jumpToElement(index, { preventScroll = false } = {}) {
  if (index < 0 || index >= state.elements.length) return false;
  clearPlaybackTimers();
  cancelSpeech();
  pendingTtsDelayMs = 0;
  state.currentElementIndex = index;
  state.lastSpokenBlockIndex = -1;
  hooks.onStateChange(false, preventScroll);
  return true;
}

/**
 * Returns the first spoken replica index within a scene/act navigation point,
 * preferring the selected role's first replica when a role is active.
 * @param {{ elementIndex: number }} targetNav
 * @returns {number}
 */
export function getSceneFirstIndex(targetNav) {
  if (!targetNav) return 0;
  const nextSceneObj = state.scenes.find(s => s.elementIndex > targetNav.elementIndex);
  const endIndex = nextSceneObj ? nextSceneObj.elementIndex : state.elements.length;

  let firstCharIdx = -1;
  if (state.selectedRole) {
    firstCharIdx = state.elements.findIndex((el, idx) =>
      idx >= targetNav.elementIndex &&
      idx < endIndex &&
      el.type === 'character' &&
      matchesSelectedRole(el) &&
      hasSpokenText(idx)
    );
  }
  if (firstCharIdx === -1) {
    firstCharIdx = state.elements.findIndex((el, idx) =>
      idx >= targetNav.elementIndex &&
      idx < endIndex &&
      el.type === 'character' &&
      hasSpokenText(idx)
    );
  }
  return firstCharIdx !== -1 ? firstCharIdx : targetNav.elementIndex;
}

export function nextAutoStep() {
  if (!state.isPlaying) return;
  let nextIdx = -1;

  let targetIdx = getSmartSkipTarget(state.currentElementIndex);
  if (targetIdx !== -1 && state.currentElementIndex < targetIdx) {
    nextIdx = targetIdx;
  }

  if (nextIdx === -1) {
    nextIdx = getNextSpokenCharacterIndex(state.currentElementIndex);
  }

  if (nextIdx !== -1) {
    triggerSmartSkipFeedback(state.currentElementIndex, nextIdx);
    state.currentElementIndex = nextIdx;
    hooks.onStateChange(false);
  } else {
    stopPlay();
  }
}

export function stopPlay() {
  state.isPlaying = false;
  state.isSilencing = false;
  state.ttsEnabled = state.prePlayTtsEnabled;

  clearTimeout(silenceTimeout);
  clearInterval(silenceInterval);
  clearTimeout(ttsDelayTimeout);
  pendingTtsDelayMs = 0;
  cancelSpeech();
  hooks.onPlayStateChange();
  hooks.onStateChange(false, true); // true for preventScroll
}

export function togglePlay() {
  if (state.isPlaying) {
    stopPlay();
  } else {
    state.prePlayTtsEnabled = state.ttsEnabled;
    state.isPlaying = true;
    state.ttsEnabled = true;
    const alreadySpeakingCurrent = window.speechSynthesis.speaking && (state.lastSpokenBlockIndex === state.currentElementIndex);
    if (!alreadySpeakingCurrent) {
      state.lastSpokenBlockIndex = -1;
    }
    hooks.onPlayStateChange();
    hooks.onStateChange(false);
  }
}

export function toggleMasterTts() {
  if (state.isPlaying) return;
  state.ttsEnabled = !state.ttsEnabled;
  if (!state.ttsEnabled) {
    clearTimeout(ttsDelayTimeout);
    pendingTtsDelayMs = 0;
    cancelSpeech();
  } else {
    state.lastSpokenBlockIndex = -1;
  }
  hooks.onStateChange(false, true); // preventScroll
}

export function toggleSmartSkip() {
  state.smartSkip = !state.smartSkip;
  writeStorage(SMART_SKIP_STORAGE_KEY, state.smartSkip ? 'true' : 'false');

  if (state.smartSkip && state.isPlaying && state.selectedRole) {
    let targetIdx = getSmartSkipTarget(state.currentElementIndex);
    if (targetIdx !== -1 && state.currentElementIndex < targetIdx) {
      cancelSpeech();
      clearTimeout(silenceTimeout);
      clearInterval(silenceInterval);
      clearTimeout(ttsDelayTimeout);
      state.isSilencing = false;

      triggerSmartSkipFeedback(state.currentElementIndex, targetIdx);
      state.currentElementIndex = targetIdx;
      state.lastSpokenBlockIndex = -1;
      hooks.onStateChange(false, false);
      return;
    }
  }

  hooks.onStateChange(false, true);
}

export function handleSilence(text) {
  if (!state.isPlaying) return;
  state.isSilencing = true;
  const totalDuration = Math.max(1200, text.length * 65 * state.silenceMultiplier);
  let startTime = Date.now();
  hooks.onStateChange(false, true); // preventScroll

  clearInterval(silenceInterval);
  silenceInterval = setInterval(() => {
    const elapsed = Date.now() - startTime;
    state.silenceProgress = Math.min(100, (elapsed / totalDuration) * 100);
    hooks.onSilenceProgress();
    if (elapsed >= totalDuration) clearInterval(silenceInterval);
  }, 50);

  clearTimeout(silenceTimeout);
  silenceTimeout = setTimeout(() => {
    state.isSilencing = false;
    clearInterval(silenceInterval);
    nextAutoStep();
  }, totalDuration);
}

function getCueTailSegments(segments, maxWords) {
  if (!Array.isArray(segments) || segments.length === 0 || maxWords <= 0) return segments;
  let remaining = maxWords;
  const tail = [];

  for (let i = segments.length - 1; i >= 0 && remaining > 0; i--) {
    const seg = segments[i];
    const trimmed = seg.text.trim();
    if (!trimmed) continue;
    const words = trimmed.split(/\s+/);
    if (words.length <= remaining) {
      tail.push({ text: trimmed, lang: seg.lang });
      remaining -= words.length;
    } else {
      tail.push({ text: words.slice(-remaining).join(' '), lang: seg.lang });
      remaining = 0;
    }
  }

  return tail.reverse();
}

function resolveVoiceForLang(langTag) {
  if (!langTag) {
    return {
      voice: state.selectedVoice,
      lang: state.selectedVoice?.lang || getSystemLanguageTag()
    };
  }
  const matchedVoice = selectBestVoiceForLang(langTag, state.voices);
  if (matchedVoice) {
    return {
      voice: matchedVoice,
      lang: matchedVoice.lang || langTag
    };
  }
  return {
    voice: state.selectedVoice,
    lang: langTag
  };
}

function playVoiceSegments(segments) {
  const validSegments = (Array.isArray(segments) ? segments : [])
    .map(s => ({ text: (s?.text || '').trim(), lang: s?.lang || null }))
    .filter(s => s.text.length > 0);

  if (validSegments.length === 0) {
    if (state.isPlaying) nextAutoStep();
    return;
  }

  const token = ++activeUtteranceToken;

  const speakAt = (idx) => {
    if (token !== activeUtteranceToken) return;
    const seg = validSegments[idx];
    const utterance = new SpeechSynthesisUtterance(seg.text);
    const { voice, lang } = resolveVoiceForLang(seg.lang);
    if (voice) utterance.voice = voice;
    utterance.lang = lang;
    utterance.onend = () => {
      if (token !== activeUtteranceToken) return;
      if (idx + 1 < validSegments.length) {
        speakAt(idx + 1);
      } else if (state.isPlaying) {
        nextAutoStep();
      }
    };
    utterance.onerror = () => {
      // Ignore errors/cancellations so interrupted utterances never advance Play
    };
    window.speechSynthesis.speak(utterance);
  };

  speakAt(0);
}

export function speakCurrentBlock(force = false) {
  if (!state.ttsEnabled && !state.isPlaying) return;
  if (state.currentElementIndex === -1) return;

  const charElement = state.elements[state.currentElementIndex];
  if (charElement?.type !== 'character') return;

  if (!force && state.currentElementIndex === state.lastSpokenBlockIndex) return;

  clearTimeout(silenceTimeout);
  clearInterval(silenceInterval);
  clearTimeout(ttsDelayTimeout);
  state.isSilencing = false;

  const delayMs = pendingTtsDelayMs;
  pendingTtsDelayMs = 0;

  const isMyRole = matchesSelectedRole(charElement);
  const { fullText: fullTextToSpeak, segments } = getCharacterSpeechData(state.currentElementIndex);

  if (isLearningMode() && isMyRole) {
    cancelSpeech();
    state.lastSpokenBlockIndex = state.currentElementIndex;
    if (state.isPlaying) handleSilence(fullTextToSpeak);
    return;
  }

  if (fullTextToSpeak.trim()) {
    const cueWordLimit = getSmartSkipCueWordLimit(state.currentElementIndex);
    const segmentsToSpeak = cueWordLimit > 0 ? getCueTailSegments(segments, cueWordLimit) : segments;
    cancelSpeech();
    state.lastSpokenBlockIndex = state.currentElementIndex;
    if (delayMs > 0) {
      ttsDelayTimeout = setTimeout(() => {
        if (state.ttsEnabled || state.isPlaying) {
          playVoiceSegments(segmentsToSpeak);
        }
      }, delayMs);
    } else {
      playVoiceSegments(segmentsToSpeak);
    }
  } else if (state.isPlaying) {
    nextAutoStep();
  }
}
