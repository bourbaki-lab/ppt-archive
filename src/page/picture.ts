/** The colours of a photograph of the slide, one for each pixel the slide itself has. */
export async function load(url: string, box: DOMRect): Promise<ImageData> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = new OffscreenCanvas(Math.round(box.width), Math.round(box.height));
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
