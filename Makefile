.PHONY: start configure-deepseek verify
start:
	cd web && npm ci && npm run build
	python3 -m backend.server
configure-deepseek:
	python3 -m backend.model_api
verify:
	python3 scripts/verify_snapshot.py
	python3 -m unittest discover -s backend -t .
