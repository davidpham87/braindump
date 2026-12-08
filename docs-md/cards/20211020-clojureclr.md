---
title: ClojureCLR
date: 2021-10-21
aliases:
  - cljr
tags:
  - clojureclr
  - cljr
  - dotnet
id: 09a8990d-8a5b-47fc-9833-5e73a36c9126
---

# ClojureCLR

## Installing dotnet on ubuntu

Avoid using the snap, use the binarie, because the snap has some issue with require sudo rights to run.

## Starting a socket server

Installing ClojureCLR for the whole system under `~/.dotnet/tools/Clojure.Main`

```bash
dotnet tool install --global Clojure.Main
```

You can write this file under your bin file (expand `~= to your =$HOME`) to launch a socket repl on port 7777

```bash
~/.dotnet/tools/Clojure.Main -e "(clojure.core.server/start-server {:name (str 'clr-repl) :port 7777 :accept 'clojure.core.server/repl}) @(promise)"
```

### Dependencies

You have to set the `CLOJURE_LOAD_PATH` environment variable with the root
path of your dependencies (basically it replace your classpath). The exact
value depends on OS.

## See also (generated)

- [Starting Scripting Clojure](202005291001-starting_scripting_clojure.md) *(similar: 0.86)*
- [Multiple Environment](20200430154528-multiple_environment.md) *(similar: 0.86)*
- [Clojure - How to get started](../blog/20210329211501-clojure_how_to_get_started.md) *(similar: 0.86)*
- [Clojure tools.deps](20200514114627-tools_deps.md) *(similar: 0.85)*
- [shadow-cljs](20200430154647-shadow_cljs.md) *(similar: 0.85)*
