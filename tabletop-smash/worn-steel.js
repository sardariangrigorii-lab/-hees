import * as T from "three";
import steelURL from "./scuffed-steel.webp";

const colour = new T.TextureLoader().load(steelURL);
colour.colorSpace = T.SRGBColorSpace;
colour.wrapS = colour.wrapT = T.RepeatWrapping;
colour.anisotropy = 8;
const height = colour.clone();
height.colorSpace = T.NoColorSpace;
height.needsUpdate = true;
export function abrasionMetal(tint = 0xffffff) {
  return new T.MeshStandardMaterial({
    color: tint,
    map: colour,
    metalness: 0.59,
    roughness: 0.65,
    bumpMap: height,
    bumpScale: 0.0018,
    envMapIntensity: 0.74,
  });
}
