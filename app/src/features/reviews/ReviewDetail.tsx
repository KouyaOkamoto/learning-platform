// 週次総評の全文と、提案の採否。
import { useState } from "react";
import { Link } from "react-router-dom";
import { Markdown } from "../../shared/markdown";
import { Difficulty } from "../../shared/ui";
import type { WeeklyReview } from "../../shared/validation";
import { getLanguage } from "../../languages";
import { useHistory } from "../history";
import { useCatalogItem } from "../problem-sources";
import { DECISION_LABEL, GRADING_LABEL, problemRequest, shortDate, suggestedTotal } from "./labels";

type Evidence = NonNullable<WeeklyReview["strengths"][number]["evidence"]>[number];

export function ReviewDetail({ review }: { review: WeeklyReview }) {
  const s = review.stats;
  return (
    <div className="stack">
      <section className="card stack">
        <div className="row spread wrap">
          <h1>週次総評 {review.week}</h1>
          <span className={`badge decision-${review.decision.status}`}>{DECISION_LABEL[review.decision.status]}</span>
        </div>
        <p className="small muted">
          {review.period.start}〜{review.period.end}（{review.period.timezone}） · {review.generatedBy} が {formatDateTime(review.generatedAt)} に作成
        </p>
        <dl className="kpi-row">
          <Kpi label="解答数" value={`${s.totalSolved} 問`} />
          <Kpi label="学習した日" value={`${s.activeDays} 日`} />
          <Kpi label="平均理解度" value={s.averageUnderstanding === null ? "—" : s.averageUnderstanding.toFixed(2)} />
          <Kpi label="次週の提案" value={`${suggestedTotal(review)} 問`} />
        </dl>
      </section>

      <section className="card stack">
        <h2>総評</h2>
        <Markdown source={review.summary} />
      </section>

      <div className="review-columns">
        <section className="card stack">
          <h2>強み</h2>
          {review.strengths.length === 0 && <p className="small muted">ありません</p>}
          {review.strengths.map((x, i) => (
            <Point key={i} title={x.title} detail={x.detail} evidence={x.evidence ?? []} />
          ))}
        </section>
        <section className="card stack">
          <h2>弱み</h2>
          {review.weaknesses.length === 0 && <p className="small muted">ありません</p>}
          {review.weaknesses.map((x, i) => (
            <Point key={i} title={x.title} detail={x.detail} evidence={x.evidence} />
          ))}
        </section>
      </div>

      <section className="card stack">
        <h2>次週の方針</h2>
        <p>{review.nextWeek.policy}</p>
        <div className="table-wrap">
          <table className="suggestions">
            <thead>
              <tr>
                <th scope="col">言語</th>
                <th scope="col">提案</th>
                <th scope="col">難易度</th>
                <th scope="col">採点</th>
                <th scope="col">問数</th>
              </tr>
            </thead>
            <tbody>
              {review.nextWeek.suggestedProblems.map((p, i) => (
                <tr key={i}>
                  <td>{getLanguage(p.language)?.name ?? p.language}</td>
                  <td>
                    <div>{p.title}</div>
                    <div className="small muted">{p.purpose}</div>
                    <div className="tags">
                      {p.tags.map((t) => (
                        <span key={t} className="tag">
                          {t}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <Difficulty value={p.difficulty} />
                  </td>
                  <td className="small">{GRADING_LABEL[p.gradingType]}</td>
                  <td>{p.count ?? 1}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <DecisionPanel review={review} />
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="kpi">
      <dt className="small muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Point({ title, detail, evidence }: { title: string; detail: string; evidence: Evidence[] }) {
  return (
    <div className="review-point">
      <h3>{title}</h3>
      <p>{detail}</p>
      {evidence.length > 0 && (
        <ul className="evidence small">
          {evidence.map((ev, i) => (
            <EvidenceItem key={i} ev={ev} />
          ))}
        </ul>
      )}
    </div>
  );
}

function EvidenceItem({ ev }: { ev: Evidence }) {
  const item = useCatalogItem(ev.repository, ev.problemId);
  const name = item ? item.problem.title : ev.problemId;
  return (
    <li>
      <span className="muted">{shortDate(ev.date)}</span>{" "}
      {item ? <Link to={`/dojo/${item.problem.language}/${item.repo}/${item.problem.id}`}>{name}</Link> : <span className="mono">{name}</span>}
      {ev.kind === "memo" && <span className="badge">メモ</span>} — {ev.note}
    </li>
  );
}

function DecisionPanel({ review }: { review: WeeklyReview }) {
  const { setDecision, source } = useHistory();
  const [note, setNote] = useState(review.decision.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const canWrite = source.kind === "repo";
  const decided = review.decision.status !== "pending";

  async function decide(status: WeeklyReview["decision"]["status"]) {
    if (status === "customized" && !note.trim()) {
      setError("カスタマイズの内容を書いてください（問題作成AIへの希望として渡します）");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setDecision(review.week, status, status === "accepted" ? "" : note);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(problemRequest(review));
      setCopied(true);
    } catch {
      setError("コピーできませんでした。下の文章を選択してコピーしてください。");
    }
  }

  return (
    <section className="card stack" aria-labelledby="decision-title">
      <h2 id="decision-title">提案の採否</h2>
      {decided ? (
        <p>
          <strong>{DECISION_LABEL[review.decision.status]}</strong>
          {review.decision.decidedAt && <span className="small muted">（{formatDateTime(review.decision.decidedAt)}）</span>}
          {review.decision.note && <span className="decision-note">{review.decision.note}</span>}
        </p>
      ) : (
        <p className="small muted">提案をそのまま使うか、自分のやりたいことに合わせて変えるかを選んでください。選んだ結果は進捗管理リポジトリの総評に書き込みます。</p>
      )}
      {!canWrite && <p className="notice small">採否を書き込むには、設定で進捗管理リポジトリを登録してください。</p>}
      {canWrite && (
        <>
          <label className="stack-tight">
            <span className="small">カスタマイズの内容（「自分でカスタマイズする」のときに必須）</span>
            <textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="例: 来週は Python を中心にしたい。難易度は2までにしてほしい" />
          </label>
          <div className="row wrap">
            <button type="button" disabled={busy} onClick={() => void decide("accepted")}>
              提案通りに進める
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => void decide("customized")}>
              自分でカスタマイズする
            </button>
            {decided && (
              <button type="button" className="secondary" disabled={busy} onClick={() => void decide("pending")}>
                未決定に戻す
              </button>
            )}
            {busy && <span className="small muted">書き込んでいます…</span>}
          </div>
        </>
      )}
      {error && (
        <p className="notice error small" role="alert">
          {error}
        </p>
      )}
      {decided && (
        <div className="stack-tight">
          <h3>問題作成AIへの依頼</h3>
          <p className="small muted">問題リポジトリで作業するAIエージェントに、次の文章をそのまま渡してください。</p>
          <pre className="code request-text">{problemRequest(review)}</pre>
          <div className="row">
            <button type="button" className="secondary small" onClick={() => void copy()}>
              コピーする
            </button>
            {copied && <span className="small muted">コピーしました</span>}
          </div>
        </div>
      )}
    </section>
  );
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
}
