import { useState } from 'react';
import { ActivityIndicator, Button, ScrollView, Text, View } from 'react-native';
import {
  classifyDocument,
  type DocumentClassificationResult,
} from 'rn-af-identity-ocr';
import { ImageSourcePicker } from '../components/ImageSourcePicker';
import { styles } from '../styles';

export function DocumentClassificationScreen() {
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [classification, setClassification] = useState<DocumentClassificationResult | null>(null);

  const selectImage = (uri: string) => {
    setImageUri(uri);
    setClassification(null);
    setError(null);
  };

  const onClassify = async () => {
    if (!imageUri) return;

    setLoading(true);
    setError(null);
    setClassification(null);
    try {
      const res = await classifyDocument(imageUri);
      setClassification(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.header}>Document Classification</Text>
      <Text style={styles.sub}>
        Offline document-type classification with the bundled ONNX model. Pick a gallery
        image or take a photo, then classify it.
      </Text>

      <ImageSourcePicker
        imageUri={imageUri}
        onChange={selectImage}
        disabled={loading}
        onError={setError}
      />

      <Button
        title={loading ? 'Classifying…' : 'Classify'}
        onPress={onClassify}
        disabled={loading || !imageUri}
      />

      {loading ? <ActivityIndicator style={styles.spinner} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {classification ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Result</Text>
          <Text>label: {classification.label}</Text>
          {Object.entries(classification.scores)
            .sort(([, a], [, b]) => b - a)
            .map(([label, score]) => (
              <Text key={label}>
                {label}: {(score * 100).toFixed(1)}%
              </Text>
            ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
