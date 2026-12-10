fn main() {
    println!("cargo:rerun-if-env-changed=SARUE_GOOGLE_DESKTOP_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=SARUE_GOOGLE_DESKTOP_CLIENT_SECRET");
    println!("cargo:rerun-if-env-changed=SARUE_GOOGLE_ANDROID_CLIENT_ID");

    let target = std::env::var("TARGET").unwrap_or_default();
    if target.contains("android") {
        println!("cargo:rustc-link-arg=-Wl,-z,max-page-size=16384");
        println!("cargo:rustc-link-arg=-Wl,-z,common-page-size=16384");
    }

    tauri_build::build()
}
