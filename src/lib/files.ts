export async function loadFileToImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Failed to decode image"));
      i.src = url;
    });
    return img;
  } finally {
    // Don't revoke, to allow switching between models.
    // setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
