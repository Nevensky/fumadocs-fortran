// The syntax of FORD's {!file!} on a line of its own, for remarkFortran. In MDX, `{` starts an expression, and
// `!file!` is no JavaScript, so without this a page that holds one would not parse. A micromark extension, tried
// before MDX's expressions (micromark tries the constructs of an extension added later first), reads such a line as a
// `fortranInclude` node that holds the file's path, which remarkFortran replaces with the file's content; a
// to-markdown handler writes the node as it was written. Not an entry point of the package.

const OPEN = 123; // {
const BANG = 33; // !
const CLOSE = 125; // }
// micromark's codes: null ends the input, -5, -4 and -3 are line endings, -2 a tab and -1 a virtual space
const atEnd = (code) => code === null || code < -2;
const blank = (code) => code === -2 || code === -1 || code === 32;

/** `{!`, a path with something other than blanks in it, `!}`, and blanks only up to the end of the line. */
function tokenizeInclude(effects, ok, nok) {
  const self = this;
  let size = 0;
  return start;

  function start(code) {
    // a lazy line goes on with the paragraph of a container before it
    if (code !== OPEN || self.parser.lazy[self.now().line]) return nok(code);
    effects.enter('fortranInclude');
    effects.consume(code);
    return open;
  }
  function open(code) {
    if (code !== BANG) return nok(code);
    effects.consume(code);
    return path;
  }
  function path(code) {
    if (atEnd(code)) return nok(code);
    effects.consume(code);
    if (code === BANG) return bang;
    if (!blank(code)) size++;
    return path;
  }
  function bang(code) {
    if (code === CLOSE && size > 0) {
      effects.consume(code);
      return after;
    }
    // the ! was the path's
    size++;
    return path(code);
  }
  function after(code) {
    if (atEnd(code)) {
      effects.exit('fortranInclude');
      return ok(code);
    }
    if (!blank(code)) return nok(code);
    effects.consume(code);
    return after;
  }
}

const syntax = { flow: { [OPEN]: { name: 'fortranInclude', tokenize: tokenizeInclude } } };

const fromMarkdown = {
  enter: {
    fortranInclude(token) {
      this.enter({ type: 'fortranInclude', value: '' }, token);
    },
  },
  exit: {
    fortranInclude(token) {
      const node = this.stack[this.stack.length - 1];
      node.value = /\{!\s*([\s\S]*?)\s*!\}/.exec(this.sliceSerialize(token))?.[1] ?? '';
      this.exit(token);
    },
  },
};

const toMarkdown = { handlers: { fortranInclude: (node) => `{!${node.value}!}` } };

/** Adds the syntax of {!file!} to a unified processor, once, as remark-gfm and remark-math add theirs. */
export function addIncludeSyntax(processor) {
  const data = processor.data();
  for (const [key, value] of [['micromarkExtensions', syntax], ['fromMarkdownExtensions', fromMarkdown],
    ['toMarkdownExtensions', toMarkdown]]) {
    const list = data[key] ?? (data[key] = []);
    if (!list.includes(value)) list.push(value);
  }
}
