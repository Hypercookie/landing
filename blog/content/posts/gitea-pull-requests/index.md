---
title: "Reviewing Gitea pull requests inside a JetBrains IDE"
slug: gitea-pull-requests
date: 2026-11-30
summary: "A JetBrains plugin for reviewing Gitea pull requests next to the code. Gitea's API can't store a comment on several lines, so the plugin hides the range in the comment itself."
tags: [kotlin, intellij, gitea, mcp]
toc: true
---

JetBrains IDEs come with plugins for reviewing GitHub and GitLab pull requests.
Comments appear under the lines they belong to, and you can answer them with the
whole project open around you. I wanted the same for
[Gitea](https://about.gitea.com/), so I built a plugin for it.

It is called
[Gitea pull requests & MCP](https://plugins.jetbrains.com/plugin/35958-gitea-pull-requests--mcp),
it is free, and the source is [on GitHub](https://github.com/Hypercookie/gitea-plugin).
It lists the pull requests of the open project and shows their commits, checks,
changed files and timeline. If you check out the branch of a pull request, its
review threads appear in the normal editor. You can reply, resolve threads, collect
your own comments and submit them as one review.

The user interface is built on the IntelliJ Platform's own code review components,
so it looks and works much like the GitHub and GitLab plugins. Most of the
surprises came from the other side, Gitea's API.

## A comment on three lines

In Gitea, a review comment belongs to exactly one line. If you want to say
something about lines 3 to 5, the
[API](https://docs.gitea.com/development/api-usage) has no field for it: a new
comment consists of a path, a text, and a line number in the old or new version of
the file. That is still the case in Gitea 28.5.

But the text can hold anything, including an HTML comment, and Gitea doesn't
display those. So the plugin attaches the comment to the last line and writes the
range at the end of the text:

```markdown
These three lines can be one call.

<!--gitea-plugin:lines=3-5-->
```

Someone with the plugin sees lines 3 to 5 highlighted. Someone in the browser sees
an ordinary comment on line 5.

{{< figure src="marker.svg" alt="One stored comment with a hidden range marker, shown two ways: in the browser as a plain comment on line 5, in the IDE as a comment on lines 3 to 5" caption="The same comment in the browser and in the IDE" >}}

The marker has to be a complete HTML comment. If the closing part is missing, Gitea
shows it as text. It also has to survive editing, so the plugin takes it out of the
text field when you edit a comment and puts it back when you save.

### Suggestions

Code suggestions work the same way. The proposed code is a normal
`suggestion` block that everyone can read, and a second marker says how many lines it
replaces, along with a short hash of the original code. Before the plugin applies a
suggestion, it hashes the lines in your file again. If the hash doesn't match,
someone has changed the code in the meantime, and it refuses.

You can also type a `suggestion` block in the browser, without the plugin. It gets an
Apply button in the IDE too, but there is no hash to check, so you have to look for
yourself whether it still fits.

Both features are off by default, and the settings page calls them experimental. If
Gitea adds real fields for this one day, the markers will be obsolete.

## Which line 11?

A comment on line 11 refers to line 11 of the file as it was when the comment was
written. Since then, somebody may have pushed three new lines at the top, and you may
have edits of your own that aren't committed. The plugin compares the two versions,
counts how far the line has moved, and puts the comment there. If the line itself has
changed, the comment stays at that spot, collapsed and marked as outdated.

For this it needs to know which version the 11 belongs to. Gitea sends a `commit_id`
with every review comment, and I took that to be the answer. It isn't. It names the
commit that last changed the line, as `git blame` would. That can be much older than
the review, and in that older version line 11 may have been something else entirely.

{{< figure src="anchor.svg" alt="Three versions of a file. The commented line is line 8 at the commit that last changed it, line 11 when the review was written, and line 14 now. Counting from line 11 of the oldest version leads to the wrong line." caption="An example: the comment says line 11, which is only right for the version in the middle" >}}

So some comments showed up on the wrong line, and nothing marked them as outdated.
The right version is recorded one level up: each review stores the commit it was
written for. Version 1.1.0 uses that.

## The missing files

An early version showed a large pull request without one of its modules. There was no
error. The module simply wasn't in the list of changed files.

Gitea sends long lists in pages, 30 entries at a time by default, even if you never
asked for pages. The plugin made one request, got 30 files and assumed that was all.
Now it keeps asking until there is nothing left.

The timeline of a pull request needs more care, because "nothing left" is harder to
recognize there. Gitea first cuts the timeline into pages and then removes the inline
code comments from each one. After a long review, a page in the middle can be
completely empty. The plugin only stops after four empty pages in a row.

## Letting an assistant review

JetBrains IDEs can act as an MCP server, which means AI assistants can use tools that
the IDE offers them. The plugin can add 20 tools for Gitea. Eleven of them read:
pull requests, files, checks, review threads. The other nine write: they comment,
reply, resolve threads and submit reviews.

All of them are off by default, and there are two switches. The first allows reading,
the second also allows writing. They are separate because an assistant writes with
your Gitea account. It also reads text that other people wrote, and a pull request
description can contain instructions meant for the assistant. Only turn on
the second switch if you are fine with that risk.

There is a way to keep a closer eye on it. An assistant can queue its comments in the
same pending review that you see in the editor. You can then read them next to the
code, delete the bad ones and submit the rest yourself. That is up to the assistant,
though. With writing turned on, it can also submit the review on its own.

## Two builds, six servers

The plugin supports IDE versions from 2025.2 to 2026.3. One file can't cover them
all, because 2026.3 moved the version control code into modules that older IDEs don't
have, and a plugin can't depend on a module that doesn't exist. So each release
consists of two builds. Almost all of the code is shared, and only the parts that
differ live in a folder per IDE version.

Old IDEs cause other problems too. A plugin runs on the Kotlin library that the IDE
ships, and 2025.2 has version 2.2. When I compiled with Kotlin 2.4, the coroutines
broke, and some tests waited forever instead of failing. The compiler is now told to
stick to what 2.2 understands.

Every pull request is tested against six Gitea versions, from 1.24 to 28.4. These are
real servers, started just for the test. JetBrains'
[Plugin Verifier](https://plugins.jetbrains.com/docs/intellij/verifying-plugin-compatibility.html)
also checks the builds against all five IDE versions. Some features depend on the
server: resolving a comment needs Gitea 1.26 and replying to one needs 1.27, so on
older servers those buttons are hidden.

A script looks for new IDE and Gitea versions every Monday and opens a pull request
when it finds one.

### How a release gets out

To release a version, I raise the version number in a pull request and merge it.
GitHub Actions does the rest:

1. It creates the tag and the GitHub release.
2. It waits for my approval. The signing key and the Marketplace token are stored in
   a protected environment, and no job can read them before that.
3. It builds both versions, attaches them to the release, signs them and uploads them
   to JetBrains Marketplace.

The last release took about six minutes from merge to upload. The first commit is
from 24 September, and the first version on the Marketplace, 1.2.3, followed on
10 November.

Most of the code was written with AI tools, and the
[README](https://github.com/Hypercookie/gitea-plugin#ai-disclaimer) says so. That is
one more reason for all these tests.

## Trying it

You need Gitea 1.24 or later and a JetBrains IDE from 2025.2 on.

1. Search for "Gitea pull requests & MCP" under **Settings | Plugins | Marketplace**.
2. Create an access token in Gitea, with read and write access to repositories and
   issues.
3. Add the server and the token under **Settings | Version Control | Gitea**.
4. Open a project that has a remote on that server, and then the **Pull Requests**
   tool window.

The [feature reference](https://github.com/Hypercookie/gitea-plugin/blob/main/docs/features.md)
covers the rest.

## What's missing

- You can't create, merge or close pull requests, and you can't request reviewers or
  change labels.
- Pull requests from forks can't be checked out.
- You can mark files as viewed, but Gitea has no API for that, so the marks stay on
  your computer.
- Gitea sends no reactions along with the comments. The plugin has to ask for them
  one comment at a time.

It is a community plugin and has no connection to the Gitea project. If something
breaks, please [open an issue](https://github.com/Hypercookie/gitea-plugin/issues).
