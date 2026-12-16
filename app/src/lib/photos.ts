import * as ImagePicker from 'expo-image-picker';

import type { PickedPhoto } from '@/api/client';

/** Opens the camera or library. Empty if the user backs out; throws with a readable message if access is off. */
export async function pickPhotos(from: 'camera' | 'library', max = 1): Promise<PickedPhoto[]> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, allowsMultipleSelection: from === 'library' && max > 1, selectionLimit: max };
  if (from === 'camera') {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) throw new Error('Camera access is off. Turn it on for Raven in Settings.');
  }
  const result = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return [];
  return result.assets.slice(0, max).map((a, i) => ({ uri: a.uri, name: a.fileName ?? `photo-${i}.jpg`, type: a.mimeType ?? 'image/jpeg', file: a.file }));
}
