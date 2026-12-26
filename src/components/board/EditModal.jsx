import { useEffect, useRef, useState } from 'react';
import { STATUSES } from '../../lib/statuses.js';
import { useConfirm } from '../../lib/confirm.js';

export default function EditModal({ todo, tags, onSave, onDelete, onClose, onCreateTag }) {
    const [title, setTitle] = useState(todo.title);
    const [description, setDescription] = useState(todo.description || '');
    const [tagIds, setTagIds] = useState(todo.tagIds);
    const [status, setStatus] = useState(todo.status);
    const [dueDate, setDueDate] = useState(todo.dueDate || '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [newTag, setNewTag] = useState('');
    const [creating, setCreating] = useState(false);
    const [tagError, setTagError] = useState('');
    const [deleting, setDeleting] = useState(false);
    const askConfirm = useConfirm();
    const deleteBtnRef = useRef(null);

    // Escape closes this modal, like the new confirmation dialog does (parity — the
    // hand-rolled overlay used to ignore it). Ignored while a <dialog> is open: its own
    // Escape handling and this window listener would otherwise close both at once.
    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
            onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    async function remove() {
        if (deleting) return;
        const shown = title.trim() || todo.title;
        const yes = await askConfirm({
            title: 'Delete this todo?',
            message: `“${shown}” will be deleted.`,
            restoreFocus: deleteBtnRef.current,
        });
        if (!yes) return;
        setDeleting(true);
        try {
            await onDelete(); // Board hands the modal a throwing delete: the message belongs here
        } catch (e) {
            setError(e.message);
            setDeleting(false);
        }
    }

    function toggleTag(id) {
        setTagIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
    }

    async function submitTag(e) {
        e.preventDefault();
        const n = newTag.trim().replace(/^#/, '');
        if (!n || creating) return;
        setTagError('');
        setCreating(true);
        try {
            const t = await onCreateTag(n);
            setTagIds((cur) => (cur.includes(t.id) ? cur : [...cur, t.id]));
            setNewTag('');
        } catch (err) {
            setTagError(err.message);
        } finally {
            setCreating(false);
        }
    }

    async function save() {
        setBusy(true);
        setError('');
        try {
            await onSave({ title, description, status, tagIds, dueDate: dueDate || null });
            onClose();
        } catch (e) {
            setError(e.message);
            setBusy(false);
        }
    }

    return (
        <div className="fixed inset-0 z-50 flex overflow-y-auto bg-scrim p-4" onClick={onClose}>
            <div
                className="m-auto w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-edge-strong bg-surface p-5"
                onClick={(e) => e.stopPropagation()}
            >
                <h3 className="mb-4 font-semibold text-ink">Edit todo</h3>
                <label className="mb-1 block text-xs text-ink-muted">Title</label>
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
                <label className="mb-1 mt-3 block text-xs text-ink-muted">Description</label>
                <textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
                <label className="mb-1 mt-3 block text-xs text-ink-muted">Status</label>
                <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
                    {STATUSES.map((s) => (
                        <option key={s.id} value={s.id}>
                            {s.label}
                        </option>
                    ))}
                </select>
                <div className="mt-3 flex items-center gap-2">
                    <div className="flex-1">
                        <label className="mb-1 block text-xs text-ink-muted">Due date</label>
                        <input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                    </div>
                    {dueDate && (
                        <button className="btn-secondary" type="button" onClick={() => setDueDate('')}>
                            Clear
                        </button>
                    )}
                </div>
                <label className="mb-1 mt-3 block text-xs text-ink-muted">Tags</label>
                {tags.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        {tags.map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => toggleTag(t.id)}
                                className={`rounded-full px-2.5 py-1 text-xs ${
                                    tagIds.includes(t.id) ? 'bg-accent text-accent-contrast' : 'bg-raised text-ink-soft hover:bg-raised-hover'
                                }`}
                            >
                                #{t.name}
                            </button>
                        ))}
                    </div>
                )}
                <form className="mt-2 flex gap-2" onSubmit={submitTag}>
                    <input
                        className="input flex-1"
                        placeholder="New tag…"
                        value={newTag}
                        onChange={(e) => setNewTag(e.target.value)}
                        disabled={creating}
                    />
                    <button className="btn-secondary" type="submit" disabled={creating || !newTag.trim()}>
                        {creating ? '…' : 'Add'}
                    </button>
                </form>
                {tagError && <p className="mt-1 text-xs text-danger">{tagError}</p>}
                {error && <p className="mt-3 text-sm text-danger">{error}</p>}
                <div className="mt-5 flex items-center justify-between">
                    <button
                        ref={deleteBtnRef}
                        onClick={remove}
                        disabled={deleting}
                        className="text-sm text-danger hover:text-danger-soft disabled:opacity-50"
                    >
                        {deleting ? 'Deleting…' : 'Delete'}
                    </button>
                    <div className="flex gap-2">
                        <button className="btn-secondary" onClick={onClose}>
                            Cancel
                        </button>
                        <button className="btn-primary" onClick={save} disabled={busy || !title.trim()}>
                            {busy ? 'Saving…' : 'Save'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
