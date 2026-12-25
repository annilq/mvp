#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

failed=0
while IFS= read -r f; do
  if ! node --check "$f" >/dev/null 2>&1; then
    echo "JS syntax error: $f"
    node --check "$f" || true
    failed=1
  fi
done < <(find miniprogram -name '*.js' -not -path '*/node_modules/*' | sort)
while IFS= read -r f; do
  if ! node --check "$f" >/dev/null 2>&1; then
    echo "JS syntax error: $f"
    node --check "$f" || true
    failed=1
  fi
done < <(find scripts -name '*.mjs' | sort)

# Every page and component must have all four files
for dir in $(find miniprogram/pages miniprogram/components -mindepth 1 -maxdepth 2 -type d | sort); do
  if [ -f "$dir/index.wxml" ] || [ -f "$dir/"*.wxml ]; then
    base=$(basename "$dir")
    for ext in wxml wxss js json; do
      if [ ! -f "$dir/$base.$ext" ] && [ ! -f "$dir/index.$ext" ]; then
        echo "Missing $ext in $dir"
        failed=1
      fi
    done
  fi
done

# WXML tag balance for every template
python3 - <<'PY'
import glob, re, sys
bad = False
for path in sorted(glob.glob('miniprogram/**/*.wxml', recursive=True)):
    s = open(path, encoding='utf-8').read()
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    stack = []
    for m in re.finditer(r'<(/?)([a-zA-Z][\w-]*)([^>]*?)(/?)>', s):
        closing, tag, attrs, selfclose = m.group(1), m.group(2), m.group(3), m.group(4)
        if tag.lower() in ('input', 'image', 'icon', 'import', 'include', 'wxs', 'slot'):
            continue
        if selfclose == '/':
            continue
        if closing:
            if not stack or stack[-1] != tag:
                print(f'WXML tag mismatch in {path}: </{tag}> at {m.start()}')
                bad = True
            else:
                stack.pop()
        else:
            stack.append(tag)
    if stack:
        print(f'WXML unclosed tags in {path}: {stack}')
        bad = True
sys.exit(1 if bad else 0)
PY
failed=$((failed || $?))

if [ "$failed" -ne 0 ]; then
  echo "check failed"
  exit 1
fi
echo "check passed"
