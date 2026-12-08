---
title: Life In Dynamic Typing
aliases:
  - life-dynamic-type
tags:
  - dynamic_typing
  - test
  - clj
  - david_nolen
  - cljs
id: bca207fc-25d3-45ff-a05f-8da06210c660
---

# Life In Dynamic Typing

- **tags**: [Clojure](../decks/clojure.md)

In dynamic typed language, assertions are used often to check assumption of
your input data. In Clojure the `:pre` and `:post` conditions can be used
effectively to fill this purpose.

```clojure
(defn f [x]
  {:pre [(integer? x)]
   :post string?}
  (str x))
```

`{:elide-asserts true}` in production build compiler options to remove `:pre`
and `:post` assertions in your code.

## Source

- http://swannodette.github.io/2015/01/09/life-with-dynamic-typing/

## See also (generated)

- [Clojure](../decks/clojure.md) *(similarity: 0.88)*
- [David Nolen](20200430141609-david_nolen.md)
- [shadow-cljs](20200430154647-shadow_cljs.md)
- [Clojure Functional Programming Principles](20200524185034-clojure_functional_programming_principles.md) *(similar: 0.89)*
- [Why Clojure?](20200504204808-why_clojure.md) *(similar: 0.89)*
- [Specs](20200430235013-specs.md) *(similar: 0.89)*
- [Mastering Clojure Macro](20200430155438-mastering_clojure_macro.md) *(similar: 0.89)*
