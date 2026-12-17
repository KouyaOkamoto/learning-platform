// 全体ダッシュボード: 今日の達成数と目標、連続学習日数、週ごとの推移、言語別・分野別の集計、最新の総評。
import { useState } from "react";
import { Link } from "react-router-dom";
import { getLanguage } from "../../languages";
import { goalCount, periodStats, ranked, streak, useHistory, weeklyTotals, type Period } from "../history";
import { PushStatus, useProgress } from "../progress";
import { DECISION_LABEL, periodLabel, suggestedTotal } from "../reviews";
import { useSettings } from "../settings";
import { BarList } from "./BarList";
import { WeeklyChart } from "./WeeklyChart";

const RESULT_LABEL = { solved: "解けた", partial: "一部", unsolved: "解けなかった" } as const;
const PERIOD_LABEL: Record<Period, string> = { week: "今週", "4weeks": "直近4週", all: "すべて" };
const WEEKS = 8;

export function Dashboard() {
  const { today } = useProgress();
  const { dailyGoal } = useSettings();
  const history = useHistory();
  const [period, setPeriod] = useState<Period>("4weeks");

  const todayEntries = history.days[today]?.entries ?? [];
  const goal = history.days[today]?.dailyGoal ?? dailyGoal;
  // 目標に数えるのは初めて挑戦した問題だけ。解き直しは復習として一覧には出すが、数えない
  const done = goalCount(todayEntries);
  const reviewed = todayEntries.filter((e) => e.attempts > 1).length;
  const pct = Math.min(100, Math.round((done / goal) * 100));
  const weeks = weeklyTotals(history.days, today, WEEKS);
  const thisWeek = weeks[weeks.length - 1]!;
  const stats = periodStats(history.days, today, period);
  const latest = history.reviews[0];

  return (
    <div className="stack">
      <section className="card stack" aria-labelledby="today-title">
        <div className="row spread wrap">
          <h2 id="today-title">今日の記録</h2>
          <span className="small muted">{today}</span>
        </div>
        <dl className="kpi-row">
          <div className="kpi">
            <dt className="small muted">今日</dt>
            <dd>
              {done} <span className="kpi-unit">/ {goal} 問</span>
              {done >= goal && <span className="badge ok">目標達成</span>}
            </dd>
            {reviewed > 0 && <dd className="small muted kpi-note">ほかに復習 {reviewed} 回</dd>}
          </div>
          <div className="kpi">
            <dt className="small muted">連続学習</dt>
            <dd>
              {streak(history.days, today)} <span className="kpi-unit">日</span>
            </dd>
          </div>
          <div className="kpi">
            <dt className="small muted">今週</dt>
            <dd>
              {thisWeek.total} <span className="kpi-unit">/ {goal * 7} 問</span>
            </dd>
          </div>
        </dl>
        <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={done} aria-label="今日の目標に対する、初めて挑戦した問題の数">
          <div className="meter-bar" style={{ width: `${pct}%` }} />
        </div>
        {todayEntries.length > 0 && (
          <ul className="today-list small">
            {todayEntries.map((e, i) => (
              <li key={i}>
                <span className={`result result-${e.result}`}>{RESULT_LABEL[e.result]}</span> {e.problem.title}
                <span className="muted">
                  （{e.attempts > 1 ? `復習・${e.attempts} 回目、` : ""}理解度 {e.understanding}）
                </span>
              </li>
            ))}
          </ul>
        )}
        {history.days[today]?.dailyCheck && <p className="daily-check small">AI の日次チェック: {history.days[today]!.dailyCheck!.comment}</p>}
        <SourceStatus />
        <PushStatus />
      </section>

      <section className="card">
        <WeeklyChart weeks={weeks} weeklyGoal={goal * 7} />
      </section>

      <section className="card stack" aria-labelledby="breakdown-title">
        <div className="row spread wrap">
          <h2 id="breakdown-title">言語別・分野別</h2>
          <div className="chips" role="group" aria-label="集計する期間">
            {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
              <button key={p} type="button" className={`chip${p === period ? " active" : ""}`} aria-pressed={p === period} onClick={() => setPeriod(p)}>
                {PERIOD_LABEL[p]}
              </button>
            ))}
          </div>
        </div>
        <dl className="kpi-row">
          <div className="kpi">
            <dt className="small muted">解答数</dt>
            <dd>
              {stats.totalSolved} <span className="kpi-unit">問</span>
            </dd>
          </div>
          <div className="kpi">
            <dt className="small muted">解けた</dt>
            <dd>
              {stats.solved} <span className="kpi-unit">問</span>
            </dd>
          </div>
          <div className="kpi">
            <dt className="small muted">平均理解度</dt>
            <dd>{stats.averageUnderstanding === null ? "—" : stats.averageUnderstanding.toFixed(2)}</dd>
          </div>
        </dl>
        <div className="breakdown">
          <BarList
            title="道場ごとの解答数"
            rows={ranked(stats.byLanguage).map(([id, n]) => [`${getLanguage(id)?.name ?? id}`, n])}
            empty="この期間の記録はありません"
          />
          <BarList title="タグごとの解答数" rows={ranked(stats.byTag)} empty="この期間の記録はありません" />
        </div>
      </section>

      <section className="card stack" aria-labelledby="review-title">
        <div className="row spread wrap">
          <h2 id="review-title">最新の週次総評</h2>
          {history.reviews.length > 0 && (
            <Link to="/reviews" className="small">
              すべての総評（{history.reviews.length}）
            </Link>
          )}
        </div>
        {latest ? (
          <Link to={`/reviews/${latest.week}`} className="review-item plain">
            <div className="row spread wrap">
              <strong>
                {latest.week}（{periodLabel(latest)}）
              </strong>
              <span className={`badge decision-${latest.decision.status}`}>{DECISION_LABEL[latest.decision.status]}</span>
            </div>
            <p className="small">{latest.nextWeek.policy}</p>
            <p className="small muted">
              強み {latest.strengths.length} · 弱み {latest.weaknesses.length} · 次週の提案 {suggestedTotal(latest)} 問
              {latest.decision.status === "pending" && " · 採否を選んでください"}
            </p>
          </Link>
        ) : (
          <p className="small muted">まだありません。AIエージェントが週に1回、進捗管理リポジトリに総評を書きます。</p>
        )}
      </section>
    </div>
  );
}

/** どこのデータを表示しているか。読み込みに失敗したら理由を出す。 */
function SourceStatus() {
  const { source, syncing, syncedAt, error, invalid, refresh } = useHistory();
  if (source.kind === "local") {
    return <p className="small muted">進捗管理リポジトリを設定すると、記録が GitHub にプッシュされ、ほかの端末の記録も合わせて表示します。</p>;
  }
  if (source.kind === "imported") {
    return <p className="small muted">読み込んだ JSON（{new Date(source.importedAt).toLocaleString("ja-JP")} に読み込み）と、このブラウザの記録を表示しています。</p>;
  }
  return (
    <div className="small muted row wrap">
      <span>
        {syncing ? "進捗管理リポジトリを読み込んでいます…" : syncedAt ? `${source.repo} を ${new Date(syncedAt).toLocaleTimeString("ja-JP")} に読み込み` : `${source.repo}`}
      </span>
      <button type="button" className="secondary small" disabled={syncing} onClick={() => void refresh()}>
        読み直す
      </button>
      {error && (
        <span className="notice error" role="alert">
          {error}
        </span>
      )}
      {invalid.length > 0 && (
        <details className="notice">
          <summary>検証を通らないファイルが {invalid.length} 件あり、表示から除いています</summary>
          <ul>
            {invalid.map((f) => (
              <li key={f.path} className="mono">
                {f.path}: {f.errors.slice(0, 3).join(" / ")}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
