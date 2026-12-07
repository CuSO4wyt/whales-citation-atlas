PYTHON ?= python3

.PHONY: start configure-deepseek verify
start:
	cd web && npm ci && npm run build
	$(PYTHON) -m backend.server
configure-deepseek:
	$(PYTHON) -m backend.model_api
verify:
	$(PYTHON) scripts/verify_snapshot.py
	$(PYTHON) -m unittest discover -s backend -t .
