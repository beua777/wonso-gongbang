import { type ReactNode, useEffect, useRef, useState } from "react";

export type MenuItem = { id: string; label: string; hint?: string; badge?: ReactNode; onSelect: () => void; group?: "staff" };

/** 위쪽 '메뉴' 버튼: 누르면 항목이 세로로 펼쳐지고, 항목이 많으면 메뉴 안에서 스크롤돼요. */
export function MenuButton({ items, dot, top }: { items: MenuItem[]; dot?: boolean; top?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); btn.current?.focus(); }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const list = [...(wrap.current?.querySelectorAll<HTMLButtonElement>(".menu-item") ?? [])];
      if (!list.length) return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length].focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    wrap.current?.querySelector<HTMLButtonElement>(".menu-item")?.focus({ preventScroll: true });
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);

  const main = items.filter((i) => i.group !== "staff");
  const staff = items.filter((i) => i.group === "staff");
  const row = (i: MenuItem) => (
    <button key={i.id} type="button" role="menuitem" className={`menu-item ${i.group === "staff" ? "menu-staff" : ""}`} onClick={() => { setOpen(false); i.onSelect(); }}>
      <span className="menu-label">{i.label}{i.badge}</span>
      {i.hint && <span className="menu-hint">{i.hint}</span>}
    </button>
  );
  return (
    <div className="menu-wrap" ref={wrap}>
      <button ref={btn} type="button" className="btn-ghost menu-btn" aria-haspopup="menu" aria-expanded={open} aria-controls="main-menu" onClick={() => setOpen((o) => !o)}>
        메뉴
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className={open ? "menu-caret up" : "menu-caret"}><path d="M2 4.2 6 8l4-3.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {dot && <span className="upd-dot" aria-label="새 알림" />}
      </button>
      {open && (
        <div id="main-menu" role="menu" aria-label="메뉴" className="menu-pop">
          {top && <div className="menu-top">{top}</div>}
          {main.map(row)}
          {staff.length > 0 && <div className="menu-sep" role="separator" aria-label="운영진 전용" />}
          {staff.map(row)}
        </div>
      )}
    </div>
  );
}
