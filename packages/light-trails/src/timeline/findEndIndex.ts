import { TrailFrame } from '../types'

/** Index of the last frame that starts exactly at the end of the animation */
export const findEndIndex = (total: number, frames: TrailFrame[]): number =>
    Math.max(
        0,
        ...frames
            .filter((frame) => frame.startAt === total)
            .map((frame) => frame.startIndex),
    )
