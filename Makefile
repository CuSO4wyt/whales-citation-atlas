.PHONY: start verify
start:
	cd web && npm ci && npm run build
	python3 -m backend.server
verify:
	python3 scripts/verify_snapshot.py
	python3 -m unittest backend.test_harness
