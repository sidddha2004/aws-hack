"""Invoke the scheduled refresh handler locally: python scripts/run_refresh.py"""

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
os.environ.setdefault("LOCAL_STORE_PATH", str(Path(tempfile.gettempdir()) / "frostguard-refresh.json"))

import refresh  # noqa: E402

print(refresh.handler())
