import { useRef, useState } from 'react';
import { Button, Image, Modal, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { styles } from '../styles';
import { CropModal } from './CropModal';

type Props = {
  imageUri: string | null;
  onChange: (uri: string) => void;
  disabled?: boolean;
  onError: (message: string) => void;
};

export function ImageSourcePicker({ imageUri, onChange, disabled, onError }: Props) {
  const cameraRef = useRef<CameraView>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [showCrop, setShowCrop] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const onPickGallery = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      onError('Photo library permission is required.');
      return;
    }

    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
    });
    if (!picked.canceled && picked.assets[0]?.uri) {
      onChange(picked.assets[0].uri);
    }
  };

  const onOpenCamera = async () => {
    if (!cameraPermission?.granted) {
      const next = await requestCameraPermission();
      if (!next.granted) {
        onError('Camera permission is required.');
        return;
      }
    }
    setShowCamera(true);
  };

  const onCapture = async () => {
    const photo = await cameraRef.current?.takePictureAsync({
      quality: 1,
      shutterSound: false,
    });
    if (photo?.uri) {
      onChange(photo.uri);
      setShowCamera(false);
    }
  };

  return (
    <>
      <View style={styles.row}>
        <View style={styles.rowBtn}>
          <Button title="Gallery" onPress={onPickGallery} disabled={disabled} />
        </View>
        <View style={styles.rowBtn}>
          <Button title="Camera" onPress={onOpenCamera} disabled={disabled} />
        </View>
      </View>

      {imageUri ? (
        <>
          <Image source={{ uri: imageUri }} style={styles.preview} resizeMode="contain" />
          <Button title="Crop" onPress={() => setShowCrop(true)} disabled={disabled} />
        </>
      ) : (
        <View style={styles.previewPlaceholder}>
          <Text style={styles.placeholderText}>No image selected</Text>
        </View>
      )}

      <CropModal
        uri={imageUri}
        visible={showCrop && imageUri !== null}
        onCancel={() => setShowCrop(false)}
        onCropped={(uri) => {
          setShowCrop(false);
          onChange(uri);
        }}
      />

      <Modal visible={showCamera} animationType="slide">
        <View style={styles.cameraScreen}>
          <CameraView ref={cameraRef} style={styles.camera} facing="back" />
          <View style={styles.cameraActions}>
            <Button title="Cancel" onPress={() => setShowCamera(false)} />
            <Button title="Capture" onPress={onCapture} />
          </View>
        </View>
      </Modal>
    </>
  );
}
