from pathlib import Path
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
APP = Path(__file__).resolve().parent / "app"
WWW = APP / "src" / "main" / "assets" / "www"

if WWW.exists():
    shutil.rmtree(WWW)
WWW.mkdir(parents=True)

for folder in ("offline", "online"):
    shutil.copytree(ROOT / folder, WWW / folder)

offline_page = WWW / "offline" / "mobile.html"
html = offline_page.read_text(encoding="utf-8")
# The phone page contains legacy intro hooks that call a function absent from this build.
# Guard those optional hooks so they cannot abort closeSplash() before the game appears.
html = html.replace("window.__killIntroNow();", 'if (typeof window.__killIntroNow === "function") window.__killIntroNow();')
html = html.replace(
    "if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));",
    "if(!(window.Android && Android.isAndroidApp()) && 'serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));"
)
html = html.replace(
    "if(!window.PokerKlooDesktop?.isDesktop && 'serviceWorker' in navigator)",
    "if(!window.PokerKlooDesktop?.isDesktop && !(window.Android && Android.isAndroidApp()) && 'serviceWorker' in navigator)"
)
# Restore the normal offline entry transition. The mobile offline page calls
# closeSplash() from onSplashClick(), but this function was missing here.
if not re.search(r"\\bfunction\\s+closeSplash\\s*\\(", html):
    marker = "function onSplashClick(e) {"
    close_fn = """function closeSplash() {
  splashVisible = false;
  stopMusic();
  document.getElementById("splash").style.display = "none";
  if (window.Android && Android.setOrient) Android.setOrient(getCfg().orient);
  setTimeout(fitStage, 150);
}
"""
    if marker not in html:
        raise RuntimeError("Could not find offline onSplashClick() insertion point")
    html = html.replace(marker, close_fn + marker, 1)
offline_page.write_text(html, encoding="utf-8")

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
  splash.onclick = null;
  splash.removeAttribute("onclick");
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
      event.preventDefault(); event.stopPropagation(); Android.exitApp();
    });
    splash.appendChild(btn);
  }

  let lastCenterTap = 0;
  splash.addEventListener("click", function (event) {
    if (event.target.closest("#sp-yt, #sp-mute, #sp-gear, #sp-exit-btn, .sp-btn")) {
      lastCenterTap = 0; return;
    }
    event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    const width = window.innerWidth, height = window.innerHeight;
    const x = event.clientX, y = event.clientY;
    const inCenter = x >= width * .25 && x <= width * .75 &&
                     y >= height * .25 && y <= height * .65;
    if (inCenter) {
      const now = Date.now();
      if (now - lastCenterTap <= 360) {
        lastCenterTap = 0; Android.toggleFullscreen();
      } else {
        lastCenterTap = now;
      }
      return;
    }
    lastCenterTap = 0;
    const hint = document.getElementById("splash-hint");
    if (!hint) return;
    const rect = hint.getBoundingClientRect();
    const padding = Math.max(24, height * .055);
    if (y < rect.top - padding || y > rect.bottom + padding) return;
    // Use the page's normal entry routine where available. The offline page in
    // this branch has no closeSplash(), so reproduce its full layout transition.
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
        try { if (typeof buildUI === "function") buildUI(); } catch (_) {}
        try { if (typeof fitStage === "function") fitStage(); } catch (_) {}
        try { if (typeof adjustAllNames === "function") adjustAllNames(); } catch (_) {}
        try { if (typeof window.dispatchEvent === "function") window.dispatchEvent(new Event("resize")); } catch (_) {}
      }, 180);
    }
    try { if (typeof window.dispatchEvent === "function") window.dispatchEvent(new Event("resize")); } catch (_) {}
  }, true);
})();
</script>
"""

ANDROID_TEXT_SCALE_STYLE = """<style id="poker-kloo-android-text-scale">
html, body, html *, body * { -webkit-text-size-adjust: none !important; text-size-adjust: none !important; }
</style>"""

for folder in ("offline", "online"):
    page = WWW / folder / "mobile.html"
    source = page.read_text(encoding="utf-8")
    # Keep the user's speaker preference in a dedicated shared WebView key.
    # This avoids mode-specific defaults overwriting the selected speaker state.
    source = source.replace(
        'function getCfg() {',
        'function getCfg() {'
    )
    source = source.replace(
        'function setCfg(patch) { const c = Object.assign(getCfg(), patch); localStorage.setItem("poker_cfg", JSON.stringify(c)); return c; }',
        'function setCfg(patch) { const c = Object.assign(getCfg(), patch); if (Object.prototype.hasOwnProperty.call(patch, "muted")) localStorage.setItem("poker_phone_muted", c.muted ? "1" : "0"); localStorage.setItem("poker_cfg", JSON.stringify(c)); return c; }'
    )
    source = source.replace(
        'try { return Object.assign({muted:false, theme:"light", orient:"portrait", autoStep:false, keySound:false}, JSON.parse(localStorage.getItem("poker_cfg")||"{}")); }',
        'try { const c = Object.assign({muted:false, theme:"light", orient:"portrait", autoStep:false, keySound:false}, JSON.parse(localStorage.getItem("poker_cfg")||"{}")); const m = localStorage.getItem("poker_phone_muted"); if (m !== null) c.muted = m === "1"; return c; }'
    )
    source = source.replace(
        'try { return Object.assign({muted:true, theme:"light", orient:"portrait", autoStep:false, keySound:false}, JSON.parse(localStorage.getItem("poker_cfg")||"{}")); }',
        'try { const c = Object.assign({muted:true, theme:"light", orient:"portrait", autoStep:false, keySound:false}, JSON.parse(localStorage.getItem("poker_cfg")||"{}")); const m = localStorage.getItem("poker_phone_muted"); if (m !== null) c.muted = m === "1"; return c; }'
    )
    source = source.replace("setCfg({muted:true,keySound:false});", "setCfg({keySound:false});")
    # If Android blocks autoplay, the game correctly switches to muted mode;
    # refresh the splash speaker icon at the same time as the saved setting.
    audio_fallback = 'setCfg({muted:true}); if(typeof syncSettingsUI==="function") syncSettingsUI();'
    if audio_fallback in source:
        source = source.replace(
            audio_fallback,
            audio_fallback + ' if(typeof updateSplashUI==="function") updateSplashUI();',
            1
        )
    if "poker-kloo-android-text-scale" not in source:
        source = source.replace("</head>", ANDROID_TEXT_SCALE_STYLE + "\n</head>")
    if 'id="poker-kloo-android-splash"' not in source:
        source = source.replace("</body>", ANDROID_SPLASH_SCRIPT + "\n</body>")
    page.write_text(source, encoding="utf-8")

print(f"Prepared bundled game assets in {WWW}")
