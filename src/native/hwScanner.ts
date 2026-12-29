/**
 * De eigen Capacitor-plugin HwScanner (geen npm-pakket):
 * - Android: android/app/src/main/java/nl/horecawaarheid/app/HwScannerPlugin.java
 *   (ML Kit Text Recognition + ML Kit Document Scanner)
 * - iOS: ios/App/App/HwScannerPlugin.swift (Vision + VisionKit)
 *
 * Alleen via src/native/textRecognition.ts en src/native/documentScan.ts gebruiken.
 */
import { registerPlugin } from '@capacitor/core'

export interface NativeOcrLine {
  text: string
  confidence: number | null
  box: { x: number; y: number; width: number; height: number }
}

export interface HwScannerPlugin {
  isScannerAvailable(): Promise<{ available: boolean }>
  scanDocument(options: { maxPages: number }): Promise<{ cancelled: boolean; pages: { data: string; mimeType: string }[] }>
  recognizeText(options: { data: string }): Promise<{ engine: string; lines: NativeOcrLine[] }>
}

export const HwScanner = registerPlugin<HwScannerPlugin>('HwScanner')

/** De bytes van een Blob (FileReader als arrayBuffer() ontbreekt, bijv. oudere WebViews). */
export function readBlob(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error ?? new Error('Lezen mislukt'))
    reader.readAsArrayBuffer(blob)
  })
}

/** Base64 naar een Blob, in blokken (een scan van een paar MB past niet in één keer). */
export function base64ToBlob(data: string, type: string): Blob {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type })
}
