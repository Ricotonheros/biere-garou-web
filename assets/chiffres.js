// Tableau des chiffres : connexion par mot de passe, lecture des totaux, dessin (maquettes 39 à 41).
//
// Cette page ne protège rien : c'est la base qui ne rend les chiffres qu'à leur propriétaire
// (supabase/migrations/20261227_kpi.sql). Les adresses et les corps suivent auth-js et postgrest-js 2.116.
import {
  HAUT, HAUTEUR, PERIODES, ecrireNombre, jourComplet, jourCourt, jourDeParis, lireLignes, resumer, tracerColonnes,
} from './chiffres-calculs.js'

// Les seules adresses que la politique de contenu de la page laisse joindre.
const CONNEXION = 'https://idrjsdbqhdwxhdbbrlkj.supabase.co/auth/v1/token?grant_type=password'
const FERMETURE = 'https://idrjsdbqhdwxhdbbrlkj.supabase.co/auth/v1/logout?scope=local'
const CHIFFRES = 'https://idrjsdbqhdwxhdbbrlkj.supabase.co/rest/v1/rpc/chiffres'
// Faite pour être publique : elle désigne le projet et n'ouvre pas les chiffres.
const CLE_PUBLIQUE = 'sb_publishable_5E3X-92efF6Fy1-KxQiWSw_stUjeOvX'
const DELAI_MS = 15_000

// Le compteur n'existait pas avant.
const PREMIER_JOUR = '2026-12-01'
// L'API coupe une réponse trop longue sans le dire : on lit page après page jusqu'à une page vide.
const LIGNES_PAR_PAGE = 1000
const PAGES_MAX = 100

// Dans l'onglet et pas au-delà (sessionStorage) : d'autres sites partagent l'origine de celui-ci, et liraient
// un jeton laissé dans localStorage. Le prix : se reconnecter dans chaque onglet, et au bout d'une heure.
const CLE_SESSION = 'bg_chiffres_session'

// Adresse inconnue, mot de passe faux ou illisible : la page ne dit pas lequel.
const IDENTIFIANTS_REFUSES = [400, 401, 422]

const CONNEXION_EN_COURS = 'Connexion en cours.'
const IDENTIFIANTS_FAUX = 'Adresse ou mot de passe incorrect.'
const CONNEXION_IMPOSSIBLE = 'Connexion impossible. Réessaie plus tard.'
const CONNEXION_EXPIREE = 'Ta connexion a expiré. Reconnecte-toi.'
const COMPTE_REFUSE = 'Ce compte n’ouvre pas les chiffres.'
// Ce que dit un bloc dont le comptage n'a encore rien donné.
const PAS_ENCORE = { roles: 'Pas encore de parties avec ce comptage.', questions: 'Pas encore de questions comptées.' }

const VUES = ['connexion', 'chargement', 'vide', 'erreur', 'tableau']
const e = (id) => document.getElementById(id)

let session = null
let lignes = []
let periode = PERIODES[1]
let visites = []

// ── Session ──────────────────────────────────────────────────────────────────
/// Un navigateur réglé pour refuser le stockage lève une erreur dès qu'on y touche : la session ne tient alors
/// que dans la page, jusqu'à son rechargement.
function garderLaSession(nouvelle) {
  session = nouvelle
  try {
    sessionStorage.setItem(CLE_SESSION, JSON.stringify(nouvelle))
  } catch (erreur) {
    console.warn(erreur)
  }
}

function lireLaSessionGardee() {
  try {
    return JSON.parse(sessionStorage.getItem(CLE_SESSION))
  } catch {
    return null
  }
}

function oublierLaSession() {
  session = null
  try {
    sessionStorage.removeItem(CLE_SESSION)
  } catch {
    // Stockage refusé : il n'y a rien à ôter.
  }
  lignes = []
  visites = []
  for (const id of ['tuiles', 'graphique', 'lignes', 'parcours', 'modes', 'tablees', 'roles', 'questions']) e(id).replaceChildren()
  e('graphique').removeAttribute('aria-label') // il dit le maximum
}

function demanderUneConnexion(annonce) {
  oublierLaSession()
  e('annonce').textContent = annonce
  montrer('connexion')
}

// ── Base ─────────────────────────────────────────────────────────────────────
function joindre(adresse, corps, jeton) {
  const headers = { apikey: CLE_PUBLIQUE, 'content-type': 'application/json' }
  if (jeton) headers.authorization = `Bearer ${jeton}`
  return fetch(adresse, {
    method: 'POST', headers, body: JSON.stringify(corps), signal: AbortSignal.timeout(DELAI_MS),
    cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  })
}

class AccesRefuse extends Error {}

/// Rend la session que ces identifiants ouvrent.
///
/// La réponse porte aussi un jeton de renouvellement, valable bien plus longtemps que l'autre : il n'est pas lu,
/// et la session est fermée aussitôt dans la base, ce qui l'annule. Le jeton d'accès, lui, sert jusqu'à son heure.
async function ouvrirUneSession(identifiants) {
  const reponse = await joindre(CONNEXION, identifiants)
  if (IDENTIFIANTS_REFUSES.includes(reponse.status)) throw new AccesRefuse(IDENTIFIANTS_FAUX)
  if (!reponse.ok) throw new Error(`connexion : réponse ${reponse.status}`)
  const { access_token: jeton, expires_in: duree } = await reponse.json()
  if (!jeton || !(duree > 0)) throw new TypeError('connexion : réponse illisible')
  revoquer(jeton)
  return { jeton, fin: Date.now() + duree * 1000 }
}

/// Ferme la session dans la base, ce qui annule son jeton de renouvellement. Un échec est ignoré.
function revoquer(jetonDAcces) {
  joindre(FERMETURE, {}, jetonDAcces).catch(() => {})
}

async function lireLesChiffres(jeton) {
  const toutes = []
  for (let page = 0; page < PAGES_MAX; page += 1) {
    const adresse = `${CHIFFRES}?order=jour,evenement,detail&limit=${LIGNES_PAR_PAGE}&offset=${toutes.length}`
    const reponse = await joindre(adresse, { depuis: PREMIER_JOUR }, jeton)
    if (reponse.status === 401) throw new AccesRefuse(CONNEXION_EXPIREE)
    if (reponse.status === 403) throw new AccesRefuse(COMPTE_REFUSE)
    if (!reponse.ok) throw new Error(`chiffres : réponse ${reponse.status}`)
    const recues = lireLignes(await reponse.json())
    if (recues.length === 0) return toutes
    toutes.push(...recues)
  }
  throw new Error(`chiffres : plus de ${PAGES_MAX} pages`)
}

// ── Actions ──────────────────────────────────────────────────────────────────
async function seConnecter(evenement) {
  evenement.preventDefault() // la politique de contenu interdit au navigateur d'envoyer un formulaire
  const motDePasse = e('mot-de-passe')
  const identifiants = { email: e('adresse').value, password: motDePasse.value }
  motDePasse.value = ''
  figerLeFormulaire(true)
  e('annonce').textContent = CONNEXION_EN_COURS
  let refus = ''
  try {
    garderLaSession(await ouvrirUneSession(identifiants))
  } catch (erreur) {
    refus = erreur instanceof AccesRefuse ? erreur.message : CONNEXION_IMPOSSIBLE
  }
  figerLeFormulaire(false)
  if (!refus) return charger()
  e('annonce').textContent = refus
  motDePasse.focus() // vidé : c'est lui qu'il faut retaper
}

function figerLeFormulaire(fige) {
  for (const champ of e('identifiants').elements) champ.disabled = fige
}

async function charger() {
  if (!session) return demanderUneConnexion('')
  if (!(Date.now() < session.fin)) return demanderUneConnexion(CONNEXION_EXPIREE)
  montrer('chargement')
  try {
    lignes = await lireLesChiffres(session.jeton)
  } catch (erreur) {
    if (erreur instanceof AccesRefuse) return demanderUneConnexion(erreur.message)
    console.warn(erreur)
    return montrer('erreur')
  }
  if (lignes.length === 0) return montrer('vide')
  dessiner()
  montrer('tableau')
}

function deconnecter() {
  // Second essai : la fermeture demandée à la connexion a pu échouer. Sinon, celle-ci ne change rien.
  revoquer(session.jeton)
  demanderUneConnexion('')
}

// ── Dessin ───────────────────────────────────────────────────────────────────
function montrer(vue) {
  for (const id of VUES) e(id).hidden = id !== vue
}

/// Tout texte passe par ici ou par `textContent` : une donnée ne devient jamais une balise.
function creer(balise, classe, ...contenu) {
  const element = document.createElement(balise)
  element.className = classe
  element.append(...contenu)
  return element
}

function creerTuile({ nom, valeur, ecart: { sens, texte } }) {
  const ecart = creer('p', 'ecart')
  if (sens) {
    const fleche = creer('span', 'fleche', sens === 'hausse' ? '▲ ' : '▼ ')
    fleche.setAttribute('aria-hidden', 'true')
    ecart.append(fleche, creer('span', 'lu', `en ${sens} de `))
  }
  ecart.append(texte)
  return creer('div', 'tuile', creer('p', 'nom', nom), creer('p', 'valeur', valeur), ecart)
}

/// `suite` se lit collée à la valeur, `part` à côté.
function creerBarre({ nom, total, valeur = ecrireNombre(total), suite, part, longueur }) {
  const remplie = creer('div', '')
  remplie.style.width = `${100 * longueur}%`
  const valeurs = creer('span', '', creer('b', '', valeur))
  if (suite) valeurs.append(creer('span', 'part', suite))
  if (part) valeurs.append(' ', creer('span', 'part', part))
  return creer('div', 'barre', creer('p', '', creer('span', '', nom), valeurs), creer('div', 'piste', remplie))
}

function creerBoutonDePeriode(choix) {
  const bouton = creer('button', '', choix.nom)
  bouton.type = 'button'
  bouton.setAttribute('aria-pressed', String(choix === periode))
  bouton.addEventListener('click', () => {
    periode = choix
    for (const autre of e('periodes').children) autre.setAttribute('aria-pressed', String(autre === bouton))
    dessiner()
  })
  return bouton
}

function dessiner() {
  const resume = resumer(lignes, periode, jourDeParis(new Date()))
  visites = resume.visites
  e('tuiles').replaceChildren(...resume.tuiles.map(creerTuile))
  for (const id of ['parcours', 'modes', 'tablees', 'roles', 'questions']) e(id).replaceChildren(...resume[id].map(creerBarre))
  for (const [id, phrase] of Object.entries(PAS_ENCORE)) {
    if (resume[id].length === 0) e(id).append(creer('p', 'remarque', phrase))
  }
  e('lignes').replaceChildren(...visites.toReversed().map(({ jour, total }) => {
    const entete = creer('th', '', jourComplet(jour))
    entete.scope = 'row'
    return creer('tr', '', entete, creer('td', '', ecrireNombre(total)))
  }))
  dessinerLeGraphique()
}

function dessinerLeGraphique() {
  const graphique = e('graphique')
  const largeur = graphique.getBoundingClientRect().width
  if (largeur === 0 || visites.length === 0) return // caché : redessiné quand il s'affiche
  const forme = (balise, attributs, texte = '') => {
    const element = document.createElementNS(graphique.namespaceURI, balise)
    for (const [nom, valeur] of Object.entries(attributs)) element.setAttribute(nom, valeur)
    element.textContent = texte
    return element
  }
  const totaux = visites.map(({ total }) => total)
  const maximum = Math.max(...totaux)
  const colonnes = tracerColonnes(totaux, largeur)
  const bas = HAUT + HAUTEUR
  const formes = [0, 0.5, 1].map((part) => {
    const y = bas - HAUTEUR * part
    return forme('line', { x1: 0, x2: largeur, y1: y, y2: y })
  })
  colonnes.forEach(({ trace }, rang) => {
    if (!trace) return
    const { jour, total } = visites[rang]
    const colonne = forme('path', { d: trace })
    colonne.append(forme('title', {}, `${jourComplet(jour)} : ${ecrireNombre(total)}`))
    formes.push(colonne)
  })
  if (maximum > 0) {
    const { milieu, sommet } = colonnes[totaux.indexOf(maximum)]
    const x = Math.min(Math.max(milieu, 14), largeur - 14) // le nombre reste entier au bord
    formes.push(forme('text', { class: 'sommet', x, y: sommet - 5, 'text-anchor': 'middle' }, ecrireNombre(maximum)))
  }
  const [premier, dernier] = [visites[0].jour, visites.at(-1).jour]
  const ecrireLeJour = premier.slice(0, 4) === dernier.slice(0, 4) ? jourCourt : jourComplet
  formes.push(
    forme('text', { x: 0, y: bas + 18 }, ecrireLeJour(premier)),
    forme('text', { x: largeur, y: bas + 18, 'text-anchor': 'end' }, ecrireLeJour(dernier)),
  )
  const duree = periode.jours === null ? 'depuis le début' : `sur ${periode.nom}`
  graphique.setAttribute('aria-label', `Visites par jour ${duree}, maximum ${ecrireNombre(maximum)}`)
  graphique.replaceChildren(...formes)
}

function basculer() {
  const enTableau = e('releve').hidden
  e('releve').hidden = !enTableau
  // `hidden` n'est pas une propriété d'un élément SVG.
  e('graphique').toggleAttribute('hidden', enTableau)
  e('bascule').setAttribute('aria-expanded', String(enTableau))
  e('bascule').textContent = enTableau ? 'Voir le graphique' : 'Voir en tableau'
}

// ── Démarrage ────────────────────────────────────────────────────────────────
/// Rien n'est attendu après « # » : ce qu'un lien y a mis n'est pas lu, et ne reste pas dans l'adresse.
function effacerLeFragment() {
  if (location.hash) history.replaceState(null, '', location.pathname)
}

function demarrer() {
  effacerLeFragment()
  window.addEventListener('hashchange', effacerLeFragment)
  e('periodes').append(...PERIODES.map(creerBoutonDePeriode))
  e('identifiants').addEventListener('submit', seConnecter)
  e('actualiser').addEventListener('click', charger)
  e('reessayer').addEventListener('click', charger)
  e('deconnecter').addEventListener('click', deconnecter)
  e('bascule').addEventListener('click', basculer)
  new ResizeObserver(dessinerLeGraphique).observe(e('graphique'))
  session = lireLaSessionGardee()
  charger()
}

// Dans le cadre d'un autre site, la page reste vide : ni bouton à détourner, ni chiffre à montrer.
if (window.top === window.self) demarrer()
