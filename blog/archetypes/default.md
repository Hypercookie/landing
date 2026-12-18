---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
date: {{ .Date }}
summary: ""
tags: []
draft: true
---

Write here. Math: $E = mc^2$ inline, or on its own line:

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$

```go
fmt.Println("code fences get highlighted")
```
