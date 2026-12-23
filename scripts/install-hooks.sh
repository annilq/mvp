#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
cat > .git/hooks/pre-commit <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
bash scripts/check.sh
EOF
chmod +x .git/hooks/pre-commit
echo "pre-commit hook installed"
