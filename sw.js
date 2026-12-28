// Service worker du jeu. Il remplace à la même adresse celui de la version JavaScript (public/sw.js),
// déjà installé chez les joueurs : son nom de fichier et CACHE_PREFIX ne doivent pas changer.
// Les deux jetons ci-dessous (version et liste des fichiers) sont remplacés par rust/construire.sh.
//
// Surface réseau : seules les requêtes GET de même origine sous le scope sont interceptées.
const VERSION = '06a20fdcc34f'
const PRECACHE = ['assets/biere-garou-web-dxhb7655e417c6a990.js','assets/biere-garou-web_bg-dxh4d7474dc6f344d69.wasm','assets/medias/background.webp','assets/medias/cartes/ancien.webp','assets/medias/cartes/chasseur.webp','assets/medias/cartes/cupidon.webp','assets/medias/cartes/dos.webp','assets/medias/cartes/fille.webp','assets/medias/cartes/loup.webp','assets/medias/cartes/maire.webp','assets/medias/cartes/picolo.webp','assets/medias/cartes/sorciere.webp','assets/medias/cartes/villageois.webp','assets/medias/cartes/voyante.webp','assets/medias/logo.webp','assets/polices/AlegreyaSC_700Bold.ttf','assets/polices/Alegreya_400Regular.ttf','assets/polices/Alegreya_400Regular_Italic.ttf','assets/polices/Alegreya_500Medium.ttf','assets/polices/Alegreya_700Bold.ttf','assets/polices/PirataOne_400Regular.ttf','assets/polices/alegreya-LICENSE.txt','assets/polices/alegreya-LICENSE_FONT.txt','assets/polices/alegreya-sc-LICENSE.txt','assets/polices/alegreya-sc-LICENSE_FONT.txt','assets/polices/pirata-one-LICENSE.txt','assets/polices/pirata-one-LICENSE_FONT.txt','assets/style-163c579d09b7fb3e.css','icons/apple-touch-icon.png','icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png','index.html','manifest.webmanifest'] // chemins relatifs au scope

// Aussi celui des caches de la version JavaScript, que le ménage ci-dessous supprime donc. L'origine
// est partagée avec d'autres sites : rien d'autre ne doit être touché.
const CACHE_PREFIX = 'biere-garou-'
const CACHE_NAME = `${CACHE_PREFIX}${VERSION}`
const SCOPE_URL = self.registration.scope // se termine par "/", donc suit le sous-chemin publié
const INDEX_URL = new URL('index.html', SCOPE_URL).href
// Au-delà, on repasse au cache : une connexion qui rame ne doit pas bloquer l'ouverture.
const NETWORK_TIMEOUT_MS = 4000
// L'hébergeur redirige tout dès qu'un domaine personnalisé est réglé. Le navigateur refuse une réponse
// redirigée à une navigation, même sortie du cache : le jeu installé ne s'ouvrirait plus.
const REDIRECT = 'error'
// Une autre page que le jeu, s'il y en a une à côté de lui : le navigateur la demande lui-même au réseau.
const OTHER_PAGE = /\/[^/]+\.html$/

// Seul endroit où le cache est écrit, et addAll est atomique : il contient toujours une version
// entière. Y ranger au passage un index.html plus récent laisserait, si le réseau coupe avant la fin
// du chargement, une page sans ses fichiers.
self.addEventListener('install', (event) => {
  event.waitUntil(precache())
  // Pas de skipWaiting : une page ouverte garde ses fichiers jusqu'à sa fermeture.
})

async function precache() {
  const cache = await caches.open(CACHE_NAME)
  await cache.addAll(PRECACHE.map((path) => new Request(new URL(path, SCOPE_URL), { cache: 'reload', redirect: REDIRECT })))
  // Juste après une publication, un relais de l'hébergeur peut rendre encore la page d'avant. Gardée ici,
  // elle ouvrirait un jeu vide hors ligne : l'installation échoue, et reprend à l'ouverture suivante.
  const page = await (await cache.match(INDEX_URL)).text()
  const missing = PRECACHE.filter((path) => /^assets\/[^/]+\.(js|css)$/.test(path) && !page.includes(path))
  if (missing.length > 0) throw new Error(`index.html d'une autre version : ${missing.join(', ')}`)
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map((name) => caches.delete(name))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE_URL)) return

  const page = url.origin + url.pathname
  if (request.mode === 'navigate' && OTHER_PAGE.test(page) && page !== INDEX_URL) return

  // Toute autre navigation sert index.html : le jeu est une page unique.
  event.respondWith(request.mode === 'navigate' ? networkFirstIndex() : cacheFirst(request))
})

// Une page plus récente que le cache y manque ses fichiers à empreinte (script, wasm, style) : ils
// viennent alors du réseau. Les images et les polices, sans empreinte, restent celles du cache.
async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME)
  return (await cache.match(request)) ?? fetch(request)
}

async function networkFirstIndex() {
  try {
    const response = await fetch(INDEX_URL, { signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS), cache: 'no-cache', redirect: REDIRECT })
    if (!response.ok) throw new Error(`index.html : ${response.status}`)
    await response.clone().blob() // le délai vaut aussi pour le corps : jamais de page à moitié reçue
    return response
  } catch (error) {
    const cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(INDEX_URL)
    if (cached) return cached
    throw error
  }
}
