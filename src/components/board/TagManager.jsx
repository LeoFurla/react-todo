import { useEffect, useState } from 'react';
import { useConfirm } from '../../lib/confirm.js';

export default function TagManager({ tags, onAdd, onRename, onDelete, onClose }) {
    const [name, setName] = useState('');
    const [editId, setEditId] = useState(null);
    const [editName, setEditName] = useState('');
    const [error, setError] = useState('');
    const askConfirm = useConfirm();

    // Escape parity with the confirmation dialog (this overlay used to ignore it).
    // Skipped while a <dialog> is open, so dismissing the prompt does not also close
    // the tag manager behind it.
    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
            onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    async function removeTag(tag, trigger) {
        const yes = await askConfirm({
            title: `Delete tag #${tag.name}?`,
            message: 'It will be removed from all todos.',
            restoreFocus: trigger,
        });
        if (!yes) return;
        try {
            await onDelete(tag.id);
        } catch (err) {
            setError(err.message);
        }
    }

    async function submitAdd(e) {
        e.preventDefault();
        const n = name.trim();
        if (!n) return;
        try {
            await onAdd(n);
            setName('');
            setError('');
        } catch (err) {
            setError(err.message);
        }
    }

    return (
        <div className="fixed inset-0 z-50 flex overflow-y-auto bg-scrim p-4" onClick={onClose}>
            <div
                className="m-auto w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-edge-strong bg-surface p-5"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="mb-3 flex items-center justify-between">
                    <h3 className="font-semibold">Tags</h3>
                    <button onClick={onClose} className="text-ink-muted hover:text-ink-bright">✕</button>
                </div>
                <form onSubmit={submitAdd} className="mb-3 flex gap-2">
                    <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="New tag" />
                    <button className="btn-primary shrink-0" disabled={!name.trim()}>
                        Add
                    </button>
                </form>
                {error && <p className="mb-2 text-xs text-danger">{error}</p>}
                <ul className="flex flex-col gap-1">
                    {tags.map((t) => (
                        <li key={t.id} className="flex items-center gap-2">
                            {editId === t.id ? (
                                <>
                                    <input
                                        autoFocus
                                        className="input flex-1"
                                        value={editName}
                                        onChange={(e) => setEditName(e.target.value)}
                                        onKeyDown={async (e) => {
                                            if (e.key === 'Enter') {
                                                try {
                                                    await onRename(t.id, editName);
                                                    setEditId(null);
                                                    setError('');
                                                } catch (err) {
                                                    setError(err.message);
                                                }
                                            }
                                        }}
                                    />
                                    <button
                                        className="rounded bg-raised px-2 py-1 text-xs text-success hover:bg-raised-hover"
                                        onClick={async () => {
                                            try {
                                                await onRename(t.id, editName);
                                                setEditId(null);
                                                setError('');
                                            } catch (err) {
                                                setError(err.message);
                                            }
                                        }}
                                    >
                                        Save
                                    </button>
                                </>
                            ) : (
                                <>
                                    <span className="flex-1 rounded bg-raised px-2 py-1 text-sm text-ink-soft">#{t.name}</span>
                                    <button
                                        className="rounded bg-raised px-2 py-1 text-xs text-ink-muted hover:bg-raised-hover hover:text-ink"
                                        onClick={() => {
                                            setEditId(t.id);
                                            setEditName(t.name);
                                        }}
                                    >
                                        rename
                                    </button>
                                    <button
                                        className="rounded bg-raised px-2 py-1 text-xs text-danger hover:bg-raised-hover hover:text-danger-soft"
                                        onClick={(e) => removeTag(t, e.currentTarget)}
                                    >
                                        delete
                                    </button>
                                </>
                            )}
                        </li>
                    ))}
                    {tags.length === 0 && <li className="text-xs text-ink-faint">No tags yet.</li>}
                </ul>
            </div>
        </div>
    );
}
