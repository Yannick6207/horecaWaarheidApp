import Capacitor
import Foundation
import UIKit
import Vision
import VisionKit

/// Registreert de eigen plugins van de app (CapacitorView gebruikt deze controller).
class HwBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(HwScannerPlugin())
    }
}

/// Scannen en tekstherkenning op het toestel (src/native/textRecognition.ts en
/// src/native/documentScan.ts). Er gaat niets naar een server.
///
/// - recognizeText({ data }): Vision, nauwkeurig en zonder taalcorrectie (bedragen
///   en codes worden niet "verbeterd"). data = base64 van een afbeelding.
///   Antwoord { engine, lines[] } met per regel text, confidence (0..1) en box
///   (genormaliseerd, linksboven).
/// - scanDocument({ maxPages }): VisionKit-documentscanner. Antwoord
///   { cancelled, pages[] } met per pagina base64-JPEG in data. Niets op schijf.
/// - isScannerAvailable(): { available }.
///
/// Fouten zijn vaste codes: invalid_image, image_unreadable, ocr_failed,
/// scanner_unavailable, scan_failed.
@objc(HwScannerPlugin)
public class HwScannerPlugin: CAPPlugin, CAPBridgedPlugin, VNDocumentCameraViewControllerDelegate {
    public let identifier = "HwScannerPlugin"
    public let jsName = "HwScanner"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isScannerAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scanDocument", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recognizeText", returnType: CAPPluginReturnPromise),
    ]

    private static let maxPagesLimit = 20
    private var pendingScan: CAPPluginCall?
    private var maxPages = 1

    @objc func isScannerAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": VNDocumentCameraViewController.isSupported])
    }

    @objc func scanDocument(_ call: CAPPluginCall) {
        guard VNDocumentCameraViewController.isSupported else {
            call.reject("De scanner is op dit toestel niet beschikbaar.", "scanner_unavailable")
            return
        }
        guard pendingScan == nil else {
            call.reject("Er loopt al een scan.", "scan_failed")
            return
        }
        maxPages = max(1, min(Self.maxPagesLimit, call.getInt("maxPages") ?? 1))
        pendingScan = call
        DispatchQueue.main.async {
            let scanner = VNDocumentCameraViewController()
            scanner.delegate = self
            guard let presenter = self.bridge?.viewController else {
                self.pendingScan = nil
                call.reject("De scanner is op dit toestel niet beschikbaar.", "scanner_unavailable")
                return
            }
            presenter.present(scanner, animated: true)
        }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        let call = pendingScan
        pendingScan = nil
        var pages: [[String: Any]] = []
        for index in 0..<min(scan.pageCount, maxPages) {
            if let data = scan.imageOfPage(at: index).jpegData(compressionQuality: 0.85) {
                pages.append(["data": data.base64EncodedString(), "mimeType": "image/jpeg"])
            }
        }
        controller.dismiss(animated: true) {
            call?.resolve(["cancelled": false, "pages": pages])
        }
    }

    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        let call = pendingScan
        pendingScan = nil
        controller.dismiss(animated: true) {
            call?.resolve(["cancelled": true, "pages": [] as [Any]])
        }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        let call = pendingScan
        pendingScan = nil
        controller.dismiss(animated: true) {
            call?.reject("De scan is mislukt.", "scan_failed")
        }
    }

    @objc func recognizeText(_ call: CAPPluginCall) {
        guard let base64 = call.getString("data"),
              let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters),
              !data.isEmpty else {
            call.reject("Ongeldige afbeelding.", "invalid_image")
            return
        }

        DispatchQueue.global(qos: .userInitiated).async {
            guard let image = UIImage(data: data), let cgImage = image.cgImage else {
                call.reject("De afbeelding kon niet worden gelezen.", "image_unreadable")
                return
            }
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = false
            let handler = VNImageRequestHandler(cgImage: cgImage, orientation: Self.orientation(image.imageOrientation), options: [:])
            do {
                try handler.perform([request])
            } catch {
                call.reject("De tekst kon niet worden herkend.", "ocr_failed")
                return
            }

            let lines: [[String: Any]] = (request.results ?? []).compactMap { observation in
                guard let candidate = observation.topCandidates(1).first,
                      !candidate.string.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                    return nil
                }
                // Vision: genormaliseerd, oorsprong linksonder.
                let box = observation.boundingBox
                return [
                    "text": candidate.string,
                    "confidence": Double(candidate.confidence),
                    "box": [
                        "x": Self.clamp(box.minX),
                        "y": Self.clamp(1 - box.maxY),
                        "width": Self.clamp(box.width),
                        "height": Self.clamp(box.height),
                    ],
                ]
            }
            call.resolve(["engine": "apple-vision", "lines": lines])
        }
    }

    private static func clamp(_ value: CGFloat) -> Double {
        Double(max(0, min(1, value)))
    }

    private static func orientation(_ value: UIImage.Orientation) -> CGImagePropertyOrientation {
        switch value {
        case .up: return .up
        case .upMirrored: return .upMirrored
        case .down: return .down
        case .downMirrored: return .downMirrored
        case .left: return .left
        case .leftMirrored: return .leftMirrored
        case .right: return .right
        case .rightMirrored: return .rightMirrored
        @unknown default: return .up
        }
    }
}
