/**
 * Turns a picture into a PNG, at most `longest` pixels on its longest side, for logos.
 * Returns the PNG as base64, the way the back end takes it.
 */
export async function toPng(file: File, longest = 1200): Promise<string> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    throw new Error("That file isn't a picture that can be used. Try a PNG or JPG.");
  }
  const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL('image/png').split(',')[1];
}
