import { describe, expect, test } from "bun:test";
import { HEADING_PREFIX, decodeInline, imageSource, safeHref } from "./links.js";
import { renderMarkdown, type ElementNode, type RNode } from "./render.js";

// ---------- Helpers ----------

const VOID = new Set(["hr", "br", "img", "input"]);

/** The model as HTML-like text, attributes sorted, so expectations read easily. Tests only. */
function toHtmlLike(nodes: RNode[]): string {
  return nodes
    .map((n) => {
      if (typeof n === "string") return n.replace(/&/g, "&amp;").replace(/</g, "&lt;");
      const attrs = Object.entries(n.attrs ?? {})
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${v.replace(/"/g, "&quot;")}"`))
        .join("");
      if (VOID.has(n.tag)) return `<${n.tag}${attrs}>`;
      return `<${n.tag}${attrs}>${toHtmlLike(n.children ?? [])}</${n.tag}>`;
    })
    .join("");
}

/** Every model the tests produced, for the attribute walk at the end. */
const seen: { source: string; nodes: RNode[] }[] = [];

function render(text: string, images = false): RNode[] {
  const { nodes } = renderMarkdown(text, { images });
  seen.push({ source: text, nodes });
  return nodes;
}

const html = (text: string, images = false) => toHtmlLike(render(text, images));

function* walk(nodes: RNode[]): Generator<ElementNode> {
  for (const n of nodes) {
    if (typeof n === "string") continue;
    yield n;
    yield* walk(n.children ?? []);
  }
}

const elements = (text: string, images = false) => [...walk(render(text, images))];

/** The text an element shows. */
const textOf = (nodes: RNode[]): string =>
  nodes.map((n) => (typeof n === "string" ? n : textOf(n.children ?? []))).join("");

/** True when some `a` in the model carries an `href`. */
const hasLink = (text: string) => elements(text).some((e) => e.tag === "a" && e.attrs?.href);

// ---------- Blocks ----------

describe("blocks", () => {
  test("ATX headings 1 to 6 and setext headings, with prefixed IDs", () => {
    expect(html("# One\n## Two\n### Three\n#### Four\n##### Five\n###### Six")).toBe(
      '<h1 id="user-content-one">One</h1><h2 id="user-content-two">Two</h2>' +
        '<h3 id="user-content-three">Three</h3><h4 id="user-content-four">Four</h4>' +
        '<h5 id="user-content-five">Five</h5><h6 id="user-content-six">Six</h6>'
    );
    expect(html("Big\n===\n\nSmall\n---")).toBe(
      '<h1 id="user-content-big">Big</h1><h2 id="user-content-small">Small</h2>'
    );
    expect(html("# Closed ##")).toBe('<h1 id="user-content-closed">Closed</h1>');
  });

  test("heading IDs are slugged from the text, and repeats get -1, -2", () => {
    expect(html("# Hello *World*\n# Hello World\n# Hello World")).toBe(
      '<h1 id="user-content-hello-world">Hello <em>World</em></h1>' +
        '<h1 id="user-content-hello-world-1">Hello World</h1>' +
        '<h1 id="user-content-hello-world-2">Hello World</h1>'
    );
    for (const e of elements("# A\n## b")) {
      if (/^h[1-6]$/.test(e.tag)) expect(e.attrs?.id?.startsWith(HEADING_PREFIX)).toBe(true);
    }
  });

  test("paragraphs, soft breaks and hard breaks", () => {
    expect(html("one\ntwo\n\nthree")).toBe("<p>one\ntwo</p><p>three</p>");
    expect(html("a  \nb")).toBe("<p>a<br>b</p>");
    expect(html("a\\\nb")).toBe("<p>a<br>b</p>");
    expect(html("a \n   b")).toBe("<p>a\nb</p>");
  });

  test("emphasis, strong, strikethrough and inline code", () => {
    expect(html("*a* _b_ **c** __d__ ~~e~~ `f`")).toBe(
      "<p><em>a</em> <em>b</em> <strong>c</strong> <strong>d</strong> <del>e</del> <code>f</code></p>"
    );
    expect(html("~a~")).toBe("<p>~a~</p>");
    expect(html("`` a`b ``")).toBe("<p><code>a`b</code></p>");
    expect(html("`a\n  b`")).toBe("<p><code>a b</code></p>");
  });

  test("escapes render the escaped character and entities decode", () => {
    expect(html("\\*not\\* &amp; &copy; &#233; &bogus;")).toBe(
      "<p>*not* &amp; © é &amp;bogus;</p>"
    );
    expect(html("\\&amp;")).toBe("<p>&amp;amp;</p>");
  });

  test("fenced and indented code keep their text, with the info string's first word", () => {
    expect(html("```js extra\nlet a = 1;\n\n<b>\n```")).toBe(
      '<pre data-lang="js"><code>let a = 1;\n\n&lt;b></code></pre>'
    );
    expect(html("```\nplain\n```")).toBe("<pre><code>plain</code></pre>");
    expect(html("    code\n      more")).toBe("<pre><code>code\n  more</code></pre>");
    expect(html("> ```py\n> a\n>   b\n> ```")).toBe(
      '<blockquote><pre data-lang="py"><code>a\n  b</code></pre></blockquote>'
    );
    expect(html("- ```\n  x\n    y\n  ```")).toBe(
      "<ul><li><pre><code>x\n  y</code></pre></li></ul>"
    );
  });

  test("block quotes, nested", () => {
    expect(html("> a\n> b\n>\n> > c")).toBe(
      "<blockquote><p>a\nb</p><blockquote><p>c</p></blockquote></blockquote>"
    );
  });

  test("horizontal rules", () => {
    expect(html("a\n\n***\n\n- - -")).toBe("<p>a</p><hr><hr>");
  });

  test("ordered lists keep their start; nested lists", () => {
    expect(html("3. a\n4. b")).toBe('<ol start="3"><li>a</li><li>b</li></ol>');
    expect(html("1. a\n2. b")).toBe("<ol><li>a</li><li>b</li></ol>");
    expect(html("007) a")).toBe('<ol start="7"><li>a</li></ol>');
    expect(html("- a\n  - b\n    - c\n- d")).toBe(
      "<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>"
    );
  });

  test("tables keep their alignment and pad short rows", () => {
    expect(html("| a | b | c | d |\n|:--|:-:|--:|---|\n| 1 | *2* | 3 | 4 |\n|  | x")).toBe(
      "<table><thead><tr>" +
        '<th class="md-align-left">a</th><th class="md-align-center">b</th>' +
        '<th class="md-align-right">c</th><th>d</th></tr></thead><tbody>' +
        '<tr><td class="md-align-left">1</td><td class="md-align-center"><em>2</em></td>' +
        '<td class="md-align-right">3</td><td>4</td></tr>' +
        '<tr><td class="md-align-left"></td><td class="md-align-center">x</td>' +
        '<td class="md-align-right"></td><td></td></tr>' +
        "</tbody></table>"
    );
    expect(html("a | b\n--|--\n1 | 2 | 3")).toBe(
      "<table><thead><tr><th>a</th><th>b</th></tr></thead>" +
        "<tbody><tr><td>1</td><td>2</td></tr></tbody></table>"
    );
    expect(html("| a |\n|---|")).toBe("<table><thead><tr><th>a</th></tr></thead></table>");
    expect(html("| a \\| b |\n|---|")).toBe(
      "<table><thead><tr><th>a | b</th></tr></thead></table>"
    );
  });

  test("every top-level block and every list item carries its source offset", () => {
    const text = "# H\n\npara\n\n- a\n- b\n\n> q";
    const nodes = render(text) as ElementNode[];
    expect(nodes.map((n) => [n.tag, n.from])).toEqual([
      ["h1", 0],
      ["p", 5],
      ["ul", 11],
      ["blockquote", 20],
    ]);
    const items = (nodes[2].children ?? []) as ElementNode[];
    expect(items.map((n) => n.from)).toEqual([11, 15]);
    for (const n of nodes) expect(n.attrs?.from).toBeUndefined();
  });
});

// ---------- Lists: tight and loose ----------

describe("tight and loose lists", () => {
  test("tight lists unwrap their paragraphs; loose ones keep them", () => {
    expect(html("- a\n- b")).toBe("<ul><li>a</li><li>b</li></ul>");
    expect(html("- a\n\n- b")).toBe("<ul><li><p>a</p></li><li><p>b</p></li></ul>");
    expect(html("- a\n\n  b")).toBe("<ul><li><p>a</p><p>b</p></li></ul>");
    expect(html("- a\n- b\n\n- c")).toBe(
      "<ul><li><p>a</p></li><li><p>b</p></li><li><p>c</p></li></ul>"
    );
  });

  test("nested lists decide independently", () => {
    expect(html("- a\n\n- b\n  - c\n  - d")).toBe(
      "<ul><li><p>a</p></li><li><p>b</p><ul><li>c</li><li>d</li></ul></li></ul>"
    );
    // The blank line is inside the nested item, so only the nested list is loose.
    expect(html("- a\n  - b\n\n    c\n- d")).toBe(
      "<ul><li>a<ul><li><p>b</p><p>c</p></li></ul></li><li>d</li></ul>"
    );
  });

  test("a blank line inside a block quote counts", () => {
    expect(html("> - a\n>\n> - b")).toBe(
      "<blockquote><ul><li><p>a</p></li><li><p>b</p></li></ul></blockquote>"
    );
    expect(html("> - a\n> - b")).toBe("<blockquote><ul><li>a</li><li>b</li></ul></blockquote>");
  });

  test("a blank line inside fenced code does not make the list loose", () => {
    expect(html("- ```\n  a\n\n  b\n  ```\n- c")).toBe(
      "<ul><li><pre><code>a\n\nb</code></pre></li><li>c</li></ul>"
    );
  });
});

// ---------- Task lists ----------

describe("task lists", () => {
  test("each item starts with a checkbox labelled by its first line", () => {
    const text = "- [ ] one\n- [x] two\n  more\n- [X] three";
    expect(html(text)).toBe(
      '<ul><li><input aria-label="one" type="checkbox">one</li>' +
        '<li><input aria-label="two" checked type="checkbox">two\nmore</li>' +
        '<li><input aria-label="three" checked type="checkbox">three</li></ul>'
    );
  });

  test("task.at is the offset of the bracket in the text", () => {
    const text = "Intro\n\n- [ ] one\n  1. [x] nested";
    const inputs = elements(text).filter((e) => e.tag === "input");
    expect(inputs.map((e) => e.task?.at)).toEqual([9, 22]);
    for (const e of inputs) expect(text.slice(e.task!.at, e.task!.at + 3)).toMatch(/^\[[ xX]\]$/);
  });

  test("a task's text never starts with a line break", () => {
    expect(html("- [ ]  \n  x")).toBe('<ul><li><input aria-label="x" type="checkbox">x</li></ul>');
  });

  test("a loose task list keeps the checkbox first in the item", () => {
    expect(html("- [ ] a\n\n  more")).toBe(
      '<ul><li><input aria-label="a" type="checkbox">a<p>more</p></li></ul>'
    );
  });
});

// ---------- Links ----------

describe("links", () => {
  const ext = 'rel="noopener noreferrer" target="_blank"';

  test("inline links, with titles holding quotes and escapes", () => {
    expect(html('[a](https://x.com "say \\"hi\\"")')).toBe(
      `<p><a href="https://x.com" ${ext} title="say &quot;hi&quot;">a</a></p>`
    );
    expect(html("[*b*](<https://x.com/a b> 't')")).toBe(
      `<p><a href="https://x.com/a b" ${ext} title="t"><em>b</em></a></p>`
    );
    expect(html("[m](mailto:a@b.c)")).toBe(`<p><a href="mailto:a@b.c" ${ext}>m</a></p>`);
  });

  test("a URL, www. address or email in the link text never becomes the destination", () => {
    expect(html("[see https://x.com now](https://y.com)")).toBe(
      `<p><a href="https://y.com" ${ext}>see https://x.com now</a></p>`
    );
    expect(html("[www.bank.com](https://evil.example)")).toBe(
      `<p><a href="https://evil.example" ${ext}>www.bank.com</a></p>`
    );
    expect(html('[mail a@b.co](https://y.com "t")')).toBe(
      `<p><a href="https://y.com" ${ext} title="t">mail a@b.co</a></p>`
    );
    expect(html("[https://x.com][r]\n\n[r]: https://y.com")).toBe(
      `<p><a href="https://y.com" ${ext}>https://x.com</a></p>`
    );
    expect(html("[see https://x.com](javascript:1)")).toBe(
      '<p><span class="md-link-blocked" title="javascript:1">see https://x.com</span></p>'
    );
  });

  test("a definition's destination comes after its label", () => {
    expect(html("[a][https://x.com]\n\n[https://x.com]: https://y.com")).toBe(
      `<p><a href="https://y.com" ${ext}>a</a></p>`
    );
  });

  test("fragment links keep their # and open in place", () => {
    expect(html("[top](#intro)")).toBe('<p><a href="#intro">top</a></p>');
  });

  test("GFM autolinks: www, http(s) with trailing punctuation, and bare email", () => {
    expect(html("www.x.com")).toBe(`<p><a href="http://www.x.com" ${ext}>www.x.com</a></p>`);
    expect(html("see https://x.com/a).")).toBe(
      `<p>see <a href="https://x.com/a" ${ext}>https://x.com/a</a>).</p>`
    );
    expect(html("me@x.org")).toBe(`<p><a href="mailto:me@x.org" ${ext}>me@x.org</a></p>`);
  });

  test("angle-bracket autolinks, URL and email", () => {
    expect(html("<https://x.com>")).toBe(`<p><a href="https://x.com" ${ext}>https://x.com</a></p>`);
    expect(html("<me@x.org>")).toBe(`<p><a href="mailto:me@x.org" ${ext}>me@x.org</a></p>`);
  });

  test("reference links resolve case-insensitively, first definition wins", () => {
    const defs = '\n\n[Ref  One]: https://x.com "T"\n[ref one]: https://y.com';
    expect(html("[a][ref one] [REF ONE][] [ref   one]" + defs)).toBe(
      `<p><a href="https://x.com" ${ext} title="T">a</a> ` +
        `<a href="https://x.com" ${ext} title="T">REF ONE</a> ` +
        `<a href="https://x.com" ${ext} title="T">ref   one</a></p>`
    );
    expect(html("> [a]\n\n- [a]: https://z.com")).toBe(
      `<blockquote><p><a href="https://z.com" ${ext}>a</a></p></blockquote><ul><li></li></ul>`
    );
  });

  test("an unresolved reference is its literal text", () => {
    expect(html("[a] [b][c] [d][] [*e*]")).toBe("<p>[a] [b][c] [d][] [<em>e</em>]</p>");
    expect(html("- [ ]")).toBe("<ul><li>[ ]</li></ul>");
    expect(html("[a][b\\*]")).toBe("<p>[a][b*]</p>");
  });

  test("an autolink inside unresolved brackets is still a link", () => {
    expect(html("[see https://x.com]")).toBe(
      `<p>[see <a href="https://x.com" ${ext}>https://x.com</a>]</p>`
    );
  });

  test("refused links show their text with the destination as a tooltip", () => {
    expect(html("[x](javascript:alert(1))")).toBe(
      '<p><span class="md-link-blocked" title="javascript:alert(1)">x</span></p>'
    );
    expect(html("[x](java&#115;cript:1)")).toBe(
      '<p><span class="md-link-blocked" title="javascript:1">x</span></p>'
    );
    expect(html("<javascript:alert(1)>")).toBe(
      '<p><span class="md-link-blocked" title="javascript:alert(1)">javascript:alert(1)</span></p>'
    );
    expect(html("[x](./a.md)")).toBe(
      '<p><span class="md-link-blocked" title="./a.md">x</span></p>'
    );
  });

  test("no unsafe destination becomes a link anywhere", () => {
    const bad = [
      "[x](javascript:alert(1))",
      "[x](java&#115;cript:1)",
      "[x](JaVaScRiPt:1)",
      "[x](<javascript:1>)",
      "[x](java\\script:1)",
      "<javascript:alert(1)>",
      "<data:text/html,x>",
      "[x](data:text/html,<script>alert(1)</script>)",
      "[x](vbscript:1)",
      "[x](file:///etc/passwd)",
      "[x](//evil.example)",
      "[x](https:evil.example)",
    ];
    const refs = [
      "[x][r]\n\n[r]: javascript:1",
      "[r]\n\n[r]: <javascript:1>",
      "[x][]\n\n[x]: data:,1",
    ];
    for (const s of [...bad, ...refs]) {
      expect(hasLink(s)).toBe(false);
      const one = s.split("\n")[0];
      const rest = s.slice(one.length);
      expect(hasLink(`| h |\n|---|\n| ${one} |${rest}`)).toBe(false);
      expect(hasLink(`- ${one}${rest}`)).toBe(false);
      expect(hasLink(`> ${one}${rest}`)).toBe(false);
      expect(hasLink(`# ${one}${rest}`)).toBe(false);
      expect(hasLink(`*${one}*${rest}`)).toBe(false);
    }
  });
});

// ---------- Images ----------

describe("images", () => {
  test("web images load only when images are on", () => {
    expect(html('![a *b*](https://x.com/i.png "T")', true)).toBe(
      '<p><img alt="a b" loading="lazy" referrerpolicy="no-referrer" ' +
        'src="https://x.com/i.png" title="T"></p>'
    );
    expect(html("![a](https://x.com/i.png)")).toBe(
      '<p><a class="md-image-off" href="https://x.com/i.png" ' +
        'rel="noopener noreferrer" target="_blank">a · x.com</a></p>'
    );
    expect(html("![](https://x.com/i.png)")).toBe(
      '<p><a class="md-image-off" href="https://x.com/i.png" ' +
        'rel="noopener noreferrer" target="_blank">x.com</a></p>'
    );
  });

  test("a blocked image's address is decoded once", () => {
    const a = elements("![a](https://x.com/?q=&amp;amp;)").find((e) => e.tag === "a");
    expect(a?.attrs?.href).toBe("https://x.com/?q=&amp;");
  });

  test("a blocked image inside a link is not a second link", () => {
    expect(html("[![a](https://x.com/i.png)](https://y.com)")).toBe(
      '<p><a href="https://y.com" rel="noopener noreferrer" target="_blank">' +
        '<span class="md-image-off">a · x.com</span></a></p>'
    );
  });

  test("data images in the note always show", () => {
    const src = "data:image/png;base64,iVBORw0KGgo=";
    for (const on of [false, true]) {
      const img = elements(`![d](${src})`, on).find((e) => e.tag === "img");
      expect(img?.attrs?.src).toBe(src);
      expect(img?.attrs?.alt).toBe("d");
    }
  });

  test("a URL, www. address or email in the alt text never becomes the source", () => {
    for (const alt of ["see https://x.com/a.png", "www.x.com", "a@b.co"]) {
      const img = elements(`![${alt}](https://y.com/b.png)`, true).find((e) => e.tag === "img");
      expect(img?.attrs?.src).toBe("https://y.com/b.png");
      expect(img?.attrs?.alt).toBe(alt);
      const off = elements(`![${alt}](https://y.com/b.png)`).find((e) => e.tag === "a");
      expect(off?.attrs?.href).toBe("https://y.com/b.png");
    }
  });

  test("reference images resolve", () => {
    expect(html("![a][i]\n\n[i]: https://x.com/i.png", true)).toBe(
      '<p><img alt="a" loading="lazy" referrerpolicy="no-referrer" src="https://x.com/i.png"></p>'
    );
    expect(html("![a][missing]")).toBe("<p>![a][missing]</p>");
  });

  test("an image with an unsafe source is never an img", () => {
    for (const s of [
      "![x](javascript:1)",
      "![x](data:text/html,x)",
      "![x](data:image/svg+xml,<svg/>)",
      "![x](./local.png)",
      "![x][r]\n\n[r]: javascript:1",
    ]) {
      for (const on of [false, true]) {
        const els = elements(s, on);
        expect(els.some((e) => e.tag === "img")).toBe(false);
        expect(els.some((e) => e.tag === "a" && e.attrs?.href)).toBe(false);
      }
    }
    expect(html("![x](javascript:1)", true)).toBe(
      '<p><span class="md-link-blocked" title="javascript:1">x</span></p>'
    );
  });
});

// ---------- Raw HTML and front matter ----------

describe("raw HTML", () => {
  test("blocks are shown as their source, never parsed", () => {
    expect(html("<script>alert(1)</script>")).toBe(
      '<pre class="md-html">&lt;script>alert(1)&lt;/script></pre>'
    );
    expect(html("<div>\n*x*\n</div>")).toBe('<pre class="md-html">&lt;div>\n*x*\n&lt;/div></pre>');
    expect(html("- <div>\n  hi\n  </div>")).toBe(
      '<ul><li><pre class="md-html">&lt;div>\nhi\n&lt;/div></pre></li></ul>'
    );
    expect(html("> <div>\n> x")).toBe(
      '<blockquote><pre class="md-html">&lt;div>\nx</pre></blockquote>'
    );
  });

  test("inline tags are shown as text", () => {
    expect(html("a <img src=x onerror=alert(1)> b")).toBe(
      '<p>a <span class="md-html">&lt;img src=x onerror=alert(1)></span> b</p>'
    );
    expect(elements("<b onclick=x>t</b>").filter((e) => e.tag !== "p" && e.tag !== "span")).toEqual(
      []
    );
  });

  test("comments are left out", () => {
    expect(html("a <!-- hidden --> b\n\n<!-- block -->\n\nc")).toBe("<p>a  b</p><p>c</p>");
  });
});

describe("front matter", () => {
  test("closed by --- it is one muted block", () => {
    const nodes = render("---\ntitle: x\ntags: [a]\n---\n# H");
    expect(toHtmlLike(nodes)).toBe(
      '<pre class="md-front-matter">title: x\ntags: [a]</pre><h1 id="user-content-h">H</h1>'
    );
    expect((nodes[0] as ElementNode).from).toBe(0);
  });

  test("closed by ... it is not front matter", () => {
    expect(html("---\ntitle: x\n...")).toBe("<hr><p>title: x\n...</p>");
  });
});

// ---------- Attributes: the whole model ----------

describe("attributes", () => {
  // Inputs beyond the ones above, so the walk covers each kind of node.
  const extra = [
    "---\na: 1\n---\n# T\n\n- [ ] x\n\n1. a\n\n2. b",
    "| a |\n|:-:|\n| [l](https://x.com) |",
    '[a](#x) [b](https://x.com "t") <me@x.org> ![i](https://x.com/i.png)',
    "![i](https://x.com/i.png) ![d](data:image/gif;base64,R0lGOD==)",
    '<a href="javascript:1" onclick="x">t</a> <svg onload=alert(1)>',
    "```html onload=x\n<script>\n```",
  ];

  const fixed: Record<string, Record<string, (v: string) => boolean>> = {
    a: {
      href: (v) => safeHref(v) !== null && (v.startsWith("#") || /^(https?:\/\/|mailto:)/i.test(v)),
      title: () => true,
      target: (v) => v === "_blank",
      rel: (v) => v === "noopener noreferrer",
      class: (v) => v === "md-image-off",
    },
    img: {
      src: (v) => ["inline", "web"].includes(imageSource(v, true).kind),
      alt: () => true,
      title: () => true,
      loading: (v) => v === "lazy",
      referrerpolicy: (v) => v === "no-referrer",
    },
    ol: { start: (v) => /^\d+$/.test(v) },
    input: {
      type: (v) => v === "checkbox",
      checked: (v) => v === "",
      "aria-label": () => true,
    },
    pre: {
      "data-lang": (v) => v.length > 0 && !/\s/.test(v),
      class: (v) => ["md-html", "md-front-matter"].includes(v),
    },
    div: { class: (v) => ["md-html", "md-front-matter"].includes(v) },
    span: {
      class: (v) => ["md-html", "md-link-blocked", "md-front-matter", "md-image-off"].includes(v),
      title: () => true,
    },
    th: { class: (v) => /^md-align-(left|center|right)$/.test(v) },
    td: { class: (v) => /^md-align-(left|center|right)$/.test(v) },
  };
  for (let h = 1; h <= 6; h++) fixed[`h${h}`] = { id: (v) => v.startsWith(HEADING_PREFIX) };

  /** True when `dest` is written in `source` as a destination: after `(`, `<` or a definition's `:`. */
  function writtenAsDestination(dest: string, source: string): boolean {
    const escaped = dest.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`[(<:]\\s*${escaped}`);
    return re.test(source) || re.test(decodeInline(source));
  }

  /** An autolink's href is its text, or its text with the scheme GFM gives it. */
  const isAutolink = (e: ElementNode, href: string) => {
    const text = textOf(e.children ?? []);
    return [text, `http://${text}`, `mailto:${text}`].includes(href);
  };

  /** Throws on the first attribute outside the allowed set; returns how many it checked. */
  function checkAttributes(nodes: RNode[], source: string): number {
    let count = 0;
    for (const e of walk(nodes)) {
      for (const [name, value] of Object.entries(e.attrs ?? {})) {
        count++;
        if (!fixed[e.tag]?.[name]?.(value)) {
          throw new Error(`<${e.tag} ${name}="${value}"> from ${JSON.stringify(source)}`);
        }
      }
      const href = e.tag === "a" ? e.attrs?.href : undefined;
      if (href !== undefined) {
        const external = !href.startsWith("#");
        expect(e.attrs?.target).toBe(external ? "_blank" : undefined);
        expect(e.attrs?.rel).toBe(external ? "noopener noreferrer" : undefined);
      }
      // The address is the destination written for this link or image, not a URL in its text.
      if (href !== undefined && !isAutolink(e, href) && !writtenAsDestination(href, source)) {
        throw new Error(`href="${href}" is not a written destination in ${JSON.stringify(source)}`);
      }
      const src = e.tag === "img" ? e.attrs?.src : undefined;
      if (src !== undefined && !writtenAsDestination(src, source)) {
        throw new Error(`src="${src}" is not a written destination in ${JSON.stringify(source)}`);
      }
      if (e.task) expect(e.tag).toBe("input");
      // Raw HTML is only ever text.
      if (e.attrs?.class === "md-html") {
        expect((e.children ?? []).every((c) => typeof c === "string")).toBe(true);
      }
    }
    return count;
  }

  test("every attribute is one allowed for its tag, from the allowed source", () => {
    for (const s of extra) for (const on of [false, true]) render(s, on);
    let count = 0;
    for (const { source, nodes } of seen) count += checkAttributes(nodes, source);
    expect(count).toBeGreaterThan(50);
  });

  test("random Markdown never throws nor leaves the allowed set", () => {
    const atoms = [
      "[",
      "]",
      "(",
      ")",
      "<",
      ">",
      "!",
      "*",
      "_",
      "`",
      "~",
      "#",
      "-",
      " ",
      "  ",
      "\n",
      "\n\n",
      "|",
      ":",
      "\\",
      "&amp;",
      "&#106;",
      "&#x3A;",
      "javascript:",
      "https://x.com",
      "www.a.b",
      "a@b.c",
      "x",
      "1.",
      "[ ]",
      "[x]",
      "> ",
      "    ",
      "---",
      "```",
      "<div>",
      "<!--",
      "-->",
      '"',
      "'",
      "data:image/png,",
      "data:text/html,",
      "#h",
      "\t",
      "<a href=",
      "onerror=",
    ];
    let seed = 1;
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let i = 0; i < 3000; i++) {
      let s = "";
      for (let j = 1 + next(30); j > 0; j--) s += atoms[next(atoms.length)];
      checkAttributes(renderMarkdown(s, { images: next(2) === 1 }).nodes, s);
    }
  });
});
