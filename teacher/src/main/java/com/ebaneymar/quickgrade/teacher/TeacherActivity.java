package com.ebaneymar.quickgrade.teacher;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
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
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class TeacherActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int CAMERA = 1, PICK = 2, SAVE = 3;
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private WebView web;
    private PermissionRequest camera;
    private ValueCallback<Uri[]> picker;
    private byte[] exportData;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(248, 247, 243));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new BundledPages());
        web.setWebChromeClient(new Chrome());
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        FrameLayout container = new FrameLayout(this);
        container.addView(web);
        if (Build.VERSION.SDK_INT >= 35) {
            container.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        }
        setContentView(container);
        web.loadUrl("https://" + HOST + "/dashboard/");
    }

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority());
    }

    private static String mime(String path) {
        if (path.endsWith(".mjs") || path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".json")) return "application/json";
        return "text/html";
    }

    private final class BundledPages extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !local(request.getUrl());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getPath();
            if (local(url) && "GET".equals(request.getMethod()) && path != null
                    && path.matches("/[A-Za-z0-9_./-]*") && !path.contains("..")) {
                path = path.substring(1);
                if (path.isEmpty() || path.endsWith("/")) path += "index.html";
                try {
                    return new WebResourceResponse(mime(path), path.endsWith(".png") ? null : "UTF-8",
                            getAssets().open(path));
                } catch (IOException missing) {
                    // Return a local 404 for a missing bundled file.
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null,
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    private void grantCamera(PermissionRequest request) {
        request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
    }

    private final class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            if (!local(request.getOrigin()) || camera != null ||
                    !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                request.deny();
            } else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                grantCamera(request);
            } else {
                camera = request;
                requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
            }
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (request == camera) camera = null;
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picker != null) return false;
            String types = String.join(",", params.getAcceptTypes());
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(types.contains("image/") ? "image/*" : "*/*");
            try {
                startActivityForResult(intent, PICK);
                picker = callback;
                return true;
            } catch (ActivityNotFoundException e) {
                message("Open the Android Files app to select a document.");
                return false;
            }
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == CAMERA && camera != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) grantCamera(camera);
            else camera.deny();
            camera = null;
        }
    }

    private void message(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
    }

    private void exportFinished(boolean success) {
        runOnUiThread(() -> {
            exportData = null;
            if (!isDestroyed()) web.evaluateJavascript("window.exportResult?.(" + success + ")", null);
        });
    }

    @Override protected void onActivityResult(int code, int result, Intent intent) {
        super.onActivityResult(code, result, intent);
        Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (code == PICK && picker != null) {
            picker.onReceiveValue(uri == null ? null : new Uri[]{uri});
            picker = null;
        }
        if (code == SAVE && exportData != null) {
            if (uri == null) {
                exportFinished(false);
                return;
            }
            final Uri destination = uri;
            final byte[] data = exportData;
            writer.execute(() -> {
                try (OutputStream out = getContentResolver().openOutputStream(destination, "wt")) {
                    if (out == null) throw new IOException();
                    out.write(data);
                } catch (IOException | RuntimeException e) {
                    message("Could not save the file. Choose another location.");
                    exportFinished(false);
                    return;
                }
                message("File saved");
                exportFinished(true);
            });
        }
    }

    private void fullscreen(boolean enabled) {
        web.setKeepScreenOn(enabled);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            if (enabled) {
                bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsets.Type.systemBars());
            } else bars.show(WindowInsets.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(enabled
                    ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION : View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    private final class Bridge {
        @JavascriptInterface public void enterScannerFullscreen() {
            runOnUiThread(() -> fullscreen(true));
        }
        @JavascriptInterface public void exitScannerFullscreen() {
            runOnUiThread(() -> fullscreen(false));
        }
        @JavascriptInterface public void copyInvitation(String link) {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("TSEKSUHA invitation", link));
        }
        @JavascriptInterface public void printSheet(String paper) {
            runOnUiThread(() -> {
                PrintManager print = getSystemService(PrintManager.class);
                if (print == null) { message("Save a PDF to print on another device."); return; }
                print.print("TSEKSUHA sheet", web.createPrintDocumentAdapter("TSEKSUHA sheet"),
                        new PrintAttributes.Builder().setMediaSize(
                                "A4 landscape".equals(paper) ? PrintAttributes.MediaSize.ISO_A4.asLandscape()
                                : "A4 portrait".equals(paper) ? PrintAttributes.MediaSize.ISO_A4
                                : PrintAttributes.MediaSize.NA_LETTER)
                                .setMinMargins(PrintAttributes.Margins.NO_MARGINS).build());
            });
        }
        @JavascriptInterface public void saveDataUrl(String url, String name, String mimeType) {
            if (url == null || name == null || !name.matches("[A-Za-z0-9_.-]+[.](pdf|png|doc|csv|json)")) {
                exportFinished(false);
                return;
            }
            final byte[] data;
            try {
                data = Base64.decode(url.substring(url.indexOf(',') + 1), Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                exportFinished(false);
                return;
            }
            runOnUiThread(() -> {
                if (exportData != null) { message("Finish the current export first."); return; }
                exportData = data;
                Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(mimeType).putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(create, SAVE);
                } catch (ActivityNotFoundException e) {
                    message("Android could not open the save dialog.");
                    exportFinished(false);
                }
            });
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("Boolean(window.quickGradeBack?.())", handled -> {
            if ("true".equals(handled)) return;
            if (web.canGoBack()) web.goBack();
            else super.onBackPressed();
        });
    }

    @Override protected void onStop() {
        super.onStop();
        web.evaluateJavascript("window.quickGradeStop?.()", null);
    }

    @Override protected void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        web.removeJavascriptInterface("AndroidBridge");
        web.destroy();
        writer.shutdown();
        super.onDestroy();
    }
}
