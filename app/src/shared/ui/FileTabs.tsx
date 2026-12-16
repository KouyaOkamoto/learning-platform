// エディタの上に出すファイルのタブ。左右の矢印キーでも切り替えられる。
import { useRef, type KeyboardEvent } from "react";

export interface FileTab {
  name: string;
  readOnly?: boolean;
  modified?: boolean;
}

export function FileTabs({
  files,
  active,
  onSelect,
  label,
  idPrefix,
}: {
  files: FileTab[];
  active: string;
  onSelect: (name: string) => void;
  label: string;
  idPrefix: string;
}) {
  const list = useRef<HTMLDivElement>(null);

  function onKeyDown(e: KeyboardEvent) {
    const i = files.findIndex((f) => f.name === active);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? files.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const target = files[(next + files.length) % files.length];
    if (!target) return;
    onSelect(target.name);
    list.current?.querySelector<HTMLButtonElement>(`[data-name="${CSS.escape(target.name)}"]`)?.focus();
  }

  return (
    <div ref={list} role="tablist" aria-label={label} className="file-tabs" onKeyDown={onKeyDown}>
      {files.map((f) => {
        const selected = f.name === active;
        return (
          <button
            key={f.name}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${f.name}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${f.name}`}
            tabIndex={selected ? 0 : -1}
            data-name={f.name}
            className="file-tab mono"
            onClick={() => onSelect(f.name)}
          >
            {f.name}
            {f.readOnly && (
              <span className="file-tab-note" title="読み取り専用">
                読み取り専用
              </span>
            )}
            {f.modified && <span className="file-tab-dot" title="初期コードから変更あり" aria-label="変更あり" />}
          </button>
        );
      })}
    </div>
  );
}
