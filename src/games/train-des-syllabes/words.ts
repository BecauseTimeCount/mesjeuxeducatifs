// ============================================================
// Lexique du Train des Syllabes — données PURES (zéro import).
// Découpage syllabique ORAL (le e muet final reste collé :
// « tor-tue » = 2 syllabes, « ba-nane » = 2 syllabes).
//
// Chaque syllabe porte :
//   g      — la graphie affichée sur le wagon (concat des g = le mot exact)
//   say    — le texte prononcé isolément. Quand la graphie seule se lirait
//            mal (« bot » → /bɔt/), on choisit une graphie qui sonne juste
//            (« beau » → /bo/). Par défaut say = g.
//   clipId — 'tds.syl.<say sans accent>' : l'id du clip audio pré-généré.
// Deux graphies au même son partagent le même clip (« cha » / « châ »).
// ============================================================

export interface Syllable {
  /** Graphie affichée sur le wagon */
  g: string
  /** Texte prononcé (clip / TTS) — graphie choisie pour bien sonner seule */
  say: string
  /** Id du clip audio : 'tds.syl.<clé sans accent ni espace>' */
  clipId: string
}

export interface Word {
  word: string
  emoji: string
  syllables: readonly Syllable[]
  /** Id du clip du mot entier : 'tds.mot.<mot sans accent>' */
  clipId: string
}

/** Mot des paliers de lecture : il fait lire un son précis. */
export interface ReadingWord extends Word {
  /** Le son travaillé, tel qu'il s'écrit dans une des syllabes (« oi ») */
  focus: string
}

const ACCENT_MAP: Readonly<Record<string, string>> = {
  à: 'a', â: 'a', ä: 'a',
  é: 'e', è: 'e', ê: 'e', ë: 'e',
  î: 'i', ï: 'i',
  ô: 'o', ö: 'o',
  ù: 'u', û: 'u', ü: 'u',
  ç: 'c',
}

/** Minuscules, sans accents, uniquement [a-z0-9] — pour les ids de clips. */
export function sanitize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[àâäéèêëîïôöùûüç]/g, (c) => ACCENT_MAP[c] ?? '')
    .replace(/[^a-z0-9]/g, '')
}

// Format : [mot, emoji, ...syllabes] — syllabe : 'graphie' ou 'graphie=prononciation'
type RawWord = readonly [string, string, ...string[]]

const RAW: readonly RawWord[] = [
  // ---------- 2 syllabes orales ----------
  ['chapeau', '🎩', 'cha', 'peau'],
  ['bateau', '⛵', 'ba', 'teau'],
  ['gâteau', '🍰', 'gâ=ga', 'teau'],
  ['lapin', '🐰', 'la', 'pin'],
  ['mouton', '🐑', 'mou', 'ton'],
  ['cheval', '🐴', 'che', 'val'],
  ['maison', '🏠', 'mai', 'son=zon'],
  ['souris', '🐭', 'sou', 'ris=ri'],
  ['tortue', '🐢', 'tor', 'tue'],
  ['fusée', '🚀', 'fu', 'sée=zé'],
  ['robot', '🤖', 'ro', 'bot=beau'],
  ['vélo', '🚲', 'vé', 'lo'],
  ['ballon', '🎈', 'bal', 'lon'],
  ['cadeau', '🎁', 'ca', 'deau'],
  ['château', '🏰', 'châ=cha', 'teau'],
  ['cochon', '🐷', 'co', 'chon'],
  ['canard', '🦆', 'ca', 'nard=nar'],
  ['dauphin', '🐬', 'dau', 'phin=fin'],
  ['panda', '🐼', 'pan', 'da'],
  ['girafe', '🦒', 'gi', 'rafe'],
  ['banane', '🍌', 'ba', 'nane'],
  ['tomate', '🍅', 'to', 'mate'],
  ['carotte', '🥕', 'ca', 'rotte'],
  ['citron', '🍋', 'ci', 'tron'],
  ['melon', '🍈', 'me', 'lon'],
  ['bonbon', '🍬', 'bon', 'bon'],
  ['café', '☕', 'ca', 'fé'],
  ['bébé', '👶', 'bé', 'bé'],
  ['jardin', '🌻', 'jar', 'din=daim'],
  ['pirate', '🏴‍☠️', 'pi', 'rate'],
  ['trésor', '💎', 'tré', 'sor=zor'],
  ['dragon', '🐉', 'dra', 'gon'],
  ['moto', '🛵', 'mo', 'to'],
  ['bouton', '🔘', 'bou', 'ton'],
  ['requin', '🦈', 're', 'quin'],
  ['fourmi', '🐜', 'four', 'mi'],
  ['hibou', '🦉', 'hi', 'bou'],
  ['lutin', '🧝', 'lu', 'tin=teint'],
  ['sapin', '🌲', 'sa', 'pin'],
  ['savon', '🧼', 'sa', 'von'],
  ['micro', '🎤', 'mi', 'cro'],
  ['judo', '🥋', 'ju', 'do'],
  ['moustique', '🦟', 'mous', 'tique'],
  ['poulet', '🐔', 'pou', 'let=lait'],
  ['cabane', '🛖', 'ca', 'bane'],
  ['fourchette', '🍴', 'four', 'chette'],
  ['princesse', '👑', 'prin', 'cesse'],
  ['licorne', '🦄', 'li', 'corne'],
  ['tipi', '⛺', 'ti', 'pi'],
  ['salade', '🥗', 'sa', 'lade'],
  // ---------- 3 syllabes orales ----------
  ['chocolat', '🍫', 'cho', 'co', 'lat=la'],
  ['éléphant', '🐘', 'é', 'lé', 'phant=fan'],
  ['papillon', '🦋', 'pa', 'pil=pi', 'lon=yon'],
  ['pyjama', '🛌', 'py=pi', 'ja', 'ma'],
  ['kangourou', '🦘', 'kan', 'gou', 'rou'],
  ['domino', '🎲', 'do', 'mi', 'no'],
  ['ananas', '🍍', 'a', 'na', 'nas'],
  ['crocodile', '🐊', 'cro', 'co', 'dile'],
  ['pantalon', '👖', 'pan', 'ta', 'lon'],
  ['confiture', '🍓', 'con', 'fi', 'ture'],
  ['parapluie', '☔', 'pa', 'ra', 'pluie'],
  ['hélico', '🚁', 'hé', 'li', 'co'],
  ['lavabo', '🚿', 'la', 'va', 'bo'],
  ['escargot', '🐌', 'es', 'car', 'got=go'],
  ['champignon', '🍄', 'cham=chan', 'pi', 'gnon'],
  ['caramel', '🍮', 'ca', 'ra', 'mel'],
  ['koala', '🐨', 'ko', 'a', 'la'],
  ['magicien', '🧙', 'ma', 'gi', 'cien=sien'],
]

function buildSyllable(spec: string): Syllable {
  const eq = spec.indexOf('=')
  const g = eq === -1 ? spec : spec.slice(0, eq)
  const say = eq === -1 ? spec : spec.slice(eq + 1)
  return { g, say, clipId: `tds.syl.${sanitize(say)}` }
}

function buildWord([word, emoji, ...specs]: RawWord): Word {
  return {
    word,
    emoji,
    syllables: specs.map(buildSyllable),
    clipId: `tds.mot.${sanitize(word)}`,
  }
}

/** Le lexique des paliers à l'oreille (~68 mots familiers, 2 ou 3 syllabes orales). */
export const WORDS: readonly Word[] = RAW.map(buildWord)

// ------------------------------------------------------------
// Paliers de lecture : les wagons se taisent, l'enfant les lit.
// Mots rangés par son travaillé (« oi »), écrit tel quel dans une
// des syllabes. La voix lit souvent mal une syllabe seule (« pa »
// devient « pé-a », « fan » devient « fane ») : on lui donne alors
// un vrai mot de même son (« pas », « faon »).
// ------------------------------------------------------------

export type ReadingTier = 4 | 5 | 6

const READING_RAW: Readonly<Record<ReadingTier, Readonly<Record<string, readonly RawWord[]>>>> = {
  // Un son nouveau, une seule écriture
  4: {
    oi: [
      ['voiture', '🚗', 'voi=voit', 'ture'],
      ['étoile', '⭐', 'é', 'toile'],
      ['miroir', '🪞', 'mi', 'roir'],
      ['poisson', '🐟', 'pois', 'son'],
      ['mouchoir', '🤧', 'mou', 'choir'],
      ['patinoire', '⛸️', 'pa=pas', 'ti', 'noire'],
    ],
    eu: [
      ['cheveu', '💇', 'che=cheu', 'veu'],
      ['facteur', '📬', 'fac', 'teur'],
      ['couleur', '🎨', 'cou', 'leur'],
      ['danseur', '🕺', 'dan=dent', 'seur'],
      ['jongleur', '🤹', 'jon=jonc', 'gleur'],
      ['nageur', '🏊', 'na', 'geur'],
    ],
    gn: [
      ['montagne', '⛰️', 'mon', 'tagne'],
      ['mignon', '🥰', 'mi', 'gnon'],
      ['signal', '🚦', 'si', 'gnal'],
      ['grognon', '😠', 'gro', 'gnon'],
      ['signature', '✍️', 'si', 'gna', 'ture'],
      ['rossignol', '🐦', 'ros', 'si', 'gnol'],
    ],
    oin: [
      ['pointu', '📌', 'poin', 'tu'],
      ['pointure', '👟', 'poin', 'ture'],
      ['témoin', '👀', 'té', 'moin'],
      ['recoin', '🕸️', 're=reu', 'coin'],
      ['rejoindre', '🤝', 're=reu', 'joindre'],
    ],
  },
  // Un son connu, une autre écriture
  5: {
    au: [
      ['autobus', '🚌', 'au', 'to=teau', 'bus'],
      ['autoroute', '🛣️', 'au', 'to=teau', 'route'],
      ['saucisse', '🌭', 'sau=seau', 'cisse'],
      ['chaussette', '🧦', 'chaus=chaud', 'sette'],
      ['astronaute', '👨‍🚀', 'as=asse', 'tro', 'naute'],
    ],
    eau: [
      ['oiseau', '🐦', 'oi=oie', 'seau=zeau'],
      ['agneau', '🐑', 'a', 'gneau'],
      ['chameau', '🐫', 'cha', 'meau'],
      ['tableau', '🖼️', 'ta', 'bleau'],
      ['manteau', '🧥', 'man=ment', 'teau'],
      ['drapeau', '🚩', 'dra=drap', 'peau'],
    ],
    ai: [
      ['maison', '🏠', 'mai', 'son=zon'],
      ['balai', '🧹', 'ba', 'lai=lait'],
      ['fontaine', '⛲', 'fon', 'taine'],
      ['capitaine', '🧑‍✈️', 'ca=cas', 'pi', 'taine'],
      ['dromadaire', '🐪', 'dro', 'ma', 'daire'],
      ['baignoire', '🛁', 'bai=baie', 'gnoire'],
    ],
    ei: [
      ['baleine', '🐋', 'ba', 'leine'],
      ['baleineau', '🐳', 'ba', 'lei=lait', 'neau'],
      ['beignet', '🍩', 'bei=baie', 'gnet'],
      ['seigneur', '🤴', 'sei=sait', 'gneur'],
    ],
    en: [
      ['dentiste', '🦷', 'den=dent', 'tiste'],
      ['pendule', '🕰️', 'pen=pend', 'dule'],
      ['menton', '🧔', 'men=ment', 'ton'],
      ['serpent', '🐍', 'ser', 'pent=pend'],
      ['argent', '💰', 'ar=art', 'gent=gens'],
      ['enfant', '🧒', 'en', 'fant=faon'],
    ],
  },
  // Les sons de fin de CP
  6: {
    ph: [
      ['photo', '📷', 'pho=faux', 'to=teau'],
      ['dauphin', '🐬', 'dau', 'phin=fin'],
      ['éléphant', '🐘', 'é', 'lé', 'phant=faon'],
      ['téléphone', '☎️', 'té', 'lé', 'phone'],
      ['pharmacie', '💊', 'phar', 'ma', 'cie=si'],
      ['trophée', '🏆', 'tro', 'phée'],
    ],
    ain: [
      ['poulain', '🐴', 'pou', 'lain'],
      ['copain', '👬', 'co', 'pain'],
      ['écrivain', '✍️', 'é', 'cri', 'vain'],
      ['terrain', '⚽', 'ter', 'rain'],
      ['romain', '🏛️', 'ro', 'main'],
    ],
    ein: [
      ['peinture', '🎨', 'pein', 'ture'],
      ['ceinture', '🥋', 'cein=sein', 'ture'],
      ['éteindre', '💡', 'é', 'teindre'],
      ['repeindre', '🖌️', 're=reu', 'peindre'],
    ],
    ien: [
      ['magicien', '🧙', 'ma', 'gi=gît', 'cien=sien'],
      ['musicien', '🎻', 'mu', 'si=zy', 'cien=sien'],
      ['gardien', '🥅', 'gar', 'dien'],
      ['comédien', '🎭', 'co', 'mé=mée', 'dien'],
      ['italien', '🍕', 'i', 'ta', 'lien'],
    ],
    ill: [
      ['chenille', '🐛', 'che=cheu', 'nille'],
      ['gorille', '🦍', 'go', 'rille'],
      ['grenouille', '🐸', 'gre=greu', 'nouille'],
      ['abeille', '🐝', 'a', 'beille'],
      ['bouteille', '🍾', 'bou', 'teille'],
      ['médaille', '🥇', 'mé=mée', 'daille'],
    ],
    il: [
      ['soleil', '☀️', 'so', 'leil'],
      ['réveil', '⏰', 'ré=rée', 'veil'],
      ['fauteuil', '🛋️', 'fau', 'teuil'],
      ['travail', '👷', 'tra=trah', 'vail'],
      ['chevreuil', '🦌', 'che=cheu', 'vreuil'],
    ],
  },
}

/**
 * Syllabes en plus, pour que chaque son travaillé ait des pièges qui lui
 * ressemblent à l'œil (« tuile » face à « toile », « peine » face à « pein »).
 */
const TRAPS_RAW: Readonly<Record<ReadingTier, readonly string[]>> = {
  4: [
    'vou', 'von', 'tuile', 'tour', 'roi', 'boi', 'chou', 'char', 'loir', 'soir', 'toir', 'poire',
    'nuire', 'lour=lourd', 'sour', 'glou', 'gon', 'non', 'tane', 'gal', 'moi', 'pin', 'moindre', 'jondre',
  ],
  5: [
    'an', 'on', 'eu=eux', 'sou', 'soi', 'chan=chant', 'nate=natte', 'nette', 'bleu', 'peu', 'peur',
    'meur=meurt', 'tine', 'dire', 'dure', 'la', 'loi', 'lune', 'beu', 'beau', 'deu=deux', 'don',
    'pon=pont', 'gant',
  ],
  6: [
    'po', 'phi=fi', 'plan', 'phane=fane', 'pone', 'par', 'pée', 'loin', 'laine', 'van=vent', 'vaine',
    'ran=rang', 'rail', 'peine', 'cen=cent', 'tendre', 'tondre', 'pendre', 'pondre', 'lion', 'din=daim',
    'nile=nil', 'noule', 'rile', 'raille', 'rouille', 'mouille', 'bille', 'belle', 'telle', 'taille',
    'dalle', 'douille', 'val', 'vrai', 'vrille', 'seuil',
  ],
}

export const READING_TIERS: readonly ReadingTier[] = [4, 5, 6]

function readingWords(tier: ReadingTier): readonly ReadingWord[] {
  return Object.entries(READING_RAW[tier]).flatMap(([focus, raws]) =>
    raws.map((raw) => ({ ...buildWord(raw), focus })),
  )
}

export const READING_WORDS: Readonly<Record<ReadingTier, readonly ReadingWord[]>> = {
  4: readingWords(4),
  5: readingWords(5),
  6: readingWords(6),
}

/** Formes sans accent de tous les mots — les pseudo-mots ne doivent pas y tomber. */
export const LEXICON_KEYS: ReadonlySet<string> = new Set(WORDS.map((w) => sanitize(w.word)))

// ------------------------------------------------------------
// Équivalences de SON entre graphies différentes : un distracteur
// homophone d'une bonne syllabe serait injuste à l'oreille
// (« ko » sonne comme « co »). Règles appliquées dans l'ordre à
// sanitize(say) : sans accents, é et è se confondent, ce qui écarte
// un piège de trop plutôt qu'un de moins.
// ------------------------------------------------------------
const SOUND_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // « vail », « veil », « teuil », « nouille » : la voyelle d'avant s'entend
  [/([aeu])(?:il|ille)$/, '$1y'],
  [/ille$/, 'iy'],
  [/eau|au/g, 'o'],
  [/ph/g, 'f'],
  [/qu|k/g, 'c'],
  [/(?:ain|ein)(?![aeiouy])/g, 'in'],
  [/ien(?![aeiouyn])/g, 'iin'],
  [/en(?![aeiouyn])/g, 'an'],
  [/ai|ei/g, 'e'],
  [/[tdx]$/, ''],
]

/** Clé de SON d'une syllabe : deux syllabes de même clé sonnent pareil. */
export function soundKey(s: Pick<Syllable, 'say'>): string {
  return SOUND_RULES.reduce((k, [from, to]) => k.replace(from, to), sanitize(s.say))
}

// ------------------------------------------------------------
// Syllabes uniques
// ------------------------------------------------------------

function dedupeBy<T>(items: readonly T[], key: (t: T) => string): T[] {
  const seen = new Map<string, T>()
  for (const it of items) {
    if (!seen.has(key(it))) seen.set(key(it), it)
  }
  return [...seen.values()]
}

const ALL_OCCURRENCES: readonly Syllable[] = WORDS.flatMap((w) => w.syllables)

/** Les syllabes d'un palier de lecture : celles de ses mots, plus ses pièges. */
function readingOccurrences(tier: ReadingTier): readonly Syllable[] {
  return [
    ...READING_WORDS[tier].flatMap((w) => w.syllables),
    ...TRAPS_RAW[tier].map(buildSyllable),
  ]
}

/** Tous les mots et toutes les syllabes du jeu, une fois par clip (pour le corpus audio). */
export const WORDS_BY_CLIP: readonly Word[] = dedupeBy(
  [...WORDS, ...READING_TIERS.flatMap((t) => READING_WORDS[t])],
  (w) => w.clipId,
)
export const SYLLABLES_BY_CLIP: readonly Syllable[] = dedupeBy(
  [...ALL_OCCURRENCES, ...READING_TIERS.flatMap(readingOccurrences)],
  (s) => s.clipId,
)

/**
 * Syllabes pièges d'un palier de lecture : les siennes et celles des paliers
 * d'avant, une fois par graphie. Pas de « son » de « maison » : il se dit
 * « zon », le wagon seul ne dirait pas ce qu'il montre.
 */
function readingTraps(tier: ReadingTier): readonly Syllable[] {
  const own = READING_TIERS.filter((t) => t <= tier).flatMap(readingOccurrences)
  return dedupeBy(
    own.filter((s) => !(s.g.startsWith('s') && s.say.startsWith('z'))),
    (s) => s.g,
  )
}

export const READING_TRAPS: Readonly<Record<ReadingTier, readonly Syllable[]>> = {
  4: readingTraps(4),
  5: readingTraps(5),
  6: readingTraps(6),
}

/**
 * Candidates distracteurs : une syllabe par graphie distincte. Quand une même
 * graphie a plusieurs sons (« lon » de ballon /lɔ̃/ vs papillon /jɔ̃/), on garde
 * la variante canonique (say === g) pour que le wagon dise ce qu'il montre.
 */
export const DISTRACTOR_CANDIDATES: readonly Syllable[] = dedupeBy(
  [...ALL_OCCURRENCES].sort((x, y) => Number(y.say === y.g) - Number(x.say === x.g)),
  (s) => s.g,
)

// ------------------------------------------------------------
// Entrées de corpus propres au jeu (consignes, feedback)
// ------------------------------------------------------------

export interface GameEntry {
  id: string
  text: string
  voice?: 'denise' | 'eloise' | 'henri'
}

export const GAME_ENTRIES: readonly GameEntry[] = [
  {
    id: 'tds.consigne.intro',
    text: 'Bienvenue dans le Train des Syllabes ! Écoute bien les mots, et construis-les avec les wagons.',
    voice: 'eloise',
  },
  {
    id: 'tds.consigne.t0',
    text: 'Écoute le mot, puis tape sur le tambour : un coup pour chaque syllabe ! Quand tu as fini, appuie sur : c’est tout !',
  },
  {
    id: 'tds.consigne.t1',
    text: 'Écoute le mot, puis accroche les bons wagons derrière la locomotive, dans l’ordre !',
  },
  {
    id: 'tds.consigne.t2',
    text: 'Maintenant, les mots ont trois syllabes ! Écoute bien, et méfie-toi des wagons pièges.',
  },
  {
    id: 'tds.consigne.t3',
    text: 'Ici, Plume invente des mots rigolos, et parfois on enlève une syllabe ! Écoute bien.',
  },
  {
    id: 'tds.consigne.t4',
    text: 'Ici, les wagons se taisent ! Écoute le mot, puis lis les wagons pour trouver les bons.',
  },
  {
    id: 'tds.consigne.t5',
    text: 'Attention, un même son peut s’écrire de plusieurs façons ! Écoute le mot, puis lis bien les wagons.',
  },
  {
    id: 'tds.consigne.t6',
    text: 'Voici les plus grands sons ! Écoute le mot, puis lis chaque wagon jusqu’au bout.',
  },
  { id: 'tds.jeu.ecoute', text: 'Écoute bien le mot !' },
  { id: 'tds.jeu.en-route', text: 'En route !', voice: 'eloise' },
  { id: 'tds.t3.pseudo-intro', text: 'J’invente un mot rigolo ! Écoute :', voice: 'eloise' },
  { id: 'tds.t3.pseudo-construis', text: 'Construis ce mot rigolo avec les wagons !' },
  { id: 'tds.t3.suppr-enleve', text: 'Maintenant, enlève la syllabe :' },
  { id: 'tds.t3.suppr-reste', text: 'Que reste-t-il ? Construis ce qui reste avec les wagons !' },
  { id: 'tds.fb.deraille', text: 'Oh là là, le train déraille !', voice: 'eloise' },
  { id: 'tds.fb.mais-dit', text: 'Mais moi, j’ai dit :', voice: 'eloise' },
  { id: 'tds.fb.reecoute', text: 'Réécoute bien le mot :' },
  { id: 'tds.fb.wagons-parlent', text: 'Maintenant, les wagons parlent ! Touche-les pour les entendre.', voice: 'eloise' },
  { id: 'tds.fb.indice', text: 'Regarde, un wagon clignote pour t’aider !', voice: 'eloise' },
  { id: 'tds.fb.indice-tambour', text: 'Écoute ! Je tape les syllabes avec toi.', voice: 'eloise' },
  { id: 'tds.fb.parti', text: 'Et le train s’en va ! Tchou, tchou !', voice: 'eloise' },
]
