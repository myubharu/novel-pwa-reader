const DICT_URL = './data/basic-dict.json';

let dictCache = null;
let loadPromise = null;

const IRREGULAR_MAP = {
  // Irregular verbs (past / past participle / 3rd person / special -ing)
  am: 'be',
  is: 'be',
  are: 'be',
  was: 'be',
  were: 'be',
  been: 'be',
  being: 'be',
  has: 'have',
  had: 'have',
  does: 'do',
  did: 'do',
  done: 'do',
  went: 'go',
  gone: 'go',
  goes: 'go',
  came: 'come',
  saw: 'see',
  seen: 'see',
  took: 'take',
  taken: 'take',
  gave: 'give',
  given: 'give',
  got: 'get',
  gotten: 'get',
  made: 'make',
  said: 'say',
  told: 'tell',
  knew: 'know',
  known: 'know',
  thought: 'think',
  felt: 'feel',
  found: 'find',
  kept: 'keep',
  left: 'leave',
  brought: 'bring',
  bought: 'buy',
  caught: 'catch',
  taught: 'teach',
  fought: 'fight',
  sought: 'seek',
  heard: 'hear',
  held: 'hold',
  stood: 'stand',
  understood: 'understand',
  began: 'begin',
  begun: 'begin',
  broke: 'break',
  broken: 'break',
  chose: 'choose',
  chosen: 'choose',
  spoke: 'speak',
  spoken: 'speak',
  woke: 'wake',
  woken: 'wake',
  drove: 'drive',
  driven: 'drive',
  wrote: 'write',
  written: 'write',
  rode: 'ride',
  ridden: 'ride',
  rose: 'rise',
  risen: 'rise',
  arose: 'arise',
  arisen: 'arise',
  awoke: 'awake',
  awoken: 'awake',
  fell: 'fall',
  fallen: 'fall',
  ate: 'eat',
  eaten: 'eat',
  drank: 'drink',
  drunk: 'drink',
  sang: 'sing',
  sung: 'sing',
  swam: 'swim',
  swum: 'swim',
  ran: 'run',
  sat: 'sit',
  won: 'win',
  lost: 'lose',
  met: 'meet',
  paid: 'pay',
  laid: 'lay',
  led: 'lead',
  fed: 'feed',
  fled: 'flee',
  slept: 'sleep',
  swept: 'sweep',
  wept: 'weep',
  crept: 'creep',
  knelt: 'kneel',
  leapt: 'leap',
  meant: 'mean',
  dealt: 'deal',
  dreamt: 'dream',
  learnt: 'learn',
  burnt: 'burn',
  smelt: 'smell',
  spelt: 'spell',
  spilt: 'spill',
  spoilt: 'spoil',
  spent: 'spend',
  sent: 'send',
  lent: 'lend',
  bent: 'bend',
  built: 'build',
  grew: 'grow',
  grown: 'grow',
  drew: 'draw',
  drawn: 'draw',
  flew: 'fly',
  flown: 'fly',
  blew: 'blow',
  blown: 'blow',
  threw: 'throw',
  thrown: 'throw',
  wore: 'wear',
  worn: 'wear',
  tore: 'tear',
  torn: 'tear',
  swore: 'swear',
  sworn: 'swear',
  bore: 'bear',
  borne: 'bear',
  born: 'bear',
  stole: 'steal',
  stolen: 'steal',
  froze: 'freeze',
  frozen: 'freeze',
  forgave: 'forgive',
  forgiven: 'forgive',
  forgot: 'forget',
  forgotten: 'forget',
  forbade: 'forbid',
  forbidden: 'forbid',
  hid: 'hide',
  hidden: 'hide',
  bit: 'bite',
  bitten: 'bite',
  shook: 'shake',
  shaken: 'shake',
  mistook: 'mistake',
  mistaken: 'mistake',
  overcame: 'overcome',
  became: 'become',
  sold: 'sell',
  hung: 'hang',
  dug: 'dig',
  stuck: 'stick',
  struck: 'strike',
  swung: 'swing',
  clung: 'cling',
  flung: 'fling',
  spun: 'spin',
  stung: 'sting',
  sank: 'sink',
  sunk: 'sink',
  shrank: 'shrink',
  shrunk: 'shrink',
  sprang: 'spring',
  sprung: 'spring',
  rang: 'ring',
  rung: 'ring',
  lit: 'light',
  shot: 'shoot',
  slid: 'slide',
  sped: 'speed',
  bled: 'bleed',
  bred: 'breed',
  bound: 'bind',
  wound: 'wind',
  ground: 'grind',
  shone: 'shine',
  shown: 'show',
  sewn: 'sew',
  sown: 'sow',
  strove: 'strive',
  striven: 'strive',
  swollen: 'swell',
  wove: 'weave',
  woven: 'weave',
  withdrew: 'withdraw',
  withdrawn: 'withdraw',
  withstood: 'withstand',
  underwent: 'undergo',
  undergone: 'undergo',
  undertook: 'undertake',
  undertaken: 'undertake',
  lying: 'lie',
  dying: 'die',
  tying: 'tie',
  vying: 'vie',

  // Irregular plurals
  children: 'child',
  men: 'man',
  women: 'woman',
  people: 'person',
  feet: 'foot',
  teeth: 'tooth',
  geese: 'goose',
  mice: 'mouse',
  lice: 'louse',
  oxen: 'ox',
  leaves: 'leaf',
  knives: 'knife',
  wives: 'wife',
  lives: 'life',
  wolves: 'wolf',
  thieves: 'thief',
  shelves: 'shelf',
  halves: 'half',
  calves: 'calf',
  loaves: 'loaf',
  elves: 'elf',
  scarves: 'scarf',
  selves: 'self',
  criteria: 'criterion',
  phenomena: 'phenomenon',
  analyses: 'analysis',
  crises: 'crisis',
  theses: 'thesis',
  indices: 'index',
  appendices: 'appendix',
  diagnoses: 'diagnosis',
  hypotheses: 'hypothesis',
  oases: 'oasis',
  foci: 'focus',
  fungi: 'fungus',
  nuclei: 'nucleus',
  radii: 'radius',
  stimuli: 'stimulus',
  alumni: 'alumnus',
  cacti: 'cactus',
  data: 'datum',
  media: 'medium',
  bacteria: 'bacterium',
  curricula: 'curriculum',

  // Irregular comparatives & superlatives
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
  farther: 'far',
  farthest: 'far',
  further: 'far',
  furthest: 'far',
  elder: 'old',
  eldest: 'old',
  less: 'little',
  least: 'little',
  more: 'much',
  most: 'much',
};

const DOUBLE_CONSONANT_ED = /([bcdfghjklmnpqrstvwxyz])\1ed$/;
const DOUBLE_CONSONANT_ING = /([bcdfghjklmnpqrstvwxyz])\1ing$/;
const DOUBLE_CONSONANT_ER_EST = /([bcdfghjklmnpqrstvwxyz])\1(er|est)$/;

export function normalizeQueryWord(rawWord) {
  return String(rawWord || '')
    .trim()
    .replace(/[’‘]/g, "'")
    .toLowerCase();
}

export async function loadBasicDict() {
  if (dictCache !== null) return dictCache;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      if (typeof fetch !== 'function') {
        dictCache = {};
        return dictCache;
      }
      const res = await fetch(DICT_URL);
      if (!res || !res.ok) {
        dictCache = {};
        return dictCache;
      }
      const data = await res.json();
      dictCache = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
      return dictCache;
    } catch {
      dictCache = {};
      return dictCache;
    } finally {
      loadPromise = null;
    }
  })();

  return loadPromise;
}

export function getLoadedDict() {
  return dictCache || {};
}

export function setBasicDictForTest(data) {
  dictCache = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

function collectCandidatesForWord(word, out) {
  const push = (candidate) => {
    if (candidate && candidate.length >= 1 && !out.includes(candidate)) {
      out.push(candidate);
    }
  };

  push(word);

  // Irregular map check
  if (IRREGULAR_MAP[word]) {
    push(IRREGULAR_MAP[word]);
  }

  // -ies -> -y (flies -> fly)
  if (word.length > 3 && word.endsWith('ies')) {
    push(word.slice(0, -3) + 'y');
  }

  // -es -> "" / -s -> "" (watches -> watch, walks -> walk)
  if (word.length > 3 && word.endsWith('es')) {
    push(word.slice(0, -2));
  }
  if (word.length > 2 && word.endsWith('s') && !word.endsWith('ss')) {
    push(word.slice(0, -1));
  }

  // -ied -> -y (tried -> try)
  if (word.length > 3 && word.endsWith('ied')) {
    push(word.slice(0, -3) + 'y');
  }

  // -ed -> "", -ed -> -e, doubled consonant strip (stopped -> stop, loved -> love, walked -> walk)
  if (word.length > 3 && word.endsWith('ed')) {
    if (DOUBLE_CONSONANT_ED.test(word)) {
      push(word.slice(0, -3));
    }
    push(word.slice(0, -2));
    push(word.slice(0, -1));
  }

  // -ing -> "", -ing -> -e, doubled consonant strip (running -> run, making -> make, playing -> play)
  if (word.length > 4 && word.endsWith('ing')) {
    if (DOUBLE_CONSONANT_ING.test(word)) {
      push(word.slice(0, -4));
    }
    push(word.slice(0, -3));
    push(word.slice(0, -3) + 'e');
    if (word.endsWith('ying') && word.length > 4) {
      push(word.slice(0, -4) + 'ie');
    }
  }

  // -ier / -iest -> -y (happier -> happy, happiest -> happy)
  if (word.length > 4 && word.endsWith('ier')) {
    push(word.slice(0, -3) + 'y');
  }
  if (word.length > 5 && word.endsWith('iest')) {
    push(word.slice(0, -4) + 'y');
  }

  // -er / -est -> "", -e, doubled consonant strip (bigger -> big, larger -> large)
  if (word.length > 3 && word.endsWith('er')) {
    if (DOUBLE_CONSONANT_ER_EST.test(word)) {
      push(word.slice(0, -3));
    }
    push(word.slice(0, -2));
    push(word.slice(0, -1));
  }
  if (word.length > 4 && word.endsWith('est')) {
    if (DOUBLE_CONSONANT_ER_EST.test(word)) {
      push(word.slice(0, -4));
    }
    push(word.slice(0, -3));
    push(word.slice(0, -2));
  }

  // -ily -> -y, -ly -> "" (easily -> easy, quietly -> quiet, gently -> gentle)
  if (word.length > 4 && word.endsWith('ily')) {
    push(word.slice(0, -3) + 'y');
  }
  if (word.length > 3 && word.endsWith('ly')) {
    push(word.slice(0, -2));
    push(word.slice(0, -2) + 'e');
    if (word.endsWith('bly') || word.endsWith('ply') || word.endsWith('tly') || word.endsWith('dly')) {
      push(word.slice(0, -1) + 'e');
    }
  }
}

export function lookupWordSync(rawWord, dict = getLoadedDict()) {
  const query = normalizeQueryWord(rawWord);
  if (!query || !dict || typeof dict !== 'object') {
    return { found: false, query, lemma: query, meaning: '' };
  }

  const candidates = [];
  collectCandidatesForWord(query, candidates);

  // Also strip possessive 's if present (e.g. "hana's" -> "hana", "children's" -> "child")
  if (query.endsWith("'s") && query.length > 2) {
    const stem = query.slice(0, -2);
    collectCandidatesForWord(stem, candidates);
  }

  for (const candidate of candidates) {
    const meaning = dict[candidate];
    if (typeof meaning === 'string' && meaning.trim()) {
      return {
        found: true,
        query,
        lemma: candidate,
        meaning: meaning.trim(),
      };
    }
  }

  return {
    found: false,
    query,
    lemma: query,
    meaning: '',
  };
}

export async function lookupWord(rawWord) {
  const dict = await loadBasicDict();
  return lookupWordSync(rawWord, dict);
}
