// 週ごとの解答数の縦棒グラフ（1系列）。目標（1日の目標 × 7）を破線で引く。
// 棒にポインタを置くかフォーカスすると、その週の内訳を出す。同じ値は下の表でも読める。
import { useState } from "react";
import type { WeekTotal } from "../history";

const HEIGHT = 160;

export function WeeklyChart({ weeks, weeklyGoal }: { weeks: WeekTotal[]; weeklyGoal: number }) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(weeklyGoal, ...weeks.map((w) => w.total), 1));
  const ticks = [0, max / 2, max];
  const y = (v: number) => (v / max) * HEIGHT;
  const last = weeks.length - 1;
  const shown = active ?? last;
  const w = weeks[shown];

  return (
    <figure className="chart weekly-chart">
      <figcaption className="chart-title">週ごとの解答数（直近{weeks.length}週）</figcaption>
      <div className="chart-readout small" aria-live="polite">
        {w && (
          <>
            <strong>{w.total} 問</strong>
            <span className="muted">
              {" "}
              {weekLabel(w)}の週{active === null && "（今週）"} · 解けた {w.solved} 問 · {w.activeDays} 日
            </span>
          </>
        )}
      </div>
      <div className="chart-body">
        <div className="chart-yaxis small muted" style={{ height: HEIGHT }} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ bottom: y(t) }}>
              {t}
            </span>
          ))}
        </div>
        <div className="chart-plot" style={{ height: HEIGHT }} onPointerLeave={() => setActive(null)}>
          {ticks.map((t) => (
            <div key={t} className="chart-grid" style={{ bottom: y(t) }} aria-hidden="true" />
          ))}
          <div className="chart-ref" style={{ bottom: y(weeklyGoal) }} aria-hidden="true">
            <span className="small">目標 {weeklyGoal}</span>
          </div>
          <div className="chart-columns">
            {weeks.map((wk, i) => (
              <button
                key={wk.week}
                type="button"
                className={`chart-col${i === shown ? " active" : ""}`}
                aria-label={`${weekLabel(wk)}の週 ${wk.total} 問`}
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                <span className="chart-bar" style={{ height: Math.max(wk.total > 0 ? 2 : 0, y(wk.total)) }} />
                {i === last && wk.total > 0 && (
                  <span className="chart-cap small" style={{ bottom: y(wk.total) + 2 }}>
                    {wk.total}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="chart-xaxis small muted" aria-hidden="true">
        {weeks.map((wk) => (
          <span key={wk.week}>{weekLabel(wk)}</span>
        ))}
      </div>
      <details className="chart-table small">
        <summary>表で見る</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">週（月曜）</th>
              <th scope="col">解答数</th>
              <th scope="col">解けた</th>
              <th scope="col">学習した日</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((wk) => (
              <tr key={wk.week}>
                <td>
                  {wk.start}（{wk.week}）
                </td>
                <td>{wk.total}</td>
                <td>{wk.solved}</td>
                <td>{wk.activeDays}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function weekLabel(w: WeekTotal): string {
  const [, m, d] = w.start.split("-");
  return `${Number(m)}/${Number(d)}`;
}

/** 目盛りがきれいな数になる上限（偶数で、半分も整数になる）。 */
export function niceMax(v: number): number {
  const steps = [2, 4, 6, 10, 20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500];
  return steps.find((s) => s >= v) ?? Math.ceil(v / 100) * 100;
}
