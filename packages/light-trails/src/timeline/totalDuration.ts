import { TrailFrame } from '../types'

export const totalDuration = (frames: TrailFrame[]): number =>
    Math.max(0, ...frames.map((frame) => frame.startAt + frame.duration))
