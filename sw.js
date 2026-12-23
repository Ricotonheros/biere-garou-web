// public/sw.js : service worker de la PWA Bière-Garou.
// Les jetons __VERSION__ et __PRECACHE__ sont remplacés par scripts/postbuild-web.mjs (liste des
// fichiers de dist/ + empreinte). Un sw.js qui garde un jeton n'est pas déployable : le post-traitement
// échoue dans ce cas.
//
// Surface réseau (Porte S) : seules les requêtes GET same-origin sous le scope sont interceptées.
// POST, requêtes cross-origin (Supabase, polices tierces) et tout le reste passent sans toucher au cache.
const VERSION = '669c1b962f3f'
const PRECACHE = ["assets/assets/background.1d9f41654744f04896a0331ebed06e6a.webp","assets/assets/cards/ancien.9a11c6ce35b7e4882aafeefaca9435b7.webp","assets/assets/cards/chasseur.ea5711db766139a949361181d8320de8.webp","assets/assets/cards/cupidon.b7a4687de3aa365ab458d80d65e4ab4a.webp","assets/assets/cards/dos.a07a91f0ed9bc3c3e46459540a1ed3a1.webp","assets/assets/cards/fille.69698c5d3a7eee4f039f2844d1adc200.webp","assets/assets/cards/loup.d1d64e50d4882ff95ad072fdee937678.webp","assets/assets/cards/maire.3a429efef906d1381d3534248b027561.webp","assets/assets/cards/picolo.72f587ee59bc50ace55273d222e3d66c.webp","assets/assets/cards/sorciere.d7ac825911c6ac6c5c8aeaf1033e3f03.webp","assets/assets/cards/villageois.645a967071ff084df7d3286d34efced7.webp","assets/assets/cards/voyante.60741b29ad3c736dad1de1539b9ce658.webp","assets/assets/logo.407927ecc5c79e892702ac9c3323cce4.webp","assets/node_modules/@expo-google-fonts/alegreya/400Regular/Alegreya_400Regular.e904c20b488656b7e5c1084794e2170c.ttf","assets/node_modules/@expo-google-fonts/alegreya/400Regular_Italic/Alegreya_400Regular_Italic.d5f4aa552fc7b6522237c3a5722f0d58.ttf","assets/node_modules/@expo-google-fonts/alegreya/500Medium/Alegreya_500Medium.180821ccf157468310c11ce690746b4c.ttf","assets/node_modules/@expo-google-fonts/alegreya/700Bold/Alegreya_700Bold.4252cc9918743bc72bb1dd0a7ece1655.ttf","assets/node_modules/@expo-google-fonts/alegreya-sc/700Bold/AlegreyaSC_700Bold.a19456ea7020629c08f469f97b827821.ttf","assets/node_modules/@expo-google-fonts/pirata-one/400Regular/PirataOne_400Regular.22836c06c763d8aa2aa6719994c2d276.ttf","assets/node_modules/@react-navigation/elements/lib/module/assets/back-icon-mask.0a328cd9c1afd0afe8e3b1ec5165b1b4.png","assets/node_modules/@react-navigation/elements/lib/module/assets/back-icon.35ba0eaec5a4f5ed12ca16fabeae451d.png","assets/node_modules/@react-navigation/elements/lib/module/assets/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55.png","assets/node_modules/@react-navigation/elements/lib/module/assets/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@2x.png","assets/node_modules/@react-navigation/elements/lib/module/assets/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@3x.png","assets/node_modules/@react-navigation/elements/lib/module/assets/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@4x.png","assets/node_modules/@react-navigation/elements/lib/module/assets/close-icon.808e1b1b9b53114ec2838071a7e6daa7.png","assets/node_modules/@react-navigation/elements/lib/module/assets/close-icon.808e1b1b9b53114ec2838071a7e6daa7@2x.png","assets/node_modules/@react-navigation/elements/lib/module/assets/close-icon.808e1b1b9b53114ec2838071a7e6daa7@3x.png","assets/node_modules/@react-navigation/elements/lib/module/assets/close-icon.808e1b1b9b53114ec2838071a7e6daa7@4x.png","assets/node_modules/@react-navigation/elements/lib/module/assets/search-icon.286d67d3f74808a60a78d3ebf1a5fb57.png","favicon.ico","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","index.html","manifest.webmanifest","metadata.json","_expo/static/js/web/index-5202f5ab217bcec88281227dbaa89874.js"] // chemins relatifs au scope, ex. "index.html", "_expo/static/js/web/entry-xxx.js"

const CACHE_PREFIX = 'biere-garou-'
const CACHE_NAME = `${CACHE_PREFIX}${VERSION}`
const SCOPE_URL = self.registration.scope // se termine par "/", donc suit le sous-chemin publié
const INDEX_URL = new URL('index.html', SCOPE_URL).href
// Noms hachés par Expo : le contenu ne change jamais sous un même nom, donc cache d'abord.
const HASHED_PREFIXES = ['_expo/static/', 'assets/'].map((path) => new URL(path, SCOPE_URL).href)
// Au-delà, on repasse au cache : une connexion de bar qui rame ne doit pas bloquer l'ouverture.
const NETWORK_TIMEOUT_MS = 4000

self.addEventListener('install', (event) => {
  // addAll est atomique : un fichier manquant fait échouer l'installation et l'ancienne version reste en place.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(PRECACHE.map((path) => new Request(new URL(path, SCOPE_URL), { cache: 'reload' }))),
    ),
  )
  // Pas de skipWaiting : une page ouverte garde ses fichiers jusqu'à sa fermeture, sinon une image
  // chargée tard pourrait réclamer un nom supprimé par le déploiement suivant.
})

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

  if (request.mode === 'navigate') {
    // Toute navigation sert index.html : l'app est une page unique, sans routes serveur.
    event.respondWith(networkFirst(INDEX_URL))
  } else if (HASHED_PREFIXES.some((prefix) => url.href.startsWith(prefix))) {
    event.respondWith(cacheFirst(request))
  } else {
    event.respondWith(networkFirst(request.url))
  }
})

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (isCacheable(response)) await cache.put(request, response.clone())
  return response
}

async function networkFirst(url) {
  const cache = await caches.open(CACHE_NAME)
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS), cache: 'no-cache' })
    if (isCacheable(response)) await cache.put(url, response.clone())
    return response
  } catch (error) {
    const cached = await cache.match(url)
    if (cached) return cached
    throw error
  }
}

// Une erreur 404 ou une réponse opaque ne doit jamais remplacer une bonne copie.
function isCacheable(response) {
  return response.ok && response.type === 'basic'
}
