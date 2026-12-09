/**
 * In-app confirmation prompts (spec: /DATA/AppData/dev/ideas/react-todo/FEATURES/confirm-dialog.md).
 *
 * `askConfirm(options)` is the app's replacement for the native `window.confirm`
 * prompt: it resolves `true` only when the
 * user pressed the confirm button, and `false` on Cancel, Escape or a backdrop click.
 * One `<dialog>` instance is mounted in App.jsx and components reach it through the
 * context, so the three call sites do not prop-drill it down the board.
 *
 * A queue backs the promise: a request that arrives while a dialog is already open is
 * shown as soon as the current one settles. Without it a second, overlapping ask would
 * overwrite the pending resolver and leave the first caller awaiting a promise nobody
 * can ever resolve.
 */
import { createContext, useCallback, useContext, useRef, useState } from 'react';

/** `dialog.returnValue` that means "yes". Anything else (Escape closes with '') is a "no". */
export const CONFIRM_YES = 'confirm';
export const CONFIRM_NO = 'cancel';

const DEFAULTS = {
    title: 'Are you sure?',
    message: '',
    confirmLabel: 'Delete',
    cancelLabel: 'Cancel',
    /** Element to hand the focus back to. Defaults to whatever had it when the ask started. */
    restoreFocus: null,
};

const ConfirmContext = createContext(null);

// Stable id per request, used as the dialog's React key so every ask is a fresh mount
// (a queued second ask must re-capture the focus and re-open the modal, not reuse the
// first ask's mount).
let seq = 0;

/**
 * Host side of the context: `current` drives the dialog, `settle(value)` is its only
 * way out. Call once, in App.jsx, and pass the whole host into the provider.
 */
export function useConfirmHost() {
    const queue = useRef([]);
    const [current, setCurrent] = useState(null);

    const publish = useCallback(() => {
        const next = queue.current[0];
        setCurrent(next ? { ...DEFAULTS, ...next.options, id: next.id } : null);
    }, []);

    const ask = useCallback(
        (options = {}) =>
            new Promise((resolve) => {
                queue.current.push({ options, resolve, id: ++seq });
                if (queue.current.length === 1) publish();
            }),
        [publish],
    );

    const settle = useCallback(
        (value) => {
            const done = queue.current.shift();
            if (!done) return; // already settled: a button click and the close event
            done.resolve(value === CONFIRM_YES); // Escape ('') and Cancel both mean no
            publish();
        },
        [publish],
    );

    return { current, ask, settle };
}

/** The one function the call sites need: `if (await askConfirm({…})) doTheThing();` */
export function useConfirm() {
    const host = useContext(ConfirmContext);
    if (!host) throw new Error('useConfirm() must be used below the ConfirmContext provider in App.jsx');
    return host.ask;
}

export { ConfirmContext };
