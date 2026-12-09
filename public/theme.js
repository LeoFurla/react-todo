// Pre-paint theme bootstrap — loaded from <head> as a plain <script src>.
// A classic (non-module) script blocks HTML parsing, so the theme class lands
// on <html> before the first paint: no wrong-theme flash. It is a separate file
// because the app's CSP is `script-src 'self'` — an inline script would be
// blocked — and because Vite must not turn it into a deferred module chunk.
//
// Resolution order, identical to src/lib/theme.js:
//   1. the `react-todo.theme` cookie: 'light' | 'dark' | 'system' (set by the
//      server from the value saved on the account)
//   2. 'system', or no cookie at all (e.g. logged out on a new device)
//      -> this device's prefers-color-scheme
//   3. no matchMedia support -> dark (the app's historical look)
(function () {
    var match = document.cookie.match(/(?:^|;\s*)react-todo\.theme=([^;]*)/);
    var pref = match ? decodeURIComponent(match[1]) : 'system';
    var dark;
    if (pref === 'light') dark = false;
    else if (pref === 'dark') dark = true;
    else if (window.matchMedia) dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    else dark = true;
    document.documentElement.classList.toggle('dark', dark);
})();
