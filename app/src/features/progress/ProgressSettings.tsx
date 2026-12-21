// 進捗管理リポジトリ・1日の目標問数・タイムゾーンの設定。
import { useEffect, useMemo, useState } from "react";
import { createClient, parseRepoName, type RepoInfo } from "../../shared/github";
import { PROGRESS_TEMPLATE_REPO, templateGenerateUrl, templatePageUrl } from "../../shared/templates";
import { effectiveTimezone, getSettings, updateSettings, useSettings } from "../settings";
import { isValidTimezone } from "./day";

type Check = { kind: "checking" } | { kind: "ok"; info: RepoInfo } | { kind: "error"; message: string };

export function ProgressSettings() {
  const settings = useSettings();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<Check | null>(null);

  // 登録済みのリポジトリを確かめる（公開されていないか、書き込めるか）。
  useEffect(() => {
    const repo = settings.progressRepo ? parseRepoName(settings.progressRepo) : null;
    if (!repo) return setCheck(null);
    let cancelled = false;
    setCheck({ kind: "checking" });
    createClient({ token: getSettings().token ?? undefined })
      .getRepoInfo(repo)
      .then((info) => !cancelled && setCheck({ kind: "ok", info }))
      .catch((err: Error) => !cancelled && setCheck({ kind: "error", message: err.message }));
    return () => {
      cancelled = true;
    };
  }, [settings.progressRepo, settings.token]);

  function register(e: React.FormEvent) {
    e.preventDefault();
    const repo = parseRepoName(draft);
    if (!repo) return setError("owner/repo の形で入力してください");
    setError(null);
    updateSettings({ progressRepo: repo });
    setDraft("");
  }

  return (
    <section className="card stack">
      <h2>進捗管理リポジトリ</h2>
      <p className="muted">
        解答を記録すると、このリポジトリの <code>progress/YYYY-MM-DD.json</code> に1日1ファイルでプッシュします。非公開リポジトリにしてください。
      </p>
      <details className="setup-guide" open={!settings.progressRepo}>
        <summary>進捗管理リポジトリの作り方</summary>
        <ol className="setup-steps">
          <li>
            <p>
              テンプレートから自分のリポジトリを作ります。提出したコードとメモが入るので、<strong>必ず Private（非公開）のまま作ってください。</strong>
            </p>
            <div className="row wrap">
              <a className="button" href={templateGenerateUrl(PROGRESS_TEMPLATE_REPO, { private: true })} target="_blank" rel="noopener noreferrer">
                テンプレートから作る
              </a>
              <a className="small" href={templatePageUrl(PROGRESS_TEMPLATE_REPO)} target="_blank" rel="noopener noreferrer">
                テンプレートの中身を見る
              </a>
            </div>
          </li>
          <li>
            <p>
              GitHub でアクセストークンを作り、下の「GitHub アクセストークン」に保存します。このリポジトリには Contents の Read and write 権限を付けます。
            </p>
          </li>
          <li>
            <p>下の欄に <code>owner/repo</code> を入れて登録します。</p>
          </li>
          <li>
            <p>
              日次チェックと週次総評を、AIエージェントのスケジュール実行に登録します（日次チェックは任意）。登録するプロンプトと手順は、作ったリポジトリの{" "}
              <a href={`${templatePageUrl(PROGRESS_TEMPLATE_REPO)}#readme`} target="_blank" rel="noopener noreferrer">
                README
              </a>{" "}
              にあります。
            </p>
          </li>
        </ol>
      </details>
      {settings.progressRepo ? (
        <div className="stack">
          <div className="row spread wrap">
            <a className="mono" href={`https://github.com/${settings.progressRepo}`} target="_blank" rel="noopener noreferrer">
              {settings.progressRepo}
            </a>
            <button type="button" className="danger small" onClick={() => updateSettings({ progressRepo: null })}>
              登録を解除
            </button>
          </div>
          <RepoCheck check={check} hasToken={!!settings.token} />
        </div>
      ) : (
        <form className="row" onSubmit={register}>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="owner/repo または https://github.com/owner/repo"
            aria-label="進捗管理リポジトリ"
            spellCheck={false}
          />
          <button type="submit" disabled={!draft.trim()}>
            登録
          </button>
        </form>
      )}
      {error && <p className="error small">{error}</p>}

      <div className="settings-grid">
        <label htmlFor="daily-goal">1日の目標問数</label>
        <DailyGoalInput value={settings.dailyGoal} />
        <label htmlFor="timezone">タイムゾーン</label>
        <TimezoneSelect value={settings.timezone} />
      </div>
      <p className="small muted">日付はこのタイムゾーンの0時で切り替わります。</p>
    </section>
  );
}

function RepoCheck({ check, hasToken }: { check: Check | null; hasToken: boolean }) {
  if (!check || check.kind === "checking") return <p className="small muted">リポジトリを確かめています…</p>;
  if (check.kind === "error") return <p className="error small">{check.message}</p>;
  const { info } = check;
  return (
    <ul className="small check-list">
      {info.private ? (
        <li className="ok-text">非公開リポジトリです</li>
      ) : (
        <li className="warn-text">公開リポジトリです。提出コードやメモが誰でも読めるので、非公開にすることをおすすめします</li>
      )}
      {info.canPush === true && <li className="ok-text">アクセストークンで書き込めます</li>}
      {info.canPush === false && <li className="error">このアクセストークンでは書き込めません。Contents の Read and write 権限を付けてください</li>}
      {info.canPush === null && !hasToken && <li className="warn-text">プッシュにはアクセストークンが必要です（下の「GitHub アクセストークン」）</li>}
    </ul>
  );
}

function DailyGoalInput({ value }: { value: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const n = Number(text);
  const valid = Number.isInteger(n) && n >= 1 && n <= 50;
  return (
    <div className="row">
      <input
        id="daily-goal"
        type="number"
        min={1}
        max={50}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (Number.isInteger(v) && v >= 1 && v <= 50) updateSettings({ dailyGoal: v });
        }}
        className="narrow"
      />
      <span className="small muted">問（目安は3〜5問）</span>
      {!valid && <span className="error small">1〜50 の整数にしてください</span>}
    </div>
  );
}

function TimezoneSelect({ value }: { value: string | null }) {
  const browser = effectiveTimezone({ ...getSettings(), timezone: null });
  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return all.filter(isValidTimezone);
  }, []);
  return (
    <select id="timezone" value={value ?? ""} onChange={(e) => updateSettings({ timezone: e.target.value || null })}>
      <option value="">ブラウザに合わせる（{browser}）</option>
      {zones.map((z) => (
        <option key={z} value={z}>
          {z}
        </option>
      ))}
    </select>
  );
}
