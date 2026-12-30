// 버그 제보에 붙일 사진을 보내기 전에 브라우저에서 줄인다: JPEG, 긴 변 1600px 이하, 한 장 380KB 이하.
// 캔버스에 다시 그려 저장하므로 찍은 위치 같은 사진 속 정보는 따라가지 않는다. 투명한 부분은 흰색이 된다.
export type Photo = { id: number; data: string; w: number; h: number };

const MAX_BYTES = 380_000;
const SIDES = [1600, 1280, 1024, 800, 640];
const QUALITY = [0.82, 0.72, 0.62, 0.52];

const toBlob = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));

const toBase64 = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

export async function shrinkPhoto(file: File): Promise<Omit<Photo, "id">> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const sw = img.naturalWidth;
    const sh = img.naturalHeight;
    if (!sw || !sh) throw new Error("빈 사진");
    for (const side of SIDES) {
      const k = Math.min(1, side / Math.max(sw, sh));
      const w = Math.max(1, Math.round(sw * k));
      const h = Math.max(1, Math.round(sh * k));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("그릴 수 없음");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);
      for (const q of QUALITY) {
        const blob = await toBlob(canvas, q);
        if (blob && blob.size <= MAX_BYTES) return { data: await toBase64(blob), w, h };
      }
    }
    throw new Error("줄여도 너무 큼");
  } finally {
    URL.revokeObjectURL(url);
  }
}
