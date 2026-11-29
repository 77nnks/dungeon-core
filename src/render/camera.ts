import { PerspectiveCamera } from 'three';

export const BOARD_TARGET = [10.6, 0, 10.2] as const;
export const BOARD_EYE = [24.7, 20.4, 26.2] as const;
export const BOARD_FOV = 43;

export function startingCamera(aspect: number) {
  const camera = new PerspectiveCamera(BOARD_FOV, aspect, 0.08, 155);
  camera.position.set(...BOARD_EYE);
  camera.lookAt(...BOARD_TARGET);
  camera.updateMatrixWorld();
  return camera;
}
