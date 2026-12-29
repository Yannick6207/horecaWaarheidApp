//! Tekstherkenning op het toestel, voor bonnen (en later contracten, stap 4b).
//!
//! De frontend stuurt de bytes van één afbeelding (JPEG, PNG, HEIC, ...) als
//! ruwe body, net als save_export. Er gaat niets naar een server en er wordt
//! niets op schijf geschreven.
//!
//! - Windows: Windows.Media.Ocr (WinRT). Vraagt een OCR-taalpakket in de
//!   taalinstellingen; zonder pakket geeft het command `ocr_unavailable`.
//!   Geeft geen zekerheid per regel (confidence null).
//! - macOS: Vision (VNRecognizeTextRequest, nauwkeurig, zonder taalcorrectie,
//!   zodat bedragen en codes niet "verbeterd" worden).
//!
//! Antwoord: regels van boven naar beneden met tekst, zekerheid (0..1 of null)
//! en een kader genormaliseerd op 0..1 met de oorsprong linksboven. De kaders
//! zijn nodig voor een doorzoekbare PDF (stap 4b).
//!
//! Fouten zijn vaste codes, nooit de inhoud van de afbeelding:
//! `invalid_image` (lege of te grote body), `image_unreadable`,
//! `ocr_unavailable`, `ocr_failed`.

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request};

/// Ruim boven een foto van een telefoon; weert onbedoeld grote bodies.
const MAX_IMAGE_BYTES: usize = 30 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct OcrBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct OcrLine {
    pub text: String,
    pub confidence: Option<f32>,
    #[serde(rename = "box")]
    pub bbox: OcrBox,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct OcrOutput {
    pub engine: &'static str,
    pub lines: Vec<OcrLine>,
}

/// Kader op 0..1 houden (afrondingsfouten van de engine).
fn clamp_box(x: f64, y: f64, width: f64, height: f64) -> OcrBox {
    let x = x.clamp(0.0, 1.0);
    let y = y.clamp(0.0, 1.0);
    OcrBox { x, y, width: width.clamp(0.0, 1.0 - x), height: height.clamp(0.0, 1.0 - y) }
}

/// Regels van boven naar beneden, en op dezelfde hoogte van links naar rechts.
fn sort_lines(lines: &mut [OcrLine]) {
    lines.sort_by(|a, b| {
        let same_row = (a.bbox.y - b.bbox.y).abs() < a.bbox.height.min(b.bbox.height) / 2.0;
        if same_row {
            a.bbox.x.total_cmp(&b.bbox.x)
        } else {
            a.bbox.y.total_cmp(&b.bbox.y)
        }
    });
}

#[tauri::command]
pub async fn recognize_text(request: Request<'_>) -> Result<OcrOutput, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("invalid_image".into());
    };
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err("invalid_image".into());
    }
    let bytes = bytes.clone();

    // De engines blokkeren; niet op de hoofdthread wachten.
    let mut output = tauri::async_runtime::spawn_blocking(move || platform::recognize(&bytes))
        .await
        .map_err(|_| "ocr_failed".to_string())??;
    sort_lines(&mut output.lines);
    Ok(output)
}

#[cfg(target_os = "windows")]
mod platform {
    use super::{clamp_box, OcrLine, OcrOutput};
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform, ColorManagementMode, ExifOrientationMode,
        SoftwareBitmap,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    fn decode(bytes: &[u8]) -> windows::core::Result<SoftwareBitmap> {
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream)?;
        writer.WriteBytes(bytes)?;
        writer.StoreAsync()?.join()?;
        writer.FlushAsync()?.join()?;
        writer.DetachStream()?;
        stream.Seek(0)?;

        let decoder = BitmapDecoder::CreateAsync(&stream)?.join()?;
        // OCR weigert afbeeldingen groter dan MaxImageDimension: eerst verkleinen.
        let max = OcrEngine::MaxImageDimension()? as f64;
        let (width, height) = (decoder.PixelWidth()? as f64, decoder.PixelHeight()? as f64);
        let transform = BitmapTransform::new()?;
        let scale = (max / width.max(height)).min(1.0);
        if scale < 1.0 {
            transform.SetScaledWidth(((width * scale).floor() as u32).max(1))?;
            transform.SetScaledHeight(((height * scale).floor() as u32).max(1))?;
        }
        decoder
            .GetSoftwareBitmapTransformedAsync(
                BitmapPixelFormat::Bgra8,
                BitmapAlphaMode::Premultiplied,
                &transform,
                ExifOrientationMode::RespectExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )?
            .join()
    }

    pub fn recognize(bytes: &[u8]) -> Result<OcrOutput, String> {
        let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| "ocr_unavailable".to_string())?;
        let bitmap = decode(bytes).map_err(|_| "image_unreadable".to_string())?;
        let failed = |_| "ocr_failed".to_string();
        let width = bitmap.PixelWidth().map_err(failed)?.max(1) as f64;
        let height = bitmap.PixelHeight().map_err(failed)?.max(1) as f64;
        let result = engine.RecognizeAsync(&bitmap).map_err(failed)?.join().map_err(failed)?;

        let mut lines = Vec::new();
        let ocr_lines = result.Lines().map_err(failed)?;
        for i in 0..ocr_lines.Size().map_err(failed)? {
            let line = ocr_lines.GetAt(i).map_err(failed)?;
            let text = line.Text().map_err(failed)?.to_string_lossy();
            if text.trim().is_empty() {
                continue;
            }
            // Het kader van een regel is de vereniging van de woorden.
            let words = line.Words().map_err(failed)?;
            let (mut left, mut top, mut right, mut bottom) = (f64::MAX, f64::MAX, 0.0_f64, 0.0_f64);
            for j in 0..words.Size().map_err(failed)? {
                let rect = words.GetAt(j).map_err(failed)?.BoundingRect().map_err(failed)?;
                left = left.min(rect.X as f64);
                top = top.min(rect.Y as f64);
                right = right.max((rect.X + rect.Width) as f64);
                bottom = bottom.max((rect.Y + rect.Height) as f64);
            }
            if left > right {
                (left, top, right, bottom) = (0.0, 0.0, 0.0, 0.0);
            }
            lines.push(OcrLine {
                text,
                confidence: None,
                bbox: clamp_box(left / width, top / height, (right - left) / width, (bottom - top) / height),
            });
        }

        Ok(OcrOutput { engine: "windows-ocr", lines })
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::{clamp_box, OcrLine, OcrOutput};
    use objc2::rc::autoreleasepool;
    use objc2::AnyThread;
    use objc2_foundation::{NSArray, NSData, NSDictionary};
    use objc2_vision::{VNImageRequestHandler, VNRecognizeTextRequest, VNRequest, VNRequestTextRecognitionLevel};

    pub fn recognize(bytes: &[u8]) -> Result<OcrOutput, String> {
        autoreleasepool(|_| {
            let data = NSData::with_bytes(bytes);
            let handler = VNImageRequestHandler::initWithData_options(VNImageRequestHandler::alloc(), &data, &NSDictionary::new());
            let request = VNRecognizeTextRequest::new();
            request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
            request.setUsesLanguageCorrection(false);
            let as_request: &VNRequest = &request;
            handler
                .performRequests_error(&NSArray::from_slice(&[as_request]))
                .map_err(|_| "image_unreadable".to_string())?;

            let mut lines = Vec::new();
            if let Some(results) = request.results() {
                for observation in results.iter() {
                    let Some(candidate) = observation.topCandidates(1).iter().next() else {
                        continue;
                    };
                    let text = candidate.string().to_string();
                    if text.trim().is_empty() {
                        continue;
                    }
                    // Vision: genormaliseerd, oorsprong linksonder.
                    let rect = unsafe { observation.boundingBox() };
                    let (x, y, w, h) = (rect.origin.x, rect.origin.y, rect.size.width, rect.size.height);
                    lines.push(OcrLine {
                        text,
                        confidence: Some(candidate.confidence()),
                        bbox: clamp_box(x, 1.0 - (y + h), w, h),
                    });
                }
            }

            Ok(OcrOutput { engine: "apple-vision", lines })
        })
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
mod platform {
    use super::OcrOutput;

    pub fn recognize(_bytes: &[u8]) -> Result<OcrOutput, String> {
        Err("ocr_unavailable".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, x: f64, y: f64) -> OcrLine {
        OcrLine { text: text.into(), confidence: None, bbox: OcrBox { x, y, width: 0.2, height: 0.02 } }
    }

    #[test]
    fn regels_van_boven_naar_beneden_en_links_naar_rechts() {
        let mut lines = vec![line("Totaal", 0.1, 0.80), line("12,50", 0.7, 0.805), line("Sligro", 0.1, 0.05)];
        sort_lines(&mut lines);
        let texts: Vec<&str> = lines.iter().map(|l| l.text.as_str()).collect();
        assert_eq!(texts, vec!["Sligro", "Totaal", "12,50"]);
    }

    #[test]
    fn kader_blijft_binnen_de_afbeelding() {
        assert_eq!(clamp_box(-0.1, 0.5, 0.5, 0.7), OcrBox { x: 0.0, y: 0.5, width: 0.5, height: 0.5 });
        assert_eq!(clamp_box(0.9, 0.0, 0.3, 0.1), OcrBox { x: 0.9, y: 0.0, width: 0.09999999999999998, height: 0.1 });
    }

    /// Handmatig: `HW_OCR_SAMPLE=/pad/naar/bon.png cargo test -- --ignored --nocapture`.
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    #[test]
    #[ignore]
    fn leest_een_voorbeeldbon() {
        let path = std::env::var("HW_OCR_SAMPLE").expect("Stel HW_OCR_SAMPLE in op een afbeelding.");
        let bytes = std::fs::read(path).expect("Afbeelding niet leesbaar.");
        let mut output = platform::recognize(&bytes).expect("Herkenning mislukt.");
        sort_lines(&mut output.lines);
        for line in &output.lines {
            println!("{:.3} {:.3} {:?} {}", line.bbox.x, line.bbox.y, line.confidence, line.text);
        }
        assert!(!output.lines.is_empty());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn onleesbare_afbeelding_geeft_een_vaste_code() {
        // Zonder OCR-taalpakket komt ocr_unavailable; anders image_unreadable.
        let error = platform::recognize(b"geen afbeelding").unwrap_err();
        assert!(error == "image_unreadable" || error == "ocr_unavailable", "kreeg {error}");
    }
}
