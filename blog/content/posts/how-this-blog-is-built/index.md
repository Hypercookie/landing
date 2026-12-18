---
title: "How this blog is built"
date: 2026-12-18
summary: "Markdown in, static HTML out: math and code are rendered when the site is built, so the browser gets no JavaScript and nothing from third parties."
tags: [meta, hugo, homelab]
toc: true
---

This blog is a folder of Markdown files. [Hugo](https://gohugo.io/) turns them into
static HTML, a small container serves the result on the same k3s cluster as the rest of
[faustinus.eu](https://faustinus.eu/), and that is all there is to it.

## What a page costs

Every page loads its HTML, one stylesheet and the fonts the landing page uses
already. There is no JavaScript at all. Pages with math also load KaTeX's stylesheet and
only the glyph fonts the formulas actually use. Nothing comes from another server.

| What           | Where it is rendered | Sent to the browser        |
| -------------- | -------------------- | -------------------------- |
| Markdown       | build                | HTML                       |
| Code           | build (Chroma)       | HTML with token classes    |
| Math           | build (KaTeX)        | HTML + MathML, one CSS file|
| Fonts          | none                 | Inter, JetBrains Mono, Faustinus Rack |

## Math

Formulas are written in LaTeX between dollar signs. Inline, like the cost of a lookup in
a balanced tree, $O(\log n)$, or on their own line:

$$
\mathbb{E}[X] = \sum_{i=1}^{n} x_i \, p(x_i)
\qquad
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

Hugo renders them with an embedded copy of KaTeX while it builds the site, so a broken
formula fails the build instead of showing up broken on the page.

## Code

Fenced code blocks name their language and get highlighted at build time:

```java
public record Edge(String from, String to, double weight) {
    Edge {
        if (weight < 0) throw new IllegalArgumentException("negative weight");
    }
}
```

Lines can be marked, too:

```yaml {hl_lines=[4]}
apiVersion: apps/v1
kind: Deployment
spec:
  replicas: 2
  template:
    spec:
      containers:
        - name: blog
          image: ghcr.io/hypercookie/landing-blog:latest
```

## Pictures

Images sit next to the entry's `index.md` and are referenced by file name:

{{< figure src="pipeline.svg" alt="Markdown goes through Hugo into static HTML, served by a container on k3s" caption="From a Markdown file to a page" >}}

## Writing an entry

Make a folder in `blog/content/posts/`, put an `index.md` in it, and push:

```markdown
---
title: "What I built"
date: 2026-12-18
summary: "One or two sentences for the list of entries."
tags: [project]
---

The write-up, in Markdown.
```
