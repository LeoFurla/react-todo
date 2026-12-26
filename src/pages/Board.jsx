import { useCallback, useEffect, useRef, useState } from 'react';
import {
    DndContext,
    DragOverlay,
    MouseSensor,
    TouchSensor,
    useSensor,
    useSensors,
    closestCorners,
} from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';
import { api } from '../lib/api.js';
import { STATUSES } from '../lib/statuses.js';
import Avatar from '../components/Avatar.jsx';
import Column from '../components/board/Column.jsx';
import CardBody from '../components/board/CardBody.jsx';
import EditModal from '../components/board/EditModal.jsx';

export default function Board({ user, onLogout, onOpenProfile, theme }) {
    const [todoMap, setTodoMap] = useState({});
    const [order, setOrder] = useState({ planned: [], started: [], completed: [] });
    const [tagList, setTagList] = useState([]);
    const [search, setSearch] = useState('');
    const [selectedTags, setSelectedTags] = useState([]);
    const [editing, setEditing] = useState(null);
    const [dragId, setDragId] = useState(null);
    // Persisted per browser (not per user — it is a display preference).
    const COLLAPSED_KEY = 'react-todo.collapsed';
    const [collapsed, setCollapsed] = useState(() => {
        const empty = { planned: false, started: false, completed: false };
        try {
            const saved = JSON.parse(localStorage.getItem(COLLAPSED_KEY));
            return { planned: !!saved?.planned, started: !!saved?.started, completed: !!saved?.completed };
        } catch {
            return empty;
        }
    });

    useEffect(() => {
        try {
            localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed));
        } catch {
            // storage unavailable (private mode quota, etc.) — state stays in memory
        }
    }, [collapsed]);

    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);

    // Topbar control: a two-state light/dark flip of the theme state App owns
    // (saved to the account). 'system' is only reachable from the Profile page,
    // where the dropdown can explain it.
    const darkTheme = theme.effective === 'dark';
    const themeTitle = `${darkTheme ? 'Switch to light theme' : 'Switch to dark theme'} (saved to your account${
        theme.pref === 'system' ? ', replacing System default' : ''
    })`;

    const orderRef = useRef(order);
    orderRef.current = order;
    const dragStartOrderRef = useRef(null);

    const load = useCallback(async () => {
        const data = await api.board();
        const map = {};
        const ord = { planned: [], started: [], completed: [] };
        for (const t of data.todos) {
            map[t.id] = t;
            if (ord[t.status]) ord[t.status].push(t.id);
        }
        setTodoMap(map);
        setOrder(ord);
        setTagList(data.tags);
    }, []);

    useEffect(() => {
        load()
            .catch((e) => setError(e.message))
            .finally(() => setLoading(false));
    }, [load]);

    const visible = useCallback(
        (t) => {
            if (!t) return false;
            const q = search.trim().toLowerCase();
            if (q && !t.title.toLowerCase().includes(q) && !(t.description || '').toLowerCase().includes(q))
                return false;
            if (selectedTags.length && !selectedTags.some((id) => t.tagIds.includes(id))) return false;
            return true;
        },
        [search, selectedTags],
    );

    const colOf = (ord, id) => STATUSES.map((s) => s.id).find((st) => ord[st].includes(id)) || null;

    // Move a card. Works with or without an active filter: hidden cards
    // keep their relative slots, visible cards follow the drop.
    function applyMove(ord, activeId, overId) {
        const activeCol = colOf(ord, activeId);
        if (!activeCol) return ord;
        let targetCol = null;
        if (overId != null) targetCol = STATUSES.some((s) => s.id === overId) ? overId : colOf(ord, overId);
        if (!targetCol) return ord;

        if (targetCol === activeCol) {
            if (!overId || overId === activeId) return ord;
            const col = ord[targetCol];
            const vis = col.filter((id) => visible(todoMap[id]));
            const oldIndex = vis.indexOf(activeId);
            const newIndex = vis.indexOf(overId);
            if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return ord;
            const moved = arrayMove(vis, oldIndex, newIndex);
            const next = [];
            let vi = 0;
            for (const id of col) next.push(visible(todoMap[id]) ? moved[vi++] : id);
            return { ...ord, [targetCol]: next };
        }

        const next = { planned: [...ord.planned], started: [...ord.started], completed: [...ord.completed] };
        next[activeCol] = next[activeCol].filter((id) => id !== activeId);
        const idx =
            overId != null && next[targetCol].includes(overId)
                ? next[targetCol].indexOf(overId)
                : next[targetCol].length;
        next[targetCol].splice(idx, 0, activeId);
        return next;
    }

    // During a drag the board's `order` is the truth about which column a card
    // sits in, while `todoMap[id].status` is a copy that only `load()` refreshes.
    // Without this sync the two disagree after a cross-column drop, and every
    // consumer of `todo.status` shows the status the drag just replaced: the edit
    // modal's Status select (whose Save then writes the old status back, undoing
    // the drag) and the card menu's "Move to" list (it offers the column the card
    // is already in and omits the one it left). Done at drag end, where the drop
    // commits, so a tap right after a drop is already correct without waiting for
    // a refetch.
    function syncStatuses(ord) {
        setTodoMap((cur) => {
            let next = cur;
            for (const s of STATUSES) {
                for (const id of ord[s.id]) {
                    const t = cur[id];
                    if (!t || t.status === s.id) continue;
                    if (next === cur) next = { ...cur };
                    next[id] = { ...t, status: s.id };
                }
            }
            return next;
        });
    }

    // Mouse: instant drag (4 px). Touch: hold a card for 250 ms (finger
    // within 8 px) to start dragging; quick swipes scroll instead. Two
    // dedicated sensors are required — NOT PointerSensor alongside
    // TouchSensor: PointerSensor also listens to touch pointers, and on
    // touch pointerdown fires before touchstart, so the PointerSensor would
    // always win the activation AND a touch-driven PointerSensor drag gets
    // cancelled the moment the browser's native pan gesture takes over
    // (pointercancel) once the finger moves. MouseSensor only listens to
    // mousedown, so touch never triggers it. Quick taps/clicks never reach
    // the 250 ms delay, so click-to-edit keeps working.
    const sensors = useSensors(
        useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
        useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    );

    function handleDragStart(event) {
        setDragId(event.active.id);
        dragStartOrderRef.current = orderRef.current;
    }

    function handleDragEnd() {
        setDragId(null);
        const start = dragStartOrderRef.current;
        dragStartOrderRef.current = null;
        if (!start) return;
        const latest = orderRef.current;
        if (JSON.stringify(latest) === JSON.stringify(start)) return; // dropped without moving
        syncStatuses(latest);
        api.reorder(latest).catch((e) => {
            setError(e.message);
            // The reorder failed: the server's truth rolls both the order and the
            // statuses synced above back.
            load();
        });
    }

    function handleDragCancel() {
        setDragId(null);
        dragStartOrderRef.current = null;
        load();
    }

    function handleDragOver(event) {
        const { active, over } = event;
        if (!over) return;
        // A folded column exposes its header as a `folded-*` droppable:
        // expand it so the real list mounts and the drop can land in it.
        // The move is applied at once (into the column end) so that a release
        // over the header — before the next collision pass re-targets the
        // freshly mounted list — still persists the drop.
        if (typeof over.id === 'string' && over.id.startsWith('folded-')) {
            const id = over.id.slice('folded-'.length);
            setCollapsed((cur) => (cur[id] ? { ...cur, [id]: false } : cur));
            setOrder((prev) => applyMove(prev, active.id, id));
            return;
        }
        setOrder((prev) => applyMove(prev, active.id, over.id));
    }

    function toggleSelectedTag(id) {
        setSelectedTags((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
    }

    async function handleSaveEdit(data) {
        await api.updateTodo(editing.id, data);
        setEditing(null);
        load();
    }

    // The prompt itself is answered inside the components (see lib/confirm.js); the
    // board runs the delete and decides where a failure surfaces: the card-menu path
    // reports in the board banner, the edit modal gets the rejecting promise and shows
    // its own inline error. Before this, a failed delete was an unhandled rejection.
    async function deleteTodo(id) {
        await api.deleteTodo(id);
        setEditing(null);
        load();
    }

    const handleDeleteTodo = (id) => deleteTodo(id).catch((e) => setError(e.message));

    const toggleColumn = (id) => setCollapsed((cur) => ({ ...cur, [id]: !cur[id] }));

    const handleStatusChange = (id, status) =>
        api.updateTodo(id, { status }).then(load).catch((e) => setError(e.message));

    const dragTodo = dragId != null ? todoMap[dragId] : null;

    if (loading) return <p className="p-6 text-ink-muted">Loading board…</p>;

    return (
        <div className="min-h-screen bg-canvas p-4 text-ink md:p-6">
            <header className="mb-4 flex flex-wrap items-center gap-3">
                <h1 className="text-lg font-bold">TODO</h1>
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search todos…"
                    className="input order-3 w-full sm:order-none sm:w-52"
                />
                {tagList.length > 0 && (
                    <div className="order-4 flex w-full flex-wrap items-center gap-1.5 sm:order-none sm:w-auto">
                        {tagList.map((t) => (
                            <button
                                key={t.id}
                                onClick={() => toggleSelectedTag(t.id)}
                                className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
                                    selectedTags.includes(t.id) ? 'bg-accent text-accent-contrast' : 'bg-raised text-ink-soft hover:bg-raised-hover'
                                }`}
                            >
                                #{t.name}
                            </button>
                        ))}
                    </div>
                )}
                <div className="order-2 ml-auto flex items-center gap-2 sm:order-none">
                    <button
                        onClick={() => theme.flip().catch((e) => setError(e.message))}
                        aria-label={darkTheme ? 'Switch to light theme' : 'Switch to dark theme'}
                        title={themeTitle}
                        className="btn-icon"
                    >
                        {/* Icon shows the theme you are switching TO */}
                        {darkTheme ? (
                            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="4" />
                                <path d="M12 2v2" />
                                <path d="M12 20v2" />
                                <path d="M4.93 4.93l1.41 1.41" />
                                <path d="M17.66 17.66l1.41 1.41" />
                                <path d="M2 12h2" />
                                <path d="M20 12h2" />
                                <path d="M4.93 19.07l1.41-1.41" />
                                <path d="M17.66 6.34l1.41-1.41" />
                            </svg>
                        ) : (
                            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                            </svg>
                        )}
                    </button>
                    <button onClick={onOpenProfile} aria-label="Profile" title="Profile" className="shrink-0 transition-opacity hover:opacity-80">
                        <Avatar user={user} className="h-9 w-9 text-sm" />
                    </button>
                    <button
                        onClick={onLogout}
                        aria-label="Log out"
                        title="Log out"
                        className="btn-icon"
                    >
                        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <path d="M16 17l5-5-5-5" />
                            <path d="M21 12H9" />
                        </svg>
                    </button>
                </div>
            </header>

            {error && (
                <div role="alert" className="mb-3 flex items-center justify-between rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-sm text-danger-soft">
                    <span>{error}</span>
                    <button onClick={() => setError('')} className="hover:text-danger-soft">✕</button>
                </div>
            )}

            <DndContext
                sensors={sensors}
                collisionDetection={closestCorners}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDragEnd={handleDragEnd}
                onDragCancel={handleDragCancel}
            >
                <main className="flex flex-col gap-4 pb-4 md:flex-row md:items-start md:overflow-x-auto">
                    {STATUSES.map((s) => (
                        <Column
                            key={s.id}
                            status={s}
                            ids={order[s.id]}
                            todoMap={todoMap}
                            visible={visible}
                            tagList={tagList}
                            onAdd={(title) => api.createTodo({ title, status: s.id }).then(load).catch((e) => setError(e.message))}
                            onEdit={setEditing}
                            onDelete={handleDeleteTodo}
                            onStatusChange={handleStatusChange}
                            collapsed={collapsed[s.id]}
                            onToggleCollapsed={() => toggleColumn(s.id)}
                        />
                    ))}
                </main>
                <DragOverlay dropAnimation={null}>
                    {dragTodo ? (
                        <CardBody todo={dragTodo} tags={tagList} overlay completed={colOf(order, dragId) === 'completed'} />
                    ) : null}
                </DragOverlay>
            </DndContext>

            {editing && (
                <EditModal
                    // Read the live record, not the object captured at click time:
                    // `editing` only says which todo is open.
                    todo={todoMap[editing.id] ?? editing}
                    tags={tagList}
                    onSave={handleSaveEdit}
                    onDelete={() => deleteTodo(editing.id)}
                    onClose={() => setEditing(null)}
                    onCreateTag={async (name) => {
                        const t = await api.createTag(name);
                        load();
                        return t;
                    }}
                />
            )}
        </div>
    );
}
