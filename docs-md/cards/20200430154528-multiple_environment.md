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

- [CLI Arguments](20200430154352-cli_arguments.md)
- [Clojure](../decks/clojure.md)
- [Materiala](20200503165952-materiala.md)
