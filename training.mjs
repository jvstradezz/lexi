// Pure question generation for LEXI. Questions are snapshots; source cards stay unchanged.
const asText = value => typeof value === 'string' ? value : '';
const alternatives = /[;|\n/]+/u;

/**
 * Match only orthographic variants of an explicitly entered answer. No edit distance,
 * translation API, or inferred synonyms. Preserve Russian й while ignoring stress.
 */
export function normalizeAnswer(value) {
  return asText(value).normalize('NFC').toLowerCase()
    .replace(/ё/gu, 'е')
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .replace(/[\u0300\u0301\u0340\u0341]/gu, '')
    .normalize('NFC')
    .replace(/[’‘ʼ＇]/gu, "'")
    .replace(/[\u2010-\u2015\u2212]/gu, '-')
    .replace(/\u00ad/gu, '')
    .replace(/^\s+|\s+$/gu, '')
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '')
    .replace(/\s*-\s*/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function variants(value) {
  const seen = new Set();
  return asText(value).split(alternatives).map(text => text.trim()).filter(text => {
    const key = normalizeAnswer(text);
    if (!/[\p{L}\p{N}]/u.test(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function synonymVariants(card) {
  const headwords = new Set(variants(card?.word).map(normalizeAnswer));
  const placeholder = /^(?:n\s+a|na|none|null|unknown|not (?:available|applicable)|no synonyms?|не указан|нет|без синонимов?)$/iu;
  // Do not mistake a split n/a placeholder for two alleged synonyms.
  if (/^\s*n\s*[./]\s*a\.?\s*$/iu.test(asText(card?.syn))) return [];
  return variants(card?.syn).filter(text => {
    const key = normalizeAnswer(text);
    return /\p{Script=Latin}/u.test(key) && !/\p{Script=Cyrillic}/u.test(key)
      && !headwords.has(key) && !placeholder.test(key);
  });
}

export function hasSynonym(card) {
  return synonymVariants(card).length > 0;
}

const collect = (index, key, item) => {
  if (index.has(key)) index.get(key).push(item);
  else index.set(key, [item]);
};

function prepareCard(card) {
  const words = variants(card?.word);
  const meanings = variants(card?.meaning);
  if (!words.length || !meanings.length) return null;
  return { card, words, meanings, synonyms: synonymVariants(card) };
}

function preparePool(pool) {
  const entries = Array.from(pool ?? [], prepareCard).filter(Boolean);
  const byEnglish = new Map(), byRussian = new Map(), byCard = new Map();
  for (const entry of entries) {
    for (const word of entry.words) collect(byEnglish, normalizeAnswer(word), entry);
    for (const word of entry.meanings) collect(byRussian, normalizeAnswer(word), entry);
    byCard.set(entry.card, entry);
  }
  return { entries, byEnglish, byRussian, byCard };
}

function randomInt(rng, upper) {
  const x = Number(rng());
  return Math.min(upper - 1, Math.max(0, Math.floor((Number.isFinite(x) ? x : 0) * upper)));
}

// Partial Fisher–Yates without copying a large vocabulary for each question.
function* randomOrder(items, rng) {
  const swaps = new Map();
  for (let i = items.length - 1; i >= 0; i--) {
    const j = randomInt(rng, i + 1);
    const picked = swaps.get(j) ?? j;
    swaps.set(j, swaps.get(i) ?? i);
    swaps.delete(i);
    yield items[picked];
  }
}

function sameCard(a, b) {
  return a === b || (a?.id != null && a.id === b?.id);
}

function synonymOptions(entry, prepared, accepted, rng) {
  const { card, words, meanings } = entry;
  const heads = new Set(words.map(normalizeAnswer));
  const glosses = new Set(meanings.map(normalizeAnswer));
  const occupied = new Set([...heads, ...accepted.map(normalizeAnswer)]);
  const related = new Set([
    ...Array.from(heads).flatMap(key => prepared.byEnglish.get(key) ?? []),
    ...Array.from(glosses).flatMap(key => prepared.byRussian.get(key) ?? []),
  ]);
  for (const other of related) {
    for (const text of [...other.words, ...other.synonyms]) occupied.add(normalizeAnswer(text));
  }
  const choices = [];
  for (const other of randomOrder(prepared.entries, rng)) {
    if (sameCard(card, other.card) || related.has(other) || !other.synonyms.length) continue;
    if (other.words.some(word => occupied.has(normalizeAnswer(word)))) continue;
    const keys = other.synonyms.map(normalizeAnswer);
    if (keys.some(key => occupied.has(key))) continue;
    choices.push(other.synonyms[0]);
    keys.forEach(key => occupied.add(key));
    if (choices.length === 3) break;
  }
  return choices.length === 0 ? []
    : Array.from(randomOrder([accepted[0], ...choices], rng), label => ({ label, value: label }));
}

function questionFrom(entry, prepared, format, direction, rng, synonymChoices) {
  if (!entry) return null;
  const { card, words, meanings, synonyms } = entry;
  let fallback = null;
  if (format === 'synonym') {
    if (synonyms.length) {
      const byPrompt = prepared.byEnglish.get(normalizeAnswer(words[0])) ?? [];
      const accepted = new Map(synonyms.map(text => [normalizeAnswer(text), text]));
      const headKeys = new Set(words.map(normalizeAnswer));
      for (const item of byPrompt) for (const text of item.synonyms) {
        const key = normalizeAnswer(text);
        if (!headKeys.has(key) && !accepted.has(key)) accepted.set(key, text);
      }
      const accepts = [...accepted.values()];
      const options = synonymChoices ? synonymOptions(entry, prepared, accepts, rng) : [];
      return {
        id: card.id, deck: card.deck, format, direction: 'en-en', promptLang: 'en',
        prompt: words[0], hint: meanings[0], answer: accepts.join(' / '),
        accepts, options, fallback: synonymChoices && options.length === 0 ? 'insufficient-options' : null,
      };
    }
    fallback = 'missing-synonym';
    format = 'typed';
  }

  const reverse = direction === 'ru-en';
  const prompt = (reverse ? meanings : words)[0];
  const promptKey = normalizeAnswer(prompt);
  const target = reverse ? words : meanings;
  const matchSide = item => reverse ? item.words : item.meanings;
  const promptIndex = reverse ? prepared.byRussian : prepared.byEnglish;
  const samePrompt = promptIndex.get(promptKey) ?? [];
  const allowed = new Map(target.map(text => [normalizeAnswer(text), text]));
  // If two cards in the same vocabulary use the same visible prompt, both of
  // their recorded answers are valid. Never use either as a distractor.
  for (const item of samePrompt) {
    for (const text of matchSide(item)) {
      const key = normalizeAnswer(text);
      if (!allowed.has(key)) allowed.set(key, text);
    }
  }
  const choices = [];
  if (format === 'choice') {
    const occupied = new Set(allowed.keys());
    // Known synonym headwords are not safe distractors in the reverse direction.
    if (reverse) for (const item of [entry, ...samePrompt]) {
      for (const synonym of item.synonyms) occupied.add(normalizeAnswer(synonym));
    }
    for (const other of randomOrder(prepared.entries, rng)) {
      if (sameCard(other.card, card)) continue;
      const texts = matchSide(other);
      const keys = texts.map(normalizeAnswer);
      if (keys.some(key => occupied.has(key))) continue;
      if (!reverse && other.words.some(word => synonyms.some(syn => normalizeAnswer(syn) === normalizeAnswer(word)))) continue;
      choices.push(texts[0]);
      keys.forEach(key => occupied.add(key));
      if (choices.length === 3) break;
    }
    if (choices.length === 0) {
      fallback = 'insufficient-options';
      format = 'typed';
    }
  }
  const options = format === 'choice'
    ? Array.from(randomOrder([target[0], ...choices], rng), label => ({ label, value: label }))
    : [];
  const accepts = [...allowed.values()];
  return {
    id: card.id, deck: card.deck, format, direction: reverse ? 'ru-en' : 'en-ru',
    promptLang: reverse ? 'ru' : 'en', prompt, answer: accepts.join(' / '),
    accepts, options, fallback,
  };
}

export function makeQuestion({
  card, pool = [], format = 'typed', direction = 'en-ru', rng = Math.random, synonymChoices = false,
} = {}) {
  const prepared = preparePool(pool);
  return questionFrom(prepared.byCard.get(card) ?? prepareCard(card), prepared, format, direction, rng, synonymChoices);
}

export function buildTrainingQuestions(cards, {
  mode = 'translate', direction = 'en-ru', pool = cards, rng = Math.random, synonymChoices = false,
} = {}) {
  const format = mode === 'synonyms' ? 'synonym' : mode === 'type' ? 'typed' : 'choice';
  const prepared = preparePool(pool);
  const questions = [];
  for (const card of cards ?? []) {
    const entry = prepared.byCard.get(card) ?? prepareCard(card);
    if (format === 'synonym' && !entry?.synonyms.length) continue;
    const question = questionFrom(entry, prepared, format, direction, rng, synonymChoices);
    if (question) questions.push(question);
  }
  return questions;
}

export function checkAnswer(question, input) {
  const submitted = variants(input).map(normalizeAnswer);
  const expected = new Set((question?.accepts ?? variants(question?.answer)).map(normalizeAnswer));
  return {
    correct: submitted.length > 0 && submitted.every(value => expected.has(value)),
    empty: submitted.length === 0,
    answer: question?.answer ?? '',
  };
}

export function matchesTrainingAnswer(question, input) {
  return checkAnswer(question, input).correct;
}
