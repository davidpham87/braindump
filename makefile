.PHONY: http
http:
	cd docs && python3 -m http.server 8000

.PHONY: graph
graph:
	@echo "Serving 3D Knowledge Graph at http://localhost:8000/graph/"
	cd docs && python3 -m http.server 8000

.PHONY: embed
embed:
	.venv/bin/python scripts/embed_documents.py

.PHONY: benchmark
benchmark:
	.venv/bin/python scripts/benchmark_vectors.py

.PHONY: prod
prod:
	python3 scripts/build_prod.py

.PHONY: tags
tags:
	python3 scripts/update_tags.py

.PHONY: clear-tags
clear-tags:
	python3 scripts/update_tags.py --clear

.PHONY: docs
docs: tags
	python3 scripts/convert_to_obsidian.py --verify

.PHONY: docs-only
docs-only:
	python3 scripts/convert_to_obsidian.py --verify

.PHONY: check
check:
	python3 scripts/convert_to_obsidian.py --check

.PHONY: test
test:
	python3 -m unittest discover -s scripts -p "test_scripts.py" -v
	node --test scripts/test_vector_search.mjs
	node --test scripts/test_umap.mjs
	@if [ -x .venv/bin/python ]; then .venv/bin/python -m unittest scripts/test_embeddings.py -v; fi

.PHONY: install-hooks
install-hooks:
	git config core.hooksPath .githooks
	chmod +x .githooks/pre-push
	@echo "Installed git hooks from .githooks/ (set BRAINDUMP_SKIP_HOOK=1 to bypass)."
