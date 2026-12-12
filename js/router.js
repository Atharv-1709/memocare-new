export const routes = [
  { id: "home", icon: "⌂", titleKey: "nav.home", mobile: true },
  { id: "today", icon: "◷", titleKey: "nav.today", mobile: true },
  { id: "medications", icon: "✚", titleKey: "nav.medications", mobile: true },
  { id: "memories", icon: "◇", titleKey: "nav.memories" },
  { id: "people", icon: "☺", titleKey: "nav.people", mobile: true },
  { id: "games", icon: "◆", titleKey: "nav.games" },
  { id: "recognition", icon: "◉", titleKey: "nav.recognition" },
  { id: "ai", icon: "✦", titleKey: "nav.ai" },
  { id: "places", icon: "⌖", titleKey: "nav.places" },
  { id: "emergency", icon: "!", titleKey: "nav.emergency" },
  { id: "caregiver", icon: "♢", titleKey: "nav.caregiver" },
  { id: "settings", icon: "⚙", titleKey: "nav.settings" },
  { id: "terms", icon: "§", titleKey: "nav.terms", hiddenInNav: true },
  { id: "privacy", icon: "§", titleKey: "nav.privacy", hiddenInNav: true },
  { id: "cookies", icon: "§", titleKey: "nav.cookies", hiddenInNav: true },
  { id: "refund", icon: "§", titleKey: "nav.refund", hiddenInNav: true },
  { id: "disclaimer", icon: "!", titleKey: "nav.disclaimer", hiddenInNav: true }
];

let _routerCallback = null;

export function currentRoute() {
  const id = location.hash.replace(/^#\/?/, "").split("?")[0];
  return routes.some((route) => route.id === id) ? id : "home";
}

export function navigate(id) {
  const targetId = routes.some((route) => route.id === id) ? id : "home";
  const targetHash = `#${targetId}`;
  if (location.hash === targetHash) {
    _routerCallback?.(targetId);
  } else {
    location.hash = targetHash;
  }
}

export function setupRouter(onRoute) {
  _routerCallback = onRoute;
  const run = () => onRoute(currentRoute());
  addEventListener("hashchange", run);
  if (!location.hash) history.replaceState(null, "", "#home");
  run();
}
