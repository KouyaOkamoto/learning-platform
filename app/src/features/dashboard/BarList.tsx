// 横棒の一覧（1系列）。値は棒の先に出す。多いときは上位だけを出し、残りは「その他」にまとめる。
export function BarList({ title, rows, limit = 8, empty }: { title: string; rows: Array<[string, number]>; limit?: number; empty: string }) {
  const top = rows.slice(0, limit);
  const rest = rows.slice(limit).reduce((n, [, v]) => n + v, 0);
  const shown: Array<[string, number]> = rest > 0 ? [...top, [`その他（${rows.length - limit}）`, rest]] : top;
  const max = Math.max(1, ...shown.map(([, v]) => v));
  return (
    <figure className="chart bar-list">
      <figcaption className="chart-title">{title}</figcaption>
      {shown.length === 0 ? (
        <p className="small muted">{empty}</p>
      ) : (
        <table>
          <tbody>
            {shown.map(([name, v]) => (
              <tr key={name}>
                <th scope="row" className="small">
                  {name}
                </th>
                <td>
                  <span className="bar-track">
                    <span className="bar-fill" style={{ width: `${(v / max) * 100}%` }} />
                    <span className="bar-value small">{v}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </figure>
  );
}
