package dezhcode.linktogame;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.Map;
import java.util.regex.Pattern;

public final class LauncherActivity extends Activity {
    private static final String HOME_URL = "https://appassets.androidplatform.net/index.html";
    private static final String OPEN_SHORTCUT = "dezhcode.linktogame.OPEN_SHORTCUT";
    private static final String SHORTCUT_ID = "id";
    private static final int SELECT_ICON = 1;
    private static final Pattern ID_PATTERN = Pattern.compile(
        "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
    );
    private static final String HOME_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; "
        + "style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'none'; "
        + "base-uri 'none'; form-action 'none'";

    private WebView home;
    private ShortcutManager shortcuts;
    private ValueCallback<Uri[]> iconResult;
    private String pendingShortcut;
    private boolean homeReady;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        shortcuts = getSystemService(ShortcutManager.class);
        pendingShortcut = state == null ? shortcutId(getIntent()) : state.getString(SHORTCUT_ID);
        home = new WebView(this);
        home.setBackgroundColor(Color.rgb(245, 247, 244));
        home.getSettings().setJavaScriptEnabled(true);
        home.getSettings().setDomStorageEnabled(true);
        home.getSettings().setAllowFileAccess(false);
        home.addJavascriptInterface(new LauncherBridge(), "LinkToGameAndroid");

        home.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return localAsset(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOME_URL.equals(request.getUrl().toString());
            }
        });

        home.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> callback, FileChooserParams params
            ) {
                if (iconResult != null) iconResult.onReceiveValue(null);
                iconResult = callback;
                try {
                    startActivityForResult(params.createIntent(), SELECT_ICON);
                    return true;
                } catch (ActivityNotFoundException error) {
                    iconResult = null;
                    callback.onReceiveValue(null);
                    return true;
                }
            }
        });
        setContentView(home);
        home.loadUrl(HOME_URL);
    }

    private WebResourceResponse localAsset(Uri uri) {
        String path = uri.getPath();
        if (path == null || !uri.toString().startsWith("https://appassets.androidplatform.net/")
            || !path.matches("/[a-z0-9_./-]+") || path.contains("..")) {
            return missingAsset();
        }

        String mime;
        String encoding = null;
        if (path.endsWith(".wasm")) mime = "application/wasm";
        else if (path.endsWith(".png")) mime = "image/png";
        else {
            encoding = "UTF-8";
            if (path.endsWith(".html")) mime = "text/html";
            else if (path.endsWith(".js")) mime = "text/javascript";
            else if (path.endsWith(".css")) mime = "text/css";
            else return missingAsset();
        }

        try {
            InputStream content = getAssets().open(path.substring(1));
            Map<String, String> headers = Collections.singletonMap("Content-Security-Policy", HOME_CSP);
            return new WebResourceResponse(mime, encoding, 200, "OK", headers, content);
        } catch (IOException error) {
            return missingAsset();
        }
    }

    private WebResourceResponse missingAsset() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != SELECT_ICON || iconResult == null) return;
        ValueCallback<Uri[]> callback = iconResult;
        iconResult = null;
        callback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        pendingShortcut = shortcutId(intent);
        openPendingShortcut();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString(SHORTCUT_ID, pendingShortcut);
    }

    @Override
    public void onBackPressed() {
        home.evaluateJavascript(
            "(() => { const dialog = document.querySelector('dialog[open]');"
                + " if (!dialog) return false; dialog.close(); return true; })()",
            handled -> {
                if (!"true".equals(handled) && !isFinishing()) super.onBackPressed();
            }
        );
    }

    @Override
    protected void onDestroy() {
        if (iconResult != null) iconResult.onReceiveValue(null);
        if (home != null) {
            home.removeJavascriptInterface("LinkToGameAndroid");
            home.destroy();
        }
        super.onDestroy();
    }

    private String shortcutId(Intent intent) {
        if (!OPEN_SHORTCUT.equals(intent.getAction())) return null;
        String id = intent.getStringExtra(SHORTCUT_ID);
        return validId(id) ? id : null;
    }

    private void openPendingShortcut() {
        if (pendingShortcut == null || !homeReady || isFinishing()) return;
        String id = pendingShortcut;
        pendingShortcut = null;
        home.evaluateJavascript("window.linkToGameUrl(" + JSONObject.quote(id) + ")", result -> {
            try {
                Object url = new JSONTokener(result == null ? "null" : result).nextValue();
                if (url instanceof String && PlayerActivity.isWebUrl((String) url)) {
                    openPlayer((String) url);
                    return;
                }
            } catch (org.json.JSONException ignored) {
                // A missing or invalid entry uses the same message.
            }
            showMessage("این برنامه در فهرست نیست.");
        });
    }

    private void openPlayer(String url) {
        if (!isFinishing() && PlayerActivity.isWebUrl(url)) {
            startActivity(new Intent(this, PlayerActivity.class).putExtra(PlayerActivity.URL, url));
        }
    }

    private boolean validId(String id) {
        return id != null && ID_PATTERN.matcher(id).matches();
    }

    private boolean validShortcut(String id, String name) {
        return validId(id) && name != null && !name.trim().isEmpty() && name.length() <= 96;
    }

    private ShortcutInfo newShortcut(String id, String name, String image) {
        Intent intent = new Intent(this, LauncherActivity.class)
            .setAction(OPEN_SHORTCUT)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(SHORTCUT_ID, id);
        return new ShortcutInfo.Builder(this, id)
            .setShortLabel(name)
            .setIcon(shortcutIcon(image))
            .setIntent(intent)
            .build();
    }

    private Icon shortcutIcon(String image) {
        if (image != null && image.startsWith("data:image/") && image.length() <= 1_500_000) {
            int separator = image.indexOf(',');
            if (separator > 0) {
                try {
                    byte[] bytes = Base64.decode(image.substring(separator + 1), Base64.DEFAULT);
                    Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    if (bitmap != null) return Icon.createWithBitmap(bitmap);
                } catch (IllegalArgumentException ignored) {
                    // The built-in icon also covers unreadable device formats.
                }
            }
        }
        return Icon.createWithResource(this, R.drawable.app_icon);
    }

    private boolean alreadyPinned(String id) {
        for (ShortcutInfo shortcut : shortcuts.getPinnedShortcuts()) {
            if (id.equals(shortcut.getId())) return true;
        }
        return false;
    }

    private void showMessage(String text) {
        if (!isFinishing()) android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_SHORT).show();
    }

    public final class LauncherBridge {
        @JavascriptInterface
        public void ready() {
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                homeReady = true;
                openPendingShortcut();
            });
        }

        @JavascriptInterface
        public void open(String url) {
            runOnUiThread(() -> openPlayer(url));
        }

        @JavascriptInterface
        public void pin(String id, String name, String icon) {
            if (!validShortcut(id, name)) return;
            runOnUiThread(() -> {
                try {
                    if (alreadyPinned(id)) {
                        showMessage("این میانبر از قبل روی صفحهٔ اصلی هست.");
                    } else if (!shortcuts.isRequestPinShortcutSupported()
                        || !shortcuts.requestPinShortcut(newShortcut(id, name, icon), null)) {
                        showMessage("صفحهٔ اصلی گوشی از افزودن میانبر پشتیبانی نمی‌کند.");
                    }
                } catch (IllegalStateException | IllegalArgumentException error) {
                    showMessage("افزودن میانبر انجام نشد. دوباره امتحان کن.");
                }
            });
        }

        @JavascriptInterface
        public void refresh(String id, String name, String icon) {
            if (!validShortcut(id, name)) return;
            runOnUiThread(() -> {
                try {
                    if (alreadyPinned(id)) {
                        shortcuts.updateShortcuts(Collections.singletonList(newShortcut(id, name, icon)));
                    }
                } catch (IllegalStateException | IllegalArgumentException error) {
                    showMessage("برنامه ویرایش شد. به‌روزرسانی آیکن گوشی انجام نشد.");
                }
            });
        }

        @JavascriptInterface
        public void disable(String id) {
            if (!validId(id)) return;
            runOnUiThread(() -> {
                try {
                    if (alreadyPinned(id)) {
                        shortcuts.disableShortcuts(Collections.singletonList(id), "این برنامه حذف شده است.");
                    }
                } catch (IllegalStateException | IllegalArgumentException error) {
                    showMessage("برنامه حذف شد. می‌توانی میانبر را از صفحهٔ اصلی برداری.");
                }
            });
        }
    }
}
