import { useState } from "react";

interface Props {
  label: string;
  value: string;
  onCommit: (value: string) => Promise<void>;
  /** The strip opens a temporary field. Selection actions keep their fields visible. */
  onClose?: (restoreFocus: boolean) => void;
}

export function BusValueField({ label, value, onCommit, onClose }: Props) {
  const [edit, setEdit] = useState<string>();
  return (
    <form className="flex items-center px-1" onSubmit={event => {
      event.preventDefault();
      const next = edit ?? value;
      setEdit(undefined);
      void onCommit(next);
      onClose?.(true);
    }}>
      <label className="flex items-center gap-1 text-xs font-medium">
        <span className={onClose ? "sr-only" : "text-background"}>{label}</span>
        <input type="text" spellCheck={false} autoComplete="off" value={edit ?? value}
          aria-label={label} autoFocus={Boolean(onClose)} onFocus={event => event.currentTarget.select()}
          className="h-6 w-20 rounded-sm border border-current bg-primary px-1 font-mono text-background focus-visible:outline-background"
          onChange={event => setEdit(event.currentTarget.value.toUpperCase())}
          onKeyDown={event => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            setEdit(undefined);
            onClose?.(true);
          }}
          onBlur={() => { setEdit(undefined); onClose?.(false); }} />
      </label>
    </form>
  );
}
