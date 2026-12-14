declare module "upng-js" {
  interface UpngFrame {
    rect: { x: number; y: number; width: number; height: number };
    delay: number;
    dispose: number;
    blend: number;
  }

  interface UpngImage {
    width: number;
    height: number;
    depth: number;
    ctype: number;
    frames: UpngFrame[];
    tabs: Record<string, unknown>;
    data: ArrayBuffer;
  }

  const UPNG: {
    decode(buffer: ArrayBuffer): UpngImage;
    toRGBA8(image: UpngImage): ArrayBuffer[];
  };

  export default UPNG;
}
