// 記録済みの問題に再挑戦するか聞くモーダル。記録済みの問題を開いたときと、「再挑戦」を押したときに出す。
import { Modal } from "../../shared/ui";

export function RetryDialog({
  open,
  onClose,
  onRetry,
  recorded,
}: {
  open: boolean;
  onClose: () => void;
  onRetry: () => void;
  /** これまでに記録した回数 */
  recorded: number;
}) {
  return (
    <Modal open={open} onClose={onClose} title="再挑戦" className="retry-modal" closeButton={false}>
      <div className="stack">
        <p>この問題は {recorded} 回記録済みです。再挑戦すると、コードとヒントが初期状態に戻り、最初からの挑戦になります。</p>
        <p className="small muted">
          これまでの記録はそのまま残ります。再挑戦の記録は復習として扱い、週ごとの集計や累計には数えますが、今日の目標の問題数には数えません。
        </p>
        <div className="row row-end">
          <button type="button" className="secondary" onClick={onClose}>
            キャンセル
          </button>
          <button type="button" onClick={onRetry}>
            再挑戦
          </button>
        </div>
      </div>
    </Modal>
  );
}
