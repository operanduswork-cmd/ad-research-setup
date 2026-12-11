"""Run every test_*.py in remaker/tests without pytest (not installed in the venv)."""
import importlib
import inspect
import sys
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
ok = fail = 0
for f in sorted(Path(__file__).parent.glob("test_*.py")):
    mod = importlib.import_module(f"remaker.tests.{f.stem}")
    for name, fn in inspect.getmembers(mod, inspect.isfunction):
        if (name.startswith("test_") or name == "test") and fn.__module__ == mod.__name__:
            try:
                fn()
                ok += 1
            except Exception:
                fail += 1
                print(f"FAIL {f.stem}.{name}")
                traceback.print_exc()
print(f"{ok} passed, {fail} failed")
sys.exit(1 if fail else 0)
