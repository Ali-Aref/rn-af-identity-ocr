import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DocumentClassificationScreen } from './screens/DocumentClassificationScreen';
import { OcrScreen } from './screens/OcrScreen';
import { styles } from './styles';

type Screen = 'ocr' | 'classification';

const SCREENS: { key: Screen; label: string }[] = [
  { key: 'ocr', label: 'OCR' },
  { key: 'classification', label: 'Classification' },
];

export default function App() {
  const [screen, setScreen] = useState<Screen>('ocr');

  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {SCREENS.map((s) => (
          <Pressable
            key={s.key}
            onPress={() => setScreen(s.key)}
            style={[styles.tab, screen === s.key && styles.tabActive]}
          >
            <Text style={[styles.tabText, screen === s.key && styles.tabTextActive]}>
              {s.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {screen === 'ocr' ? <OcrScreen /> : <DocumentClassificationScreen />}
    </View>
  );
}
