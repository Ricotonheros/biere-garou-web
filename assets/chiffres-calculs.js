// Calculs du tableau des chiffres, sans page ni réseau. Essais : tests/chiffres-calculs.test.mjs.
//
// Un jour s'écrit « 2026-12-27 », comme dans la base, où il change à minuit heure de Paris.

/// `jours` est nul pour tout l'historique, qui n'a pas de période précédente.
export const PERIODES = [
  { nom: '7 jours', jours: 7 },
  { nom: '30 jours', jours: 30 },
  { nom: 'Tout', jours: null },
]

// Les noms du jeu (rust/app/src/modes.rs).
const MODES = [['pleine-lune', 'Pleine Lune'], ['babe-moon', 'Babe Moon'], ['lune-de-mousse', 'Lune de Mousse']]
const TABLEES = [['3-6', '3 à 6 joueurs'], ['7-9', '7 à 9 joueurs'], ['10-12', '10 à 12 joueurs'], ['13+', '13 et plus']]
// Les rôles que le jeu compte (rust/app/src/comptage.rs) et les modes où on les choisit (src/modules/roles.js) : la
// Lune de Mousse impose le Picolo, son ennemi. À parts égales, ils gardent cet ordre.
const TOUS_LES_MODES = MODES.map(([mode]) => mode)
const ROLES = [
  { id: 'voyante', nom: 'Voyante', modes: TOUS_LES_MODES },
  { id: 'sorciere', nom: 'Sorcière', modes: ['babe-moon', 'pleine-lune'] },
  { id: 'picolo', nom: 'Picolo', modes: ['babe-moon', 'pleine-lune'] },
  { id: 'cupidon', nom: 'Cupidon', modes: ['pleine-lune', 'lune-de-mousse'] },
  { id: 'chasseur', nom: 'Chasseur', modes: ['pleine-lune'] },
  { id: 'ancien', nom: 'L’Ancien', modes: TOUS_LES_MODES },
  { id: 'fille', nom: 'La Petite Fille', modes: TOUS_LES_MODES },
]
const NIVEAUX = [['soft', 'Soft'], ['spicy', 'Spicy'], ['hard', 'Hard']]

const NON_DISPONIBLE = 'n. d.'
const SANS_COMPARAISON = 'sans comparaison'
const DEPUIS_LE_DEBUT = 'depuis le début'

// ── Jours ────────────────────────────────────────────────────────────────────
export function jourDeParis(instant) {
  const morceaux = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant)
  const valeur = (type) => morceaux.find((morceau) => morceau.type === type).value
  return `${valeur('year')}-${valeur('month')}-${valeur('day')}`
}

export function decaler(jour, nombre) {
  const date = new Date(`${jour}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + nombre)
  return date.toISOString().slice(0, 10)
}

function joursEntre(debut, fin) {
  const jours = []
  for (let jour = debut; jour <= fin; jour = decaler(jour, 1)) jours.push(jour)
  return jours
}

const ecrireJour = (options) => {
  const format = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short', ...options })
  return (jour) => format.format(new Date(`${jour}T00:00:00Z`))
}
export const jourCourt = ecrireJour({})
export const jourComplet = ecrireJour({ year: 'numeric' })

// ── Réponse de la base ───────────────────────────────────────────────────────
/// Les lignes de `chiffres`, ou une erreur si l'une n'en a pas la forme : mieux vaut rien qu'un faux total.
export function lireLignes(reponse) {
  if (!Array.isArray(reponse)) throw new TypeError('réponse qui n’est pas une liste')
  return reponse.map((ligne) => {
    const { jour, evenement, detail, total } = ligne ?? {}
    const juste = /^\d{4}-\d{2}-\d{2}$/.test(jour) && !Number.isNaN(Date.parse(jour))
      && typeof evenement === 'string' && typeof detail === 'string'
      && Number.isSafeInteger(total) && total >= 0
    if (!juste) throw new TypeError('ligne illisible')
    return { jour, evenement, detail, total }
  })
}

// ── Textes ───────────────────────────────────────────────────────────────────
const FORMAT_NOMBRE = new Intl.NumberFormat('fr-FR')
// L'espace fine du format français se voit à peine dans Alegreya : l'espace ordinaire, insécable, de la maquette.
export const ecrireNombre = (nombre) => FORMAT_NOMBRE.format(nombre).replaceAll('\u202f', '\u00a0')

/// `null` si rien ne divise. Une partie se finit après minuit, une application s'ouvre des jours après la visite, un
/// envoi se perd : sans plafond, une période dépasserait 100 %.
const taux = (nombre, sur) => (sur > 0 ? Math.min(1, nombre / sur) : null)
const enPourcents = (valeur) => Math.round(100 * valeur)
const ecrireTaux = (valeur) => (valeur === null ? NON_DISPONIBLE : `${enPourcents(valeur)}\u00a0%`)

/// Écart arrondi, à montrer avec sa flèche ; sans `sens` quand il n'y en a pas.
function ecrireEcart(ecart, unite) {
  if (ecart === 0) return { texte: 'stable' }
  return { sens: ecart > 0 ? 'hausse' : 'baisse', texte: `${ecrireNombre(Math.abs(ecart))}\u00a0${unite}` }
}
const ecartDeNombre = (valeur, avant) => (avant > 0 ? ecrireEcart(enPourcents((valeur - avant) / avant), '%') : { texte: SANS_COMPARAISON })
function ecartDeTaux(valeur, avant) {
  if (valeur === null || avant === null) return { texte: SANS_COMPARAISON }
  // Entre les deux taux arrondis, comme on les lit : sinon « 15 % » contre « 16 % » pourrait donner 2 points.
  const points = enPourcents(valeur) - enPourcents(avant)
  return ecrireEcart(points, Math.abs(points) === 1 ? 'point' : 'points')
}

// ── Résumé ───────────────────────────────────────────────────────────────────
/// Additionne un événement, tous détails confondus ou pour un seul, entre deux jours compris.
function totaliser(lignes, debut, fin) {
  const retenues = lignes.filter(({ jour }) => jour >= debut && jour <= fin)
  return (evenement, detail) => retenues
    .filter((ligne) => ligne.evenement === evenement && (detail === undefined || ligne.detail === detail))
    .reduce((somme, { total }) => somme + total, 0)
}

function mesurer(total) {
  const visites = total('visite')
  const installations = total('installation')
  const lancees = total('partie_lancee')
  return {
    visites,
    installations,
    lancees,
    retours: total('retour'),
    installe: taux(installations, visites),
    finies: taux(total('partie_finie'), lancees),
  }
}

/// Les `jours` derniers jours terminés et les `jours` d'avant, ou `null` si ceux-ci n'existent pas ou n'ont pas
/// été comptés en entier : le premier jour compté ne l'est jamais, le compteur a commencé en cours de journée.
/// Le jour en cours n'y est pas : à peine commencé, il passerait pour une baisse.
function mesurerPourComparer(lignes, jours, premier, jourEnCours) {
  if (jours === null) return null
  const debut = decaler(jourEnCours, -jours)
  const debutAvant = decaler(debut, -jours)
  if (premier >= debutAvant) return null
  return {
    recentes: mesurer(totaliser(lignes, debut, decaler(jourEnCours, -1))),
    avant: mesurer(totaliser(lignes, debutAvant, decaler(debut, -1))),
  }
}

/// La valeur de chaque tuile compte le jour en cours ; son écart, non (`mesurerPourComparer`).
function decrireTuiles(mesures, comparees, { nom, jours }) {
  const comparer = (cle, ecrireLEcart, suite = '') => {
    if (jours === null) return { texte: DEPUIS_LE_DEBUT }
    if (!comparees) return { texte: SANS_COMPARAISON }
    const { sens, texte } = ecrireLEcart(comparees.recentes[cle], comparees.avant[cle])
    return { sens, texte: sens ? texte + suite : texte }
  }
  const nombre = (titre, cle, suite) => ({ nom: titre, valeur: ecrireNombre(mesures[cle]), ecart: comparer(cle, ecartDeNombre, suite) })
  const part = (titre, cle) => ({ nom: titre, valeur: ecrireTaux(mesures[cle]), ecart: comparer(cle, ecartDeTaux) })
  return [
    nombre('Visites', 'visites', ` sur ${nom}`),
    nombre('Installations', 'installations', ` sur ${nom}`),
    part('Taux d’installation', 'installe'),
    nombre('Parties lancées', 'lancees'),
    part('Parties finies', 'finies'),
    nombre('Retours sur l’appli', 'retours'),
  ]
}

/// Ajoute à chaque barre sa longueur, en part de la plus longue.
function mettreALEchelle(barres) {
  const maximum = Math.max(...barres.map(({ total }) => total))
  return barres.map((barre) => ({ ...barre, longueur: maximum > 0 ? barre.total / maximum : 0 }))
}

/// La part des compositions faites à la main qui ont chaque rôle, parmi celles des modes qui le proposent, de la plus
/// grande à la plus petite, puis les rôles qu'aucune n'a proposés. Vide tant qu'aucune composition n'a été comptée.
function mesurerLesRoles(lignes, total) {
  if (!lignes.some(({ evenement }) => evenement === 'composition')) return []
  const parts = ROLES.map(({ id, nom, modes }) => {
    const proposees = modes.reduce((somme, mode) => somme + total('composition', mode), 0)
    return { nom, part: taux(total('role', id), proposees) }
  })
  return parts
    .sort((a, b) => (b.part ?? -1) - (a.part ?? -1))
    .map(({ nom, part }) => (part === null
      ? { nom, valeur: NON_DISPONIBLE, suite: '', longueur: 0 }
      : { nom, valeur: String(enPourcents(part)), suite: '%', longueur: part }))
}

/// La part de chaque niveau dans les questions tirées, de la plus grande à la plus petite. Vide tant qu'aucune
/// question n'a été comptée.
function mesurerLesQuestions(lignes, total) {
  if (!lignes.some(({ evenement }) => evenement === 'question')) return []
  const toutes = total('question')
  const niveaux = NIVEAUX.map(([detail, nom]) => {
    const tirees = total('question', detail)
    const part = taux(tirees, toutes) ?? 0
    const suite = `%, ${ecrireNombre(tirees)}\u00a0${tirees > 1 ? 'questions' : 'question'}`
    return { nom, valeur: String(enPourcents(part)), suite, longueur: part }
  })
  return niveaux.sort((a, b) => b.longueur - a.longueur)
}

/// Tout ce que montre le tableau pour une période, à partir de toutes les lignes (une au moins).
export function resumer(lignes, periode, aujourdhui) {
  const jours = lignes.map(({ jour }) => jour).sort()
  const premier = jours[0]
  // L'horloge du téléphone peut retarder sur celle de la base.
  const fin = jours.at(-1) > aujourdhui ? jours.at(-1) : aujourdhui
  const debut = periode.jours === null ? premier : decaler(fin, 1 - periode.jours)

  const total = totaliser(lignes, debut, fin)
  const mesures = mesurer(total)
  const visites = new Map(lignes.filter(({ evenement }) => evenement === 'visite').map((ligne) => [ligne.jour, ligne.total]))
  const appuis = total('appui_installer')
  const partDesVisites = (nombre) => (mesures.visites > 0 ? ecrireTaux(taux(nombre, mesures.visites)) : '')

  return {
    tuiles: decrireTuiles(mesures, mesurerPourComparer(lignes, periode.jours, premier, fin), periode),
    visites: joursEntre(debut, fin).map((jour) => ({ jour, total: visites.get(jour) ?? 0 })),
    parcours: mettreALEchelle([
      { nom: 'Visites', total: mesures.visites, part: '' },
      { nom: 'Appuis « Installer »', total: appuis, part: partDesVisites(appuis) },
      { nom: 'Installations', total: mesures.installations, part: partDesVisites(mesures.installations) },
    ]),
    modes: mettreALEchelle(MODES.map(([detail, nom]) => {
      const lancees = total('partie_lancee', detail)
      const finies = taux(total('partie_finie', detail), lancees)
      return { nom, total: lancees, part: finies === null ? '' : `${ecrireTaux(finies)} finies` }
    }).sort((a, b) => b.total - a.total)),
    tablees: mettreALEchelle(TABLEES.map(([detail, nom]) => ({ nom, total: total('tablee', detail), part: '' }))),
    roles: mesurerLesRoles(lignes, total),
    questions: mesurerLesQuestions(lignes, total),
  }
}

// ── Graphique ────────────────────────────────────────────────────────────────
export const HAUT = 18
export const HAUTEUR = 150
const ECART_MAX = 2
const ARRONDI_MAX = 3

/// Une colonne par total : son tracé (vide à zéro), son milieu et son sommet, dans un dessin de `largeur` px.
export function tracerColonnes(totaux, largeur) {
  const maximum = Math.max(...totaux)
  const pas = largeur / totaux.length
  // Un long historique resserre les colonnes jusqu'à moins d'un pixel : l'écart suit.
  const ecart = Math.min(ECART_MAX, pas / 4)
  const epaisseur = pas - ecart
  const bas = HAUT + HAUTEUR
  return totaux.map((total, rang) => {
    const hauteur = maximum > 0 ? (HAUTEUR * total) / maximum : 0
    const gauche = rang * pas + ecart / 2
    const sommet = bas - hauteur
    const r = Math.min(ARRONDI_MAX, epaisseur / 2, hauteur)
    const n = (valeur) => Number(valeur.toFixed(2))
    const trace = hauteur > 0
      ? `M${n(gauche)} ${bas}V${n(sommet + r)}q0 ${n(-r)} ${n(r)} ${n(-r)}h${n(epaisseur - 2 * r)}q${n(r)} 0 ${n(r)} ${n(r)}V${bas}z`
      : ''
    return { trace, milieu: gauche + epaisseur / 2, sommet }
  })
}
