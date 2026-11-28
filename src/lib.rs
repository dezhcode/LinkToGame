use serde::{Deserialize, Serialize};
use serde_json::json;
use url::Url;
use wasm_bindgen::prelude::*;

#[derive(Clone, Deserialize, Serialize)]
struct App {
    id: String,
    name: String,
    url: String,
    icon: String,
}

#[derive(Default, Deserialize, Serialize)]
struct Library {
    apps: Vec<App>,
    #[serde(default)]
    removed: Vec<String>,
}

fn valid_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase()
            }
        })
}

#[wasm_bindgen]
pub fn normalize_url(input: &str) -> Result<String, String> {
    let input = input.trim();
    let url = Url::parse(input).map_err(|_| "لینک کامل را با https:// وارد کن.".to_owned())?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("فقط لینک‌های http یا https بدون نام کاربری و رمز پذیرفته می‌شوند.".to_owned());
    }
    Ok(url.into())
}

fn library(raw: &str) -> Library {
    let mut state = serde_json::from_str::<Library>(raw).unwrap_or_else(|_| Library {
        apps: serde_json::from_str::<Vec<App>>(raw).unwrap_or_default(),
        removed: Vec::new(),
    });
    state
        .apps
        .retain(|app| valid_id(&app.id) && normalize_url(&app.url).is_ok());
    state
}

#[wasm_bindgen]
pub fn read_library(raw: &str) -> String {
    json!(library(raw).apps).to_string()
}

#[wasm_bindgen]
pub fn remove_app(raw: &str, id: &str) -> String {
    let mut state = library(raw);
    let original_count = state.apps.len();
    state.apps.retain(|app| app.id != id);
    if state.apps.len() < original_count && !state.removed.iter().any(|removed| removed == id) {
        state.removed.push(id.to_owned());
    }
    json!(state).to_string()
}

#[wasm_bindgen]
pub fn is_removed(raw: &str, id: &str) -> bool {
    library(raw).removed.iter().any(|removed| removed == id)
}

#[wasm_bindgen]
pub fn save_app(raw: &str, id: &str, name: &str, url: &str, icon: &str) -> Result<String, String> {
    let name = name.trim();
    if !valid_id(id) || name.is_empty() || name.chars().count() > 48 {
        return Err("یک نام بین ۱ تا ۴۸ حرف وارد کن.".to_owned());
    }

    let app = App {
        id: id.to_owned(),
        name: name.to_owned(),
        url: normalize_url(url)?,
        icon: icon.to_owned(),
    };
    let mut state = library(raw);
    if state.removed.iter().any(|removed| removed == id) {
        return Err("این برنامه حذف شده است. لینک را به‌عنوان برنامهٔ جدید اضافه کن.".to_owned());
    }
    if let Some(existing) = state.apps.iter_mut().find(|saved| saved.id == id) {
        *existing = app;
    } else {
        state.apps.insert(0, app);
    }

    Ok(json!(state).to_string())
}

#[wasm_bindgen]
pub fn shortcut_manifest(raw: &str, id: &str, start_url: &str, revision: &str) -> Option<String> {
    let app = library(raw).apps.into_iter().find(|app| app.id == id)?;
    let has_custom_icon = !app.icon.is_empty();
    let icons = [192, 512].map(|size| {
        let src = if has_custom_icon {
            format!("./icons/app-{size}.png?app={id}&v={revision}")
        } else {
            format!("./icons/default-{size}.png")
        };
        json!({ "src": src, "sizes": format!("{size}x{size}"), "type": "image/png" })
    });

    Some(
        json!({
            "id": format!("./play.html?app={id}"),
            "name": app.name,
            "short_name": app.name,
            "start_url": start_url,
            "scope": "./play.html",
            "lang": "fa",
            "dir": "rtl",
            "display": "standalone",
            "display_override": ["fullscreen", "standalone"],
            "background_color": "#0b1210",
            "theme_color": "#0b1210",
            "icons": icons,
        })
        .to_string(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIRST: &str = "00000000-0000-4000-8000-000000000001";
    const SECOND: &str = "00000000-0000-4000-8000-000000000002";

    #[test]
    fn add_and_edit_preserve_the_app_identity() {
        let raw = save_app("[]", FIRST, " بازی اول ", "https://example.com/a", "").unwrap();
        let raw = save_app(&raw, SECOND, "دوم", "https://example.com/b", "").unwrap();
        let raw = save_app(&raw, FIRST, "نام تازه", "https://example.com/c", "icon").unwrap();
        let saved = library(&raw).apps;
        assert_eq!(saved.len(), 2);
        assert_eq!(saved[0].id, SECOND);
        assert_eq!(saved[1].id, FIRST);
        assert_eq!(saved[1].name, "نام تازه");
        assert_eq!(saved[1].url, "https://example.com/c");
        assert_eq!(saved[1].icon, "icon");

        let manifest = shortcut_manifest(&raw, FIRST, "./play.html?app=1#link", "2").unwrap();
        let manifest: serde_json::Value = serde_json::from_str(&manifest).unwrap();
        assert_eq!(manifest["id"], format!("./play.html?app={FIRST}"));
        assert_eq!(manifest["name"], "نام تازه");
        assert_eq!(manifest["icons"][1]["sizes"], "512x512");
        assert_eq!(
            manifest["icons"][1]["src"],
            format!("./icons/app-512.png?app={FIRST}&v=2")
        );
    }

    #[test]
    fn deletion_migrates_the_legacy_list_and_disables_the_old_shortcut() {
        let legacy = json!([
            {"id": FIRST, "name": "اول", "url": "https://example.com/a", "icon": ""},
            {"id": SECOND, "name": "دوم", "url": "https://example.com/b", "icon": ""}
        ])
        .to_string();
        let raw = remove_app(&legacy, FIRST);
        assert_eq!(remove_app(&raw, FIRST), raw);
        assert!(is_removed(&raw, FIRST));
        assert!(!is_removed(&raw, SECOND));
        assert_eq!(library(&raw).apps[0].id, SECOND);
        assert!(shortcut_manifest(&raw, FIRST, "./play.html", "1").is_none());
        assert!(save_app(&raw, FIRST, "اول", "https://example.com/c", "").is_err());
    }

    #[test]
    fn links_allow_only_ordinary_web_navigation() {
        assert_eq!(
            normalize_url(" HTTPS://Example.com ").unwrap(),
            "https://example.com/"
        );
        for url in [
            "javascript:alert(1)",
            "file:///tmp/a",
            "example.com",
            "https://user:secret@example.com",
        ] {
            assert!(normalize_url(url).is_err());
        }
    }
}
