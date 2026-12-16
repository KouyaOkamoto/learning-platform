// 今日の記録の件数と目標。ダッシュボード（ステップ6）までのあいだ、トップに出す。
import { useSettings } from "../settings";
import { useProgress } from "./ProgressProvider";
import { PushStatus } from "./PushStatus";

const RESULT_LABEL = { solved: "解けた", partial: "一部", unsolved: "解けなかった" } as const;

export function TodaySummary() {
  const { progress, today } = useProgress();
  const { dailyGoal, progressRepo } = useSettings();
  const entries = progress.days[today]?.entries ?? [];
  const done = entries.length;
  const pct = Math.min(100, Math.round((done / dailyGoal) * 100));
  return (
    <section className="card stack" aria-labelledby="today-title">
      <div className="row spread wrap">
        <h2 id="today-title">今日の記録</h2>
        <span className="small muted">{today}</span>
      </div>
      <div className="today-count">
        <strong>{done}</strong> / {dailyGoal} 問{done >= dailyGoal && <span className="badge ok">目標達成</span>}
      </div>
      <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={dailyGoal} aria-valuenow={done} aria-label="今日の目標に対する記録数">
        <div className="meter-bar" style={{ width: `${pct}%` }} />
      </div>
      {entries.length > 0 && (
        <ul className="today-list small">
          {entries.map((e, i) => (
            <li key={i}>
              <span className={`result result-${e.result}`}>{RESULT_LABEL[e.result]}</span> {e.problem.title}
              <span className="muted">（理解度 {e.understanding}）</span>
            </li>
          ))}
        </ul>
      )}
      {!progressRepo && <p className="small muted">進捗管理リポジトリを設定すると、記録が GitHub にプッシュされます。</p>}
      <PushStatus />
    </section>
  );
}
