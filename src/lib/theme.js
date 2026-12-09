import { useEffect, useState } from 'react';
import { api } from './api.js';

// Theme preference ('system' | 'light' | 'dark') is saved on the account, so it
// follows the user to every device. The browser-side part is the
// `react-todo.theme` cookie the server mirrors it into; public/theme.js applies
// it before the first paint. This module is the only place that touches the
// cookie or matchMedia after that bootstrap — keep it so, or the two can drift.
export const THEMES = ['system', 'light', 'dark'];

function readCookieTheme() {
    const match = document.cookie.match(/(?:^|;\s*)react-todo\.theme=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : null;
}

function pick(value) {
    return THEMES.includes(value) ? value : (THEMES.includes(readCookieTheme()) ? readCookieTheme() : 'system');
}

// Same resolution order as public/theme.js: explicit light/dark, otherwise this
// device's prefers-color-scheme, otherwise dark (the app's historical look).
function isDark(pref) {
    if (pref === 'light') return false;
    if (pref === 'dark') return true;
    return window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : true;
}

export function applyPreference(pref) {
    document.documentElement.classList.toggle('dark', isDark(pref));
}

/**
 * The theme state for the whole session. Mounted ONCE, in App, so every screen
 * shares it — two screens each holding their own copy would apply whatever
 * `initial` they happened to mount with and fight each other.
 * @param initial the theme saved on the account (from /api/me); unknown/null
 *                falls back to the cookie, then to 'system'.
 */
export function useTheme(initial) {
    const [pref, setPref] = useState(() => pick(initial));
    const [effective, setEffective] = useState(() => (isDark(pick(initial)) ? 'dark' : 'light'));

    useEffect(() => {
        const apply = () => {
            const next = isDark(pref) ? 'dark' : 'light';
            setEffective(next);
            document.documentElement.classList.toggle('dark', next === 'dark');
        };
        apply();
        // 'system' must keep following the OS, not freeze at whatever it was
        // when the page loaded.
        if (pref !== 'system' || !window.matchMedia) return;
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        mq.addEventListener('change', apply);
        return () => mq.removeEventListener('change', apply);
    }, [pref]);

    // Flip immediately, save to the account, revert with the server's reason if
    // the save fails.
    async function choose(next) {
        const clean = pick(next);
        const previous = pref;
        setPref(clean);
        try {
            await api.setTheme(clean);
        } catch (err) {
            setPref(previous);
            throw err;
        }
    }

    // Adopt a theme the server just told us about (login, /api/me refresh).
    // The account value is the authority; the cookie is only a pre-paint hint,
    // which is why public/theme.js cannot be the last word (it has no DB access).
    function sync(value) {
        if (THEMES.includes(value)) setPref(value);
    }

    // The topbar button is a two-state flip; 'system' is only reachable from the
    // Profile page, where it can be explained in words.
    function flip() {
        return choose(effective === 'dark' ? 'light' : 'dark');
    }

    return { pref, effective, choose, flip, sync };
}
