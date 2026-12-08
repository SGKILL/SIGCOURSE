SHELL := /bin/bash
.DEFAULT_GOAL := help

# Config local para builds locales (no se versiona).
-include .env

VERSION ?= $(shell cat VERSION 2>/dev/null || echo 0.1.0-dev)
LDFLAGS := -X github.com/sigkill/sigcourse/internal/buildinfo.Version=$(VERSION)
ifneq ($(strip $(SUPABASE_URL)),)
LDFLAGS += -X github.com/sigkill/sigcourse/internal/buildinfo.SupabaseURL=$(SUPABASE_URL)
endif
ifneq ($(strip $(SUPABASE_ANON_KEY)),)
LDFLAGS += -X github.com/sigkill/sigcourse/internal/buildinfo.SupabaseAnonKey=$(SUPABASE_ANON_KEY)
endif

GO := go
NPM := npm --prefix frontend
WAILS3 := $(HOME)/go/bin/wails3
GOBIN := $(shell $(GO) env GOPATH)/bin
STATICCHECK := $(GOBIN)/staticcheck
GOVULNCHECK := $(GOBIN)/govulncheck
GOLANGCI_LINT := $(GOBIN)/golangci-lint

.PHONY: help deps-frontend deps-go fmt fmt-check vet staticcheck lint-go lint-ts typecheck test-go test-frontend vuln-go audit-frontend check dev build release totp sbom secrets-check secrets-check-repo rls-check clean

help:
	@echo "Targets: deps-frontend deps-go fmt fmt-check vet staticcheck lint-go lint-ts typecheck test-go test-frontend vuln-go audit-frontend check dev build release totp sbom secrets-check secrets-check-repo rls-check"

deps-frontend:
	$(NPM) ci

deps-go:
	$(GO) mod download

fmt:
	$(GO) fmt ./...

fmt-check:
	@test -z "$$(gofmt -l $$(find . -name '*.go' -not -path './frontend/*'))" || (echo 'gofmt needed:'; gofmt -l $$(find . -name '*.go' -not -path './frontend/*'); exit 1)

vet:
	$(GO) vet ./...

staticcheck:
	@test -x $(STATICCHECK) || ($(GO) install honnef.co/go/tools/cmd/staticcheck@latest)
	$(STATICCHECK) ./...

lint-go:
	@test -x $(GOLANGCI_LINT) || ($(GO) install github.com/golangci/golangci-lint/cmd/golangci-lint@latest)
	$(GOLANGCI_LINT) run ./...

lint-ts:
	$(NPM) run lint

typecheck:
	$(NPM) run typecheck

test-go:
	$(GO) test -race ./...

test-frontend:
	$(NPM) run test

vuln-go:
	@test -x $(GOVULNCHECK) || ($(GO) install golang.org/x/vuln/cmd/govulncheck@latest)
	$(GOVULNCHECK) ./...

audit-frontend:
	$(NPM) audit --audit-level=high

check: fmt-check vet staticcheck lint-go typecheck lint-ts test-go test-frontend vuln-go audit-frontend rls-check secrets-check-repo
	@echo "make check: OK"

dev:
	$(WAILS3) dev

build:
	$(NPM) run build
	$(GO) build -tags production -ldflags "$(LDFLAGS)" -o bin/sigcourse .

# .deb + AppImage con la config compartida embebida (lee .env local).
release:
	@set -euo pipefail; \
	set -a; [ -f .env ] && . ./.env; set +a; \
	unset SUPABASE_SERVICE_ROLE_KEY; \
	test -n "$$SUPABASE_URL" || (echo "falta SUPABASE_URL en .env"; exit 1); \
	test -n "$$SUPABASE_ANON_KEY" || (echo "falta SUPABASE_ANON_KEY en .env"; exit 1); \
	LDF="-X github.com/sigkill/sigcourse/internal/buildinfo.Version=$(VERSION)"; \
	LDF="$$LDF -X github.com/sigkill/sigcourse/internal/buildinfo.SupabaseURL=$$SUPABASE_URL"; \
	LDF="$$LDF -X github.com/sigkill/sigcourse/internal/buildinfo.SupabaseAnonKey=$$SUPABASE_ANON_KEY"; \
	$(WAILS3) task linux:create:deb APP_LDFLAGS="$$LDF"; \
	$(WAILS3) task linux:create:appimage APP_LDFLAGS="$$LDF"

totp:
	$(GO) run ./cmd/totp

# El binario del cliente no debe contener referencias a la service role key.
secrets-check: build
	@if grep -aqE "service_role|SUPABASE_SERVICE_ROLE_KEY" bin/sigcourse; then \
		echo "secrets-check: FALLO (referencia a service_role en el binario)"; exit 1; \
	fi
	@echo "secrets-check: OK"

# Toda tabla de las migraciones debe tener RLS (y política o ser service-only).
rls-check:
	python3 scripts/check_rls.py

# Ningún secreto real versionado en el repo.
secrets-check-repo:
	bash scripts/check_secrets.sh

# Inventario de dependencias (Go + npm) en formato propio.
sbom:
	mkdir -p dist
	$(GO) list -m -json all | jq -s '[.[] | {ecosystem:"go", name:.Path, version:(.Version // "local")}]' > dist/sbom-go.json
	jq '[.packages | to_entries[] | select(.value.version) | {ecosystem:"npm", name:(.value.name // (.key | split("node_modules/") | last)), version:.value.version}]' frontend/package-lock.json > dist/sbom-npm.json
	jq -n --slurpfile go dist/sbom-go.json --slurpfile npm dist/sbom-npm.json '{schema:"sigcourse-sbom/1", generated_at:(now | todate), components: ($$go[0] + $$npm[0])}' > dist/sbom.json
	@echo "dist/sbom.json: $$(jq '.components | length' dist/sbom.json) componentes"

clean:
	rm -rf bin frontend/dist
