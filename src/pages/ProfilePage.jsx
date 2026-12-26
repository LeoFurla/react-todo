import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import Avatar from '../components/Avatar.jsx';
import TagManager from '../components/board/TagManager.jsx';

const USERNAME_RE = /^[A-Za-z0-9._]{2,30}$/;

function Field({ label, children }) {
    return (
        <>
            <label className="mb-1 block text-xs text-ink-muted">{label}</label>
            {children}
        </>
    );
}

export default function ProfilePage({ user, theme, onBack, onUserChanged }) {
    const [error, setError] = useState('');

    // avatar
    const [avatar, setAvatar] = useState(user.avatar);
    const fileRef = useRef(null);
    const [avatarBusy, setAvatarBusy] = useState(false);
    const [avatarMsg, setAvatarMsg] = useState('');
    const [avatarFileName, setAvatarFileName] = useState('');

    // tags
    const [tags, setTags] = useState([]);
    const [showTagManager, setShowTagManager] = useState(false);

    // theme (state is App's, shared with the board)
    const [themeMsg, setThemeMsg] = useState('');

    // username
    const [username, setUsername] = useState('');
    const [usernameBusy, setUsernameBusy] = useState(false);

    // password
    const [currentPw, setCurrentPw] = useState('');
    const [newPw, setNewPw] = useState('');
    const [pwBusy, setPwBusy] = useState(false);
    const [pwMsg, setPwMsg] = useState('');

    useEffect(() => {
        api
            .profile()
            .then((p) => {
                setUsername(p.username);
                setAvatar(p.avatar || null);
            })
            .catch((err) => setError(err.message));
        api
            .tags()
            .then(setTags)
            .catch(() => {});
    }, []);

    async function submitAvatar(e) {
        e.preventDefault();
        const file = fileRef.current?.files?.[0];
        if (!file) {
            setAvatarMsg('Choose an image first');
            return;
        }
        setAvatarBusy(true);
        setAvatarMsg('');
        try {
            const res = await api.uploadAvatar(file);
            setAvatar(res.avatar);
            setAvatarMsg('Saved');
            if (fileRef.current) fileRef.current.value = '';
            setAvatarFileName('');
        } catch (err) {
            setAvatarMsg(err.message);
        } finally {
            setAvatarBusy(false);
        }
    }

    async function submitUsername(e) {
        e.preventDefault();
        const name = username.trim();
        if (!USERNAME_RE.test(name)) {
            setError('Username must be 2-30 characters (letters, numbers, dot, underscore)');
            return;
        }
        setUsernameBusy(true);
        setError('');
        try {
            await api.changeUsername(name);
            onUserChanged(name);
        } catch (err) {
            setError(err.message);
        } finally {
            setUsernameBusy(false);
        }
    }

    async function onThemeChange(e) {
        const next = e.target.value;
        setThemeMsg('');
        try {
            await theme.choose(next); // flips at once, reverts if the save fails
        } catch (err) {
            setThemeMsg(err.message);
        }
    }

    async function submitPassword(e) {
        e.preventDefault();
        if (newPw.length < 8) {
            setPwMsg('New password must be at least 8 characters');
            return;
        }
        setPwBusy(true);
        setPwMsg('');
        try {
            await api.changePassword(currentPw, newPw);
            setCurrentPw('');
            setNewPw('');
            setPwMsg('Password updated');
        } catch (err) {
            setPwMsg(err.message);
        } finally {
            setPwBusy(false);
        }
    }

    return (
        <div className="min-h-screen bg-canvas p-4 text-ink md:p-6">
            <header className="mb-4 flex items-center gap-3">
                <button onClick={onBack} className="text-ink-soft hover:text-ink-bright">
                    ← Board
                </button>
                <h1 className="text-lg font-bold">Profile</h1>
            </header>

            {error && (
                <div role="alert" className="mb-3 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-sm text-danger-soft">
                    {error}
                </div>
            )}

            <div className="mx-auto flex max-w-2xl flex-col gap-4">
                {/* theme */}
                <div className="rounded-xl border border-edge bg-surface p-5">
                    <h2 className="mb-3 text-sm font-semibold text-ink-soft">Appearance</h2>
                    <label className="mb-1 block text-xs text-ink-muted" htmlFor="theme-select">
                        Theme
                    </label>
                    <select id="theme-select" className="input" value={theme.pref} onChange={onThemeChange}>
                        <option value="system">System default</option>
                        <option value="light">Light</option>
                        <option value="dark">Dark</option>
                    </select>
                    <p className="mt-2 text-xs text-ink-muted">
                        How TODO looks on your devices. <span className="text-ink-soft">System default</span> follows each device’s own light/dark
                        setting and changes with it. <span className="text-ink-soft">Light</span> or <span className="text-ink-soft">Dark</span> stays
                        fixed everywhere you log in. Your choice is saved to your account, so it applies on every device — a browser that blocks
                        cookies falls back to its own setting until you log in again.
                    </p>
                    {themeMsg && <p className="mt-2 text-xs text-danger">{themeMsg}</p>}
                </div>

                {/* tags */}
                <div className="rounded-xl border border-edge bg-surface p-5">
                    <h2 className="mb-3 text-sm font-semibold text-ink-soft">Tags</h2>
                    {tags.length === 0 ? (
                        <p className="mb-3 text-sm text-ink-faint">No tags yet.</p>
                    ) : (
                        <p className="mb-3 text-sm text-ink-soft">{tags.map((t) => `#${t.name}`).join('  ')}</p>
                    )}
                    <button className="btn-primary" onClick={() => setShowTagManager(true)}>
                        Manage
                    </button>
                </div>

                {/* avatar */}
                <form onSubmit={submitAvatar} className="rounded-xl border border-edge bg-surface p-5">
                    <h2 className="mb-3 text-sm font-semibold text-ink-soft">Profile picture</h2>
                    <div className="flex items-center gap-4">
                        <Avatar user={{ username: username || user.username, avatar }} />
                        <div>
                            <input
                                ref={fileRef}
                                id="avatar-file"
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/gif"
                                className="hidden"
                                onChange={(e) => setAvatarFileName(e.target.files?.[0]?.name || '')}
                            />
                            <label htmlFor="avatar-file" className="btn-secondary cursor-pointer">
                                {avatarFileName || 'Choose image'}
                            </label>
                            {avatarMsg && <p className="mt-2 text-xs text-ink-muted">{avatarMsg}</p>}
                        </div>
                    </div>
                    <button className="btn-primary mt-3" disabled={avatarBusy}>
                        {avatarBusy ? 'Uploading…' : 'Upload'}
                    </button>
                </form>

                {/* username */}
                <form onSubmit={submitUsername} className="rounded-xl border border-edge bg-surface p-5">
                    <h2 className="mb-3 text-sm font-semibold text-ink-soft">Username</h2>
                    <div className="flex gap-2">
                        <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} />
                        <button className="btn-primary" disabled={usernameBusy}>
                            {usernameBusy ? '…' : 'Save'}
                        </button>
                    </div>
                </form>

                {/* password */}
                <form onSubmit={submitPassword} className="rounded-xl border border-edge bg-surface p-5">
                    <h2 className="mb-3 text-sm font-semibold text-ink-soft">Change password</h2>
                    <Field label="Current password">
                        <input className="input" type="password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
                    </Field>
                    <Field label="New password (min 8 characters)">
                        <input className="input mt-3" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                    </Field>
                    {pwMsg && <p className={`mt-2 text-xs ${pwMsg === 'Password updated' ? 'text-success' : 'text-danger'}`}>{pwMsg}</p>}
                    <button className="btn-primary mt-3" disabled={pwBusy}>
                        {pwBusy ? '…' : 'Update password'}
                    </button>
                </form>
            </div>

            {showTagManager && (
                <TagManager
                    tags={tags}
                    onAdd={async (name) => {
                        await api.createTag(name);
                        setTags(await api.tags());
                    }}
                    onRename={async (id, name) => {
                        await api.renameTag(id, name);
                        setTags(await api.tags());
                    }}
                    onDelete={async (id) => {
                        await api.deleteTag(id);
                        setTags(await api.tags());
                    }}
                    onClose={() => setShowTagManager(false)}
                />
            )}
        </div>
    );
}
