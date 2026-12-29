package nl.horecawaarheid.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.graphics.Rect;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanner;
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;

/**
 * Scannen en tekstherkenning op het toestel (src/native/textRecognition.ts en
 * src/native/documentScan.ts). Er gaat niets naar een server.
 *
 * - recognizeText({ data }) : ML Kit Text Recognition (Latijns schrift, model in
 *   de app). data = base64 van een afbeelding. Antwoord { engine, lines[] } met
 *   per regel text, confidence (0..1) en box (genormaliseerd, linksboven).
 * - scanDocument({ maxPages }) : ML Kit Document Scanner (Google Play-services).
 *   Antwoord { cancelled, pages[] } met per pagina base64-JPEG in data.
 * - isScannerAvailable() : { available } (Play-services aanwezig).
 *
 * Tijdelijke bestanden staan in de cache en worden na het inlezen verwijderd.
 * Fouten zijn vaste codes: invalid_image, image_unreadable, ocr_failed,
 * scanner_unavailable, scan_failed.
 */
@CapacitorPlugin(name = "HwScanner")
public class HwScannerPlugin extends Plugin {

    private static final int MAX_PAGES = 20;
    private static final String CACHE_DIR = "hw-scan";

    private ActivityResultLauncher<IntentSenderRequest> scanLauncher;
    private PluginCall pendingScan;
    private TextRecognizer recognizer;

    @Override
    public void load() {
        // Moet vóór STARTED van de activity; plugins laden in onCreate van de bridge.
        scanLauncher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            PluginCall call = pendingScan;
            pendingScan = null;
            if (call == null) return;
            if (result.getResultCode() != Activity.RESULT_OK) {
                JSObject cancelled = new JSObject();
                cancelled.put("cancelled", true);
                cancelled.put("pages", new JSArray());
                call.resolve(cancelled);
                return;
            }
            GmsDocumentScanningResult scan = GmsDocumentScanningResult.fromActivityResultIntent(result.getData());
            if (scan == null || scan.getPages() == null) {
                call.reject("De scan is mislukt.", "scan_failed");
                return;
            }
            JSArray pages = new JSArray();
            try {
                for (GmsDocumentScanningResult.Page page : scan.getPages()) {
                    Uri uri = page.getImageUri();
                    JSObject item = new JSObject();
                    item.put("data", Base64.encodeToString(readAll(uri), Base64.NO_WRAP));
                    item.put("mimeType", "image/jpeg");
                    pages.put(item);
                    deleteIfLocal(uri);
                }
            } catch (IOException e) {
                for (GmsDocumentScanningResult.Page page : scan.getPages()) deleteIfLocal(page.getImageUri());
                call.reject("De scan is mislukt.", "scan_failed");
                return;
            }
            JSObject done = new JSObject();
            done.put("cancelled", false);
            done.put("pages", pages);
            call.resolve(done);
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (recognizer != null) {
            recognizer.close();
            recognizer = null;
        }
    }

    @PluginMethod
    public void isScannerAvailable(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", playServicesAvailable());
        call.resolve(result);
    }

    @PluginMethod
    public void scanDocument(PluginCall call) {
        if (!playServicesAvailable()) {
            call.reject("De scanner is op dit toestel niet beschikbaar.", "scanner_unavailable");
            return;
        }
        if (pendingScan != null) {
            call.reject("Er loopt al een scan.", "scan_failed");
            return;
        }
        int maxPages = Math.max(1, Math.min(MAX_PAGES, call.getInt("maxPages", 1)));
        GmsDocumentScannerOptions options = new GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(false)
            .setPageLimit(maxPages)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .build();
        GmsDocumentScanner scanner = GmsDocumentScanning.getClient(options);
        pendingScan = call;
        scanner
            .getStartScanIntent(getActivity())
            .addOnSuccessListener(sender -> scanLauncher.launch(new IntentSenderRequest.Builder(sender).build()))
            .addOnFailureListener(e -> {
                pendingScan = null;
                call.reject("De scanner is op dit toestel niet beschikbaar.", "scanner_unavailable");
            });
    }

    @PluginMethod
    public void recognizeText(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.isEmpty()) {
            call.reject("Ongeldige afbeelding.", "invalid_image");
            return;
        }
        byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("Ongeldige afbeelding.", "invalid_image");
            return;
        }

        // Via een tijdelijk bestand: InputImage.fromFilePath leest ook de EXIF-draaiing.
        File file = new File(cacheDir(), UUID.randomUUID().toString());
        InputImage image;
        try {
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(bytes);
            }
            image = InputImage.fromFilePath(getContext(), Uri.fromFile(file));
        } catch (IOException | RuntimeException e) {
            file.delete();
            call.reject("De afbeelding kon niet worden gelezen.", "image_unreadable");
            return;
        }
        file.delete();

        boolean rotated = image.getRotationDegrees() == 90 || image.getRotationDegrees() == 270;
        float width = Math.max(1, rotated ? image.getHeight() : image.getWidth());
        float height = Math.max(1, rotated ? image.getWidth() : image.getHeight());

        if (recognizer == null) recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        recognizer
            .process(image)
            .addOnSuccessListener(text -> {
                JSArray lines = new JSArray();
                for (Text.TextBlock block : text.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        String value = line.getText();
                        if (value == null || value.trim().isEmpty()) continue;
                        Rect rect = line.getBoundingBox();
                        JSObject box = new JSObject();
                        box.put("x", rect == null ? 0 : clamp(rect.left / width));
                        box.put("y", rect == null ? 0 : clamp(rect.top / height));
                        box.put("width", rect == null ? 0 : clamp(rect.width() / width));
                        box.put("height", rect == null ? 0 : clamp(rect.height() / height));
                        JSObject item = new JSObject();
                        item.put("text", value);
                        item.put("confidence", (double) line.getConfidence());
                        item.put("box", box);
                        lines.put(item);
                    }
                }
                JSObject result = new JSObject();
                result.put("engine", "mlkit");
                result.put("lines", lines);
                call.resolve(result);
            })
            .addOnFailureListener(e -> call.reject("De tekst kon niet worden herkend.", "ocr_failed"));
    }

    private boolean playServicesAvailable() {
        return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext()) == ConnectionResult.SUCCESS;
    }

    private File cacheDir() {
        File dir = new File(getContext().getCacheDir(), CACHE_DIR);
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private byte[] readAll(Uri uri) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        try (InputStream in = resolver.openInputStream(uri); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            if (in == null) throw new IOException("Geen invoer");
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
            return out.toByteArray();
        }
    }

    /** De scanner schrijft de pagina's in de cache van de app; daarna weg. */
    private void deleteIfLocal(Uri uri) {
        if (uri != null && "file".equals(uri.getScheme()) && uri.getPath() != null) {
            new File(uri.getPath()).delete();
        }
    }

    private static double clamp(float value) {
        return Math.max(0, Math.min(1, value));
    }
}
