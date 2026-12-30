import { useCallback, useEffect, useRef, useState } from "react";

export interface ConfirmRequest {
  title: string;
  body?: string;
  /** label of the button that goes ahead */
  action: string;
  onConfirm: () => void;
  /** close by itself when useConfirm's `current` stops being this (the question no longer applies) */
  while?: unknown;
}

/**
 * In-page replacement for window.confirm, which freezes the page: on the projector that stopped the
 * countdown and every update from students until the teacher answered.
 */
export function useConfirm(current?: unknown): [(r: ConfirmRequest) => void, React.ReactNode] {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const close = useCallback(() => setReq(null), []);
  const stale = !!req && req.while !== undefined && req.while !== current;
  useEffect(() => {
    if (stale) close();
  }, [stale, close]);
  return [setReq, req && !stale ? <Dialog req={req} onClose={close} /> : null];
}

function Dialog({ req, onClose }: { req: ConfirmRequest; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="confirm" aria-labelledby="confirm-title" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="confirm-body">
        <h2 id="confirm-title">{req.title}</h2>
        {req.body && <p>{req.body}</p>}
        <div className="row-actions">
          <button className="btn" autoFocus onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => { req.onConfirm(); onClose(); }}>{req.action}</button>
        </div>
      </div>
    </dialog>
  );
}
