// Java の実行環境のページ。親（道場の画面）からの依頼を1つずつ順に CheerpJ で実行し、結果を返す。
// 親と同じオリジンからのメッセージだけを受け付ける。
(function () {
  "use strict";
  var JAVA_VERSION = 21;
  // CheerpJ の中のファイルシステムでは、このページのサーバーが /app/ の下に見える
  var JAR = "/app" + new URL("runner.jar", location.href).pathname;
  var runner = null;
  var loading = null;
  var queue = Promise.resolve();

  function send(msg) {
    parent.postMessage(msg, location.origin);
  }

  function status(state, message) {
    send({ type: "dojo-java-status", state: state, message: message });
  }

  function load() {
    if (!loading) {
      loading = (async function () {
        var t0 = performance.now();
        status("loading", "Java の実行環境（CheerpJ）を読み込み中…");
        if (!window.cheerpjInit) throw new Error("CheerpJ を読み込めませんでした（ネットワークを確認してください）");
        await window.cheerpjInit({ version: JAVA_VERSION, status: "none" });
        status("loading", "実行の道具を読み込み中…");
        var lib = await window.cheerpjRunLibrary(JAR);
        runner = await lib.dojo.Runner;
        status("loading", "javac を準備中…（初回は 10〜20 秒ほどかかります）");
        await new Promise(function (r) { setTimeout(r, 30); });
        var warm = JSON.parse(String(await runner.warmup(JAR)));
        if (warm.phase === "internal") throw new Error("javac を起動できませんでした: " + warm.error);
        status("ready", "準備完了（" + ((performance.now() - t0) / 1000).toFixed(1) + " 秒）");
      })().catch(function (e) {
        loading = null;
        status("error", String((e && e.message) || e));
        throw e;
      });
    }
    return loading;
  }

  function bundle(files) {
    var parts = [];
    files.forEach(function (f) { parts.push(f.name, f.code); });
    return parts.join("\u0000");
  }

  function inputs(list) {
    return list.length ? [String(list.length)].concat(list).join("\u0000") : "";
  }

  function run(req) {
    var job = queue.then(async function () {
      await load();
      // 親が「実行中…」を描けるように一度待ってから止まる
      await new Promise(function (r) { requestAnimationFrame(function () { setTimeout(r, 0); }); });
      var t = performance.now();
      var out = JSON.parse(String(await runner.judge(JAR, bundle(req.files), req.mainClass, inputs(req.inputs), req.limitMs)));
      out.totalMs = Math.round(performance.now() - t);
      return out;
    });
    queue = job.catch(function () {});
    return job;
  }

  window.addEventListener("message", function (e) {
    if (e.source !== parent || e.origin !== location.origin) return;
    var m = e.data;
    if (!m || typeof m !== "object") return;
    if (m.type === "dojo-java-start") {
      load().catch(function () {});
    } else if (m.type === "dojo-java-run") {
      run(m).then(
        function (result) { send({ type: "dojo-java-result", id: m.id, result: result }); },
        function (err) { send({ type: "dojo-java-result", id: m.id, error: String((err && err.message) || err) }); }
      );
    }
  });
  send({ type: "dojo-java-hello" });
})();
