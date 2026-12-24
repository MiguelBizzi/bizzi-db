// The inline copy of rootRedirect() for the English page's <head>: the bundle runs too late to stop English from
// painting first. The key and paths are repeated because Node loads this file and cannot import @db/i18n;
// redirectScript.test.ts compares the two. Hiding the page covers the moment until the new one arrives.
export const REDIRECT_SCRIPT = `(function () {
  if (location.pathname !== '/') return;
  var paths = [['en', '/'], ['pt-BR', '/pt-BR/'], ['es', '/es/']];
  var stored = null;
  try { stored = localStorage.getItem('bizzi.locale'); } catch (e) {}
  function find(matches) {
    for (var i = 0; i < paths.length; i++) if (matches(paths[i][0])) return paths[i][1];
  }
  var path = find(function (locale) { return locale === stored; });
  for (var i = 0; !path && i < navigator.languages.length; i++) {
    var primary = navigator.languages[i].split('-')[0].toLowerCase();
    path = find(function (locale) { return locale.split('-')[0] === primary; });
  }
  if (!path || path === '/') return;
  document.documentElement.style.visibility = 'hidden';
  location.replace(path + location.search + location.hash);
})();`;
