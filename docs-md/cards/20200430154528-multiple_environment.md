---
title: Multiple Environment
aliases:
  - build
  - acceptance
  - production
tags:
  - build
  - prod
  - clj
id: 96e7c4e0-37a8-477a-aaa7-46800c733ed1
---

# Multiple environments

- We can have different class paths for configuration with `clj` and alias
    in `deps.edn` to manage them.
- Proxies: you add in ~.shadow-cljs/config.edn or in the config file

```clojure
{:maven {:proxy {:host "proxy.host.com" :port 8080}}}
```

- **tags**: [clj](../decks/clojure.md) build

## See also (generated)

- [AI Agentic Coding](../decks/ai_agentic_coding.md)
- [CLI Arguments](20200430154352-cli_arguments.md)
- [Clojure](../decks/clojure.md)
- [Materiala](20200503165952-materiala.md)
- [shadow-cljs](20200430154647-shadow_cljs.md) *(similar: 0.88)*
- [Clojure - How to get started](../blog/20210329211501-clojure_how_to_get_started.md) *(similar: 0.87)*
- [Clojure tools.deps](20200514114627-tools_deps.md) *(similar: 0.87)*
- [ClojureCLR](20211020-clojureclr.md) *(similar: 0.86)*
- [Starting Scripting Clojure](202005291001-starting_scripting_clojure.md) *(similar: 0.85)*
