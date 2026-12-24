from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
APP = Path(__file__).resolve().parent / "app"
WWW = APP / "src" / "main" / "assets" / "www"

if WWW.exists():
    shutil.rmtree(WWW)
WWW.mkdir(parents=True)

# Bundle the current phone pages from the main project unchanged, apart from
# Android-only splash controls and disabling the web service worker in WebView.
for folder in ("offline", "online"):
    shutil.copytree(ROOT / folder, WWW / folder)

# Tic-tac-toe in offline/mobile.html resolves ../super.png and ../pisa.mp3.
# Put both files at the www root so those relative URLs resolve inside WebView.
for filename in ("super.png", "pisa.mp3"):
    source = ROOT / filename
    if not source.is_file():
        raise RuntimeError(f"Required tic-tac-toe asset is missing: {source}")
    shutil.copy2(source, WWW / filename)

# The splash intro tracks are already referenced within each mode folder.
for folder in ("offline", "online"):
    intro = WWW / folder / "intro.mp3"
    if not intro.is_file():
        raise RuntimeError(f"Required intro track is missing: {intro}")

offline_page = WWW / "offline" / "mobile.html"
offline_source = offline_page.read_text(encoding="utf-8")
if "../super.png" not in offline_source or "../pisa.mp3" not in offline_source:
    raise RuntimeError("Offline phone page no longer contains the expected tic-tac-toe media paths")

icon_dir = APP / "src" / "main" / "res" / "drawable-nodpi"
icon_dir.mkdir(parents=True, exist_ok=True)
shutil.copy2(ROOT / "icon-512.png", icon_dir / "app_icon.png")

ANDROID_SPLASH_SCRIPT = r"""
<script id="poker-kloo-android-splash">
(function () {
  if (!window.Android || !Android.isAndroidApp || !Android.isAndroidApp()) return;
  const splash = document.getElementById("splash");
  if (!splash) return;
  document.documentElement.classList.add("poker-kloo-android");
  // The online page has inline click, touchend and pointerup handlers on the
  // entire splash. Remove all of them; otherwise any tap (including the exit
  // button and fullscreen double-tap) also opens the online player form.
  splash.onclick = null;
  splash.removeAttribute("onclick");
  splash.removeAttribute("ontouchend");
  splash.removeAttribute("onpointerup");
  document.getElementById("sp-fs-btn")?.remove();

  const style = document.createElement("style");
  style.textContent = '#sp-fs-btn{display:none!important}#sp-exit-btn{position:absolute;top:2.2%;right:2.5%;width:clamp(42px,6vh,60px);height:clamp(42px,6vh,60px);padding:0;appearance:none;background:rgba(15,15,15,.78);border:2.5px solid rgba(245,215,127,.88);border-radius:12px;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:980}';
  document.head.appendChild(style);

  if (!document.getElementById("sp-exit-btn")) {
    const btn = document.createElement("button");
    btn.id = "sp-exit-btn";
    btn.type = "button";
    btn.setAttribute("aria-label", "Выход из игры");
    btn.title = "Выход";
    btn.innerHTML = '<svg width="62%" height="62%" viewBox="0 0 24 24" fill="none" stroke="#F5D77F" stroke-width="2.4" stroke-linecap="round"><path d="M6 6L18 18M18 6L6 18"/></svg>';
    btn.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      Android.exitApp();
    });
    splash.appendChild(btn);
  }

  let lastCenterTap = 0;
  splash.addEventListener("click", function (event) {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    const isControl = path.some(node =>
      node && node.nodeType === 1 &&
      (node.matches("#sp-yt, #sp-mute, #sp-gear, #sp-exit-btn, .sp-btn") ||
       node.closest("#sp-yt, #sp-mute, #sp-gear, #sp-exit-btn, .sp-btn"))
    );
    if (isControl) {
      lastCenterTap = 0;
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const x = event.clientX, y = event.clientY;
    const hint = document.getElementById("splash-hint");

    // Entry is permitted only very close to the actual rendered letters,
    // not anywhere across the full-width hint container.
    if (hint) {
      const range = document.createRange();
      range.selectNodeContents(hint);
      const textRects = Array.from(range.getClientRects());
      const hitHint = textRects.some(rect =>
        x >= rect.left - 10 && x <= rect.right + 10 &&
        y >= rect.top - 8 && y <= rect.bottom + 8
      );
      if (hitHint) {
        lastCenterTap = 0;
        if (/\/online\//.test(location.pathname) && typeof window.openLobby === "function") {
          window.openLobby();
          return;
        }
        if (typeof window.__killIntroNow === "function") window.__killIntroNow();
        if (typeof closeSplash === "function") {
          closeSplash();
        } else {
          try { if (typeof stopMusic === "function") stopMusic(); } catch (_) {}
          try { splashVisible = false; } catch (_) {}
          splash.style.display = "none";
          try {
            if (typeof getCfg === "function" && Android.setOrient) Android.setOrient(getCfg().orient);
          } catch (_) {}
          setTimeout(function () {
            try {
              const stage = document.getElementById("stage");
              if (stage) { stage.style.display = "flex"; stage.style.visibility = "visible"; }
            } catch (_) {}
            try { if (typeof fitStage === "function") fitStage(); } catch (_) {}
            try { if (typeof adjustAllNames === "function") adjustAllNames(); } catch (_) {}
            try { window.dispatchEvent(new Event("resize")); } catch (_) {}
          }, 180);
        }
        return;
      }
    }

    // Double-tap in the central splash area toggles native immersive mode.
    const width = window.innerWidth, height = window.innerHeight;
    const inCenter = x >= width * .25 && x <= width * .75 &&
                     y >= height * .25 && y <= height * .65;
    if (!inCenter) {
      lastCenterTap = 0;
      return;
    }
    const now = Date.now();
    if (now - lastCenterTap <= 360) {
      lastCenterTap = 0;
      Android.toggleFullscreen();
    } else {
      lastCenterTap = now;
    }
  }, true);
})();
</script>
"""

for folder in ("offline", "online"):
    page = WWW / folder / "mobile.html"
    source = page.read_text(encoding="utf-8")

    # A service worker can keep an older page cached and interfere with the
    # offline/online page switch. Keep it for browser use, but skip it in APK.
    source = source.replace(
        "if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));",
        "if(!(window.Android && Android.isAndroidApp()) && 'serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));"
    )
    source = source.replace(
        "if(!window.PokerKlooDesktop?.isDesktop && 'serviceWorker' in navigator)",
        "if(!window.PokerKlooDesktop?.isDesktop && !(window.Android && Android.isAndroidApp()) && 'serviceWorker' in navigator)"
    )

    if 'id="poker-kloo-android-splash"' not in source:
        if "</body>" not in source:
            raise RuntimeError(f"Could not find </body> in {page}")
        source = source.replace("</body>", ANDROID_SPLASH_SCRIPT + "\n</body>", 1)

    page.write_text(source, encoding="utf-8")

print(f"Prepared phone APK assets in {WWW}")
