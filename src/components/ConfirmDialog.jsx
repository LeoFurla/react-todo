import { useEffect, useRef, useState } from 'react';
import { CONFIRM_NO, CONFIRM_YES } from '../lib/confirm.js';

/**
 * The single confirmation dialog (see lib/confirm.js). Native <dialog> +
 * showModal() rather than a hand-rolled overlay: the top layer puts it above the
 * card menu's z-50, modal presentation makes the rest of the page inert (screen
 * readers cannot walk into it), Escape closes it, and no focus-trap code is needed.
 *
 * Escape, a click outside the card, or Cancel all settle as "no"; only the confirm
 * button settles as "yes". Enter is Cancel — for a destructive prompt the default
 * action must be the safe one: the Cancel button is the form's submit button, the
 * confirm button is type="button", so it can only be reached by clicking it.
 */
export default function ConfirmDialog({ request, onSettle }) {
    const dialogRef = useRef(null);
    const cancelRef = useRef(null);
    const settled = useRef(false);
    const [busy, setBusy] = useState(false);

    function finish(value) {
        if (settled.current) return; // a button click and the native close event
        settled.current = true;
        setBusy(true); // no second tap while the caller runs the action
        const dialog = dialogRef.current;
        if (dialog && dialog.open) dialog.close(value);
        onSettle(value);
    }

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        // Captured before showModal() moves the focus inside. Call sites pass their
        // own trigger so the focus lands somewhere sensible (a clicked button is not
        // focusable-by-click in every browser, and the element that opened the dialog
        // can be a menu item that is already gone).
        const opener = request.restoreFocus || document.activeElement;

        // StrictMode mounts effects twice; a second showModal() on an open dialog throws.
        if (!dialog.open) dialog.showModal();
        cancelRef.current?.focus();

        const onClose = () => finish(dialog.returnValue);
        dialog.addEventListener('close', onClose);

        return () => {
            dialog.removeEventListener('close', onClose);
            if (dialog.open) dialog.close(CONFIRM_NO);
            // A confirmed delete can take the trigger with it (deleting from the edit
            // modal unmounts the whole modal) — then there is nowhere to go back to.
            if (opener && opener.isConnected && opener.focus && opener !== document.body) opener.focus();
        };
    }, []);

    function onDialogClick(e) {
        // ::backdrop is painted but is not an event target, so "clicked the backdrop"
        // is detected by the dialog element itself: it fills the viewport, and the card
        // is a child, so any click that is not inside the card has the dialog as target.
        if (busy || e.target !== dialogRef.current) return;
        finish(CONFIRM_NO);
    }

    return (
        <dialog
            ref={dialogRef}
            className="confirm-dialog"
            aria-labelledby="confirm-title"
            aria-describedby={request.message ? 'confirm-message' : undefined}
            onClick={onDialogClick}
        >
            <form method="dialog" className="w-full max-w-sm rounded-xl border border-edge-strong bg-surface p-5 shadow-xl">
                <h2 id="confirm-title" className="font-semibold text-ink">
                    {request.title}
                </h2>
                {request.message && (
                    <p id="confirm-message" className="mt-2 text-sm text-ink-muted">
                        {request.message}
                    </p>
                )}
                {/* Cancel first in the DOM = leftmost. One row at every width: the
                    two labels are short enough that a phone shows them side by side
                    too (a stacked pair just makes the destructive one bigger). */}
                <div className="mt-5 flex justify-end gap-2">
                    <button ref={cancelRef} type="submit" value={CONFIRM_NO} disabled={busy} className="btn-secondary">
                        {request.cancelLabel}
                    </button>
                    <button type="button" onClick={() => finish(CONFIRM_YES)} disabled={busy} className="btn-danger">
                        {request.confirmLabel}
                    </button>
                </div>
            </form>
        </dialog>
    );
}
