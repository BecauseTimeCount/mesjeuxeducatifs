// ============================================================
// La Machine à Écrire Magique — logique PURE (zéro React/DOM).
// - Claviers de graphèmes par palier (le grapheme est l'unité,
//   pas la lettre : une touche « ou » écrit « ou » d'un coup)
// - Banques de cibles VALIDES par palier (mots transparents :
//   chaque grapheme s'entend), décomposition canonique testée
// - Génération procédurale d'une partie (révision d'abord,
//   jamais deux fois le même item d'affilée)
// - Validation par SÉQUENCE de graphèmes (taper m-a-t-i-n ne
//   vaut pas m-a-t-in : le son « in » est une seule touche)
// - File de répétition espacée interne (mots ratés réinjectés)
// ============================================================

import { pick, shuffle } from '@/engine/rng'

export type MaeTier = 0 | 1 | 2 | 3 | 4 | 5 | 6
export const TIERS: readonly MaeTier[] = [0, 1, 2, 3, 4, 5, 6]
const LAST_TIER = TIERS.length - 1
export type MaeKind = 'voyelle' | 'syllabe' | 'mot'

export interface MaeTarget {
  /** Forme écrite complète — TOUJOURS la concaténation exacte des graphèmes */
  word: string
  /** Décomposition canonique en graphèmes : l'unité pédagogique */
  graphemes: readonly string[]
  kind: MaeKind
  /** Indice de sens (affiché aux paliers de mots, tampon de réussite partout) */
  emoji?: string
}

export interface MaeRun {
  items: MaeTarget[]
  /** Les `reviewCount` premiers items sont des révisions de la file */
  reviewCount: number
}

export const RUN_LENGTH = 8
export const REVIEW_MAX = 3
export const REVIEW_QUEUE_CAP = 8

// ------------------------------------------------------------
// Claviers par palier
// ------------------------------------------------------------

export const VOWELS = ['a', 'e', 'i', 'o', 'u', 'é'] as const
export const CONSONANTS = ['l', 'r', 's', 'm', 't', 'p', 'n', 'f', 'v'] as const
export const DIGRAPHS = ['ou', 'on', 'an', 'in', 'ch'] as const

/** Sons nouveaux des paliers « sons complexes » : chaque partie les fait tous écrire. */
export const NEW_GRAPHEMES: Record<MaeTier, readonly string[]> = {
  0: [],
  1: [],
  2: [],
  3: [],
  4: ['oi', 'eu', 'gn', 'oin'],
  5: ['au', 'eau', 'ai', 'en'],
  6: ['ph', 'ain', 'ien', 'ill'],
}

/**
 * Rangées du clavier : voyelles / consonnes / digraphes / sons nouveaux.
 * Pas de « an » avec « en » : rien ne dirait à l'enfant laquelle taper.
 */
const KEYBOARD_ROWS: Record<MaeTier, readonly (readonly string[])[]> = {
  0: [VOWELS],
  1: [VOWELS, CONSONANTS],
  2: [VOWELS, CONSONANTS, DIGRAPHS],
  3: [VOWELS, CONSONANTS, DIGRAPHS],
  4: [VOWELS, CONSONANTS, DIGRAPHS, NEW_GRAPHEMES[4]],
  5: [VOWELS, [...CONSONANTS, 'b', 'c', 'd'], ['ou', 'on', 'ch', 'oi', 'gn'], NEW_GRAPHEMES[5]],
  6: [
    VOWELS,
    [...CONSONANTS, 'b', 'c', 'd', 'g'],
    ['ou', 'on', 'in', 'ch', 'au', 'en'],
    NEW_GRAPHEMES[6],
  ],
}

export function keyboardRows(tier: MaeTier): readonly (readonly string[])[] {
  return KEYBOARD_ROWS[tier]
}

export const KEYBOARDS: Record<MaeTier, readonly string[]> = {
  0: KEYBOARD_ROWS[0].flat(),
  1: KEYBOARD_ROWS[1].flat(),
  2: KEYBOARD_ROWS[2].flat(),
  3: KEYBOARD_ROWS[3].flat(),
  4: KEYBOARD_ROWS[4].flat(),
  5: KEYBOARD_ROWS[5].flat(),
  6: KEYBOARD_ROWS[6].flat(),
}

const VOWEL_SET: ReadonlySet<string> = new Set(VOWELS)

export function isVowelKey(g: string): boolean {
  return VOWEL_SET.has(g)
}

export function isDigraphKey(g: string): boolean {
  return g.length > 1
}

// ------------------------------------------------------------
// Compétences exercées par palier (ids du SKILL_MAP)
// ------------------------------------------------------------

export const TIER_SKILLS: Record<MaeTier, readonly string[]> = {
  0: ['fr.cp.cgp.voyelles'],
  1: ['fr.cp.cgp.consonnes1', 'fr.cp.encodage.syllabes'],
  2: ['fr.cp.cgp.digraphes1', 'fr.cp.encodage.syllabes'],
  3: ['fr.cp.encodage.mots'],
  4: ['fr.cp.cgp.complexes', 'fr.cp.encodage.mots'],
  5: ['fr.cp.cgp.variantes', 'fr.cp.encodage.mots'],
  6: ['fr.cp.cgp.complexes2', 'fr.cp.encodage.mots'],
}

export const TIER_INFO: Record<MaeTier, { name: string; sample: string; emoji: string }> = {
  0: { name: 'Les voyelles', sample: 'a · o · é', emoji: '🅰️' },
  1: { name: 'Les syllabes', sample: 'ma · ri · lo', emoji: '🧩' },
  2: { name: 'Les sons magiques', sample: 'ou · on · ch', emoji: '✨' },
  3: { name: 'Les mots entiers', sample: 'mouton · lapin', emoji: '📜' },
  4: { name: 'Les nouveaux sons', sample: 'oi · eu · gn', emoji: '🌟' },
  5: { name: 'Les sons jumeaux', sample: 'o · au · eau', emoji: '👯' },
  6: { name: 'Les grands sons', sample: 'ain · ien · ill', emoji: '🏆' },
}

// ------------------------------------------------------------
// Banques de cibles — uniquement des formes TRANSPARENTES
// (chaque grapheme s'entend) composables sur le clavier du palier
// ------------------------------------------------------------

const T0_TARGETS: readonly MaeTarget[] = VOWELS.map((v) => ({
  word: v,
  graphemes: [v],
  kind: 'voyelle',
}))

/** Syllabes CV simples du palier 1 : consonne + voyelle, toutes prononçables. */
const T1_SYLLABLES = [
  'ma', 'mi', 'mo',
  'la', 'li', 'lo', 'lu',
  'ra', 'ri', 'ro',
  'sa', 'si', 'so',
  'ta', 'ti', 'to',
  'pa', 'pi', 'po',
  'na', 'ni',
  'fa', 'fi',
  'va', 'vo',
  'ré',
] as const

const T1_TARGETS: readonly MaeTarget[] = T1_SYLLABLES.map((s) => ({
  word: s,
  graphemes: [s.charAt(0), s.slice(1)],
  kind: 'syllabe',
}))

function syl(word: string, graphemes: readonly string[]): MaeTarget {
  return { word, graphemes, kind: 'syllabe' }
}

function mot(word: string, graphemes: readonly string[], emoji: string): MaeTarget {
  return { word, graphemes, kind: 'mot', emoji }
}

/** Palier 2 : syllabes à digraphe + petits mots réguliers (2 à 4 graphèmes). */
const T2_TARGETS: readonly MaeTarget[] = [
  syl('chou', ['ch', 'ou']),
  syl('cha', ['ch', 'a']),
  syl('chi', ['ch', 'i']),
  syl('mou', ['m', 'ou']),
  syl('fou', ['f', 'ou']),
  syl('sou', ['s', 'ou']),
  syl('ton', ['t', 'on']),
  syl('mon', ['m', 'on']),
  syl('son', ['s', 'on']),
  syl('pan', ['p', 'an']),
  syl('fan', ['f', 'an']),
  syl('lin', ['l', 'in']),
  syl('pin', ['p', 'in']),
  syl('fin', ['f', 'in']),
  syl('vin', ['v', 'in']),
  mot('moto', ['m', 'o', 't', 'o'], '🛵'),
  mot('lune', ['l', 'u', 'n', 'e'], '🌙'),
  mot('vélo', ['v', 'é', 'l', 'o'], '🚲'),
  mot('ami', ['a', 'm', 'i'], '🤗'),
  mot('pile', ['p', 'i', 'l', 'e'], '🔋'),
]

/** Palier 3 : mots de 3 à 6 graphèmes, chacun avec au moins un digraphe. */
const T3_TARGETS: readonly MaeTarget[] = [
  mot('mouton', ['m', 'ou', 't', 'on'], '🐑'),
  mot('chaton', ['ch', 'a', 't', 'on'], '🐱'),
  mot('lapin', ['l', 'a', 'p', 'in'], '🐰'),
  mot('sapin', ['s', 'a', 'p', 'in'], '🌲'),
  mot('savon', ['s', 'a', 'v', 'on'], '🧼'),
  mot('vache', ['v', 'a', 'ch', 'e'], '🐄'),
  mot('mouche', ['m', 'ou', 'ch', 'e'], '🪰'),
  mot('fourmi', ['f', 'ou', 'r', 'm', 'i'], '🐜'),
  mot('moufle', ['m', 'ou', 'f', 'l', 'e'], '🧤'),
  mot('patin', ['p', 'a', 't', 'in'], '⛸️'),
  mot('matin', ['m', 'a', 't', 'in'], '🌅'),
  mot('ourson', ['ou', 'r', 's', 'on'], '🧸'),
  mot('melon', ['m', 'e', 'l', 'on'], '🍈'),
  mot('salon', ['s', 'a', 'l', 'on'], '🛋️'),
  mot('avion', ['a', 'v', 'i', 'on'], '✈️'),
  mot('chemin', ['ch', 'e', 'm', 'in'], '🛤️'),
  mot('pantalon', ['p', 'an', 't', 'a', 'l', 'on'], '👖'),
  mot('chanson', ['ch', 'an', 's', 'on'], '🎵'),
  mot('fanfare', ['f', 'an', 'f', 'a', 'r', 'e'], '🎺'),
  mot('pinson', ['p', 'in', 's', 'on'], '🐦'),
]

/** Palier 4 : un son nouveau, une seule écriture (oi, eu, gn, oin). */
const T4_TARGETS: readonly MaeTarget[] = [
  mot('noir', ['n', 'oi', 'r'], '⚫'),
  mot('soir', ['s', 'oi', 'r'], '🌆'),
  mot('poire', ['p', 'oi', 'r', 'e'], '🍐'),
  mot('voile', ['v', 'oi', 'l', 'e'], '⛵'),
  mot('étoile', ['é', 't', 'oi', 'l', 'e'], '⭐'),
  mot('miroir', ['m', 'i', 'r', 'oi', 'r'], '🪞'),
  mot('mouchoir', ['m', 'ou', 'ch', 'oi', 'r'], '🤧'),
  mot('voiture', ['v', 'oi', 't', 'u', 'r', 'e'], '🚗'),
  mot('feu', ['f', 'eu'], '🔥'),
  mot('peur', ['p', 'eu', 'r'], '😱'),
  mot('neuf', ['n', 'eu', 'f'], '9️⃣'),
  mot('fleur', ['f', 'l', 'eu', 'r'], '🌸'),
  mot('voleur', ['v', 'o', 'l', 'eu', 'r'], '🦹'),
  mot('rameur', ['r', 'a', 'm', 'eu', 'r'], '🚣'),
  mot('chanteur', ['ch', 'an', 't', 'eu', 'r'], '🎤'),
  mot('ligne', ['l', 'i', 'gn', 'e'], '📏'),
  mot('vigne', ['v', 'i', 'gn', 'e'], '🍇'),
  mot('mignon', ['m', 'i', 'gn', 'on'], '🥰'),
  mot('chignon', ['ch', 'i', 'gn', 'on'], '💇'),
  mot('signal', ['s', 'i', 'gn', 'a', 'l'], '🚦'),
  mot('montagne', ['m', 'on', 't', 'a', 'gn', 'e'], '⛰️'),
  mot('foin', ['f', 'oin'], '🌾'),
  mot('soin', ['s', 'oin'], '🩹'),
  mot('loin', ['l', 'oin'], '🔭'),
  mot('témoin', ['t', 'é', 'm', 'oin'], '👀'),
  mot('pointu', ['p', 'oin', 't', 'u'], '📌'),
  mot('pointure', ['p', 'oin', 't', 'u', 'r', 'e'], '👟'),
]

/** Palier 5 : un son connu, une autre écriture (au, eau, ai, en). */
const T5_TARGETS: readonly MaeTarget[] = [
  mot('auto', ['au', 't', 'o'], '🚗'),
  mot('taupe', ['t', 'au', 'p', 'e'], '🕳️'),
  mot('mauve', ['m', 'au', 'v', 'e'], '🟣'),
  mot('saumon', ['s', 'au', 'm', 'on'], '🐟'),
  mot('épaule', ['é', 'p', 'au', 'l', 'e'], '💪'),
  mot('autobus', ['au', 't', 'o', 'b', 'u', 's'], '🚌'),
  mot('autruche', ['au', 't', 'r', 'u', 'ch', 'e'], '🪶'),
  mot('taureau', ['t', 'au', 'r', 'eau'], '🐂'),
  mot('eau', ['eau'], '💧'),
  mot('seau', ['s', 'eau'], '🪣'),
  mot('veau', ['v', 'eau'], '🐄'),
  mot('agneau', ['a', 'gn', 'eau'], '🐑'),
  mot('bateau', ['b', 'a', 't', 'eau'], '⛵'),
  mot('cadeau', ['c', 'a', 'd', 'eau'], '🎁'),
  mot('rideau', ['r', 'i', 'd', 'eau'], '🪟'),
  mot('couteau', ['c', 'ou', 't', 'eau'], '🔪'),
  mot('chapeau', ['ch', 'a', 'p', 'eau'], '🎩'),
  mot('moineau', ['m', 'oi', 'n', 'eau'], '🐦'),
  mot('marteau', ['m', 'a', 'r', 't', 'eau'], '🔨'),
  mot('drapeau', ['d', 'r', 'a', 'p', 'eau'], '🚩'),
  mot('aile', ['ai', 'l', 'e'], '🦅'),
  mot('vrai', ['v', 'r', 'ai'], '✅'),
  mot('laine', ['l', 'ai', 'n', 'e'], '🧶'),
  mot('paire', ['p', 'ai', 'r', 'e'], '🧦'),
  mot('balai', ['b', 'a', 'l', 'ai'], '🧹'),
  mot('éclair', ['é', 'c', 'l', 'ai', 'r'], '⚡'),
  mot('semaine', ['s', 'e', 'm', 'ai', 'n', 'e'], '📅'),
  mot('fontaine', ['f', 'on', 't', 'ai', 'n', 'e'], '⛲'),
  mot('tente', ['t', 'en', 't', 'e'], '⛺'),
  mot('pente', ['p', 'en', 't', 'e'], '⛷️'),
  mot('encre', ['en', 'c', 'r', 'e'], '🖋️'),
  mot('menton', ['m', 'en', 't', 'on'], '🧔'),
  mot('sentir', ['s', 'en', 't', 'i', 'r'], '👃'),
  mot('vendre', ['v', 'en', 'd', 'r', 'e'], '💰'),
  mot('pendule', ['p', 'en', 'd', 'u', 'l', 'e'], '🕰️'),
]

/** Palier 6 : les sons de fin de CP (ph, ain, ien, ill). */
const T6_TARGETS: readonly MaeTarget[] = [
  mot('photo', ['ph', 'o', 't', 'o'], '📷'),
  mot('phare', ['ph', 'a', 'r', 'e'], '🗼'),
  mot('siphon', ['s', 'i', 'ph', 'on'], '🚰'),
  mot('dauphin', ['d', 'au', 'ph', 'in'], '🐬'),
  mot('saphir', ['s', 'a', 'ph', 'i', 'r'], '💎'),
  mot('pharaon', ['ph', 'a', 'r', 'a', 'on'], '🏺'),
  mot('pain', ['p', 'ain'], '🍞'),
  mot('main', ['m', 'ain'], '✋'),
  mot('bain', ['b', 'ain'], '🛁'),
  mot('train', ['t', 'r', 'ain'], '🚂'),
  mot('grain', ['g', 'r', 'ain'], '🌾'),
  mot('demain', ['d', 'e', 'm', 'ain'], '📆'),
  mot('copain', ['c', 'o', 'p', 'ain'], '👬'),
  mot('poulain', ['p', 'ou', 'l', 'ain'], '🐴'),
  mot('écrivain', ['é', 'c', 'r', 'i', 'v', 'ain'], '✍️'),
  mot('chien', ['ch', 'ien'], '🐶'),
  mot('bien', ['b', 'ien'], '👍'),
  mot('rien', ['r', 'ien'], '🤷'),
  mot('lien', ['l', 'ien'], '🔗'),
  mot('soutien', ['s', 'ou', 't', 'ien'], '🤝'),
  mot('gardien', ['g', 'a', 'r', 'd', 'ien'], '🥅'),
  mot('italien', ['i', 't', 'a', 'l', 'ien'], '🍕'),
  mot('bille', ['b', 'ill', 'e'], '🔮'),
  mot('fille', ['f', 'ill', 'e'], '👧'),
  mot('famille', ['f', 'a', 'm', 'ill', 'e'], '👨‍👩‍👧'),
  mot('vanille', ['v', 'a', 'n', 'ill', 'e'], '🍦'),
  mot('gorille', ['g', 'o', 'r', 'ill', 'e'], '🦍'),
  mot('chenille', ['ch', 'e', 'n', 'ill', 'e'], '🐛'),
  mot('lentille', ['l', 'en', 't', 'ill', 'e'], '🔍'),
  mot('papillon', ['p', 'a', 'p', 'ill', 'on'], '🦋'),
]

export const TARGETS: Record<MaeTier, readonly MaeTarget[]> = {
  0: T0_TARGETS,
  1: T1_TARGETS,
  2: T2_TARGETS,
  3: T3_TARGETS,
  4: T4_TARGETS,
  5: T5_TARGETS,
  6: T6_TARGETS,
}

export function findTarget(tier: MaeTier, word: string): MaeTarget | undefined {
  return TARGETS[tier].find((t) => t.word === word)
}

// ------------------------------------------------------------
// Ids de clips audio (é interdit dans les ids → « ee »)
// ------------------------------------------------------------

/** Slug id-safe d'un grapheme : é → ee (les ids n'acceptent que [a-z0-9.-]). */
export function graphemeSlug(g: string): string {
  return g.replaceAll('é', 'ee')
}

export function wordSlug(word: string): string {
  return word.replaceAll('é', 'ee')
}

/** Clip joué quand on tape la touche (son du grapheme isolé). */
export function keyClipId(g: string): string {
  return `mae.touche.${graphemeSlug(g)}`
}

/** Clip du stimulus à encoder (voyelle, syllabe ou mot). */
export function targetClipId(t: MaeTarget): string {
  return `mae.cible.${wordSlug(t.word)}`
}

// ------------------------------------------------------------
// Validation — sur la SÉQUENCE de graphèmes, pas la chaîne :
// taper i puis n n'est pas taper la touche « in ».
// ------------------------------------------------------------

/** Longueur du préfixe de graphèmes correctement placés. */
export function correctPrefixLen(typed: readonly string[], target: MaeTarget): number {
  let n = 0
  while (n < typed.length && n < target.graphemes.length && typed[n] === target.graphemes[n]) {
    n++
  }
  return n
}

/** true si tout ce qui est tapé est un début correct de la cible. */
export function isPrefix(typed: readonly string[], target: MaeTarget): boolean {
  return correctPrefixLen(typed, target) === typed.length
}

export function validate(typed: readonly string[], target: MaeTarget): boolean {
  return typed.length === target.graphemes.length && isPrefix(typed, target)
}

/**
 * Grapheme attendu ensuite (pour l'indice : la touche qui pulse).
 * null si la frappe a dévié (il faut effacer) ou si la cible est complète.
 */
export function nextExpected(typed: readonly string[], target: MaeTarget): string | null {
  if (!isPrefix(typed, target)) return null
  return target.graphemes[typed.length] ?? null
}

// ------------------------------------------------------------
// Même son, autre écriture
// ------------------------------------------------------------

/**
 * Graphèmes qui se disent comme un autre, ou presque. À l'oreille seule,
 * l'enfant ne peut pas trancher : c'est le nombre de lettres de chaque case
 * qui le lui dit. Deux touches de même son n'ont donc jamais la même longueur
 * sur un même clavier (testé).
 */
const SOUND_OF: Readonly<Record<string, string>> = {
  eu: 'e',
  au: 'o',
  eau: 'o',
  ai: 'é',
  en: 'an',
  ph: 'f',
  ain: 'in',
}

export function soundOf(g: string): string {
  return SOUND_OF[g] ?? g
}

/** true si la frappe se dit comme la cible mais s'écrit autrement (« bato » pour « bateau »). */
export function soundsRight(typed: readonly string[], target: MaeTarget): boolean {
  return (
    typed.length === target.graphemes.length &&
    !validate(typed, target) &&
    typed.every((g, i) => soundOf(g) === soundOf(target.graphemes[i]))
  )
}

// ------------------------------------------------------------
// Génération d'une partie
// ------------------------------------------------------------

/** Combien de fois la partie a déjà fait écrire le son nouveau de ce mot (le moins vu, s'il en a deux). */
function timesSeen(target: MaeTarget, tier: MaeTier, items: readonly MaeTarget[]): number {
  const counts = NEW_GRAPHEMES[tier]
    .filter((g) => target.graphemes.includes(g))
    .map((g) => items.filter((i) => i.graphemes.includes(g)).length)
  return counts.length > 0 ? Math.min(...counts) : 0
}

/**
 * Génère les items d'une partie : d'abord les révisions (mots de la file
 * appartenant à la banque du palier, max 3, dédupliqués), puis des items
 * frais sans doublon tant que la banque le permet, en passant chaque fois au
 * son nouveau le moins vu. Jamais deux items identiques d'affilée.
 */
export function generateRun(tier: MaeTier, review: readonly string[] = []): MaeRun {
  const bank = TARGETS[tier]
  const items: MaeTarget[] = []

  for (const word of review) {
    if (items.length >= REVIEW_MAX) break
    const target = findTarget(tier, word)
    if (target && !items.some((i) => i.word === word)) items.push(target)
  }
  const reviewCount = items.length

  let fresh = shuffle(bank.filter((t) => !items.some((i) => i.word === t.word)))
  while (items.length < RUN_LENGTH && fresh.length > 0) {
    const [next] = [...fresh].sort((a, b) => timesSeen(a, tier, items) - timesSeen(b, tier, items))
    items.push(next)
    fresh = fresh.filter((t) => t !== next)
  }

  // Banque plus petite que la partie (palier 0) : on complète en évitant
  // seulement la répétition immédiate.
  while (items.length < RUN_LENGTH) {
    const last = items[items.length - 1]
    const pool = bank.filter((t) => t.word !== last?.word)
    items.push(pick(pool.length > 0 ? pool : bank))
  }

  return { items, reviewCount }
}

// ------------------------------------------------------------
// File de répétition espacée interne
// ------------------------------------------------------------

/** Ajoute un mot raté en fin de file (dédoublonné, plafonné). */
export function pushReview(
  queue: readonly string[],
  word: string,
  cap: number = REVIEW_QUEUE_CAP,
): string[] {
  return [...queue.filter((w) => w !== word), word].slice(-cap)
}

/** Prélève jusqu'à `max` mots en tête de file pour la prochaine partie. */
export function takeReview(
  queue: readonly string[],
  max: number = REVIEW_MAX,
): { now: string[]; rest: string[] } {
  return { now: queue.slice(0, max), rest: queue.slice(max) }
}

// ------------------------------------------------------------
// Étoiles (premiers essais uniquement)
// ------------------------------------------------------------

export function starsFor(firstTryCorrect: number, total: number): 1 | 2 | 3 {
  const ratio = total > 0 ? firstTryCorrect / total : 0
  if (ratio >= 0.9) return 3
  if (ratio >= 0.7) return 2
  return 1
}

// ------------------------------------------------------------
// Sauvegarde + progression des paliers
// ------------------------------------------------------------

export interface MaeSave {
  bestStars: Record<string, 0 | 1 | 2 | 3>
  unlockedTier: number
  runs: number
  /** File de répétition espacée : mots ratés, par palier */
  reviewQueue: Record<string, string[]>
}

export const DEFAULT_SAVE: MaeSave = { bestStars: {}, unlockedTier: 0, runs: 0, reviewQueue: {} }

/**
 * Ouvre le palier qui suit un palier réussi (≥ 2 ⭐). Vaut aussi pour une
 * sauvegarde d'avant l'ajout d'un palier : l'enfant qui avait réussi le
 * dernier d'alors trouve le nouveau ouvert.
 */
export function openEarnedTiers(save: MaeSave): MaeSave {
  let unlockedTier = save.unlockedTier
  while (unlockedTier < LAST_TIER && (save.bestStars[String(unlockedTier)] ?? 0) >= 2) {
    unlockedTier += 1
  }
  return { ...save, unlockedTier }
}

/** Applique le résultat d'une partie : meilleures étoiles, déblocage, runs. */
export function applyRunToSave(save: MaeSave, tier: MaeTier, stars: 1 | 2 | 3): MaeSave {
  const key = String(tier)
  const best = Math.max(save.bestStars[key] ?? 0, stars) as 0 | 1 | 2 | 3
  return openEarnedTiers({
    ...save,
    runs: save.runs + 1,
    bestStars: { ...save.bestStars, [key]: best },
  })
}
