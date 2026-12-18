# blog.faustinus.eu

Project write-ups, built with [Hugo](https://gohugo.io/) into plain static files. A separate
site from the landing page, so it doesn't count toward the landing page's 512KB Club size.

- **No JavaScript** in the browser. Math (KaTeX) and code highlighting (Chroma) are rendered when the site is built.
- **Nothing from third parties.** Inter and JetBrains Mono and the icons are mounted from `../src/`;
  KaTeX's stylesheet and fonts are in `static/katex/`. `scripts/check.sh` fails the build if a page would load
  anything from another host or ship a script.
- **Faustinus brand**: `assets/css/blog.css` (same tokens as `../src/styles.css`, light and dark).
  Big headings use the brand's display face Faustinus Rack. Until the landing page ships it in
  `src/fonts/`, a copy lives in `static/rack/`; from then on `check.sh` fails when the two differ
  (copy the new one over, or drop the copy and point `blog.css` at `/fonts/`).

## Add an entry

1. Make a folder in `content/posts/`, named like the URL you want: `content/posts/graph-db-benchmarks/`.
2. Put an `index.md` in it:

   ```markdown
   ---
   title: "Benchmarking graph databases"
   date: 2026-12-18
   summary: "One or two sentences for the list of entries."
   tags: [graphs, java]
   toc: true        # optional: table of contents from the ## and ### headings
   draft: true      # optional: leave it out (or false) to publish
   ---

   The write-up, in Markdown.
   ```

3. Pictures go into the same folder and are used by file name: `![What it shows](chart.png)`, or
   `{{< figure src="chart.png" alt="What it shows" caption="A caption, *Markdown* works" >}}`.
4. Push to master. CI builds and publishes the image; the cluster serves it.

A single file `content/posts/some-entry.md` works too, when an entry has no pictures.

### Markdown cheatsheet

| Write                                   | Get                                      |
| --------------------------------------- | ---------------------------------------- |
| `$e^{i\pi} + 1 = 0$` or `\(…\)`         | inline math                              |
| `$$ … $$` or `\[ … \]` on their own lines | display math                           |
| ` ```java ` … ` ``` `                   | highlighted code (any [Chroma language](https://gohugo.io/content-management/syntax-highlighting/#languages)) |
| ` ```go {hl_lines=[2,"4-6"]} `          | code with marked lines                   |
| ` ```go {linenos=true} `                | code with line numbers                   |
| `\$5`                                   | a literal dollar sign (a bare `$` starts math) |

Raw HTML in entries is dropped on purpose; a broken formula, a missing picture or a picture from
another server fails the build with the file name in the error.

## Preview

With Docker, from the repository root (no install needed):

```bash
docker run --rm -it -p 1313:1313 --user "$(id -u):$(id -g)" -e HUGO_CACHEDIR=/tmp/hugo_cache \
  -v "$PWD":/project -w /project/blog ghcr.io/gohugoio/hugo:v0.165.0 server --bind 0.0.0.0 --buildDrafts
```

Then open http://localhost:1313. With Hugo installed: `cd blog && hugo server --buildDrafts`.

## Build and deploy

```bash
docker build -f blog/Dockerfile -t landing-blog .   # from the repository root
docker run --rm -p 3000:3000 landing-blog            # http://localhost:3000
```

`.github/workflows/blog.yml` builds and checks the image on every PR that touches the blog, and on master
pushes `ghcr.io/hypercookie/landing-blog:latest` (and `:sha-…`), signed with cosign. The image is the
same busybox static server as the landing page and listens on port 3000. Point `blog.faustinus.eu` at it.

## Updates and CVEs

Dependencies: the Hugo build image and the static server image in `Dockerfile` (Dependabot, daily) and the
Actions in the workflow. KaTeX is not a runtime dependency: Hugo embeds it and runs it only at build time
on our own Markdown; `static/katex/` is only its stylesheet and fonts.

When Hugo updates its embedded KaTeX to 0.17 or later, the class names change and `scripts/check.sh`
fails the build. Then replace `static/katex/` with the matching version's `katex.min.css` (woff2 sources
only) and `fonts/*.woff2` from the `katex` npm package.
