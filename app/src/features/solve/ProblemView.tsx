import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { editorLanguage, runtimeFor } from "../../languages";
import { IS_DEMO } from "../../shared/github";
import { Markdown } from "../../shared/markdown";
import { CodeEditor, ConfirmButton, Difficulty, FileTabs } from "../../shared/ui";
import { useHistory } from "../history";
import type { CatalogItem } from "../problem-sources";
import { PushStatus, useProgress, validateEntry } from "../progress";
import { effectiveTimezone, getSettings } from "../settings";
import type { ProgressEntry } from "../../shared/validation";
import { GradePanel } from "./GradePanel";
import { isAutoGraded, type GradeResult } from "./grading";
import { RecordDialog, type RecordInput } from "./RecordDialog";
import { RetryDialog } from "./RetryDialog";
import { isFrozen, isUnlocked, loadUnlock, markCleared, markGaveUp, saveUnlock, startRetry, type UnlockState } from "./unlock";
import { useActiveTime } from "./useActiveTime";
import { clearDraft, loadDraft, saveDraft } from "./draft";
import { clearSession, loadSession, saveSession } from "./session";
import { SolutionCompare } from "./SolutionCompare";
import { editableFiles, mergeDraft, modifiedFiles, starterFiles, type FileMap } from "./workspace";

/** footer: 問題の欄の一番下に出すもの（次の問題へのリンクなど。画面の移り方は呼び出し側が決める）。 */
export function ProblemView({ item, footer }: { item: CatalogItem; footer?: ReactNode }) {
  const { repo, problem: p } = item;
  const [files, setFiles] = useState<FileMap>(() => mergeDraft(p, loadDraft(repo, p.id)));
  const [active, setActive] = useState(() => editableFiles(p)[0]?.name ?? p.files[0]?.name ?? "");
  // 記録していない挑戦の時間とヒントの数は、ページを離れて戻っても続きから数える
  const [saved] = useState(() => loadSession(repo, p.id));
  const [hintsShown, setHintsShown] = useState(() => Math.min(saved?.hintsShown ?? 0, p.hints.length));
  const [checked, setChecked] = useState<boolean[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [recordedAt, setRecordedAt] = useState<Date | null>(null);
  const timer = useActiveTime(saved ? { startedAt: new Date(saved.startedAt), elapsedMs: saved.elapsedMs } : undefined);
  const [secondsAtOpen, setSecondsAtOpen] = useState(0);
  const { record, statusOf } = useProgress();
  const status = statusOf(repo, p.id);
  // これまでに記録した回数。ほかの端末の記録も数えるため、進捗管理リポジトリの記録とブラウザのものの多いほう
  const { days } = useHistory();
  const recordedInHistory = useMemo(
    () => Object.values(days).reduce((n, d) => n + d.entries.filter((e) => e.problem.repository === repo && e.problem.id === p.id).length, 0),
    [days, repo, p.id],
  );
  const recorded = Math.max(status?.attempts ?? 0, recordedInHistory);
  const auto = isAutoGraded(p) ? p : null;
  const runtime = useMemo(() => (auto ? runtimeFor(p.language) : null), [auto, p.language]);
  const runUnavailable = IS_DEMO ? "デモ用ビルドではコードを実行できません。あきらめるボタンで模範解答を見られます。" : undefined;
  const [unlock, setUnlockState] = useState<UnlockState>(() => loadUnlock(repo, p.id));
  const setUnlock = (next: UnlockState) => {
    setUnlockState(next);
    saveUnlock(repo, p.id, next);
  };
  // 記録した後は凍結し、「再挑戦」で次の挑戦を始める。凍結中の挑戦の回数は、最後に記録したもの
  const frozen = isFrozen(unlock, recorded);
  const attempt = frozen ? recorded : recorded + 1;
  const [retryOpen, setRetryOpen] = useState(false);
  const justRecorded = useRef(false);
  // 記録済みの問題を開いたとき（凍結しているとき）は、再挑戦するか先に聞く。記録した直後は聞かない
  useEffect(() => {
    if (frozen && !justRecorded.current) setRetryOpen(true);
    justRecorded.current = false;
  }, [frozen]);
  const unlocked = isUnlocked(unlock, !!status?.solved);
  const gaveUpNow = unlock.gaveUpAttempt === attempt;
  const clearedNow = unlock.clearedAttempt === attempt;
  // 自動採点の問題は、この挑戦でテストに通ったときだけ「解けた」で記録できる（実行できない環境では自分で判断する）
  const canGrade = !!auto && !!runtime && !runUnavailable;
  const solvedBlocked = gaveUpNow
    ? "この挑戦では模範解答を見たため、「解けた」は選べません"
    : canGrade && !clearedNow
      ? "テストにすべて通ると選べます"
      : null;
  function onGraded(r: GradeResult) {
    if (r.kind === "graded" && r.cleared) setUnlock(markCleared(unlock, attempt, new Date()));
  }
  // 挑戦の途中経過を保存する。凍結中（記録済みで再挑戦していない）は挑戦の途中ではないので保存しない
  const sessionRef = useRef({ frozen, hintsShown, startedAt: timer.startedAt });
  sessionRef.current = { frozen, hintsShown, startedAt: timer.startedAt };
  function persistSession() {
    const { frozen, hintsShown, startedAt } = sessionRef.current;
    if (frozen) return;
    saveSession(repo, p.id, { startedAt: startedAt.toISOString(), elapsedMs: timer.elapsedMs(), hintsShown });
  }
  useEffect(() => {
    persistSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hintsShown]);
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && persistSession();
    const t = setInterval(persistSession, 15000);
    window.addEventListener("pagehide", persistSession);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(t);
      window.removeEventListener("pagehide", persistSession);
      document.removeEventListener("visibilitychange", onHide);
      persistSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const language = useMemo(() => editorLanguage(p.language), [p.language]);
  const modified = useMemo(() => modifiedFiles(p, files), [p, files]);
  const setFile = (name: string, code: string) => setFiles((fs) => (fs[name] === code ? fs : { ...fs, [name]: code }));

  // 入力が止まってから保存する。ページを離れる・画面を切り替えるときは、待たずにすぐ保存する。
  const latest = useRef({ files, dirty: false });
  useEffect(() => {
    if (files === latest.current.files) return;
    latest.current = { files, dirty: true };
    const t = setTimeout(flush, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function openRecord() {
    setSecondsAtOpen(timer.seconds());
    setRecordError(null);
    setRecordOpen(true);
  }

  function retry() {
    flush();
    setUnlock(startRetry(unlock, recorded));
    setFiles(starterFiles(p));
    clearDraft(repo, p.id);
    latest.current = { files: starterFiles(p), dirty: false };
    setActive(editableFiles(p)[0]?.name ?? p.files[0]?.name ?? "");
    setHintsShown(0);
    setChecked([]);
    setRecordedAt(null);
    setCompareOpen(false);
    timer.reset();
    clearSession(repo, p.id);
    sessionRef.current = { ...sessionRef.current, frozen: false, hintsShown: 0, startedAt: new Date() };
    setRetryOpen(false);
  }

  function submitRecord(input: RecordInput) {
    const finishedAt = new Date();
    const entry: ProgressEntry = {
      problem: {
        repository: repo,
        id: p.id,
        language: p.language,
        title: p.title,
        difficulty: p.difficulty,
        tags: [...p.tags],
        commit: item.commit,
      },
      gradingType: p.grading.type,
      result: input.result,
      attempts: attempt,
      durationSeconds: Math.min(timer.seconds(), 86400),
      hintsUsed: hintsShown,
      understanding: input.understanding,
      files: editableFiles(p).map((f) => ({ name: f.name, code: files[f.name] ?? "" })),
      memo: input.memo,
      startedAt: timer.startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
    };
    const errors = validateEntry(entry, effectiveTimezone(getSettings()));
    if (errors.length) {
      setRecordError(`記録できません: ${errors.join(" / ")}`);
      return;
    }
    justRecorded.current = true;
    record(entry);
    if (input.result === "solved") setUnlock(markCleared(unlock, attempt, finishedAt));
    flush();
    timer.reset();
    clearSession(repo, p.id);
    sessionRef.current = { ...sessionRef.current, frozen: true };
    setRecordedAt(finishedAt);
    setRecordOpen(false);
  }

  function flush() {
    if (!latest.current.dirty) return;
    saveDraft(repo, p.id, latest.current.files);
    latest.current.dirty = false;
  }

  const criteria = p.grading.type === "self" ? p.grading.reviewCriteria : [];
  const ioExamples = p.grading.type === "io" ? p.grading.testCases.filter((t) => !t.hidden) : [];
  const callExamples = p.grading.type === "function" ? p.grading.testCases.filter((t) => !t.hidden) : [];

  return (
    <article className="problem-view">
      {/* 左: 問題。右: エディタ（画面に固定し、問題だけをスクロールできる） */}
      <div className="problem-pane">
        <header className="card">
          <h1>{p.title}</h1>
          <div className="row wrap small muted">
            <Difficulty value={p.difficulty} />
            {p.tags.map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
            <span>約{p.estimatedMinutes}分</span>
            <span className="mono">
              {repo} @ {item.commit.slice(0, 7)}
            </span>
          </div>
          <p className="small muted">学習目的: {p.source.purpose}</p>
        </header>

        <section className="card">
          <Markdown source={p.statement} />
        </section>

        {callExamples.length > 0 && (
          <section className="card">
            <h2>呼び出し例</h2>
            <p className="small muted">戻り値は、この形の文字列にして比べます。</p>
            <ul className="call-examples">
              {callExamples.map((t, i) => (
                <li key={i}>
                  {t.name && <div className="small muted">{t.name}</div>}
                  <pre className="code">{t.call}</pre>
                  <div className="call-expected">
                    <span className="small muted">戻り値</span>
                    <pre className="code">{t.expected}</pre>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {ioExamples.length > 0 && (
          <section className="card">
            <h2>入出力例</h2>
            {ioExamples.map((t, i) => (
              <div key={i} className="example">
                <div className="small muted">{t.name ?? `例${i + 1}`}</div>
                <div className="example-io">
                  <div>
                    <div className="small muted">入力</div>
                    <pre>{t.input}</pre>
                  </div>
                  <div>
                    <div className="small muted">出力</div>
                    <pre>{t.expectedOutput}</pre>
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}

        {p.hints.length > 0 && (
          <section className="card">
            <h2>ヒント</h2>
            <ol className="hints">
              {p.hints.slice(0, hintsShown).map((h, i) => (
                <li key={i}>
                  <Markdown source={h} />
                </li>
              ))}
            </ol>
            {hintsShown < p.hints.length ? (
              <button type="button" className="secondary" onClick={() => setHintsShown((n) => n + 1)}>
                ヒント {hintsShown + 1} / {p.hints.length} を見る
              </button>
            ) : (
              <p className="small muted">ヒントはこれですべてです。</p>
            )}
          </section>
        )}

        {criteria.length > 0 && (
          <section className="card">
            <h2>自己判定の観点</h2>
            <p className="small muted">次の観点で自分の解答を見直してください。AI にレビューを頼むときも、この観点を渡してください。</p>
            <ul className="criteria">
              {criteria.map((c, i) => (
                <li key={i}>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!checked[i]}
                      onChange={(e) => setChecked((xs) => Object.assign([...xs], { [i]: e.target.checked }))}
                    />
                    {c}
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}

        {footer}
      </div>

      <section className="editor-pane card" aria-label="解答">
        <div className="editor-status small muted">
          {frozen
            ? `${attempt} 回目の挑戦を記録済みです。解答は凍結しています。「再挑戦」で初期状態から解き直せます。`
            : attempt > 1
              ? `${attempt} 回目の挑戦（復習）です。今日の目標の問題数には数えません。`
              : unlocked
                ? "模範解答と比べられます。"
                : p.grading.type === "self"
              ? "この問題は自己判定です。観点で見直し、「解けた」で記録すると模範解答を見られます。"
              : "テストにすべて通るとクリアです。クリアすると模範解答を見られます。"}
        </div>
        <div className="row spread wrap editor-toolbar">
          <FileTabs
            files={p.files.map((f) => ({ name: f.name, readOnly: f.readOnly, modified: modified.has(f.name) }))}
            active={active}
            onSelect={setActive}
            label="ファイル"
            idPrefix="editor"
          />
          <div className="row">
            {!frozen && (
              <ConfirmButton
                label="初期コードに戻す"
                question="すべてのファイルの書いたコードが消えます。"
                confirmLabel="戻す"
                className="secondary small"
                onConfirm={() => {
                  setFiles(starterFiles(p));
                  clearDraft(repo, p.id);
                }}
              />
            )}
            {unlocked ? (
              <button type="button" className="secondary small" onClick={() => setCompareOpen(true)}>
                模範解答と比べる
              </button>
            ) : (
              <ConfirmButton
                label={frozen ? "模範解答を見る" : "あきらめて模範解答を見る"}
                question={frozen ? "クリアする前に模範解答を見ます。" : "この挑戦は「解けた」で記録できなくなります。"}
                confirmLabel="見る"
                className="secondary small"
                onConfirm={() => {
                  setUnlock(markGaveUp(unlock, attempt, new Date()));
                  setCompareOpen(true);
                }}
              />
            )}
            {frozen ? (
              <button type="button" className="small" onClick={() => setRetryOpen(true)}>
                再挑戦
              </button>
            ) : (
              <button type="button" className="small" onClick={openRecord}>
                記録する
              </button>
            )}
          </div>
        </div>
        {(recordedAt || status) && (
          <div className="record-status small">
            {recordedAt ? (
              <span className="ok-text">記録しました（{recordedAt.toLocaleTimeString()}）。</span>
            ) : (
              status && (
                <span className="muted">
                  これまでに {status.attempts} 回記録{status.solved ? "（解けたことあり）" : ""}
                </span>
              )
            )}
            <PushStatus compact />
          </div>
        )}
        {/* ファイルごとにエディタを持ち、見えていないものは隠す（タブを切り替えても元に戻す履歴が残る） */}
        {p.files.map((f) => (
          <div
            key={f.name}
            role="tabpanel"
            id={`editor-panel-${f.name}`}
            aria-labelledby={`editor-tab-${f.name}`}
            className="editor-panel"
            hidden={f.name !== active}
          >
            {f.readOnly ? (
              <CodeEditor value={f.code} language={language} readOnly label={`${f.name}（読み取り専用）`} className="main-editor" />
            ) : frozen ? (
              <CodeEditor value={files[f.name] ?? ""} language={language} readOnly label={`${f.name}（記録済み・凍結中）`} className="main-editor" />
            ) : (
              <CodeEditor
                value={files[f.name] ?? ""}
                onChange={(code) => setFile(f.name, code)}
                language={language}
                label={f.name}
                className="main-editor"
              />
            )}
          </div>
        ))}
        {auto && !frozen && <GradePanel key={attempt} problem={auto} files={files} runtime={runtime} unavailable={runUnavailable} onGraded={onGraded} />}
      </section>

      <RecordDialog
        open={recordOpen}
        onClose={() => setRecordOpen(false)}
        onSubmit={submitRecord}
        seconds={secondsAtOpen}
        hintsUsed={hintsShown}
        attempt={attempt}
        review={attempt > 1}
        error={recordError}
        solvedBlocked={solvedBlocked}
        initialResult={clearedNow ? "solved" : gaveUpNow ? "unsolved" : null}
      />

      <SolutionCompare
        open={compareOpen && unlocked}
        onClose={() => setCompareOpen(false)}
        problem={p}
        files={files}
        onChange={frozen ? undefined : setFile}
        initialFile={p.files.find((f) => f.name === active && !f.readOnly) ? active : undefined}
        language={language}
      />

      <RetryDialog open={retryOpen} onClose={() => setRetryOpen(false)} onRetry={retry} recorded={recorded} />
    </article>
  );
}
