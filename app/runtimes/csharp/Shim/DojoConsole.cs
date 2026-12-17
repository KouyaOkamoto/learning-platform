// 道場の C# の実行環境で、ユーザのコードと一緒にコンパイルする System.Console の代わり。
// ブラウザの .NET では標準入力（Console.In / ReadLine）が使えないので、ソースに同じ名前の型を置いて差し替える
// （C# はソースにある型を参照アセンブリの型より優先する。警告 CS0436 は道場が出さない）。
// 標準入力は渡された文字列を読み、標準出力・標準エラーは上限付きで集める。
#nullable disable
namespace System
{
    [global::System.Diagnostics.DebuggerNonUserCode]
    public static class Console
    {
        private const int OutLimit = 64 * 1024;
        private const int ErrLimit = 8 * 1024;
        private static global::System.IO.TextReader s_in = global::System.IO.TextReader.Null;
        private static string s_input = "";
        private static DojoSink s_outSink = new DojoSink(OutLimit);
        private static DojoSink s_errSink = new DojoSink(ErrLimit);
        private static global::System.IO.TextWriter s_out = s_outSink;
        private static global::System.IO.TextWriter s_err = s_errSink;

        /// <summary>道場が実行の前に呼ぶ。</summary>
        public static void __DojoStart(string input)
        {
            s_input = input;
            s_in = new global::System.IO.StringReader(input);
            s_outSink = new DojoSink(OutLimit);
            s_errSink = new DojoSink(ErrLimit);
            s_out = s_outSink;
            s_err = s_errSink;
        }

        /// <summary>道場が実行の後に呼ぶ。標準出力・切り捨てたか・標準エラー。</summary>
        public static object[] __DojoFinish()
        {
            try { s_out.Flush(); } catch { }
            try { s_err.Flush(); } catch { }
            return new object[] { s_outSink.Text, s_outSink.Truncated, s_errSink.Text };
        }

        public static global::System.IO.TextReader In => s_in;
        public static global::System.IO.TextWriter Out => s_out;
        public static global::System.IO.TextWriter Error => s_err;
        public static bool IsInputRedirected => true;
        public static bool IsOutputRedirected => true;
        public static bool IsErrorRedirected => true;
        public static bool KeyAvailable => false;
        public static global::System.Text.Encoding InputEncoding { get; set; } = new global::System.Text.UTF8Encoding(false);
        public static global::System.Text.Encoding OutputEncoding { get; set; } = new global::System.Text.UTF8Encoding(false);

        public static void SetIn(global::System.IO.TextReader newIn) => s_in = newIn ?? throw new global::System.ArgumentNullException(nameof(newIn));
        public static void SetOut(global::System.IO.TextWriter newOut) => s_out = newOut ?? throw new global::System.ArgumentNullException(nameof(newOut));
        public static void SetError(global::System.IO.TextWriter newError) => s_err = newError ?? throw new global::System.ArgumentNullException(nameof(newError));
        public static global::System.IO.Stream OpenStandardInput() => new global::System.IO.MemoryStream(new global::System.Text.UTF8Encoding(false).GetBytes(s_input), false);
        public static global::System.IO.Stream OpenStandardInput(int bufferSize) => OpenStandardInput();
        public static global::System.IO.Stream OpenStandardOutput() => new DojoSinkStream(s_outSink);
        public static global::System.IO.Stream OpenStandardOutput(int bufferSize) => OpenStandardOutput();
        public static global::System.IO.Stream OpenStandardError() => new DojoSinkStream(s_errSink);
        public static global::System.IO.Stream OpenStandardError(int bufferSize) => OpenStandardError();

        public static string ReadLine() => s_in.ReadLine();
        public static int Read() => s_in.Read();
        public static global::System.ConsoleKeyInfo ReadKey() => throw new global::System.InvalidOperationException("道場では Console.ReadKey は使えません");
        public static global::System.ConsoleKeyInfo ReadKey(bool intercept) => ReadKey();
        public static void Clear() { }
        public static void Beep() { }

        public static void WriteLine() => s_out.WriteLine();
        public static void WriteLine(bool value) => s_out.WriteLine(value);
        public static void WriteLine(char value) => s_out.WriteLine(value);
        public static void WriteLine(char[] buffer) => s_out.WriteLine(buffer);
        public static void WriteLine(char[] buffer, int index, int count) => s_out.WriteLine(buffer, index, count);
        public static void WriteLine(decimal value) => s_out.WriteLine(value);
        public static void WriteLine(double value) => s_out.WriteLine(value);
        public static void WriteLine(float value) => s_out.WriteLine(value);
        public static void WriteLine(int value) => s_out.WriteLine(value);
        public static void WriteLine(uint value) => s_out.WriteLine(value);
        public static void WriteLine(long value) => s_out.WriteLine(value);
        public static void WriteLine(ulong value) => s_out.WriteLine(value);
        public static void WriteLine(object value) => s_out.WriteLine(value);
        public static void WriteLine(string value) => s_out.WriteLine(value);
        public static void WriteLine(string format, object arg0) => s_out.WriteLine(format, arg0);
        public static void WriteLine(string format, object arg0, object arg1) => s_out.WriteLine(format, arg0, arg1);
        public static void WriteLine(string format, object arg0, object arg1, object arg2) => s_out.WriteLine(format, arg0, arg1, arg2);
        public static void WriteLine(string format, params object[] arg) => s_out.WriteLine(format, arg);

        public static void Write(bool value) => s_out.Write(value);
        public static void Write(char value) => s_out.Write(value);
        public static void Write(char[] buffer) => s_out.Write(buffer);
        public static void Write(char[] buffer, int index, int count) => s_out.Write(buffer, index, count);
        public static void Write(decimal value) => s_out.Write(value);
        public static void Write(double value) => s_out.Write(value);
        public static void Write(float value) => s_out.Write(value);
        public static void Write(int value) => s_out.Write(value);
        public static void Write(uint value) => s_out.Write(value);
        public static void Write(long value) => s_out.Write(value);
        public static void Write(ulong value) => s_out.Write(value);
        public static void Write(object value) => s_out.Write(value);
        public static void Write(string value) => s_out.Write(value);
        public static void Write(string format, object arg0) => s_out.Write(format, arg0);
        public static void Write(string format, object arg0, object arg1) => s_out.Write(format, arg0, arg1);
        public static void Write(string format, object arg0, object arg1, object arg2) => s_out.Write(format, arg0, arg1, arg2);
        public static void Write(string format, params object[] arg) => s_out.Write(format, arg);

        /// <summary>上限まで文字をためる TextWriter。</summary>
        private sealed class DojoSink : global::System.IO.TextWriter
        {
            private readonly global::System.Text.StringBuilder _sb = new global::System.Text.StringBuilder();
            private readonly int _limit;
            public bool Truncated;
            public DojoSink(int limit) { _limit = limit; NewLine = "\n"; }
            public override global::System.Text.Encoding Encoding => new global::System.Text.UTF8Encoding(false);
            public string Text => _sb.ToString();
            public override void Write(char value)
            {
                if (_sb.Length < _limit) _sb.Append(value); else Truncated = true;
            }
            public override void Write(string value)
            {
                if (value == null) return;
                int room = _limit - _sb.Length;
                if (value.Length > room) Truncated = true;
                if (room > 0) _sb.Append(value, 0, global::System.Math.Min(room, value.Length));
            }
            public override void Write(char[] buffer, int index, int count) => Write(new string(buffer, index, count));
        }

        /// <summary>OpenStandardOutput の Stream。UTF-8 を文字に戻して DojoSink にためる。</summary>
        private sealed class DojoSinkStream : global::System.IO.Stream
        {
            private readonly DojoSink _sink;
            private readonly global::System.Text.Decoder _decoder = new global::System.Text.UTF8Encoding(false).GetDecoder();
            public DojoSinkStream(DojoSink sink) { _sink = sink; }
            public override bool CanRead => false;
            public override bool CanSeek => false;
            public override bool CanWrite => true;
            public override long Length => throw new global::System.NotSupportedException();
            public override long Position { get => throw new global::System.NotSupportedException(); set => throw new global::System.NotSupportedException(); }
            public override void Flush() { }
            public override int Read(byte[] buffer, int offset, int count) => throw new global::System.NotSupportedException();
            public override long Seek(long offset, global::System.IO.SeekOrigin origin) => throw new global::System.NotSupportedException();
            public override void SetLength(long value) => throw new global::System.NotSupportedException();
            public override void Write(byte[] buffer, int offset, int count)
            {
                var chars = new char[_decoder.GetCharCount(buffer, offset, count)];
                int n = _decoder.GetChars(buffer, offset, count, chars, 0);
                _sink.Write(chars, 0, n);
            }
        }
    }
}
