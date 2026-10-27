// Graphics quality presets (Low / Medium / High / Ultra).

export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export interface Quality {
  name: QualityName;
  level: number; // 0..3
  resScale: number;
  dprCap: number;
  csm: boolean;
  cascades: number;
  shadowMapSize: number;
  ao: boolean;
  aoHalfRes: boolean;
  bakeAO: boolean;
  aoRays: number;
  clouds: boolean;
  cloudScale: number;
  cloudSteps: number;
  godrays: boolean;
  bloom: boolean;
  smaa: boolean;
  grain: boolean;
  cubeEvery: number; // 0 = static env only
  cubeRes: number;
  particles: number; // budget multiplier
  foliage: number; // density multiplier
  motionBlur: boolean;
}

export const QUALITY: Record<QualityName, Quality> = {
  low: {
    name: 'low', level: 0, resScale: 0.6, dprCap: 1.5, csm: false, cascades: 1, shadowMapSize: 2048, ao: false, aoHalfRes: true,
    bakeAO: true, aoRays: 8, clouds: true, cloudScale: 0.125, cloudSteps: 18, godrays: false, bloom: true, smaa: true, grain: false,
    cubeEvery: 0, cubeRes: 64, particles: 0.35, foliage: 0.35, motionBlur: false,
  },
  medium: {
    name: 'medium', level: 1, resScale: 0.72, dprCap: 2, csm: true, cascades: 2, shadowMapSize: 2048, ao: false, aoHalfRes: true,
    bakeAO: true, aoRays: 12, clouds: true, cloudScale: 0.16, cloudSteps: 24, godrays: true, bloom: true, smaa: true, grain: true,
    cubeEvery: 1, cubeRes: 96, particles: 0.6, foliage: 0.5, motionBlur: false,
  },
  high: {
    name: 'high', level: 2, resScale: 0.68, dprCap: 2, csm: true, cascades: 3, shadowMapSize: 2048, ao: true, aoHalfRes: true,
    bakeAO: true, aoRays: 16, clouds: true, cloudScale: 0.22, cloudSteps: 30, godrays: true, bloom: true, smaa: true, grain: true,
    cubeEvery: 1, cubeRes: 128, particles: 1, foliage: 0.8, motionBlur: true,
  },
  ultra: {
    name: 'ultra', level: 3, resScale: 1, dprCap: 2, csm: true, cascades: 4, shadowMapSize: 4096, ao: true, aoHalfRes: false,
    bakeAO: true, aoRays: 20, clouds: true, cloudScale: 0.3, cloudSteps: 48, godrays: true, bloom: true, smaa: true, grain: true,
    cubeEvery: 1, cubeRes: 192, particles: 1.3, foliage: 1.4, motionBlur: true,
  },
};
