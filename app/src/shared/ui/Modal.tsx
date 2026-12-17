// ネイティブの <dialog> を使ったモーダル。Esc で閉じ、背景はスクロールしない。
import { useEffect, useRef, type ReactNode } from "react";

export function Modal({
  open,
  onClose,
  title,
  children,
  className,
  closeButton = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  /** 見出しの「閉じる」ボタン。中にキャンセルなどの閉じるボタンがあるときは出さない（Esc・背景のクリックでも閉じる） */
  closeButton?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      document.body.classList.add("modal-open");
    } else if (!open && d.open) {
      d.close();
    }
    return () => document.body.classList.remove("modal-open");
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={["modal", className].filter(Boolean).join(" ")}
      aria-label={title}
      onClose={() => {
        document.body.classList.remove("modal-open");
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // 背景（dialog 自体）のクリックで閉じる
      }}
    >
      {open && (
        <div className="modal-body">
          <header className="modal-header">
            <h2>{title}</h2>
            {closeButton && (
              <button type="button" className="secondary small" onClick={onClose} aria-label="閉じる">
                閉じる
              </button>
            )}
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}
