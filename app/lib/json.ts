/** 構文エラーの説明を返す。正しい JSON なら null。 */
export function jsonSyntaxError(text: string): string | null {
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    return describe(error instanceof Error ? error.message : "");
  }
}

function describe(message: string): string {
  if (/Unexpected end|Unterminated string/.test(message)) {
    return "JSON が途中で終わっています（括弧や引用符の閉じ忘れなど）";
  }
  const position = /line (\d+) column (\d+)/.exec(message);
  if (position) return `JSON の構文が正しくありません（${position[1]} 行 ${position[2]} 列付近）`;
  const token = /^Unexpected token '(.+?)', (.*) is not valid JSON$/su.exec(message);
  if (token)
    return `JSON の構文が正しくありません（予期しない文字 ${token[1]}、付近: ${token[2]}）`;
  return "JSON の構文が正しくありません";
}

const isSpace = (c: string | undefined) => c === " " || c === "\n" || c === "\t" || c === "\r";
const isLiteralEnd = (c: string | undefined) =>
  c === undefined || isSpace(c) || c === "," || c === "}" || c === "]";

/**
 * 構文的に正しい JSON の空白だけを整える。
 *
 * JSON.parse した値を書き出すと、大きな整数・`1.0`・数値風キーの順序・重複キーが
 * 変わってしまうため、文字列や数値の字句には触れない。深い入れ子を整形すると出力が
 * 入力の何千倍にもなり得るので、全体を連結せず断片を順に返す。
 */
export function* formatJson(text: string, style: "pretty" | "minified"): Generator<string> {
  const pretty = style === "pretty";
  let depth = 0;
  let i = 0;
  const newline = () => (pretty ? `\n${"  ".repeat(depth)}` : "");

  while (i < text.length) {
    const c = text[i] as string;
    if (isSpace(c)) {
      i++;
    } else if (c === "{" || c === "[") {
      let next = i + 1;
      while (isSpace(text[next])) next++;
      if (text[next] === "}" || text[next] === "]") {
        yield c + text[next];
        i = next + 1;
      } else {
        depth++;
        yield c + newline();
        i++;
      }
    } else if (c === "}" || c === "]") {
      depth--;
      yield newline() + c;
      i++;
    } else if (c === ",") {
      yield c + newline();
      i++;
    } else if (c === ":") {
      yield pretty ? ": " : ":";
      i++;
    } else {
      let end = i + 1;
      if (c === '"') {
        while (text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
        end++;
      } else {
        while (!isLiteralEnd(text[end])) end++;
      }
      yield text.slice(i, end);
      i = end;
    }
  }
}
