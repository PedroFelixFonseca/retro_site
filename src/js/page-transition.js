// Nom utilisé pour se souvenir qu'une page a commencé une transition.
const TRANSITION_KEY = 'nostalgia-page-transition';

// Durée de l'animation de l'overlay en millisecondes.
const TRANSITION_DURATION = 500;

// Élément HTML qui couvre la page pendant le changement.
let overlay;

// Affiche l'overlay.
function showOverlay() {
  overlay.classList.add('is-visible');
  overlay.setAttribute('aria-hidden', 'false');
}

// Cache l'overlay.
function hideOverlay() {
  overlay.classList.remove('is-visible');
  overlay.setAttribute('aria-hidden', 'true');
}

// Attend la prochaine animation avant de cacher l'overlay.
function revealPage() {
  requestAnimationFrame(hideOverlay);
}

// Empêche de lancer plusieurs fois la même transition.
let navigationStarted = false;

// Ouvre une autre page après avoir affiché la transition.
export function navigateWithTransition(destination) {
  if (navigationStarted) return;

  // Transforme la destination en URL complète.
  const target = new URL(destination, window.location.href);

  // Autorise uniquement les pages du même site.
  if (target.origin !== window.location.origin) {
    throw new Error('Page transitions can only navigate within this site.');
  }

  navigationStarted = true;

  // Garde une information pour la nouvelle page.
  sessionStorage.setItem(TRANSITION_KEY, 'pending');
  showOverlay();

  let timeoutId;
  let hasNavigated = false;

  // Change de page une seule fois.
  function goToPage() {
    if (hasNavigated) return;

    hasNavigated = true;
    window.clearTimeout(timeoutId);
    overlay.removeEventListener('transitionend', onTransitionEnd);
    window.location.assign(target.href);
  }

  // Attend la fin de l'animation avant de changer de page.
  function onTransitionEnd(event) {
    const isOverlay = event.target === overlay;
    const isOpacityAnimation = event.propertyName === 'opacity';

    if (isOverlay && isOpacityAnimation) {
      goToPage();
    }
  }

  // Si les animations sont désactivées, change de page immédiatement.
  const prefersReducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  ).matches;

  if (prefersReducedMotion) {
    goToPage();
    return;
  }

  // Écoute la fin de l'animation.
  overlay.addEventListener('transitionend', onTransitionEnd);

  // Sécurité : ouvre la page même si l'événement transitionend ne se déclenche pas.
  timeoutId = window.setTimeout(
    goToPage,
    TRANSITION_DURATION + 100
  );
}

function initializePageTransition() {
  overlay = document.querySelector('.page-transition');
  if (!overlay) {
    throw new Error('Missing page transition overlay.');
  }

  // Vérifie si une transition est en cours depuis une autre page.
  if (sessionStorage.getItem(TRANSITION_KEY) === 'pending') {
    // La transition peut maintenant être terminée.
    sessionStorage.removeItem(TRANSITION_KEY);
    showOverlay();

    // Sur la page d'accueil, attend que le modèle 3D soit prêt.
    if (document.body.dataset.page === 'home') {
      window.addEventListener('page:ready', revealPage, { once: true });
    }
    // Sur les autres pages, cache l'overlay si la page est déjà chargée.
    else if (document.readyState === 'complete') {
      revealPage();
    }
    // Sinon, attend que la page termine son chargement.
    else {
      window.addEventListener('load', revealPage, { once: true });
    }
  }

  // Recherche tous les liens qui utilisent une transition de page.
  const transitionLinks = document.querySelectorAll('a[data-page-transition]');

  transitionLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      // Ignore les clics avec le bouton droit ou les touches spéciales du clavier.
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        link.target === '_blank' ||
        link.hasAttribute('download')
      ) {
        return;
      }

      // Empêche le navigateur d'ouvrir directement le lien.
      event.preventDefault();
      navigateWithTransition(link.href);
    });
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializePageTransition, {
    once: true,
  });
} else {
  initializePageTransition();
}
