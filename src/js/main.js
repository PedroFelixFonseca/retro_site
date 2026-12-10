// Importe GSAP pour créer les animations des objets 3D.
import { gsap } from "gsap";
import { navigateWithTransition } from './page-transition.js';
// Importe Three.js pour construire la scène, la caméra et le rendu WebGL.
import * as THREE from 'three';
// Importe le chargeur permettant de lire un modèle au format GLB/GLTF.
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Recherche dans la page l'élément HTML qui recevra le canvas Three.js.
const container = document.getElementById('canvas-container');
// Crée une nouvelle scène dans laquelle seront placés tous les objets visibles.
const scene = new THREE.Scene();
// Crée une caméra en perspective avec un champ de vision de 40 degrés.
const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 1000);

// Crée le moteur de rendu WebGL avec un fond transparent et un antialiasing.
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
// Définit la taille du canvas sur toute la largeur et toute la hauteur de la fenêtre.
renderer.setSize(window.innerWidth, window.innerHeight);
// Limite la densité de pixels à 2 pour améliorer les performances sur les écrans Retina.
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
// Ajoute le canvas WebGL dans le conteneur HTML.
container.appendChild(renderer.domElement);

// Lumières
// Ajoute une lumière ambiante rose qui éclaire tous les objets uniformément.
scene.add(new THREE.AmbientLight(0xff69b4, 2));
// Crée une lumière directionnelle blanche pour produire un éclairage directionnel.
const light = new THREE.DirectionalLight(0xffffff, 4);
// Place la lumière directionnelle à une position définie dans la scène.
light.position.set(5, 0, 7);
// Ajoute la lumière directionnelle à la scène.
scene.add(light);

// Réglages de rotation
// Convertit l'angle maximal horizontal de 60 degrés en radians.
const MAX_ROT_Y = THREE.MathUtils.degToRad(60);
// Convertit l'angle maximal vertical de 140 degrés en radians.
const MAX_ROT_X = THREE.MathUtils.degToRad(20);
// Définit l'intensité du lissage appliqué à chaque image d'animation.
const SMOOTHING = 0.01;

// Crée un groupe qui servira de pivot pour faire tourner le modèle.
const pivot = new THREE.Group();
// Ajoute ce pivot à la scène.
scene.add(pivot);
const cameraTarget = new THREE.Vector3( 0, 0, 0);
let cameraHomePosition;
let screenObject;
let isZoomed = false;

// Interactions
// Liste les noms d'objets du modèle pouvant déclencher une interaction.
const RULES = [
  // Détecte chaque touche du clavier grâce à son nom, comme R1_C1.
  { type: 'key',      test: /^Mac_Touche_R\d+_C\d+$/,                   mode: 'each' },
  // Détecte le clavier comme un groupe animé depuis Mac_Clavier.
  { type: 'keyboard', test: /^Mac_Clavier_Base$/,                       mode: 'group', root: 'Mac_Clavier' },
  // Détecte séparément le voyant d'alimentation.
  { type: 'power',    test: /^Mac_Moniteur_Voyant$/,                    mode: 'each' },
  // Détecte séparément les six boutons nommés de 01 à 06.
  { type: 'button',   test: /^Mac_Bouton_0[1-6]$/,                      mode: 'each' },
  // Regroupe les différentes parties du moniteur sous Mac_Moniteur.
  { type: 'monitor',  test: /^Mac_Moniteur_(Coque|Verre|Ecran|Base|Plaque)$/, mode: 'group', root: 'Mac_Moniteur' },
  // Regroupe les différentes parties de la tour sous Mac_Tour.
  { type: 'tower',    test: /^Mac_Tour_(Boitier|Detail|Lecteur)$/,      mode: 'group', root: 'Mac_Tour' },
];
// Animations pour les interactions
// Associe chaque type d'objet aux animations ou actions disponibles.
const actions = {
  // Définit les animations appliquées aux touches.
  key: {
    // Appuie sur la touche en déplaçant sa racine vers le bas.
    down: (t) => gsap.to(t.root.position, { y: t.base.y - t.data.travel, duration: 0.06, overwrite: true }),
    // Relâche la touche avec un mouvement élastique vers sa position initiale.
    up:   (t) => gsap.to(t.root.position, { y: t.base.y, duration: 0.35, ease: 'elastic.out(1, 0.5)', overwrite: true }),
  },
  // Définit les animations appliquées au boutton d'alimentation.
  power:   {
    down: (t) => gsap.to(t.root.position, { x: t.base.x - 0.1, duration: 0.06, overwrite: true }),
    up:   (t) => gsap.to(t.root.position, { x: t.base.x, duration: 0.35, ease: 'elastic.out(1, 0.5)', overwrite: true }),
    
  },
  monitor: {
    click: (t) => {
      const lift = new THREE.Box3().setFromObject(t.root).getSize(new THREE.Vector3()).y * 0.08;
      gsap.to(t.root.position, {
        y: t.base.y + lift,
        duration: 0.3,
        yoyo: true,
        repeat: 1,
        ease: 'power2.inOut',
        overwrite: true,
        onComplete: () => { t.root.position.y = t.base.y; },
      });
      isZoomed ? resetCamera() : zoomToScreen();
    },
  },
  tower: {
    click: (t) => gsap.to(t.root.rotation, {
      y: t.root.rotation.y + Math.PI * 2,
      duration: 1.5,
      ease: 'power3.inOut',
      overwrite: true,
    }),
  },
};


// Associe chaque maille Three.js à sa cible interactive.
const meshToTarget = new Map();
// Contient uniquement les mailles que le raycaster doit tester.
const hitList = [];
// Réutilise ce vecteur pour calculer les dimensions des boîtes englobantes.
const _size = new THREE.Vector3();

// Parcourt le modèle afin de créer toutes les cibles interactives.
function buildTargets(model) {
  // Conserve les cibles communes aux mailles qui appartiennent à un même groupe.
  const groups = {};
  // Parcourt tous les objets enfants du modèle chargé.
  model.traverse((mesh) => {
    // Ignore les objets qui ne sont pas des maillages.
    if (!mesh.isMesh) return;
    // Remonte depuis chaque maille vers ses objets parents.
    for (let n = mesh; n; n = n.parent) {
      // Recherche une règle dont l'expression régulière correspond au nom actuel.
      const rule = RULES.find((r) => r.test.test(n.name));
      // Passe à la maille suivante lorsqu'aucune règle ne correspond.
      if (!rule) continue;

      // Récupère une cible existante pour un mode group ou reste vide pour each.
      let t = rule.mode === 'group' ? groups[rule.type] : null;
      // Crée la cible lorsqu'elle n'existe pas encore.
      if (!t) {
        // Utilise le nœud racine du groupe ou le nœud individuel correspondant.
        const root = rule.mode === 'group' ? model.getObjectByName(rule.root) : n;
        // Initialise la cible avec son type, sa racine, sa position initiale et ses données.
        t = { type: rule.type, root, base: root.position.clone(), data: {} };
        // Mémorise la cible pour les prochaines mailles du même groupe.
        if (rule.mode === 'group') groups[rule.type] = t;
        // Effectue un calcul supplémentaire pour les touches du clavier.
        if (rule.type === 'key') {
          // Force le calcul de la boîte englobante de la géométrie.
          mesh.geometry.computeBoundingBox();
          // Calcule 35 % de la hauteur de la touche pour déterminer son déplacement.
          t.data.travel = mesh.geometry.boundingBox.getSize(_size).y * 0.35;
        }
      }
      // Permet de retrouver rapidement la cible à partir d'une maille intersectée.
      meshToTarget.set(mesh, t);
      // Ajoute la maille interactive à la liste testée par le raycaster.
      hitList.push(mesh);
      // Arrête la recherche après avoir trouvé la première règle correspondante.
      break;
    }
  });
}

// Chargement
// Conserve une référence au modèle une fois celui-ci chargé.
let retroModel;
// Crée un chargeur GLTF pour charger le fichier mac_racine_2.glb.
new GLTFLoader().load(
  // Résout le chemin du modèle à partir du fichier JavaScript actuel.
  new URL('../assets/mac_racine_2.glb', import.meta.url).href,
  // Cette fonction est appelée avec succès lorsque le modèle est chargé.
  ({ scene: model }) => {
    // Enregistre le modèle chargé pour permettre les tests de raycasting.
    retroModel = model;
    // Applique une rotation initiale de 0° X, 90° Y et 8° Z.
    model.rotation.set(0, THREE.MathUtils.degToRad(90), THREE.MathUtils.degToRad(8));

    // Construit les zones interactives avant toute animation.
    buildTargets(model);
    screenObject = model.getObjectByName('Mac_Moniteur_Ecran');

    // Calcule une boîte englobante représentant les dimensions du modèle complet.
    const bounds = new THREE.Box3().setFromObject(model);
    // Calcule le centre géométrique de cette boîte.
    const center = bounds.getCenter(new THREE.Vector3());
    // Calcule la largeur, la hauteur et la profondeur du modèle.
    const size = bounds.getSize(new THREE.Vector3());
    // Décale le modèle pour placer son centre à l'origine.
    model.position.sub(center);
    // Ajoute le modèle centré au pivot.
    pivot.add(model);
    // Eloigne la caméra selon la plus grande dimension du modèle.
    camera.position.set(0, 0, Math.max(size.x, size.y, size.z, 1) * 2.5);
    cameraHomePosition = camera.position.clone();
    // Oriente la caméra vers un point situé légèrement à gauche du modèle.
    camera.lookAt(cameraTarget);
    window.dispatchEvent(new Event('page:ready'));
  },
  // Aucun suivi personnalisé de progression n'est défini.
  undefined,
  // Affiche une erreur dans la console si le chargement échoue.
  (error) => {
    console.error('Could not load mac_racine_2.glb:', error);
    window.dispatchEvent(new Event('page:ready'));
  }
);

// pointeur
// Mémorise les coordonnées normalisées du pointeur pour faire tourner le pivot.
const mouse = { x: 0, y: 0 };
// Crée un lanceur de rayons pour déterminer quel objet se trouve sous le pointeur.
const raycaster = new THREE.Raycaster();
// Stocke les coordonnées du pointeur dans le système normalisé NDC.
const ndc = new THREE.Vector2();
// Indique si le pointeur vient de bouger.
let moved = false;
// Mémorise la cible actuellement survolée.
let hovered = null;
// Mémorise la cible sur laquelle le clic vient de commencer.
let pressed = null;

// Retourne la cible interactive située sous le pointeur.
function pick() {
  // N'effectue aucune recherche tant que le modèle n'est pas chargé.
  if (!retroModel) return null;
  // Lance un rayon depuis la caméra dans la direction du pointeur.
  raycaster.setFromCamera(ndc, camera);
  // Conserve uniquement la première intersection avec une maille interactive.
  const hit = raycaster.intersectObjects(hitList, false)[0];
  // Retourne la cible associée à la maille ou null si aucune n'est touchée.
  return hit ? meshToTarget.get(hit.object) : null;
}
// Déclenche une action nommée sur une cible si cette action existe.
const emit = (name, t) => t && actions[t.type]?.[name]?.(t);

function zoomToScreen() {
  if (!screenObject) return;

  // Recalcule les dimensions et la position réelle de l'écran dans la scène.
  screenObject.updateWorldMatrix(true, false);
  const bounds = new THREE.Box3().setFromObject(screenObject);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  // Oriente la caméra vers la face visible du moniteur.
  const normal = new THREE.Vector3(1, 0, 0).applyQuaternion(
    screenObject.getWorldQuaternion(new THREE.Quaternion())
  ).normalize();
  if (normal.dot(camera.position.clone().sub(center)) < 0) normal.negate();

  // Calcule la distance nécessaire pour conserver tout l'écran dans la vue.
  const halfFov = THREE.MathUtils.degToRad(camera.fov) / 2;
  const distance = Math.max(
    size.y / (2 * Math.tan(halfFov)),
    size.x / (2 * Math.tan(halfFov) * camera.aspect)
  ) * 1.4;
  // Place la caméra devant le centre de l'écran.
  const position = center.clone().addScaledVector(normal, distance);
  isZoomed = true;

  // Déplace progressivement la caméra puis ouvre la page terminale.
  gsap.timeline({
    onComplete: () => navigateWithTransition('interface.html'),
  })
    .to(camera.position, {
      x: position.x,
      y: position.y,
      z: position.z,
      duration: 1,
      ease: 'power3.inOut',
      overwrite: true,
    }, 0)
    .to(cameraTarget, {
      x: center.x,
      y: center.y,
      z: center.z,
      duration: 1,
      ease: 'power3.inOut',
      overwrite: true,
    }, 0);
}

function resetCamera() {
  if (!cameraHomePosition) return;
  isZoomed = false;

  // Ramène la caméra à sa position d'origine.
  gsap.to(camera.position, {
    x: cameraHomePosition.x,
    y: cameraHomePosition.y,
    z: cameraHomePosition.z,
    duration: 0.8,
    ease: 'power3.inOut',
    overwrite: true,
  });
  // Replace également le point vers lequel la caméra regarde.
  gsap.to(cameraTarget, {
    x: -1,
    y: 0,
    z: 0,
    duration: 0.8,
    ease: 'power3.inOut',
    overwrite: true,
  });
}

// Convertit les coordonnées du pointeur en coordonnées normalisées pour Three.js.
function setNdc(e) {
  // Mesure la position et les dimensions actuelles du canvas sur la page.
  const r = renderer.domElement.getBoundingClientRect();
  // Transforme la coordonnée horizontale en valeur comprise entre -1 et 1.
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}

// Ecoute les mouvements du pointeur sur toute la fenêtre.
window.addEventListener('pointermove', (e) => {
  // Calcule la position horizontale normalisée utilisée pour la rotation.
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  // Calcule la position verticale normalisée utilisée pour la rotation.
  mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
  // Met à jour les coordonnées normalisées utilisées par le raycaster.
  setNdc(e);
  // Signale que le survol doit être recalculé.
  moved = true;
});

// Ecoute le début d'un appui sur le canvas.
renderer.domElement.addEventListener('pointerdown', (e) => {
  // Met à jour la position exacte du pointeur.
  setNdc(e);
  // Recherche la cible actuellement sous le pointeur.
  pressed = pick();
  // Lance l'action down associée à cette cible, comme l'enfoncement d'une touche.
  emit('down', pressed);
});

// Ecoute le relâchement du pointeur sur toute la fenêtre.
window.addEventListener('pointerup', (e) => {
  // Ignore le relâchement si aucune cible n'avait été pressée.
  if (!pressed) return;
  // Met à jour les coordonnées du pointeur au moment du relâchement.
  setNdc(e);
  // Lance l'action up pour remettre l'objet dans sa position initiale.
  emit('up', pressed);
  // Lance le clic seulement si le pointeur est encore sur la même cible.
  if (pick() === pressed) emit('click', pressed);
  // Efface la cible pressée après avoir terminé l'interaction.
  pressed = null;
});

// boucle
// Crée une boucle d'animation qui s'exécute avant chaque nouvelle image.
function animate() {
  // Demande au navigateur d'appeler animate avant la prochaine trame.
  requestAnimationFrame(animate);

  // Oriente progressivement le pivot en tenant compte de la rotation horizontale maximale.
  if (!isZoomed) {
    pivot.rotation.y += (THREE.MathUtils.clamp(mouse.x * MAX_ROT_Y, -MAX_ROT_Y, MAX_ROT_Y) - pivot.rotation.y) * SMOOTHING;
    pivot.rotation.x += (THREE.MathUtils.clamp(mouse.y * MAX_ROT_X, -MAX_ROT_X, MAX_ROT_X) - pivot.rotation.x) * SMOOTHING;
  }

  // Vérifie le survol après un déplacement de la souris ou pendant le mouvement du pivot.
  if (moved || Math.abs(mouse.x * MAX_ROT_Y - pivot.rotation.y) > 1e-3) {
    // Marque le mouvement de souris comme déjà traité.
    moved = false;
    // Recherche la nouvelle cible située sous le pointeur.
    const t = pick();
    // Vérifie si la cible survolée vient de changer.
    if (t !== hovered) {
      // Mémorise la nouvelle cible survolée.
      hovered = t;
      // Affiche un curseur pointeur lorsque le nouvel objet est interactif.
      renderer.domElement.style.cursor = hovered ? 'pointer' : 'default';
    }
  }

  camera.lookAt(cameraTarget);
  // Dessine une nouvelle image de la scène avec la caméra définie.
  renderer.render(scene, camera);
}
// Lance immédiatement la boucle d'animation.
animate();

// Recalcule automatiquement la vue lorsque la fenêtre change de taille.
window.addEventListener('resize', () => {
  // Met à jour le rapport largeur/hauteur de la caméra.
  camera.aspect = window.innerWidth / window.innerHeight;
  // Recalcule la matrice de projection après changement de l'aspect.
  camera.updateProjectionMatrix();
  // Redimensionne le canvas au format actuel de la fenêtre.
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (isZoomed) zoomToScreen();
});

window.addEventListener('keydown', (e) => {
  // Échap revient de la vue rapprochée à la vue normale.
  if (e.key === 'Escape' && isZoomed) resetCamera();
});


// Poudre noire dessinée sur un deuxième canvas placé au-dessus du modèle.
(() => {
  const canvas = document.getElementById('dust');
  const ctx = canvas.getContext('2d');

  const COLOR = '0, 0, 0'; // Couleur des particules en valeurs RGB.
  const DENSITY = 0.0012; // Nombre approximatif de particules par pixel.
  const MAX_SIZE = 3; // Rayon maximal d'une particule en pixels.
  const SPEED = 12; // Vitesse de déplacement en pixels par seconde.
  const MAX_OPACITY = 0.1;

  // Ne lance pas l'animation si l'utilisateur demande moins de mouvement.
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w, h, particles, last = 0;

  // Génère une valeur aléatoire entre les deux bornes fournies.
  const rand = (min, max) => Math.random() * (max - min) + min;

  // Adapte la résolution du canvas à la taille réelle de l'écran.
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Crée une particule avec une position, une taille et une vitesse aléatoires.
    particles = Array.from({ length: Math.round(w * h * DENSITY) }, () => ({
      x: rand(0, w),
      y: rand(0, h),
      r: rand(0.3, MAX_SIZE),
      vx: rand(-SPEED, SPEED),
      vy: rand(-SPEED, SPEED),
      a: rand(0.1, MAX_OPACITY),
      phase: rand(0, Math.PI * 2)
    }));
    draw(0, 0);
  }

  // Déplace les particules et redessine l'image entière à chaque trame.
  function draw(dt, t) {
    ctx.clearRect(0, 0, w, h);
    for (const p of particles) {
      p.x = (p.x + p.vx * dt + w) % w; // Réapparaît à gauche après avoir quitté la droite.
      p.y = (p.y + p.vy * dt + h) % h;
      const twinkle = 0.7 + 0.3 * Math.sin(t + p.phase);
      ctx.fillStyle = `rgba(${COLOR}, ${p.a * twinkle})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Boucle appelée avant chaque image pour mettre à jour les particules.
  function loop(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    draw(dt, now / 1000);
    requestAnimationFrame(loop);
  }

  addEventListener('resize', resize);
  resize();
  if (!still) requestAnimationFrame(loop);
})();