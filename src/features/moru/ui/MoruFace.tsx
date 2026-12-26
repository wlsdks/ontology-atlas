import { faceUrl, type FigureFace } from '../model/figure-clips';

export function MoruFace({ face }: { face: FigureFace }) {
  return <img src={faceUrl(face)} alt="" width={32} height={32} draggable={false} className="block size-8 max-w-none [image-rendering:pixelated]" />;
}
