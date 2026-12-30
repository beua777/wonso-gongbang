import { useEffect, useState } from "react";
import { StandingNotice } from "./components/Standing";
import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { useRevealFallback } from "./lib/reveal";

function useSiteStatus() {
  const [s, setS] = useState({ notice: "", lock: "", popup: "", rev: 0 });
  useEffect(() => {
    let live = true;
    const get = () => fetch("/api/site-status").then((r) => r.json()).then((d) => live && setS({ notice: d.notice ?? "", lock: d.lock ?? "", popup: d.popup ?? "", rev: d.rev ?? 0 })).catch(() => {});
    void get();
    const t = setInterval(get, 60000);
    return () => { live = false; clearInterval(t); };
  }, []);
  return s;
}

export default function App() {
  const site = useSiteStatus();
  const admin = useLocation().pathname.startsWith("/admin");
  const [seen, setSeen] = useState(() => Number(localStorage.getItem("site-popup-seen") ?? 0));
  const showPopup = !!site.popup && site.rev > seen && !admin && !site.lock;
  const closePopup = () => { localStorage.setItem("site-popup-seen", String(site.rev)); setSeen(site.rev); };
  // IntersectionObserver fallback for .reveal when the browser has no scroll-driven animations.
  useRevealFallback();
  return (
    <>
      {site.notice && !admin && <div className="site-notice" role="status">📢 {site.notice}</div>}
      {site.lock && !admin ? (
        <div className="site-lock" role="alert"><div><h1>잠시 쉬어 가요</h1><p>{site.lock}</p></div></div>
      ) : <Outlet />}
      {showPopup && (
        <div className="site-pop-back" onClick={closePopup}>
          <div className="site-pop" role="alertdialog" aria-modal="true" aria-labelledby="site-pop-h" onClick={(e) => e.stopPropagation()}>
            <h2 id="site-pop-h">📢 공지</h2>
            <p>{site.popup}</p>
            <button type="button" className="btn-main" autoFocus onClick={closePopup}>확인</button>
          </div>
        </div>
      )}
      {!admin && <StandingNotice />}
      <ScrollRestoration />
    </>
  );
}
