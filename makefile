.PHONY: http
http:
	cd docs && python3 -m http.server 8000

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
	python3 -m unittest discover -s scripts -p "test_*.py" -v
