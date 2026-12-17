// C# 道場の実行環境（ブラウザの .NET の中で動く）。public/runtime/csharp/worker.js が JavaScript から呼ぶ。
// - Compile: ユーザのファイルを Roslyn でコンパイルし、診断と、できたアセンブリ（と PDB）を返す
// - Run:     コンパイルしたアセンブリを読み込み、標準入力を渡して Main を1回動かす
// やりとりは JSON の文字列で行う。時間切れは画面の側が Worker を止めて扱う。
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Loader;
using System.Text;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Emit;

public static partial class Program
{
    public static void Main() { }
}

public static partial class Dojo
{
    private const string ShimPath = "DojoConsole.g.cs";
    private const string GlobalUsingsPath = "GlobalUsings.g.cs";

    // 問題リポジトリの CI（.NET 8、ImplicitUsings）と同じ global using
    private static readonly string GlobalUsings = string.Join("\n", new[]
    {
        "System", "System.Collections.Generic", "System.IO", "System.Linq", "System.Net.Http", "System.Threading", "System.Threading.Tasks",
    }.Select(n => $"global using global::{n};"));

    private static readonly Lazy<string> Shim = new(() =>
    {
        using var s = typeof(Dojo).Assembly.GetManifestResourceStream("DojoConsole.cs")!;
        using var r = new StreamReader(s);
        return r.ReadToEnd();
    });

    // .NET 8 の C#（C# 12）。CI の dotnet build と同じ
    private static readonly CSharpParseOptions ParseOptions = new(LanguageVersion.CSharp12);

    /// <summary>ファイル（名前 → コード）の JSON を受け取り、{ diagnostics, assembly, pdb } の JSON を返す。</summary>
    [JSExport]
    public static string Compile(string filesJson)
    {
        var files = JsonSerializer.Deserialize<Dictionary<string, string>>(filesJson) ?? new();
        var trees = files
            .Where(f => f.Key.EndsWith(".cs", StringComparison.Ordinal))
            .Select(f => CSharpSyntaxTree.ParseText(f.Value, ParseOptions, path: f.Key, encoding: Encoding.UTF8))
            .ToList();
        trees.Add(CSharpSyntaxTree.ParseText(GlobalUsings, ParseOptions, path: GlobalUsingsPath, encoding: Encoding.UTF8));
        trees.Add(CSharpSyntaxTree.ParseText(Shim.Value, ParseOptions, path: ShimPath, encoding: Encoding.UTF8));

        var options = new CSharpCompilationOptions(
            OutputKind.ConsoleApplication,
            optimizationLevel: OptimizationLevel.Release,
            nullableContextOptions: NullableContextOptions.Disable,
            // ブラウザの .NET はスレッドを待てない（Monitor.Wait で止まる）ので、1本のスレッドでコンパイルする
            concurrentBuild: false);
        var compilation = CSharpCompilation.Create("Solution", trees, Basic.Reference.Assemblies.Net80.References.All, options);

        using var pe = new MemoryStream();
        using var pdb = new MemoryStream();
        var result = compilation.Emit(pe, pdb, options: new EmitOptions(debugInformationFormat: DebugInformationFormat.PortablePdb));

        using var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer))
        {
            w.WriteStartObject();
            w.WriteStartArray("diagnostics");
            foreach (var d in result.Diagnostics)
            {
                if (d.Severity < DiagnosticSeverity.Warning || d.Id == "CS0436") continue;
                var span = d.Location.GetMappedLineSpan();
                var path = span.Path ?? "";
                // 道場が足したファイルの警告は出さない（誤りは、ユーザのコードが原因でも出す）
                if (d.Severity != DiagnosticSeverity.Error && (path == ShimPath || path == GlobalUsingsPath)) continue;
                w.WriteStartObject();
                w.WriteString("kind", d.Severity == DiagnosticSeverity.Error ? "ERROR" : "WARNING");
                w.WriteString("file", path);
                w.WriteNumber("line", span.IsValid ? span.StartLinePosition.Line + 1 : 0);
                w.WriteNumber("col", span.IsValid ? span.StartLinePosition.Character + 1 : 0);
                w.WriteString("message", $"{d.Id}: {d.GetMessage()}");
                w.WriteEndObject();
            }
            w.WriteEndArray();
            if (result.Success)
            {
                w.WriteBase64String("assembly", pe.ToArray());
                w.WriteBase64String("pdb", pdb.ToArray());
            }
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }

    /// <summary>
    /// コンパイルしたアセンブリを1回動かし、{ status, error, stdout, truncated } の JSON を返す。
    /// async Main（await）のために非同期にする（ブラウザの .NET はタスクの完了を同期で待てない）。
    /// </summary>
    [JSExport]
    public static async Task<string> Run(string assemblyBase64, string pdbBase64, string stdin)
    {
        // 実行ごとに読み込み直すので、static なフィールドは次の実行に残らない
        var context = new AssemblyLoadContext("dojo-run", isCollectible: true);
        string status = "ok", error = "", stdout = "", stderr = "";
        bool truncated = false;
        MethodInfo finish = null;
        try
        {
            var asm = context.LoadFromStream(
                new MemoryStream(Convert.FromBase64String(assemblyBase64)),
                new MemoryStream(Convert.FromBase64String(pdbBase64)));
            var console = asm.GetType("System.Console", throwOnError: true)!;
            finish = console.GetMethod("__DojoFinish");
            console.GetMethod("__DojoStart")!.Invoke(null, new object[] { stdin });

            var entry = AsyncEntry(asm.EntryPoint ?? throw new InvalidOperationException("Main メソッドがありません"));
            var args = entry.GetParameters().Length == 0 ? null : new object[] { Array.Empty<string>() };
            var ret = entry.Invoke(null, args);
            int exitCode = 0;
            if (ret is Task task)
            {
                await task;
                if (task is Task<int> withCode) exitCode = withCode.Result;
            }
            else if (ret is int code)
            {
                exitCode = code;
            }
            if (exitCode != 0)
            {
                status = "exception";
                error = $"終了コード {exitCode} で終わりました（Main が 0 以外を返しました）";
            }
        }
        catch (Exception e)
        {
            status = "exception";
            error = Describe(e is TargetInvocationException { InnerException: { } inner } ? inner : e, Convert.FromBase64String(pdbBase64));
        }
        finally
        {
            if (finish?.Invoke(null, null) is object[] r)
            {
                stdout = (string)r[0];
                truncated = (bool)r[1];
                stderr = (string)r[2];
            }
            context.Unload();
        }
        if (status != "ok" && stderr.Trim().Length > 0) error += "\n" + Tail(stderr.Trim(), 2000);

        using var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer))
        {
            w.WriteStartObject();
            w.WriteString("status", status);
            w.WriteString("error", error);
            w.WriteString("stdout", stdout);
            w.WriteBoolean("truncated", truncated);
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }

    /// <summary>
    /// async Main（トップレベルの文で await を使ったときも）は、コンパイラが同期の入口 &lt;Main&gt; を作り、その中で完了を同期で待つ。
    /// ブラウザの .NET では待てないので、包まれている async のメソッドを直接呼ぶ。
    /// </summary>
    private static MethodInfo AsyncEntry(MethodInfo entry)
    {
        if (entry.Name != "<Main>" || entry.DeclaringType == null) return entry;
        var flags = BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly;
        var parameters = entry.GetParameters().Select(p => p.ParameterType).ToArray();
        return entry.DeclaringType.GetMethods(flags).FirstOrDefault(m =>
                   m != entry && (m.Name == "Main" || m.Name == "<Main>$") && typeof(Task).IsAssignableFrom(m.ReturnType) &&
                   m.GetParameters().Select(p => p.ParameterType).SequenceEqual(parameters))
               ?? entry;
    }

    /// <summary>
    /// 例外の説明。スタックトレースはユーザのコードの行だけにし、PDB から「ファイル:行」を付ける
    /// （ブラウザの .NET は、あとから読み込んだアセンブリの行番号をスタックトレースに出さないので、IL のオフセットから自分で引く）。
    /// </summary>
    private static string Describe(Exception e, byte[] pdb)
    {
        using var pdbProvider = MetadataReaderProvider.FromPortablePdbImage(System.Collections.Immutable.ImmutableArray.Create(pdb));
        var pdbReader = pdbProvider.GetMetadataReader();
        var sb = new StringBuilder();
        for (var ex = e; ex != null; ex = ex.InnerException)
        {
            if (ex != e) sb.Append("\n---> ");
            sb.Append(ex.GetType().FullName).Append(": ").Append(ex.Message);
            foreach (var frame in new System.Diagnostics.StackTrace(ex, fNeedFileInfo: true).GetFrames())
            {
                var method = frame.GetMethod();
                var type = method?.DeclaringType;
                if (method == null || type == null || type.Assembly == typeof(Dojo).Assembly || IsRuntimeType(type)) continue;
                var name = $"{type.FullName}.{method.Name}({string.Join(", ", method.GetParameters().Select(p => p.ParameterType.Name + " " + p.Name))})";
                var (file, line) = SourceLine(pdbReader, method, frame.GetILOffset());
                if (file == ShimPath) continue;
                sb.Append("\n   at ").Append(name);
                if (file != null) sb.Append($" in {file}:line {line}");
            }
        }
        return sb.ToString();
    }

    /// <summary>メソッドの IL のオフセットに当たるソースの行（PDB の sequence point）。見つからなければ (null, 0)。</summary>
    private static (string File, int Line) SourceLine(MetadataReader pdb, MethodBase method, int ilOffset)
    {
        try
        {
            if (ilOffset < 0) return (null, 0);
            var handle = MetadataTokens.MethodDefinitionHandle(method.MetadataToken).ToDebugInformationHandle();
            SequencePoint? best = null;
            foreach (var sp in pdb.GetMethodDebugInformation(handle).GetSequencePoints())
            {
                if (sp.IsHidden) continue;
                if (sp.Offset > ilOffset) break;
                best = sp;
            }
            if (best is not { } point) return (null, 0);
            return (pdb.GetString(pdb.GetDocument(point.Document).Name), point.StartLine);
        }
        catch
        {
            return (null, 0);
        }
    }

    private static bool IsRuntimeType(Type t)
    {
        var ns = t.Namespace ?? "";
        // ユーザのコードと一緒にコンパイルした System.Console（Shim）も除く
        return ns == "System" || ns.StartsWith("System.", StringComparison.Ordinal) || ns.StartsWith("Microsoft.", StringComparison.Ordinal);
    }

    private static string Tail(string s, int max) => s.Length <= max ? s : s[^max..];
}
