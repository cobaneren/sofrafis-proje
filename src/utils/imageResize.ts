export interface ResizedImagePayload {
  base64: string;
  mimeType: string;
  width: number;
  height: number;
  previewUrl: string;
}

/**
 * Downscales an image File to a maximum dimension of 1024px (preserving aspect ratio)
 * before sending to the AI endpoint. Output is kept strictly in memory and NEVER
 * written to localStorage.
 */
export function resizeImageForAi(
  file: File,
  maxDimension: number = 1024,
  quality: number = 0.82
): Promise<ResizedImagePayload> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const { width: origW, height: origH } = img;
        let targetW = origW;
        let targetH = origH;

        if (origW > maxDimension || origH > maxDimension) {
          if (origW >= origH) {
            targetW = maxDimension;
            targetH = Math.max(1, Math.round((origH * maxDimension) / origW));
          } else {
            targetH = maxDimension;
            targetW = Math.max(1, Math.round((origW * maxDimension) / origH));
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Görsel işlenemedi.'));
          return;
        }

        ctx.drawImage(img, 0, 0, targetW, targetH);
        const mimeType = 'image/jpeg';
        const dataUrl = canvas.toDataURL(mimeType, quality);
        const base64 = dataUrl.split(',')[1] ?? '';

        URL.revokeObjectURL(objectUrl);
        resolve({
          base64,
          mimeType,
          width: targetW,
          height: targetH,
          previewUrl: dataUrl,
        });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Fotoğraf okunamadı. JPEG, PNG veya WebP bir görsel seç.'));
    };

    img.src = objectUrl;
  });
}
