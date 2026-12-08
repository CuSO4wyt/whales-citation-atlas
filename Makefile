PYTHON ?= $(shell command -v python3.11 || command -v python3)
PY := .venv/bin/python

.PHONY: start setup configure-deepseek verify
setup: .venv/.atlas-deps
.venv/.atlas-deps: requirements.txt
	$(PYTHON) -m venv .venv
	$(PY) -m pip install -r requirements.txt
	touch $@
start: setup
	cd web && npm ci && npm run build
	$(PY) -m backend.server
configure-deepseek: setup
	$(PY) -m backend.model_api
verify: setup
	cd web && npm ci && npm run build
	$(PY) scripts/verify_snapshot.py
	$(PY) -m unittest discover -s backend -t .
