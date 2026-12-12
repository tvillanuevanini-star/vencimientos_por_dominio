(function () {
  function isSupportedImageFile(file) {
    if (!file) return false;
    if (file.type && file.type.startsWith('image/')) return true;
    return /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(file.name || '');
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(img);
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(
          new Error(
            'No se pudo leer la imagen seleccionada. Probá sacando la foto directamente con la cámara.'
          )
        );
      };

      img.src = objectUrl;
    });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || '');
        const commaIndex = result.indexOf(',');
        resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
      };
      reader.onerror = () => reject(new Error('No se pudo preparar la foto para enviarla.'));
      reader.readAsDataURL(blob);
    });
  }

  async function compressImage(file, baseName = 'adjunto') {
    const cfg = window.VENCIMIENTOS_CONFIG || {};
    const maxSide = cfg.IMAGE_MAX_SIDE || 1400;
    const quality = cfg.IMAGE_QUALITY || 0.78;

    if (!isSupportedImageFile(file)) {
      throw new Error('Seleccioná un archivo de imagen válido.');
    }

    const img = await loadImageFromFile(file);
    const originalWidth = img.naturalWidth || img.width;
    const originalHeight = img.naturalHeight || img.height;

    const longestSide = Math.max(originalWidth, originalHeight);
    const scale = longestSide > maxSide ? maxSide / longestSide : 1;
    const targetWidth = Math.max(1, Math.round(originalWidth * scale));
    const targetHeight = Math.max(1, Math.round(originalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Tu navegador no pudo procesar la foto. Probá con otro navegador.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('No se pudo comprimir la foto.'));
        },
        'image/jpeg',
        quality
      );
    });

    const cleanName = `${String(baseName).replace(/[^a-z0-9_-]/gi, '_').toLowerCase()}.jpg`;
    const base64 = await blobToBase64(blob);

    return {
      fileName: cleanName,
      mimeType: 'image/jpeg',
      base64,
      previewUrl: URL.createObjectURL(blob),
      originalBytes: file.size || 0,
      compressedBytes: blob.size,
      width: targetWidth,
      height: targetHeight,
    };
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${Math.round(kb)} KB`;
    return `${(kb / 1024).toFixed(1)} MB`;
  }

  window.VENCIMIENTOS_IMAGE = {
    compressImage,
    formatBytes,
  };
})();
