import { useEffect, useRef } from 'react'
import type * as THREE from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'

import { log } from '#/lib/log.ts'
import {
  axesOrbite,
  plusGros,
  positionsAuTemps,
  type SystemeDepenses,
} from '#/lib/facturation/systemeDepenses.ts'
import {
  compteurImages,
  LIBELLES_MAX,
  RAYON_SURVOL_MIN_PX,
  seChevauchent,
  type Rect,
  type VueGalaxieProps,
} from '#/components/facturation/galaxieVue.ts'
import { montantCourt } from '#/components/facturation/galaxieFormat.ts'

/*
 * Rendu three.js de la galaxie des dépenses (étape 3 du plan
 * facturation-galaxie-depenses). Chargé À LA DEMANDE : ce module est importé
 * par `lazy` depuis `GalaxieDepenses.tsx`, et three lui-même par `import()`
 * au montage (patron des effets d'artefact) ; un échec de chargement bascule
 * sur le plan 2D, jamais d'écran blanc.
 *
 * Coût par image constant et faible :
 *  - une géométrie INSTANCIÉE par famille (soleils, planètes et lunes, halos,
 *    orbites) : une poignée d'appels de dessin quel que soit le nombre
 *    d'astres ; positions calculées par `positionsAuTemps` (linéaire) ;
 *  - fond étoilé, poussière de la spirale et nébuleuses STATIQUES ;
 *  - halo plein écran (bloom) seulement si le poste suit (images/s mesurées
 *    sur 2 s au démarrage, retiré si elles chutent) ; densité de pixels ≤ 1,5 ;
 *  - la boucle de rendu S'ARRÊTE quand rien ne bouge (pause, mouvement réduit)
 *    et quand l'onglet ou la scène est caché ; survol par projection écran
 *    (aucun lancer de rayon sur la géométrie).
 *
 * Caméra (D2) : vraie 3D, inclinaison bornée (jamais rasante), focale
 * étroite (32°) et zoom borné pour que les tailles restent comparables.
 */

type Three = typeof import('three')

interface Libs {
  T: Three
  OrbitControls: typeof OrbitControls
}

const DPR_MAX = 1.5
const FOV = 32
const POLAIRE_MIN = 0.22 // rad depuis la verticale : vue de dessus presque
const POLAIRE_MAX = 1.12 // ~64° : jamais rasante
const POLAIRE_DEPART = 0.86
const AZIMUT_DEPART = 0.55

/* ---------- Shaders ---------- */

const VS_ASTRE = /* glsl */ `
attribute vec3 aCentre;
attribute float aRayon;
attribute vec3 aCouleur;
attribute vec3 aLumiere;
attribute float aEclat;
attribute float aGraine;
varying vec3 vNormale;
varying vec3 vMonde;
varying vec3 vCouleur;
varying vec3 vLumiere;
varying float vEclat;
varying float vGraine;
void main() {
  vec3 monde = aCentre + position * aRayon;
  vNormale = normal;
  vMonde = monde;
  vCouleur = aCouleur;
  vLumiere = aLumiere;
  vEclat = aEclat;
  vGraine = aGraine;
  gl_Position = projectionMatrix * viewMatrix * vec4(monde, 1.0);
}
`

const FS_PLANETE = /* glsl */ `
varying vec3 vNormale;
varying vec3 vMonde;
varying vec3 vCouleur;
varying vec3 vLumiere;
varying float vEclat;
varying float vGraine;
void main() {
  vec3 n = normalize(vNormale);
  vec3 l = normalize(vLumiere - vMonde);
  vec3 v = normalize(cameraPosition - vMonde);
  float d = dot(n, l);
  float jour = smoothstep(-0.18, 0.9, d);
  float bandes = 0.88 + 0.12 * sin(n.y * (7.0 + vGraine * 9.0) + vGraine * 40.0)
    * (0.6 + 0.4 * sin(n.x * 3.0 + vGraine * 11.0));
  float bord = pow(1.0 - max(dot(n, v), 0.0), 2.6);
  float brillant = pow(max(dot(reflect(-l, n), v), 0.0), 28.0) * step(0.0, d);
  vec3 c = vCouleur * bandes * (0.16 + 0.95 * jour);
  c += mix(vCouleur, vec3(1.0), 0.35) * bord * (0.25 + 0.75 * jour) * 0.9;
  c += vec3(1.0) * brillant * 0.22;
  gl_FragColor = vec4(c * vEclat, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const FS_SOLEIL = /* glsl */ `
uniform float uTemps;
varying vec3 vNormale;
varying vec3 vMonde;
varying vec3 vCouleur;
varying float vEclat;
varying float vGraine;
void main() {
  vec3 n = normalize(vNormale);
  vec3 v = normalize(cameraPosition - vMonde);
  float mu = max(dot(n, v), 0.0);
  float grain = 0.9 + 0.1 * sin(n.x * 23.0 + uTemps * 0.7 + vGraine * 9.0)
    * sin(n.y * 19.0 - uTemps * 0.5) * sin(n.z * 29.0 + vGraine * 5.0);
  vec3 coeur = mix(vCouleur, vec3(1.0, 0.97, 0.9), 0.3) * 1.45;
  vec3 c = mix(vCouleur * 1.35, coeur, pow(mu, 0.55)) * grain;
  c += vCouleur * pow(1.0 - mu, 2.2) * 1.2;
  gl_FragColor = vec4(c * vEclat, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const VS_HALO = /* glsl */ `
attribute vec3 aCentre;
attribute float aTaille;
attribute vec3 aCouleur;
attribute float aEclat;
varying vec2 vUv;
varying vec3 vCouleur;
varying float vEclat;
void main() {
  vec4 vue = viewMatrix * vec4(aCentre, 1.0);
  vue.xy += position.xy * aTaille;
  vUv = position.xy;
  vCouleur = aCouleur;
  vEclat = aEclat;
  gl_Position = projectionMatrix * vue;
}
`

const FS_HALO = /* glsl */ `
varying vec2 vUv;
varying vec3 vCouleur;
varying float vEclat;
void main() {
  float d = length(vUv);
  if (d > 1.0) discard;
  float g = pow(1.0 - d, 2.4) * 0.75 + exp(-d * d * 22.0) * 0.45;
  gl_FragColor = vec4(vCouleur * g * vEclat, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const FS_ANNEAU = /* glsl */ `
uniform vec3 uCouleur;
uniform float uTemps;
varying vec2 vUv;
void main() {
  float d = length(vUv);
  float a = smoothstep(0.84, 0.9, d) * (1.0 - smoothstep(0.93, 0.99, d));
  float ang = atan(vUv.y, vUv.x);
  a *= 0.55 + 0.45 * step(0.0, sin(ang * 12.0 + uTemps * 0.8));
  gl_FragColor = vec4(uCouleur * a, 1.0);
  #include <colorspace_fragment>
}
`

const VS_ORBITE = /* glsl */ `
attribute float aT;
attribute vec3 aCentre;
attribute float aRayon;
attribute vec3 aU;
attribute vec3 aV;
attribute vec3 aCouleur;
attribute float aAlpha;
varying vec3 vCouleur;
varying float vAlpha;
void main() {
  vec3 p = aCentre + aRayon * (cos(aT) * aU + sin(aT) * aV);
  vCouleur = aCouleur;
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`

const FS_ORBITE = /* glsl */ `
varying vec3 vCouleur;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(vCouleur * vAlpha, 1.0);
  #include <colorspace_fragment>
}
`

const VS_POINTS = /* glsl */ `
attribute float aTaille;
attribute vec3 aCouleur;
uniform float uEchelle;
varying vec3 vCouleur;
void main() {
  vec4 vue = viewMatrix * vec4(position, 1.0);
  vCouleur = aCouleur;
  gl_PointSize = max(1.0, aTaille * uEchelle / -vue.z);
  gl_Position = projectionMatrix * vue;
}
`

const FS_POINTS = /* glsl */ `
varying vec3 vCouleur;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = pow(1.0 - d, 1.8);
  gl_FragColor = vec4(vCouleur * a, 1.0);
  #include <colorspace_fragment>
}
`

/* ---------- Aides ---------- */

/** Pseudo-aléa déterministe (mulberry32) : le décor est le même à chaque visite. */
function alea(graine: number) {
  let a = graine >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Scene3D {
  sys: SystemeDepenses
  objets: THREE.Object3D[]
  jetables: { dispose: () => void }[]
  pos: Float32Array // positions modèle (x, y, z)
  scenePos: Float32Array // positions scène (x, haut, z)
  corps: THREE.InstancedBufferGeometry | null
  halos: THREE.InstancedBufferGeometry
  orbites: THREE.InstancedBufferGeometry | null
  soleils: THREE.InstancedBufferGeometry | null
  matSoleil: THREE.ShaderMaterial | null
  eclatBase: Float32Array
  alphaBase: Float32Array
  libelles: { index: number; el: HTMLDivElement; l: number; h: number }[]
  rayonMin: number
}

interface Moteur {
  setSysteme: (sys: SystemeDepenses) => void
  setSelection: (i: number) => void
  setMouvement: (m: boolean) => void
  vueEnsemble: () => void
  detruire: () => void
}

function creerMoteur(
  { T, OrbitControls: Controls }: Libs,
  hote: HTMLDivElement,
  props: { current: VueGalaxieProps },
): Moteur {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  })
  const ratio = Math.min(window.devicePixelRatio || 1, DPR_MAX)
  renderer.setPixelRatio(ratio)
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.setClearColor(0x03050c, 1)
  const canvas = renderer.domElement
  canvas.className = 'absolute inset-0 block h-full w-full touch-none'
  canvas.style.cursor = 'grab'
  hote.appendChild(canvas)
  const calque = document.createElement('div')
  calque.className = 'pointer-events-none absolute inset-0 overflow-hidden'
  hote.appendChild(calque)

  const scene = new T.Scene()
  scene.background = new T.Color(0x03050c)
  const camera = new T.PerspectiveCamera(FOV, 1, 0.5, 50000)
  const controls = new Controls(camera, canvas)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.rotateSpeed = 0.45
  controls.zoomSpeed = 0.9
  controls.panSpeed = 0.7
  controls.screenSpacePanning = false
  controls.minPolarAngle = POLAIRE_MIN
  controls.maxPolarAngle = POLAIRE_MAX

  let largeur = 1
  let hauteur = 1
  let composer: EffectComposer | null = null
  let bloomActif = false
  let bloomEssaye = false
  let detruit = false
  let mouvement = props.current.mouvement
  let selection = -1
  let survol = -1
  let suivi = -1 // astre suivi par la caméra (double clic)
  let temps = 0
  let precedent = 0
  let raf = 0
  let visible = !document.hidden
  let dansLaVue = true
  let mesureJusqua = 0
  let survolDemande = false
  let pointeur = { x: 0, y: 0, dedans: false }
  let constructionMs = 0
  let s: Scene3D | null = null
  const vecSuivi = new T.Vector3()
  let tween: {
    debut: number
    duree: number
    cibleDe: THREE.Vector3
    cibleA: THREE.Vector3
    posDe: THREE.Vector3
    posA: THREE.Vector3
  } | null = null

  const signaler = (fps: number) => {
    hote.dataset.fps = fps.toFixed(1)
    hote.dataset.bloom = String(bloomActif)
    props.current.onMesure?.({ fps, bloom: bloomActif, constructionMs })
    // Bloom seulement si le poste suit ; retiré s'il fait chuter la cadence.
    if (!bloomEssaye && fps >= 55) {
      bloomEssaye = true
      void activerBloom().then(() => {
        mesureJusqua = performance.now() + 2100
        compteur.remettre()
        demander()
      })
    } else if (bloomActif && fps < 40) {
      composer?.dispose()
      composer = null
      bloomActif = false
      hote.dataset.bloom = 'false'
      demander()
    }
  }
  const compteur = compteurImages(signaler)

  async function activerBloom() {
    try {
      const [
        { EffectComposer: EC },
        { RenderPass },
        { UnrealBloomPass },
        { OutputPass },
      ] = await Promise.all([
        import('three/examples/jsm/postprocessing/EffectComposer.js'),
        import('three/examples/jsm/postprocessing/RenderPass.js'),
        import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
        import('three/examples/jsm/postprocessing/OutputPass.js'),
      ])
      if (detruit) return
      const c = new EC(renderer)
      c.setPixelRatio(ratio)
      c.setSize(largeur, hauteur)
      c.addPass(new RenderPass(scene, camera))
      c.addPass(
        new UnrealBloomPass(new T.Vector2(largeur, hauteur), 0.5, 0.35, 0.92),
      )
      c.addPass(new OutputPass())
      composer = c
      bloomActif = true
      hote.dataset.bloom = 'true'
    } catch (err) {
      log.warn('facturation', 'halo lumineux indisponible', err)
    }
  }

  /* ----- Construction de la scène ----- */

  function vider() {
    if (!s) return
    for (const o of s.objets) scene.remove(o)
    for (const j of s.jetables) j.dispose()
    for (const l of s.libelles) l.el.remove()
    s = null
  }

  function attribut(
    g: THREE.InstancedBufferGeometry,
    nom: string,
    donnees: Float32Array,
    taille: number,
    dynamique = false,
  ) {
    const a = new T.InstancedBufferAttribute(donnees, taille)
    if (dynamique) a.setUsage(T.DynamicDrawUsage)
    g.setAttribute(nom, a)
  }

  function versScene(pos: Float32Array, dest: Float32Array) {
    for (let i = 0; i < pos.length; i += 3) {
      dest[i] = pos[i]
      dest[i + 1] = pos[i + 2]
      dest[i + 2] = pos[i + 1]
    }
  }

  function construire(sys: SystemeDepenses) {
    const t0 = performance.now()
    vider()
    const { astres, nbSoleils: nbS } = sys
    const n = astres.length
    const objets: THREE.Object3D[] = []
    const jetables: { dispose: () => void }[] = []
    const pos = new Float32Array(n * 3)
    const scenePos = new Float32Array(n * 3)
    positionsAuTemps(sys, temps, pos)
    versScene(pos, scenePos)
    const R = sys.rayonScene

    const couleurs = new Float32Array(n * 3)
    const c = new T.Color()
    const blanc = new T.Color(1, 1, 1)
    for (let i = 0; i < n; i++) {
      c.set(astres[i].couleur)
      if (astres[i].niveau === 'fournisseur') c.lerp(blanc, 0.32)
      couleurs.set([c.r, c.g, c.b], i * 3)
    }
    const graines = new Float32Array(n)
    for (let i = 0; i < n; i++) graines[i] = astres[i].angle0 / (Math.PI * 2)
    let rayonMin = Infinity
    for (const a of astres) rayonMin = Math.min(rayonMin, a.rayon)

    // Sphère de base (partagée par soleils et corps).
    const sphere = new T.SphereGeometry(1, 48, 32)
    jetables.push(sphere)
    const instancie = (debut: number, fin: number) => {
      const g = new T.InstancedBufferGeometry()
      g.index = sphere.index
      g.setAttribute('position', sphere.getAttribute('position'))
      g.setAttribute('normal', sphere.getAttribute('normal'))
      const k = fin - debut
      const centre = scenePos.slice(debut * 3, fin * 3)
      const rayon = new Float32Array(k)
      const lum = new Float32Array(k * 3)
      const eclat = new Float32Array(k).fill(1)
      for (let i = debut; i < fin; i++) {
        rayon[i - debut] = astres[i].rayon
        const so = astres[i].soleil * 3
        lum.set(
          [scenePos[so], scenePos[so + 1], scenePos[so + 2]],
          (i - debut) * 3,
        )
      }
      attribut(g, 'aCentre', centre, 3, true)
      attribut(g, 'aRayon', rayon, 1)
      attribut(g, 'aCouleur', couleurs.slice(debut * 3, fin * 3), 3)
      attribut(g, 'aLumiere', lum, 3)
      attribut(g, 'aEclat', eclat, 1, true)
      attribut(g, 'aGraine', graines.slice(debut, fin), 1)
      g.instanceCount = k
      jetables.push(g)
      return g
    }

    let soleils: THREE.InstancedBufferGeometry | null = null
    let matSoleil: THREE.ShaderMaterial | null = null
    if (nbS > 0) {
      soleils = instancie(0, nbS)
      matSoleil = new T.ShaderMaterial({
        vertexShader: VS_ASTRE,
        fragmentShader: FS_SOLEIL,
        uniforms: { uTemps: { value: 0 } },
      })
      jetables.push(matSoleil)
      const m = new T.Mesh(soleils, matSoleil)
      m.frustumCulled = false
      objets.push(m)
    }
    let corps: THREE.InstancedBufferGeometry | null = null
    if (n > nbS) {
      corps = instancie(nbS, n)
      const mat = new T.ShaderMaterial({
        vertexShader: VS_ASTRE,
        fragmentShader: FS_PLANETE,
      })
      jetables.push(mat)
      const m = new T.Mesh(corps, mat)
      m.frustumCulled = false
      objets.push(m)
    }

    // Halos (tous les astres) + nébuleuses de fond, même matériau additif.
    const plan = new T.PlaneGeometry(2, 2)
    jetables.push(plan)
    const matHalo = new T.ShaderMaterial({
      vertexShader: VS_HALO,
      fragmentShader: FS_HALO,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
    jetables.push(matHalo)
    const halos = new T.InstancedBufferGeometry()
    halos.index = plan.index
    halos.setAttribute('position', plan.getAttribute('position'))
    const intensite = new Float32Array(n)
    {
      const taille = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        const a = astres[i]
        taille[i] =
          a.rayon *
          (a.niveau === 'compte' ? 4.2 : a.niveau === 'code' ? 2.8 : 2.2)
        intensite[i] =
          a.niveau === 'compte' ? 0.55 : a.niveau === 'code' ? 0.22 : 0.1
      }
      attribut(halos, 'aCentre', scenePos.slice(), 3, true)
      attribut(halos, 'aTaille', taille, 1)
      attribut(halos, 'aCouleur', couleurs.slice(), 3)
      attribut(halos, 'aEclat', intensite.slice(), 1, true)
      halos.instanceCount = n
      jetables.push(halos)
      const m = new T.Mesh(halos, matHalo)
      m.frustumCulled = false
      m.renderOrder = 2
      objets.push(m)
    }
    {
      // Nébuleuses : quelques grands voiles colorés sous le disque.
      const rnd = alea(7)
      const teintes = ['#1d4ed8', '#7c3aed', '#0e7490', '#be185d', '#1e3a8a']
      const k = 5
      const g = new T.InstancedBufferGeometry()
      g.index = plan.index
      g.setAttribute('position', plan.getAttribute('position'))
      const centre = new Float32Array(k * 3)
      const taille = new Float32Array(k)
      const coul = new Float32Array(k * 3)
      const ecl = new Float32Array(k)
      for (let i = 0; i < k; i++) {
        const a = rnd() * Math.PI * 2
        const r = R * (0.3 + 0.7 * rnd())
        centre.set(
          [Math.cos(a) * r, -R * (0.4 + 0.3 * rnd()), Math.sin(a) * r],
          i * 3,
        )
        taille[i] = R * (0.6 + 0.4 * rnd())
        c.set(teintes[i % teintes.length])
        coul.set([c.r, c.g, c.b], i * 3)
        ecl[i] = 0.04 + 0.03 * rnd()
      }
      attribut(g, 'aCentre', centre, 3)
      attribut(g, 'aTaille', taille, 1)
      attribut(g, 'aCouleur', coul, 3)
      attribut(g, 'aEclat', ecl, 1)
      g.instanceCount = k
      jetables.push(g)
      const m = new T.Mesh(g, matHalo)
      m.frustumCulled = false
      m.renderOrder = -1
      objets.push(m)
    }

    // Orbites : un cercle unitaire instancié (planètes autour du soleil,
    // lunes autour de leur planète).
    let orbites: THREE.InstancedBufferGeometry | null = null
    const nbOrb = n - nbS
    const alphaBase = new Float32Array(Math.max(nbOrb, 0))
    if (nbOrb > 0) {
      const SEG = 160
      const at = new Float32Array(SEG * 2)
      for (let j = 0; j < SEG; j++) {
        at[j * 2] = (j / SEG) * Math.PI * 2
        at[j * 2 + 1] = ((j + 1) / SEG) * Math.PI * 2
      }
      orbites = new T.InstancedBufferGeometry()
      orbites.setAttribute(
        'position',
        new T.BufferAttribute(new Float32Array(SEG * 6), 3),
      )
      orbites.setAttribute('aT', new T.BufferAttribute(at, 1))
      const centre = new Float32Array(nbOrb * 3)
      const rayon = new Float32Array(nbOrb)
      const u = new Float32Array(nbOrb * 3)
      const v = new Float32Array(nbOrb * 3)
      const coul = new Float32Array(nbOrb * 3)
      const vusAnneaux = new Set<string>()
      for (let k = 0; k < nbOrb; k++) {
        const i = nbS + k
        const a = astres[i]
        const p = a.parent * 3
        centre.set([scenePos[p], scenePos[p + 1], scenePos[p + 2]], k * 3)
        rayon[k] = a.orbite
        const ax = axesOrbite(sys, i)
        u.set([ax[0], ax[2], ax[1]], k * 3)
        v.set([ax[3], ax[5], ax[4]], k * 3)
        coul.set(couleurs.subarray(i * 3, i * 3 + 3), k * 3)
        // Lunes d'un même anneau : un seul tracé.
        const cleAnneau = `${a.parent}|${a.orbite}`
        alphaBase[k] =
          a.niveau === 'code' ? 0.32 : vusAnneaux.has(cleAnneau) ? 0 : 0.1
        vusAnneaux.add(cleAnneau)
      }
      attribut(orbites, 'aCentre', centre, 3, true)
      attribut(orbites, 'aRayon', rayon, 1)
      attribut(orbites, 'aU', u, 3)
      attribut(orbites, 'aV', v, 3)
      attribut(orbites, 'aCouleur', coul, 3)
      attribut(orbites, 'aAlpha', alphaBase.slice(), 1, true)
      orbites.instanceCount = nbOrb
      jetables.push(orbites)
      const mat = new T.ShaderMaterial({
        vertexShader: VS_ORBITE,
        fragmentShader: FS_ORBITE,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      })
      jetables.push(mat)
      const l = new T.LineSegments(orbites, mat)
      l.frustumCulled = false
      l.renderOrder = 1
      objets.push(l)
    }

    // Fond étoilé (coquille lointaine) et poussière le long de la spirale.
    {
      const rnd = alea(42)
      const nbEt = 2600
      const nbPo = Math.min(5000, 1800 + n * 6)
      const total = nbEt + nbPo
      const p = new Float32Array(total * 3)
      const taille = new Float32Array(total)
      const coul = new Float32Array(total * 3)
      const loin = R * 9
      for (let i = 0; i < nbEt; i++) {
        const z = rnd() * 2 - 1
        const a = rnd() * Math.PI * 2
        const r = Math.sqrt(1 - z * z)
        p.set([loin * r * Math.cos(a), loin * z, loin * r * Math.sin(a)], i * 3)
        taille[i] = (0.6 + Math.pow(rnd(), 6) * 3.2) * loin * 0.0035
        const chaud = rnd()
        const b = 0.25 + 0.5 * Math.pow(rnd(), 3)
        coul.set(
          chaud > 0.8
            ? [b, b * 0.85, b * 0.7]
            : chaud < 0.25
              ? [b * 0.75, b * 0.85, b]
              : [b, b, b],
          i * 3,
        )
      }
      // Poussière : deux bras suivant la spirale des soleils, épaisseur faible.
      const pasSpire = sys.soleils.length > 1 ? R / 2 : R
      for (let j = 0; j < nbPo; j++) {
        const i = nbEt + j
        const bras = j % 2
        const u = Math.pow(rnd(), 0.8)
        const theta = u * Math.PI * 3.2 + bras * Math.PI + 0.6
        const r = (u * R * 1.15 + pasSpire * 0.05) * (0.85 + 0.3 * rnd())
        const ecart = (rnd() - 0.5) * R * 0.28 * (0.4 + u)
        p.set(
          [
            Math.cos(theta) * r + ecart * Math.cos(theta + 1.4),
            (rnd() - 0.5) * R * 0.035,
            Math.sin(theta) * r + ecart * Math.sin(theta + 1.4),
          ],
          i * 3,
        )
        taille[i] = (0.6 + rnd() * 1.4) * R * 0.0045
        const b = 0.1 + 0.22 * rnd()
        coul.set([b * 0.8, b * 0.88, b * 1.15], i * 3)
      }
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(p, 3))
      g.setAttribute('aTaille', new T.BufferAttribute(taille, 1))
      g.setAttribute('aCouleur', new T.BufferAttribute(coul, 3))
      const mat = new T.ShaderMaterial({
        vertexShader: VS_POINTS,
        fragmentShader: FS_POINTS,
        uniforms: { uEchelle: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      })
      jetables.push(g, mat)
      const pts = new T.Points(g, mat)
      pts.frustumCulled = false
      pts.renderOrder = -2
      pts.userData.echelle = mat.uniforms.uEchelle
      objets.push(pts)
    }

    // Anneau de sélection (un seul plan, déplacé sur l'astre choisi).
    {
      const g = new T.InstancedBufferGeometry()
      g.index = plan.index
      g.setAttribute('position', plan.getAttribute('position'))
      attribut(g, 'aCentre', new Float32Array(3), 3, true)
      attribut(g, 'aTaille', new Float32Array([1]), 1, true)
      attribut(g, 'aCouleur', new Float32Array([1, 1, 1]), 3)
      attribut(g, 'aEclat', new Float32Array([1]), 1)
      g.instanceCount = 1
      const mat = new T.ShaderMaterial({
        vertexShader: VS_HALO,
        fragmentShader: FS_ANNEAU,
        uniforms: {
          uCouleur: { value: new T.Color(0.85, 0.9, 1) },
          uTemps: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: T.AdditiveBlending,
      })
      jetables.push(g, mat)
      const m = new T.Mesh(g, mat)
      m.frustumCulled = false
      m.visible = false
      m.renderOrder = 5
      m.userData.anneau = true
      objets.push(m)
    }

    for (const o of objets) scene.add(o)

    // Libellés DOM : les plus gros astres seulement.
    const libelles = plusGros(sys, LIBELLES_MAX).map((index) => {
      const a = astres[index]
      const el = document.createElement('div')
      el.className =
        'absolute top-0 left-0 whitespace-nowrap text-center leading-tight will-change-transform select-none'
      el.style.opacity = '0'
      const nom = document.createElement('div')
      nom.className =
        a.niveau === 'compte'
          ? 'text-xs font-semibold tracking-wide text-slate-50'
          : 'text-[11px] font-medium text-slate-200'
      nom.style.textShadow = '0 1px 3px #000, 0 0 8px #000'
      nom.textContent = a.nom.length > 34 ? `${a.nom.slice(0, 32)}…` : a.nom
      const m = document.createElement('div')
      m.className = 'text-[10px] tabular-nums text-slate-400'
      m.style.textShadow = '0 1px 3px #000'
      m.textContent = montantCourt(a.montant)
      el.append(nom, m)
      calque.appendChild(el)
      return { index, el, l: 0, h: 0 }
    })
    // Une seule lecture de mise en page, groupée.
    for (const l of libelles) {
      l.l = l.el.offsetWidth
      l.h = l.el.offsetHeight
    }

    s = {
      sys,
      objets,
      jetables,
      pos,
      scenePos,
      corps,
      halos,
      orbites,
      soleils,
      matSoleil,
      eclatBase: intensite,
      alphaBase,
      libelles,
      rayonMin: rayonMin === Infinity ? 1 : rayonMin,
    }
    hote.dataset.astres = String(n)
    constructionMs = performance.now() - t0
    hote.dataset.construction = constructionMs.toFixed(1)
  }

  /* ----- Caméra ----- */

  function cadrage() {
    const R = s?.sys.rayonScene ?? 10
    const fovV = (FOV * Math.PI) / 180
    const fovH = 2 * Math.atan(Math.tan(fovV / 2) * (largeur / hauteur))
    const D = (R * 1.02) / Math.sin(Math.min(fovV, fovH) / 2)
    return D
  }

  function bornesDistance() {
    const D = cadrage()
    controls.maxDistance = D * 1.6
    controls.minDistance = Math.max(4, (s?.rayonMin ?? 1) * 10)
    camera.far = D * 20
    camera.near = Math.max(0.1, controls.minDistance * 0.05)
    camera.updateProjectionMatrix()
  }

  function placementEnsemble() {
    const D = cadrage()
    const cible = new T.Vector3(0, 0, 0)
    const pos = new T.Vector3().setFromSphericalCoords(
      D,
      POLAIRE_DEPART,
      AZIMUT_DEPART,
    )
    return { cible, pos }
  }

  function allerA(cible: THREE.Vector3, pos: THREE.Vector3, duree = 750) {
    tween = {
      debut: performance.now(),
      duree,
      cibleDe: controls.target.clone(),
      cibleA: cible,
      posDe: camera.position.clone(),
      posA: pos,
    }
    demander()
  }

  /* ----- Mise à jour des attributs ----- */

  function majPositions() {
    if (!s) return
    const { sys, pos, scenePos } = s
    positionsAuTemps(sys, temps, pos)
    versScene(pos, scenePos)
    const nbS = sys.nbSoleils
    if (s.corps) {
      const a = s.corps.getAttribute(
        'aCentre',
      ) as THREE.InstancedBufferAttribute
      ;(a.array as Float32Array).set(scenePos.subarray(nbS * 3))
      a.needsUpdate = true
    }
    {
      const a = s.halos.getAttribute(
        'aCentre',
      ) as THREE.InstancedBufferAttribute
      ;(a.array as Float32Array).set(scenePos)
      a.needsUpdate = true
    }
    if (s.orbites) {
      const a = s.orbites.getAttribute(
        'aCentre',
      ) as THREE.InstancedBufferAttribute
      const arr = a.array as Float32Array
      const astres = sys.astres
      for (let k = 0, i = nbS; i < astres.length; i++, k++) {
        const p = astres[i].parent * 3
        arr[k * 3] = scenePos[p]
        arr[k * 3 + 1] = scenePos[p + 1]
        arr[k * 3 + 2] = scenePos[p + 2]
      }
      a.needsUpdate = true
    }
  }

  /** Éclat de chaque astre selon la sélection et le survol. */
  function eclatDe(i: number): number {
    if (!s) return 1
    const astres = s.sys.astres
    let e = 1
    if (selection >= 0) {
      const sel = astres[selection]
      if (astres[i].soleil !== sel.soleil) e = 0.26
      else if (sel.niveau !== 'compte') {
        // Dans le système : la branche choisie reste pleine.
        let j = i
        let lie = false
        while (j >= 0) {
          if (j === selection) {
            lie = true
            break
          }
          j = astres[j].parent
        }
        let k = selection
        while (!lie && k >= 0) {
          if (k === i) lie = true
          k = astres[k].parent
        }
        e = lie ? 1 : 0.55
      }
      if (i === selection) e *= 1.25
    }
    if (i === survol) e *= 1.3
    return e
  }

  function majEclat() {
    if (!s) return
    const { sys } = s
    const n = sys.astres.length
    const nbS = sys.nbSoleils
    const eclats = new Float32Array(n)
    for (let i = 0; i < n; i++) eclats[i] = eclatDe(i)
    const poser = (
      g: THREE.InstancedBufferGeometry | null,
      nom: string,
      f: (k: number) => number,
    ) => {
      if (!g) return
      const a = g.getAttribute(nom) as THREE.InstancedBufferAttribute
      const arr = a.array as Float32Array
      for (let k = 0; k < arr.length; k++) arr[k] = f(k)
      a.needsUpdate = true
    }
    poser(s.soleils, 'aEclat', (k) => eclats[k])
    poser(s.corps, 'aEclat', (k) => eclats[nbS + k])
    const base = s.eclatBase
    poser(
      s.halos,
      'aEclat',
      (k) => base[k] * Math.min(eclats[k], 1.15) * Math.min(eclats[k], 1),
    )
    const alpha = s.alphaBase
    poser(s.orbites, 'aAlpha', (k) => {
      const e = eclats[nbS + k]
      return alpha[k] * (e > 1 ? 1.8 : e)
    })
  }

  /* ----- Projection écran (survol, libellés) ----- */

  const vTmp = new T.Vector3()
  function projeter(i: number): { x: number; y: number; r: number } | null {
    if (!s) return null
    const p = s.scenePos
    vTmp
      .set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])
      .applyMatrix4(camera.matrixWorldInverse)
    const profondeur = -vTmp.z
    if (profondeur <= camera.near) return null
    vTmp.applyMatrix4(camera.projectionMatrix)
    const focale = hauteur / 2 / Math.tan((FOV * Math.PI) / 180 / 2)
    return {
      x: (vTmp.x * 0.5 + 0.5) * largeur,
      y: (-vTmp.y * 0.5 + 0.5) * hauteur,
      r: (s.sys.astres[i].rayon * focale) / profondeur,
    }
  }

  function viser(px: number, py: number): number {
    if (!s) return -1
    let meilleur = -1
    let score = Infinity
    const n = s.sys.astres.length
    for (let i = 0; i < n; i++) {
      const q = projeter(i)
      if (!q) continue
      const d = Math.hypot(q.x - px, q.y - py)
      const r = Math.max(q.r, RAYON_SURVOL_MIN_PX)
      if (d > r) continue
      // Le plus petit astre sous le pointeur l'emporte (une lune devant son soleil).
      const sc = d / r + q.r * 0.001
      if (sc < score) {
        score = sc
        meilleur = i
      }
    }
    return meilleur
  }

  const occupes: Rect[] = []
  function majLibelles() {
    if (!s) return
    occupes.length = 0
    for (const l of s.libelles) {
      const q = projeter(l.index)
      let opacite = 0
      if (
        q &&
        q.x > -50 &&
        q.x < largeur + 50 &&
        q.y > -50 &&
        q.y < hauteur + 50
      ) {
        const rect = { x: q.x - l.l / 2, y: q.y + q.r + 5, l: l.l, h: l.h }
        // Trop petit à l'écran : pas de libellé (on lirait du bruit).
        if (q.r >= 3 && !occupes.some((o) => seChevauchent(o, rect))) {
          occupes.push(rect)
          const e = eclatDe(l.index)
          opacite = e < 0.5 ? 0.3 : 1
          l.el.style.transform = `translate3d(${rect.x.toFixed(1)}px,${rect.y.toFixed(1)}px,0)`
        }
      }
      const o = String(opacite)
      if (l.el.style.opacity !== o) l.el.style.opacity = o
    }
  }

  /* ----- Boucle ----- */

  function demander() {
    if (detruit || raf || !visible || !dansLaVue) return
    raf = requestAnimationFrame(image)
  }

  function image(now: number) {
    raf = 0
    if (!s) return
    const dt = precedent ? Math.min((now - precedent) / 1000, 0.1) : 0
    precedent = now
    let continuer = false
    if (mouvement) {
      temps += dt
      majPositions()
      if (s.matSoleil) s.matSoleil.uniforms.uTemps.value = temps
      continuer = true
    }
    if (suivi >= 0 && s) {
      const p = s.scenePos
      const nx = p[suivi * 3]
      const ny = p[suivi * 3 + 1]
      const nz = p[suivi * 3 + 2]
      if (!tween) {
        const dx = nx - vecSuivi.x
        const dy = ny - vecSuivi.y
        const dz = nz - vecSuivi.z
        controls.target.x += dx
        controls.target.y += dy
        controls.target.z += dz
        camera.position.x += dx
        camera.position.y += dy
        camera.position.z += dz
      }
      vecSuivi.set(nx, ny, nz)
    }
    if (tween) {
      const k = Math.min(1, (now - tween.debut) / tween.duree)
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
      controls.target.lerpVectors(tween.cibleDe, tween.cibleA, e)
      camera.position.lerpVectors(tween.posDe, tween.posA, e)
      if (k >= 1) tween = null
      continuer = true
    }
    if (controls.update()) continuer = true
    // Jamais hors de la scène.
    const R = s.sys.rayonScene * 1.1
    if (controls.target.length() > R) {
      const d = controls.target.clone().setLength(R).sub(controls.target)
      controls.target.add(d)
      camera.position.add(d)
    }
    camera.updateMatrixWorld()
    if (survolDemande) {
      survolDemande = false
      const i = pointeur.dedans ? viser(pointeur.x, pointeur.y) : -1
      if (i !== survol) {
        survol = i
        canvas.style.cursor = i >= 0 ? 'pointer' : 'grab'
        majEclat()
      }
      props.current.onSurvol(survol, pointeur.x, pointeur.y)
    } else if (survol >= 0 && mouvement) {
      // L'astre survolé se déplace : l'infobulle reste dessus.
      props.current.onSurvol(survol, pointeur.x, pointeur.y)
    }
    // Anneau de sélection.
    const anneau = s.objets.find((o) => o.userData.anneau) as
      THREE.Mesh | undefined
    if (anneau) {
      anneau.visible = selection >= 0
      if (selection >= 0) {
        const g = anneau.geometry as THREE.InstancedBufferGeometry
        const c = g.getAttribute('aCentre') as THREE.InstancedBufferAttribute
        ;(c.array as Float32Array).set(
          s.scenePos.subarray(selection * 3, selection * 3 + 3),
        )
        c.needsUpdate = true
        const t = g.getAttribute('aTaille') as THREE.InstancedBufferAttribute
        ;(t.array as Float32Array)[0] = s.sys.astres[selection].rayon * 1.9
        t.needsUpdate = true
        ;(anneau.material as THREE.ShaderMaterial).uniforms.uTemps.value = temps
      }
    }
    // Taille des points : proportionnelle à la hauteur de l'écran.
    for (const o of s.objets)
      if (o.userData.echelle) o.userData.echelle.value = hauteur * ratio * 0.9
    if (composer) composer.render()
    else renderer.render(scene, camera)
    majLibelles()
    compteur.image(now)
    if (now < mesureJusqua) continuer = true
    if (continuer) demander()
    else {
      precedent = 0
      compteur.remettre()
    }
  }

  /* ----- Événements ----- */

  const redimensionner = () => {
    const l = Math.max(1, hote.clientWidth)
    const h = Math.max(1, hote.clientHeight)
    if (l === largeur && h === hauteur) return
    largeur = l
    hauteur = h
    renderer.setSize(l, h, false)
    composer?.setSize(l, h)
    camera.aspect = l / h
    camera.updateProjectionMatrix()
    bornesDistance()
    demander()
  }
  const ro = new ResizeObserver(redimensionner)
  ro.observe(hote)
  const io = new IntersectionObserver((entrees) => {
    dansLaVue = entrees.some((e) => e.isIntersecting)
    if (dansLaVue) demander()
  })
  io.observe(hote)
  const surVisibilite = () => {
    visible = !document.hidden
    if (visible) {
      precedent = 0
      demander()
    } else if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
      compteur.remettre()
    }
  }
  document.addEventListener('visibilitychange', surVisibilite)

  const local = (e: PointerEvent | MouseEvent) => {
    const r = canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  let appui: { x: number; y: number } | null = null
  const surDeplacement = (e: PointerEvent) => {
    const p = local(e)
    pointeur = { ...p, dedans: true }
    survolDemande = true
    demander()
  }
  const surSortie = () => {
    pointeur = { ...pointeur, dedans: false }
    survolDemande = true
    demander()
  }
  const surAppui = (e: PointerEvent) => {
    appui = local(e)
    canvas.style.cursor = 'grabbing'
  }
  const surRelache = (e: PointerEvent) => {
    canvas.style.cursor = survol >= 0 ? 'pointer' : 'grab'
    if (!appui) return
    const p = local(e)
    const bouge = Math.hypot(p.x - appui.x, p.y - appui.y) > 5
    appui = null
    if (bouge || e.button !== 0) return
    props.current.onSelection(viser(p.x, p.y))
  }
  const surDoubleClic = (e: MouseEvent) => {
    if (!s) return
    const p = local(e)
    const i = viser(p.x, p.y)
    if (i < 0) {
      suivi = -1
      const { cible, pos } = placementEnsemble()
      allerA(cible, pos)
      return
    }
    centrer(i)
  }
  const surDebutControle = () => {
    tween = null
    demander()
  }
  const surChangement = () => demander()
  canvas.addEventListener('pointermove', surDeplacement)
  canvas.addEventListener('pointerleave', surSortie)
  canvas.addEventListener('pointerdown', surAppui)
  canvas.addEventListener('pointerup', surRelache)
  canvas.addEventListener('dblclick', surDoubleClic)
  controls.addEventListener('start', surDebutControle)
  controls.addEventListener('change', surChangement)

  const surPerte = (e: Event) => {
    e.preventDefault()
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    detruit = true
    log.warn('facturation', 'contexte WebGL perdu : bascule sur le plan')
    props.current.onEchec?.('contexte')
  }
  canvas.addEventListener('webglcontextlost', surPerte)

  function centrer(i: number) {
    if (!s) return
    const p = s.scenePos
    const cible = new T.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])
    const a = s.sys.astres[i]
    const fovV = (FOV * Math.PI) / 180
    const D = Math.min(
      controls.maxDistance,
      Math.max(controls.minDistance, (a.etendue * 1.5) / Math.sin(fovV / 2)),
    )
    const dir = camera.position.clone().sub(controls.target).setLength(D)
    suivi = i
    vecSuivi.copy(cible)
    // La cible bouge pendant le trajet : on vise où elle sera.
    allerA(cible, cible.clone().add(dir))
  }

  redimensionner()

  return {
    setSysteme(sys) {
      const premier = !s
      construire(sys)
      bornesDistance()
      if (premier) {
        const { cible, pos } = placementEnsemble()
        controls.target.copy(cible)
        camera.position.copy(pos)
        controls.update()
      }
      selection = -1
      survol = -1
      suivi = -1
      majEclat()
      mesureJusqua = performance.now() + 2100
      compteur.remettre()
      demander()
    },
    setSelection(i) {
      if (!s) return
      selection = i >= 0 && i < s.sys.astres.length ? i : -1
      majEclat()
      demander()
    },
    setMouvement(m) {
      mouvement = m
      precedent = 0
      demander()
    },
    vueEnsemble() {
      suivi = -1
      const { cible, pos } = placementEnsemble()
      allerA(cible, pos)
    },
    detruire() {
      detruit = true
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', surVisibilite)
      canvas.removeEventListener('pointermove', surDeplacement)
      canvas.removeEventListener('pointerleave', surSortie)
      canvas.removeEventListener('pointerdown', surAppui)
      canvas.removeEventListener('pointerup', surRelache)
      canvas.removeEventListener('dblclick', surDoubleClic)
      canvas.removeEventListener('webglcontextlost', surPerte)
      controls.dispose()
      vider()
      composer?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
      calque.remove()
    },
  }
}

/** Rendu 3D : coquille React autour du moteur impératif. */
export function GalaxieDepenses3D(props: VueGalaxieProps) {
  const hote = useRef<HTMLDivElement>(null)
  const moteur = useRef<Moteur | null>(null)
  const propsRef = useRef(props)
  propsRef.current = props

  useEffect(() => {
    let annule = false
    let m: Moteur | null = null
    Promise.all([
      import('three'),
      import('three/examples/jsm/controls/OrbitControls.js'),
    ])
      .then(([T, { OrbitControls: OC }]) => {
        if (annule || !hote.current) return
        m = creerMoteur({ T, OrbitControls: OC }, hote.current, propsRef)
        moteur.current = m
        const p = propsRef.current
        m.setSysteme(p.systeme)
        m.setSelection(p.selection)
        m.setMouvement(p.mouvement)
      })
      .catch((err: unknown) => {
        log.warn('facturation', 'rendu 3D indisponible', err)
        if (!annule) propsRef.current.onEchec?.('chargement')
      })
    return () => {
      annule = true
      m?.detruire()
      moteur.current = null
    }
  }, [])

  const { systeme, selection, mouvement, vueEnsemble } = props
  const systemeVu = useRef(systeme)
  useEffect(() => {
    if (systemeVu.current === systeme) return
    systemeVu.current = systeme
    moteur.current?.setSysteme(systeme)
  }, [systeme])
  useEffect(() => {
    moteur.current?.setSelection(selection)
  }, [selection])
  useEffect(() => {
    moteur.current?.setMouvement(mouvement)
  }, [mouvement])
  const vueVue = useRef(vueEnsemble)
  useEffect(() => {
    if (vueVue.current === vueEnsemble) return
    vueVue.current = vueEnsemble
    moteur.current?.vueEnsemble()
  }, [vueEnsemble])

  return (
    <div
      ref={hote}
      className="absolute inset-0 overflow-hidden"
      data-rendu="3d"
    />
  )
}
