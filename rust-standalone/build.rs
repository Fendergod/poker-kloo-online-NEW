fn main() {
    #[cfg(target_os = "windows")]
    {
        let mut resource = winres::WindowsResource::new();
        resource.set_icon("../dice.ico");
        resource
            .compile()
            .expect("failed to embed Poker KLOO application icon");
    }
}
