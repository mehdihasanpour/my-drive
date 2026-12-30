package com.ganje.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// Shows the web app (packed inside the APK) in a WebView.
public class MainActivity extends Activity {
    // Fixed fake address. Saved settings belong to it, so never change it.
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PICK = 1;
    private static final int SAVE = 2;
    private static final int CAMERA = 3;

    private WebView web;
    private ValueCallback<Uri[]> picker;
    private byte[] toSave;
    private Runnable withCamera;
    private Runnable withoutCamera;
    // Set on the UI thread, read by the page from other threads.
    private volatile List<Uri> shared = new ArrayList<>();
    private volatile String sharedText = "";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // An old share must not come back when the app is reopened from recents.
        if ((getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) receive(getIntent());
        web = new WebView(this);
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false); // the scanner preview
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.setWebViewClient(new LocalFiles());
        web.setWebChromeClient(new Chooser()); // also enables alert, confirm and prompt
        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        receive(intent);
        web.evaluateJavascript("window.onShared && window.onShared()", null);
    }

    @SuppressWarnings("deprecation")
    private void receive(Intent intent) {
        List<Uri> found = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            found.add((Uri) intent.getParcelableExtra(Intent.EXTRA_STREAM));
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            List<Uri> many = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (many != null) found.addAll(many);
        } else {
            return;
        }
        // Only content from other apps: never this app's own files.
        for (int i = found.size() - 1; i >= 0; i--) {
            Uri uri = found.get(i);
            if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority().startsWith(getPackageName())) found.remove(i);
        }
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        sharedText = found.isEmpty() && text != null ? text.toString() : "";
        shared = found;
    }

    private JSONObject describe(Uri uri) throws JSONException {
        String name = "file";
        try (Cursor cursor = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null) name = cursor.getString(0);
        } catch (Exception e) {
            // Keep the default name.
        }
        String type = getContentResolver().getType(uri);
        return new JSONObject().put("name", name).put("type", type == null ? "" : type);
    }

    private WebResourceResponse sharedFile(String number) {
        try {
            Uri uri = shared.get(Integer.parseInt(number));
            return new WebResourceResponse("application/octet-stream", null, getContentResolver().openInputStream(uri));
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }
    }

    private class LocalFiles extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!HOST.equals(url.getHost())) return null;
            String path = url.getPath().substring(1);
            if (path.startsWith("shared/")) return sharedFile(path.substring("shared/".length()));
            if (path.startsWith("tg-file/")) return telegramFile(url.getEncodedPath().substring("/tg-file/".length()));
            try {
                return new WebResourceResponse(mime(path), "utf-8", getAssets().open("web/" + path));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        // No outside page may load here, because it could use the bridge.
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !HOST.equals(request.getUrl().getHost());
        }
    }

    // Telegram does not let a web page read downloaded files, so the app fetches them.
    private static WebResourceResponse telegramFile(String path) {
        try {
            if (!path.startsWith("bot") || path.contains("..")) throw new IOException();
            HttpURLConnection link = (HttpURLConnection) new URL("https://api.telegram.org/file/" + path).openConnection();
            link.setConnectTimeout(20000);
            link.setReadTimeout(60000);
            if (link.getResponseCode() != 200) throw new IOException();
            return new WebResourceResponse("application/octet-stream", null, link.getInputStream());
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", null, new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".ttf")) return "font/ttf";
        return "application/manifest+json";
    }

    // Runs `yes` when the camera is allowed, asking the user first if needed.
    private void useCamera(Runnable yes, Runnable no) {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            yes.run();
            return;
        }
        // Only one question at a time: cancel the older one.
        if (withoutCamera != null) withoutCamera.run();
        withCamera = yes;
        withoutCamera = no;
        requestPermissions(new String[] { Manifest.permission.CAMERA }, CAMERA);
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        if (request != CAMERA || withCamera == null) return;
        Runnable next = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED ? withCamera : withoutCamera;
        withCamera = null;
        withoutCamera = null;
        next.run();
    }

    private class Chooser extends WebChromeClient {
        // The QR scanner asks for the camera. Only this app's own page gets it.
        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            final String[] video = { PermissionRequest.RESOURCE_VIDEO_CAPTURE };
            if (!HOST.equals(request.getOrigin().getHost()) || !Arrays.asList(request.getResources()).contains(video[0])) {
                request.deny();
                return;
            }
            useCamera(new Runnable() {
                public void run() { request.grant(video); }
            }, new Runnable() {
                public void run() { request.deny(); }
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picker != null) picker.onReceiveValue(null);
            picker = callback;
            try {
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(intent, PICK);
            } catch (Exception e) {
                cancel("برنامه‌ای برای این کار پیدا نشد.");
            }
            return true;
        }

        private void cancel(String why) {
            if (picker != null) picker.onReceiveValue(null);
            picker = null;
            toast(why);
        }
    }

    private class Bridge {
        @JavascriptInterface
        public void saveFile(final String name, final String mimeType, String base64) {
            final byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            runOnUiThread(new Runnable() {
                public void run() {
                    toSave = bytes;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(mimeType.isEmpty() ? "application/octet-stream" : mimeType);
                    intent.putExtra(Intent.EXTRA_TITLE, name);
                    try {
                        startActivityForResult(intent, SAVE);
                    } catch (Exception e) {
                        toast("ذخیره ممکن نشد.");
                    }
                }
            });
        }

        @JavascriptInterface
        public String sharedList() {
            JSONArray list = new JSONArray();
            try {
                for (Uri uri : shared) list.put(describe(uri));
            } catch (JSONException e) {
                return "[]";
            }
            return list.toString();
        }

        @JavascriptInterface
        public String sharedText() {
            return sharedText;
        }

        @JavascriptInterface
        public void clearShared() {
            shared = new ArrayList<>();
            sharedText = "";
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK && picker != null) {
            picker.onReceiveValue(result == RESULT_OK ? picked(data) : null);
            picker = null;
        } else if (request == SAVE && toSave != null) {
            if (result == RESULT_OK && data != null) write(data.getData());
            toSave = null;
        }
    }

    private Uri[] picked(Intent data) {
        if (data == null) return null;
        ClipData many = data.getClipData();
        if (many == null) return data.getData() == null ? null : new Uri[] { data.getData() };
        Uri[] uris = new Uri[many.getItemCount()];
        for (int i = 0; i < uris.length; i++) uris[i] = many.getItemAt(i).getUri();
        return uris;
    }

    private void write(Uri target) {
        try (OutputStream out = getContentResolver().openOutputStream(target)) {
            out.write(toSave);
            toast("ذخیره شد.");
        } catch (Exception e) {
            toast("ذخیره ناموفق بود.");
        }
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    // Back closes a dialog or goes up a folder before leaving the app.
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.goBack ? window.goBack() : false", new ValueCallback<String>() {
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) moveTaskToBack(true);
            }
        });
    }
}
