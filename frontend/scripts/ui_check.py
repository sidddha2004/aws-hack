"""Browser check of the running dev stack using the installed Microsoft Edge.

pip install playwright   (no browser download needed; uses channel="msedge")
python frontend/scripts/ui_check.py [out_dir]
"""

import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://localhost:5173/"
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
OUT.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge", headless=True,
                                args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"])
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    logs = []
    page.on("console", lambda m: logs.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))

    page.goto(URL)
    page.wait_for_function("document.documentElement.dataset.mapDebug", timeout=30000)
    print("map:", page.evaluate("document.documentElement.dataset.mapDebug"))
    page.wait_for_timeout(2500)
    page.screenshot(path=str(OUT / "1-corridor.png"))

    # Plan a 05:30 trip with the labelled fog demo scenario so zones exist.
    page.get_by_label("Demo scenario", exact=False).check()
    page.get_by_role("button", name="Analyse route").click()
    page.wait_for_selector("text=Your trip", timeout=30000)
    page.wait_for_timeout(2500)
    page.screenshot(path=str(OUT / "2-trip.png"))
    print("zones listed:", page.locator("text=/km · you reach it/").count())

    # Drive mode: seek just before the first zone and play.
    page.get_by_role("button", name="Start simulated drive").click()
    page.wait_for_timeout(1500)
    page.get_by_role("button", name="Pause").click()
    page.get_by_label("Position along route").fill("80")
    page.get_by_role("button", name="1×").click()
    page.get_by_role("button", name="Drive", exact=False).first.click()
    try:
        page.wait_for_selector("[role=alert]", timeout=20000)
        print("alert:", page.locator("[role=alert]").inner_text().replace("\n", " | ")[:200])
    except Exception:
        print("alert: none within 20 s")
    page.wait_for_timeout(1500)
    page.screenshot(path=str(OUT / "3-drive-alert.png"))

    # Inject a simulated fog pocket ahead and file a one-tap report.
    page.get_by_role("button", name="Simulate fog ahead").click()
    page.wait_for_selector("text=SIMULATED fog pocket added", timeout=20000)
    page.get_by_role("button", name="Fog here").click()
    page.wait_for_selector("text=/Dense fog reported here/", timeout=20000)
    page.wait_for_timeout(2000)
    page.screenshot(path=str(OUT / "4-drive-inject-report.png"))
    print("hud:", page.locator("text=/Next hazard|In hazard zone/").first.inner_text())

    browser.close()
    errors = [l for l in logs if l.startswith(("error", "pageerror"))]
    print("console errors:", errors[:10] or "none")
