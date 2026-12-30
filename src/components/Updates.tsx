import { IS_TEST, type Kind, type UpdateNote, useReleases } from "../game/updates";

const KIND: Record<Kind, { label: string; cls: string }> = {
  new: { label: "새 기능", cls: "upd-new" },
  better: { label: "개선", cls: "upd-better" },
  fix: { label: "고침", cls: "upd-fix" },
};

const dateKo = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return y && m && day ? `${y}년 ${m}월 ${day}일` : d;
};

function Notes({ items }: { items: UpdateNote[] }) {
  return (
    <ul className="upd-items">
      {items.map((n, i) => {
        const k = KIND[n.kind] ?? { label: "변경", cls: "upd-better" };
        return (
          <li key={i}>
            <span className={`upd-kind ${k.cls}`}>{k.label}</span>
            <span>{n.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** 업데이트 내역. 본서버에는 올라간 기록만, 테스트 서버에는 아직 올리지 않은 변경이 맨 위에 더 보인다. */
export function UpdateList({ pending }: { pending: UpdateNote[] | null }) {
  const RELEASES = useReleases();
  const none = RELEASES.length === 0;
  return (
    <div className="upd">
      {IS_TEST && (
        <section className="upd-test" aria-labelledby="upd-test-h">
          <h3 id="upd-test-h">테스트 서버에만 있는 변경{pending ? ` · ${pending.length}개` : ""}</h3>
          <p>
            지금 보고 있는 화면은 테스트 서버예요. 아래 변경은 아직 본서버에 올라가지 않았어요.
            채팅에서 '업데이트'라고 하면 본서버에 올라가고, 아래 기록에도 담겨요.
          </p>
          {pending === null ? (
            <p className="upd-empty" role="status">불러오는 중이에요.</p>
          ) : pending.length ? (
            <Notes items={pending} />
          ) : (
            <p className="upd-empty">{none ? "아직 올릴 변경이 없어요." : "올릴 변경이 없어요. 테스트 서버와 본서버가 같아요."}</p>
          )}
        </section>
      )}

      <section aria-labelledby="upd-main-h">
        <h3 id="upd-main-h" className="upd-sec">{IS_TEST ? "본서버 업데이트 기록" : "업데이트 기록"}</h3>
        {none ? (
          <p className="upd-empty">{IS_TEST ? "아직 본서버에 올라간 업데이트가 없어요. 첫 '업데이트'가 본서버의 첫 공개가 돼요." : "아직 기록이 없어요."}</p>
        ) : (
          <div className="upd-list">
            {RELEASES.map((r, i) => (
              <article key={r.version} className="upd-rel">
                <div className="upd-rel-h">
                  <h4 className="upd-ver">v{r.version}</h4>
                  {i === 0 && <span className="upd-now">{IS_TEST ? "본서버 최신" : "현재 버전"}</span>}
                  <time className="upd-date" dateTime={r.date}>{dateKo(r.date)}</time>
                </div>
                <p className="upd-title">{r.title}</p>
                <Notes items={r.items} />
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
