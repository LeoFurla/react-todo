import { useRef, useState } from 'react';
import { STATUSES } from '../../lib/statuses.js';
import { useConfirm } from '../../lib/confirm.js';

function dueDateInfo(dueDate, completed) {
    if (!dueDate) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(`${dueDate}T00:00:00`);
    const days = Math.round((due - today) / 86400000);
    // A completed card is no longer "late" — mute the red instead.
    const cls = days < 0 ? (completed ? 'text-ink-faint' : 'text-danger') : days <= 3 ? 'text-warning' : 'text-ink-muted';
    const label = new Date(`${dueDate}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return { cls, text: `Due ${label}` };
}

export default function CardBody({ todo, tags, onClick, onDelete, onStatusChange, overlay, completed }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const askConfirm = useConfirm();
    // The delete prompt hands the focus back to the ⋮ button, not to the menu item,
    // which unmounts together with the menu.
    const menuBtnRef = useRef(null);
    const due = dueDateInfo(todo.dueDate, completed);

    async function setStatus(status) {
        setMenuOpen(false);
        onStatusChange(status); // errors surfaced by parent
    }

    return (
        <div
            onClick={onClick}
            className={`group relative cursor-pointer rounded-lg border bg-raised p-3 shadow-sm ${
                overlay ? 'drag-overlay-in rotate-2 border-accent-strong shadow-xl' : 'border-edge-strong hover:border-edge-bright'
            }`}
        >
            <div className="flex items-start justify-between gap-2">
                <p className={`text-sm font-medium ${completed ? 'text-ink-faint' : 'text-ink'}`}>
                    {todo.title}
                </p>
                {onDelete && !overlay && (
                    <button
                        ref={menuBtnRef}
                        onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpen((o) => !o);
                        }}
                        className="rounded px-1 text-sm text-ink-faint hover:bg-raised-hover hover:text-ink-soft"
                        title="Actions"
                    >
                        ⋮
                    </button>
                )}
            </div>
            {due && <p className={`mt-1 text-xs ${due.cls}`}>{due.text}</p>}
            {menuOpen && !overlay && (
                <>
                    <div className="fixed inset-0 z-40" onClick={(e) => { e.stopPropagation(); setMenuOpen(false); }} />
                    <div
                        className="absolute right-2 top-8 z-50 w-40 overflow-hidden rounded-lg border border-edge-strong bg-raised py-1 text-sm shadow-xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            className="block w-full px-3 py-1.5 text-left hover:bg-raised-hover"
                            onClick={() => {
                                setMenuOpen(false);
                                onClick();
                            }}
                        >
                            Edit
                        </button>
                        {STATUSES.filter((s) => s.id !== todo.status).map((s) => (
                            <button
                                key={s.id}
                                className="block w-full px-3 py-1.5 text-left hover:bg-raised-hover"
                                onClick={() => setStatus(s.id)}
                            >
                                Move to {s.label}
                            </button>
                        ))}
                        <button
                            className="block w-full px-3 py-1.5 text-left text-danger hover:bg-raised-hover"
                            onClick={async () => {
                                // Close the menu first: the card may be gone by the time
                                // the answer comes back, and a menu open behind the dialog
                                // is undefined state.
                                setMenuOpen(false);
                                const yes = await askConfirm({
                                    title: 'Delete this todo?',
                                    message: `“${todo.title}” will be deleted.`,
                                    restoreFocus: menuBtnRef.current,
                                });
                                if (yes) await onDelete();
                            }}
                        >
                            Delete
                        </button>
                    </div>
                </>
            )}
            {todo.description ? <p className="mt-1 line-clamp-2 text-xs text-ink-muted">{todo.description}</p> : null}
            {todo.tagIds.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                    {todo.tagIds.map((tid) => {
                        const t = tags.find((x) => x.id === tid);
                        return t ? (
                            <span key={tid} className="rounded bg-raised-hover px-1.5 py-0.5 text-[10px] text-ink-soft">
                #{t.name}
              </span>
                        ) : null;
                    })}
                </div>
            )}
        </div>
    );
}
