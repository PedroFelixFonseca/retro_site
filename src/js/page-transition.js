const TRANSITION_KEY = 'nostalgia-page-transition';
const TRANSITION_DURATION = 500;
const overlay = document.querySelector('.page-transition');

if (!overlay) {
  throw new Error('Missing page transition overlay.');
}

function showOverlay() {
  overlay.classList.add('is-visible');
  overlay.setAttribute('aria-hidden', 'false');
}

function hideOverlay() {
  overlay.classList.remove('is-visible');
  overlay.setAttribute('aria-hidden', 'true');
}

function revealPage() {
  requestAnimationFrame(hideOverlay);
}

if (sessionStorage.getItem(TRANSITION_KEY) === 'pending') {
  sessionStorage.removeItem(TRANSITION_KEY);
  showOverlay();

  if (document.body.dataset.page === 'home') {
    window.addEventListener('page:ready', revealPage, { once: true });
  } else if (document.readyState === 'complete') {
    revealPage();
  } else {
    window.addEventListener('load', revealPage, { once: true });
  }
}

let navigationStarted = false;

export function navigateWithTransition(destination) {
  if (navigationStarted) return;

  const target = new URL(destination, window.location.href);
  if (target.origin !== window.location.origin) {
    throw new Error('Page transitions can only navigate within this site.');
  }

  navigationStarted = true;
  sessionStorage.setItem(TRANSITION_KEY, 'pending');
  showOverlay();

  let timeoutId;
  let hasNavigated = false;
  const navigate = () => {
    if (hasNavigated) return;
    hasNavigated = true;
    window.clearTimeout(timeoutId);
    overlay.removeEventListener('transitionend', onTransitionEnd);
    window.location.assign(target.href);
  };
  const onTransitionEnd = (event) => {
    if (event.target === overlay && event.propertyName === 'opacity') navigate();
  };

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    navigate();
    return;
  }

  overlay.addEventListener('transitionend', onTransitionEnd);
  timeoutId = window.setTimeout(navigate, TRANSITION_DURATION + 100);
}

document.querySelectorAll('a[data-page-transition]').forEach((link) => {
  link.addEventListener('click', (event) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      link.target === '_blank' ||
      link.hasAttribute('download')
    ) return;

    event.preventDefault();
    navigateWithTransition(link.href);
  });
});
