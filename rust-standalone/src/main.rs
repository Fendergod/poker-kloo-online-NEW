#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use directories::ProjectDirs;
use include_dir::{include_dir, Dir};
use percent_encoding::percent_decode_str;
use std::{
    fs,
    path::{Component, Path},
    thread,
};
use tiny_http::{Header, Method, Request, Response, Server};
use url::Url;
use winit::{
    application::ApplicationHandler,
    dpi::LogicalSize,
    event::WindowEvent,
    event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy},
    window::{Fullscreen, Window, WindowAttributes},
};
use wry::{NewWindowResponse, WebContext, WebView, WebViewBuilder};

#[cfg(target_os = "windows")]
use wry::WebViewBuilderExtWindows;

static OFFLINE: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../offline");
static ONLINE: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../online");

const DESKTOP_SCRIPT: &str = r##"<style id="poker-kloo-desktop-splash-style">
html.poker-kloo-desktop #sp-fs-btn {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#sp-exit-btn {
  position: absolute;
  top: 2.2%;
  right: 2.5%;
  width: clamp(42px, 6vh, 60px);
  height: clamp(42px, 6vh, 60px);
  padding: 0;
  appearance: none;
  background: rgba(15,15,15,0.78);
  border: 2.5px solid rgba(245,215,127,0.88);
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 950;
}
</style>
<script id="poker-kloo-desktop-splash-controls">
(function () {
  const desktop = window.PokerKlooDesktop;
  const splash = document.getElementById("splash");
  if (!desktop || !desktop.isDesktop || !splash) return;

  document.documentElement.classList.add("poker-kloo-desktop");
  splash.onclick = null;
  splash.removeAttribute("onclick");
  document.getElementById("sp-fs-btn")?.remove();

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
      desktop.exitApp();
    });
    splash.appendChild(btn);
  }

  let lastCenterTap = 0;
  splash.addEventListener("click", function (event) {
    if (event.target.closest("#sp-yt, #sp-mute, #sp-gear, #sp-exit-btn, .sp-btn")) {
      lastCenterTap = 0;
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const width = window.innerWidth;
    const height = window.innerHeight;
    const x = event.clientX;
    const y = event.clientY;
    const inCenter = x >= width * 0.25 && x <= width * 0.75 &&
                     y >= height * 0.25 && y <= height * 0.65;
    if (inCenter) {
      const now = Date.now();
      if (now - lastCenterTap <= 360) {
        lastCenterTap = 0;
        desktop.toggleFullscreen();
      } else {
        lastCenterTap = now;
      }
      return;
    }

    lastCenterTap = 0;
    const hint = document.getElementById("splash-hint");
    if (!hint) return;
    const rect = hint.getBoundingClientRect();
    const padding = Math.max(24, height * 0.055);
    const inEntryBand = y >= rect.top - padding && y <= rect.bottom + padding;
    if (!inEntryBand) return;

    if (location.pathname.indexOf("/online/") !== -1) {
      if (typeof window.openLobby === "function") window.openLobby();
      else if (typeof window.closeSplash === "function") window.closeSplash();
    } else if (typeof window.closeSplash === "function") {
      window.closeSplash();
    }
  }, true);
})();
</script>"##;

const BRIDGE_SCRIPT: &str = r#"
(() => {
  const send = (message) => {
    try { window.ipc.postMessage(message); } catch (_) {}
  };
  Object.defineProperty(window, "PokerKlooDesktop", {
    configurable: false,
    value: Object.freeze({
      isDesktop: true,
      toggleFullscreen() { send("toggle-fullscreen"); },
      exitApp() { send("exit-app"); }
    })
  });
  Object.defineProperty(window, "Android", {
    configurable: false,
    value: Object.freeze({
      openUrl(url) { send("open-external:" + String(url)); },
      exitApp() {},
      setOrient() {}
    })
  });
})();
"#;

#[derive(Debug)]
enum UserEvent {
    ToggleFullscreen,
    Exit,
    ShowWindow,
    OpenExternal(String),
}

struct App {
    origin: String,
    window: Option<Window>,
    webview: Option<WebView>,
    web_context: Option<WebContext>,
    fullscreen: bool,
    proxy: EventLoopProxy<UserEvent>,
}

impl ApplicationHandler<UserEvent> for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }

        let attrs: WindowAttributes = Window::default_attributes()
            .with_title("Покер Онлайн")
            .with_visible(false)
            .with_inner_size(LogicalSize::new(1440.0, 900.0))
            .with_min_inner_size(LogicalSize::new(960.0, 640.0));

        let window = event_loop
            .create_window(attrs)
            .expect("failed to create Poker KLOO window");

        window.set_fullscreen(Some(Fullscreen::Borderless(None)));

        let proxy = self.proxy.clone();
        let origin_for_navigation = self.origin.clone();

        let mut builder = WebViewBuilder::new_with_web_context(
            self.web_context.as_mut().expect("WebView context missing"),
        )
        .with_url(&format!("{}/offline/tablet.html?v=59", self.origin))
        .with_background_color((0, 0, 0, 255))
        .with_on_page_load_handler({
            let proxy = self.proxy.clone();
            move |event, _url| {
                if matches!(event, wry::PageLoadEvent::Finished) {
                    let _ = proxy.send_event(UserEvent::ShowWindow);
                }
            }
        })
        .with_initialization_script(BRIDGE_SCRIPT)
        .with_ipc_handler(move |request| {
            let message = request.body();
            match message.as_str() {
                "toggle-fullscreen" => {
                    let _ = proxy.send_event(UserEvent::ToggleFullscreen);
                }
                "exit-app" => {
                    let _ = proxy.send_event(UserEvent::Exit);
                }
                _ => {
                    if let Some(raw_url) = message.strip_prefix("open-external:") {
                        if is_https_url(raw_url) {
                            let _ = proxy.send_event(UserEvent::OpenExternal(raw_url.to_string()));
                        }
                    }
                }
            }
        })
        .with_navigation_handler(move |raw_url| {
            if raw_url.starts_with(&origin_for_navigation) {
                return true;
            }
            if is_https_url(&raw_url) {
                let _ = webbrowser::open(&raw_url);
            }
            false
        })
        .with_new_window_req_handler(move |raw_url, _features| {
            if is_https_url(&raw_url) {
                let _ = webbrowser::open(&raw_url);
            }
            NewWindowResponse::Deny
        })
        .with_clipboard(true);

        #[cfg(target_os = "windows")]
        {
            builder = builder
                .with_browser_accelerator_keys(false)
                .with_default_context_menus(false);
        }

        let webview = builder
            .build(&window)
            .expect("failed to create Poker KLOO WebView");

        self.window = Some(window);
        self.webview = Some(webview);
    }

    fn user_event(&mut self, event_loop: &ActiveEventLoop, event: UserEvent) {
        match event {
            UserEvent::ToggleFullscreen => {
                self.fullscreen = !self.fullscreen;
                if let Some(window) = &self.window {
                    let mode = if self.fullscreen {
                        Some(Fullscreen::Borderless(None))
                    } else {
                        None
                    };
                    window.set_fullscreen(mode);
                }
            }
            UserEvent::Exit => event_loop.exit(),
            UserEvent::ShowWindow => {
                if let Some(window) = &self.window {
                    window.set_visible(true);
                    window.focus_window();
                }
            }
            UserEvent::OpenExternal(url) => {
                if is_https_url(&url) {
                    let _ = webbrowser::open(&url);
                }
            }
        }
    }

    fn window_event(
        &mut self,
        event_loop: &ActiveEventLoop,
        _window_id: winit::window::WindowId,
        event: WindowEvent,
    ) {
        if matches!(event, WindowEvent::CloseRequested) {
            event_loop.exit();
        }
    }
}

fn is_https_url(raw: &str) -> bool {
    Url::parse(raw)
        .map(|url| url.scheme() == "https")
        .unwrap_or(false)
}

fn app_data_dir() -> Result<std::path::PathBuf, Box<dyn std::error::Error + Send + Sync>> {
    let project = ProjectDirs::from("com", "fendergod", "PokerKlooRust")
        .ok_or_else(|| std::io::Error::other("unable to locate Windows application data directory"))?;
    let path = project.data_local_dir().to_path_buf();
    fs::create_dir_all(&path)?;
    Ok(path)
}

fn start_local_server(
    data_dir: &Path,
) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let port_file = data_dir.join("server-port.txt");
    let preferred_port = fs::read_to_string(&port_file)
        .ok()
        .and_then(|value| value.trim().parse::<u16>().ok());

    let server = match preferred_port {
        Some(port) => match Server::http(format!("127.0.0.1:{port}")) {
            Ok(server) => server,
            Err(_) => Server::http("127.0.0.1:0")?,
        },
        None => Server::http("127.0.0.1:0")?,
    };

    let address = server
        .server_addr()
        .to_ip()
        .ok_or_else(|| std::io::Error::other("local server did not bind to an IP address"))?;
    fs::write(port_file, address.port().to_string())?;

    thread::spawn(move || {
        for request in server.incoming_requests() {
            handle_request(request);
        }
    });

    Ok(format!("http://127.0.0.1:{}", address.port()))
}

fn handle_request(request: Request) {
    if request.method() != &Method::Get && request.method() != &Method::Head {
        let response = Response::from_string("Method not allowed").with_status_code(405);
        let _ = request.respond(response);
        return;
    }

    let parsed = match Url::parse(&format!("http://127.0.0.1{}", request.url())) {
        Ok(url) => url,
        Err(_) => {
            let _ = request.respond(Response::from_string("Bad request").with_status_code(400));
            return;
        }
    };

    let decoded = percent_decode_str(parsed.path()).decode_utf8_lossy().to_string();
    let route = if decoded == "/" {
        "/offline/index.html".to_string()
    } else {
        decoded
    };

    if route.contains('\\')
        || Path::new(&route)
            .components()
            .any(|part| matches!(part, Component::ParentDir))
    {
        let _ = request.respond(Response::from_string("Forbidden").with_status_code(403));
        return;
    }

    let Some((bytes, content_type)) = embedded_asset(&route) else {
        let _ = request.respond(Response::from_string("Not found").with_status_code(404));
        return;
    };

    let mut body = bytes.to_vec();
    let is_tablet_page =
        route == "/offline/tablet.html" || route == "/online/tablet.html";

    if is_tablet_page {
        let mut html = String::from_utf8_lossy(bytes).into_owned();
        if !html.contains("id=\"poker-kloo-desktop-fullscreen\"") {
            if html.contains("</body>") {
                html = html.replace("</body>", &format!("{DESKTOP_SCRIPT}</body>"));
            } else {
                html.push_str(DESKTOP_SCRIPT);
            }
        }
        body = html.into_bytes();
    }

    let is_head = request.method() == &Method::Head;
    let payload = if is_head { Vec::new() } else { body };
    let mut response = Response::from_data(payload).with_status_code(200);
    if let Ok(header) = Header::from_bytes(&b"Content-Type"[..], content_type.as_bytes()) {
        response.add_header(header);
    }
    if let Ok(header) = Header::from_bytes(&b"Cache-Control"[..], &b"no-store"[..]) {
        response.add_header(header);
    }
    if let Ok(header) = Header::from_bytes(&b"X-Content-Type-Options"[..], &b"nosniff"[..]) {
        response.add_header(header);
    }
    let _ = request.respond(response);
}

fn embedded_asset(route: &str) -> Option<(&'static [u8], String)> {
    if let Some(relative) = route.strip_prefix("/offline/") {
        return OFFLINE
            .get_file(relative)
            .map(|file| (file.contents(), mime_type(relative)));
    }
    if let Some(relative) = route.strip_prefix("/online/") {
        return ONLINE
            .get_file(relative)
            .map(|file| (file.contents(), mime_type(relative)));
    }

    let bytes: &'static [u8] = match route {
        "/icon-512.png" => include_bytes!("../../icon-512.png"),
        "/manifest.json" => include_bytes!("../../manifest.json"),
        "/pisa.mp3" => include_bytes!("../../pisa.mp3"),
        "/super.png" => include_bytes!("../../super.png"),
        "/dice.ico" => include_bytes!("../../dice.ico"),
        _ => return None,
    };
    Some((bytes, mime_type(route)))
}

fn mime_type(path: &str) -> String {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let value = mime.essence_str();
    if value.starts_with("text/")
        || value == "application/javascript"
        || value == "application/json"
    {
        format!("{value}; charset=utf-8")
    } else {
        value.to_string()
    }
}

fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let data_dir = app_data_dir()?;

    // Clear only WebView2 service-worker and Cache Storage data. Keep localStorage,
    // where the game stores settings, saved slots, leaders and autosaves.
    let webview_data = data_dir.join("WebView2/EBWebView/Default");
    for relative in ["Service Worker", "CacheStorage"] {
        let path = webview_data.join(relative);
        if path.exists() {
            let _ = fs::remove_dir_all(path);
        }
    }

    let origin = start_local_server(&data_dir)?;
    let web_context = WebContext::new(Some(data_dir.join("WebView2")));
    let event_loop = EventLoop::<UserEvent>::with_user_event().build()?;
    event_loop.set_control_flow(ControlFlow::Wait);

    let mut app = App {
        origin,
        window: None,
        webview: None,
        web_context: Some(web_context),
        fullscreen: true,
        proxy: event_loop.create_proxy(),
    };

    event_loop.run_app(&mut app)?;
    Ok(())
}
