import { useEffect, useRef, useState } from 'react';
import { api } from './lib/api.js';
import { ConfirmContext, useConfirmHost } from './lib/confirm.js';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Board from './pages/Board.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import { useTheme } from './lib/theme.js';

export default function App() {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    // URL-backed view so /profile works as a real route (no router lib in this app):
    // the server serves index.html for every non-file path (SPA fallback).
    const viewFromPath = () => (window.location.pathname === '/profile' ? 'profile' : 'board');
    const [view, setView] = useState(viewFromPath);

    const changeView = (v) => {
        setView(v);
        window.history.pushState(null, '', v === 'profile' ? '/profile' : '/');
    };

    useEffect(() => {
        const onPop = () => setView(viewFromPath());
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, []);

    useEffect(() => {
        // Only a 401 means "logged out" — a network blip must not kick a
        // valid session to the login page.
        api.me()
            .then(setUser)
            .catch((err) => {
                if (err && err.status === 401) setUser(null);
            })
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        const onExpired = () => setUser(null);
        window.addEventListener('auth:expired', onExpired);
        return () => window.removeEventListener('auth:expired', onExpired);
    }, []);

    // One theme state for the whole session, shared by the board and the profile
    // page. A copy per screen would each apply the value they mounted with.
    const theme = useTheme(user ? user.theme : null);
    useEffect(() => {
        if (user) theme.sync(user.theme); // login or /api/me refresh: server wins
    }, [user]);

    // One confirmation dialog for the whole session: the board (card menu, edit
    // modal) and the profile page (tag manager) all reach it through useConfirm().
    const confirmHost = useConfirmHost();

    // Picking up username/avatar changes made on the profile page
    const prevView = useRef(view);
    useEffect(() => {
        if (prevView.current === 'profile' && view === 'board') api.me().then(setUser).catch(() => {});
        prevView.current = view;
    }, [view]);

    if (loading) {
        return <div className="grid min-h-screen place-items-center bg-canvas text-ink-muted">Loading…</div>;
    }
    if (!user) return <AuthPage onAuth={setUser} />;

    const screen =
        view === 'profile' ? (
            <ProfilePage
                user={user}
                theme={theme}
                onBack={() => changeView('board')}
                onUserChanged={(username) => setUser((u) => ({ ...u, username }))}
            />
        ) : (
            <Board
                user={user}
                theme={theme}
                onOpenProfile={() => changeView('profile')}
                onLogout={async () => {
                    try {
                        await api.logout();
                    } catch {
                        /* ignore */
                    }
                    // The account's preference is gone with the account: fall back to
                    // this device's own setting.
                    theme.sync('system');
                    setUser(null);
                }}
            />
        );

    return (
        <ConfirmContext.Provider value={confirmHost}>
            {screen}
            {confirmHost.current && (
                <ConfirmDialog key={confirmHost.current.id} request={confirmHost.current} onSettle={confirmHost.settle} />
            )}
        </ConfirmContext.Provider>
    );
}
