import { useState } from 'react';
import { ActivityIndicator, Button, Image, Pressable, ScrollView, Text, View } from 'react-native';
import {
  scanETazkiraBack,
  scanETazkiraFront,
  scanPaperTazkira,
  scanPassport,
  type AfDocumentType,
  type ScanResult,
} from 'rn-af-identity-ocr';
import { ImageSourcePicker } from '../components/ImageSourcePicker';
import { styles } from '../styles';

const DOC_OPTIONS: { type: AfDocumentType; label: string; scan: (uri: string) => Promise<ScanResult> }[] =
  [
    { type: 'e_tazkira_front', label: 'e-Tazkira front', scan: scanETazkiraFront },
    { type: 'e_tazkira_back', label: 'e-Tazkira back', scan: scanETazkiraBack },
    { type: 'paper_tazkira', label: 'Paper Tazkira', scan: scanPaperTazkira },
    { type: 'passport', label: 'Passport', scan: scanPassport },
  ];

export function OcrScreen() {
  const [docType, setDocType] = useState<AfDocumentType>('e_tazkira_front');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);

  const selectImage = (uri: string) => {
    setImageUri(uri);
    setResult(null);
    setError(null);
  };

  const onScan = async () => {
    if (!imageUri) return;
    const entry = DOC_OPTIONS.find((d) => d.type === docType);
    if (!entry) return;

    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await entry.scan(imageUri);
      setResult(res);
      console.log({ result: res });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.header}>OCR</Text>
      <Text style={styles.sub}>
        Dual-engine OCR (PP-OCR Persian/Pashto / ML Kit·Vision Latin) with optional
        native B&W. Pick a document type, then gallery or camera. Rebuild native after
        engine changes.
      </Text>

      <Text style={styles.sectionLabel}>Document type</Text>
      <View style={styles.docRow}>
        {DOC_OPTIONS.map((d) => (
          <Pressable
            key={d.type}
            onPress={() => {
              setDocType(d.type);
              setResult(null);
              setError(null);
            }}
            style={[styles.docChip, docType === d.type && styles.docChipActive]}
          >
            <Text style={[styles.docChipText, docType === d.type && styles.docChipTextActive]}>
              {d.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <ImageSourcePicker
        imageUri={imageUri}
        onChange={selectImage}
        disabled={loading}
        onError={setError}
      />

      <Button
        title={loading ? 'Scanning…' : 'Scan'}
        onPress={onScan}
        disabled={loading || !imageUri}
      />

      {loading ? <ActivityIndicator style={styles.spinner} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {result ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Result</Text>
          <Text>document: {result.documentType}</Text>
          <Text>engine: {result.engine}</Text>
          <Text>script: {result.scriptUsed}</Text>
          <Text>mean confidence: {result.meanConfidence.toFixed(1)}</Text>
          <Text>duration: {Math.round(result.durationMs)} ms</Text>
          {result.processedImageUri ? (
            <>
              <Text style={styles.sectionLabel}>Processed (sent to OCR)</Text>
              <Image
                source={{ uri: result.processedImageUri }}
                style={styles.preview}
                resizeMode="contain"
              />
            </>
          ) : null}
          <Text style={styles.ocrText}>{result.fullText || '(empty)'}</Text>
          {result.documentType === 'passport' || result.documentType === 'e_tazkira_back' ? (
            <View style={{ marginTop: 12, gap: 4 }}>
              <View style={styles.divider} />
              <Text style={styles.sectionLabel}>MRZ</Text>
              {result.mrz ? (
                <>
                  <Text>
                    format: {result.mrz.format} · valid: {String(result.mrz.valid)} · conf:{' '}
                    {result.mrz.confidence.toFixed(2)}
                  </Text>
                  {Object.entries(result.mrz.fields).map(([key, field], idx) =>
                    field ? (
                      <Text key={key}>
                        {idx + 1} --- {key} --- {field.normalizedValue}
                      </Text>
                    ) : null
                  )}
                  {result.mrz.warnings.map((w, i) => (
                    <Text key={i} style={styles.error}>
                      {w.message}
                    </Text>
                  ))}
                </>
              ) : (
                <Text>No MRZ located</Text>
              )}
            </View>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}
