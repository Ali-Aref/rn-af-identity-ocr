import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Button,
  Image,
  Modal,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

type CropRect = { x: number; y: number; w: number; h: number };
type Corner = 'tl' | 'tr' | 'bl' | 'br';
type DragMode = Corner | 'move' | 'l' | 'r' | 't' | 'b';
type Props = {
  uri: string | null;
  visible: boolean;
  onCancel: () => void;
  onCropped: (uri: string) => void;
};

const MIN_SIZE = 0.08;
const DEFAULT_CROP: CropRect = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function applyDelta(mode: DragMode, start: CropRect, dx: number, dy: number): CropRect {
  let { x, y, w, h } = start;
  if (mode === 'move') {
    return {
      x: clamp(x + dx, 0, 1 - w),
      y: clamp(y + dy, 0, 1 - h),
      w,
      h,
    };
  }
  if (mode.includes('l')) {
    const nextX = clamp(x + dx, 0, x + w - MIN_SIZE);
    w += x - nextX;
    x = nextX;
  }
  if (mode.includes('r')) {
    w = clamp(w + dx, MIN_SIZE, 1 - x);
  }
  if (mode.includes('t')) {
    const nextY = clamp(y + dy, 0, y + h - MIN_SIZE);
    h += y - nextY;
    y = nextY;
  }
  if (mode.includes('b')) {
    h = clamp(h + dy, MIN_SIZE, 1 - y);
  }
  return { x, y, w, h };
}

export function CropModal({ uri, visible, onCancel, onCropped }: Props) {
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  const [stage, setStage] = useState<{ width: number; height: number } | null>(null);
  const [crop, setCrop] = useState<CropRect>(DEFAULT_CROP);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !uri) return;
    let cancelled = false;
    setImageSize(null);
    setError(null);
    setCrop(DEFAULT_CROP);

    ImageManipulator.manipulate(uri)
      .renderAsync()
      .then((image) => {
        if (!cancelled) setImageSize({ width: image.width, height: image.height });
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });

    return () => {
      cancelled = true;
    };
  }, [uri, visible]);

  const imageRect = useMemo(() => {
    if (!imageSize || !stage) return null;
    const scale = Math.min(stage.width / imageSize.width, stage.height / imageSize.height);
    const width = imageSize.width * scale;
    const height = imageSize.height * scale;
    return {
      x: (stage.width - width) / 2,
      y: (stage.height - height) / 2,
      width,
      height,
    };
  }, [imageSize, stage]);

  const latest = useRef({
    crop,
    width: imageRect?.width ?? 0,
    height: imageRect?.height ?? 0,
  });
  latest.current = {
    crop,
    width: imageRect?.width ?? 0,
    height: imageRect?.height ?? 0,
  };
  const drag = useRef<{ mode: DragMode | null; start: CropRect }>({
    mode: null,
    start: crop,
  });

  const cropGesture = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          const { crop: currentCrop, width, height } = latest.current;
          if (!width || !height) return;

          const x = event.nativeEvent.locationX;
          const y = event.nativeEvent.locationY;
          const left = currentCrop.x * width;
          const right = (currentCrop.x + currentCrop.w) * width;
          const top = currentCrop.y * height;
          const bottom = (currentCrop.y + currentCrop.h) * height;
          const cornerHit = 36;
          const edgeHit = 24;
          const nearLeft = Math.abs(x - left) <= cornerHit;
          const nearRight = Math.abs(x - right) <= cornerHit;
          const nearTop = Math.abs(y - top) <= cornerHit;
          const nearBottom = Math.abs(y - bottom) <= cornerHit;

          let mode: DragMode | null = null;
          if (nearLeft && nearTop) mode = 'tl';
          else if (nearRight && nearTop) mode = 'tr';
          else if (nearLeft && nearBottom) mode = 'bl';
          else if (nearRight && nearBottom) mode = 'br';
          else if (x >= left && x <= right && Math.abs(y - top) <= edgeHit) mode = 't';
          else if (x >= left && x <= right && Math.abs(y - bottom) <= edgeHit) mode = 'b';
          else if (y >= top && y <= bottom && Math.abs(x - left) <= edgeHit) mode = 'l';
          else if (y >= top && y <= bottom && Math.abs(x - right) <= edgeHit) mode = 'r';
          else if (x >= left && x <= right && y >= top && y <= bottom) mode = 'move';

          drag.current = { mode, start: currentCrop };
        },
        onPanResponderMove: (_, gesture) => {
          const { mode, start } = drag.current;
          if (!mode) return;
          const { width, height } = latest.current;
          setCrop(applyDelta(mode, start, gesture.dx / width, gesture.dy / height));
        },
        onPanResponderRelease: () => {
          drag.current.mode = null;
        },
        onPanResponderTerminate: () => {
          drag.current.mode = null;
        },
      }),
    []
  );

  const onApply = async () => {
    if (!uri || !imageSize) return;
    const originX = Math.round(crop.x * imageSize.width);
    const originY = Math.round(crop.y * imageSize.height);
    const width = Math.max(1, Math.round(crop.w * imageSize.width));
    const height = Math.max(1, Math.round(crop.h * imageSize.height));

    setApplying(true);
    setError(null);
    try {
      const context = ImageManipulator.manipulate(uri);
      context.crop({
        originX,
        originY,
        width: Math.min(width, imageSize.width - originX),
        height: Math.min(height, imageSize.height - originY),
      });
      const rendered = await context.renderAsync();
      const saved = await rendered.saveAsync({ compress: 1, format: SaveFormat.PNG });
      onCropped(saved.uri);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setApplying(false);
    }
  };

  const cropLeft = imageRect ? crop.x * imageRect.width : 0;
  const cropTop = imageRect ? crop.y * imageRect.height : 0;
  const cropWidth = imageRect ? crop.w * imageRect.width : 0;
  const cropHeight = imageRect ? crop.h * imageRect.height : 0;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={styles.screen}>
        <Text style={styles.title}>Crop image</Text>

        <View style={styles.stage} onLayout={(e) => setStage(e.nativeEvent.layout)}>
          {uri && imageRect ? (
            <>
              <Image
                source={{ uri }}
                style={{
                  position: 'absolute',
                  left: imageRect.x,
                  top: imageRect.y,
                  width: imageRect.width,
                  height: imageRect.height,
                }}
                resizeMode="stretch"
              />
              <View
                style={{
                  position: 'absolute',
                  left: imageRect.x,
                  top: imageRect.y,
                  width: imageRect.width,
                  height: imageRect.height,
                }}
                {...cropGesture.panHandlers}
              >
                <View
                  pointerEvents="none"
                  style={[styles.shade, { left: 0, top: 0, width: imageRect.width, height: cropTop }]}
                />
                <View
                  pointerEvents="none"
                  style={[
                    styles.shade,
                    {
                      left: 0,
                      top: cropTop + cropHeight,
                      width: imageRect.width,
                      height: Math.max(0, imageRect.height - cropTop - cropHeight),
                    },
                  ]}
                />
                <View
                  pointerEvents="none"
                  style={[styles.shade, { left: 0, top: cropTop, width: cropLeft, height: cropHeight }]}
                />
                <View
                  pointerEvents="none"
                  style={[
                    styles.shade,
                    {
                      left: cropLeft + cropWidth,
                      top: cropTop,
                      width: Math.max(0, imageRect.width - cropLeft - cropWidth),
                      height: cropHeight,
                    },
                  ]}
                />
                <View
                  pointerEvents="none"
                  style={[
                    styles.cropBox,
                    {
                      left: cropLeft,
                      top: cropTop,
                      width: cropWidth,
                      height: cropHeight,
                    },
                  ]}
                >
                  <View style={[styles.handle, styles.tl]} />
                  <View style={[styles.handle, styles.tr]} />
                  <View style={[styles.handle, styles.bl]} />
                  <View style={[styles.handle, styles.br]} />
                  <View
                    style={[
                      styles.edge,
                      { left: Math.max(0, cropWidth / 2 - 18), top: -3, width: 36, height: 6 },
                    ]}
                  />
                  <View
                    style={[
                      styles.edge,
                      { left: Math.max(0, cropWidth / 2 - 18), bottom: -3, width: 36, height: 6 },
                    ]}
                  />
                  <View
                    style={[
                      styles.edge,
                      { left: -3, top: Math.max(0, cropHeight / 2 - 18), width: 6, height: 36 },
                    ]}
                  />
                  <View
                    style={[
                      styles.edge,
                      { right: -3, top: Math.max(0, cropHeight / 2 - 18), width: 6, height: 36 },
                    ]}
                  />
                </View>
              </View>
            </>
          ) : (
            <ActivityIndicator />
          )}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.actions}>
          <View style={styles.action}>
            <Button title="Reset" onPress={() => setCrop(DEFAULT_CROP)} disabled={applying} />
          </View>
          <View style={styles.action}>
            <Button title="Cancel" onPress={onCancel} disabled={applying} />
          </View>
          <View style={styles.action}>
            <Button
              title={applying ? 'Cropping…' : 'Apply crop'}
              onPress={onApply}
              disabled={applying || !imageSize}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#111', paddingTop: 40, paddingBottom: 24 },
  title: { color: '#fff', fontSize: 18, fontWeight: '600', paddingHorizontal: 20, marginBottom: 12 },
  stage: { flex: 1, margin: 20, overflow: 'hidden' },
  shade: { position: 'absolute', backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  cropBox: { position: 'absolute', borderWidth: 2, borderColor: '#fff' },
  handle: {
    position: 'absolute',
    width: 28,
    height: 28,
    backgroundColor: '#fff',
    borderRadius: 14,
  },
  tl: { left: -14, top: -14 },
  tr: { right: -14, top: -14 },
  bl: { left: -14, bottom: -14 },
  br: { right: -14, bottom: -14 },
  edge: { position: 'absolute', backgroundColor: '#fff', borderRadius: 3 },
  error: { color: '#ff6b6b', paddingHorizontal: 20, marginBottom: 8 },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 20 },
  action: { flex: 1 },
});
