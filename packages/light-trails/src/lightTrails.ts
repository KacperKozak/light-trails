import { findEndIndex } from './timeline/findEndIndex'
import { findTextStepTime } from './timeline/findTextStepTime'
import { prepareFrames } from './timeline/prepareFrames'
import { createRender } from './timeline/createRender'
import { totalDuration } from './timeline/totalDuration'
import { FrameType, SimpleTrailFunction, TrailFrame } from './types'

export interface LightTrailsInstance {
    prepare: () => void
    play: () => void
    pause: () => void
    seek(t: number, offsetIndex?: number): void
    getStatus(): LightingStatus

    findPrevPauseTime(): number
    findNextPauseTime(): number

    total: number
    __dev: {
        options: LightTrailsOptions
        frames: TrailFrame[]
    }
}

export interface LightingStatus {
    playing: boolean
    ended: boolean
    started: boolean
    currentTime: number
    currentTimeIndex: number
    total: number
}

interface LightTrailsOptions {
    onPlay?(): void
    onPause?(manual: boolean): void
    onComplete?(): void
    onUpdate?(): void
}

export const lightTrails = (
    trailFunction: SimpleTrailFunction,
    options: LightTrailsOptions = {},
): LightTrailsInstance => {
    let currentTime = 0
    let currentTimeIndex = 0
    let playing = false
    let finished = false
    let requestId = 0
    // Every play/pause starts a new run, so a stale loop can recognize itself and stop
    let currentRun = 0

    const frames = prepareFrames(trailFunction(0))
    const total = totalDuration(frames)
    const endIndex = findEndIndex(total, frames)
    const render = createRender(frames)

    const prepare = () => {
        render(currentTime, currentTimeIndex, true)
    }

    const seek = (time: number, offsetIndex = time >= total ? endIndex : 0) => {
        currentTime = time
        currentTimeIndex = offsetIndex
        finished = time >= total && offsetIndex >= endIndex
        updateOnCurrent()
    }

    const updateOnCurrent = (force = false) => {
        render(currentTime, currentTimeIndex, force)
        options.onUpdate?.()
    }

    const rewind = () => {
        currentTime = 0
        currentTimeIndex = 0
        finished = false
        // Index -1 is before every frame, even those which start at 0
        render(0, -1)
    }

    const play = () => {
        if (playing) return

        const run = ++currentRun
        let prevFrameTime: number | undefined
        let firstUpdate = true
        playing = true

        if (finished) rewind()

        options.onPlay?.()

        const step = (time: number) => {
            if (prevFrameTime === undefined) {
                prevFrameTime = time
                // skip first frame
                requestId = requestAnimationFrame(step)
                return
            }

            const diff = time - prevFrameTime
            prevFrameTime = time

            const { nextTime, nextTimeIndex, pause, end } = findTextStepTime(
                currentTime,
                currentTimeIndex,
                currentTime + diff,
                total,
                endIndex,
                frames,
            )

            currentTime = nextTime
            currentTimeIndex = nextTimeIndex
            finished = end

            updateOnCurrent(firstUpdate)
            firstUpdate = false

            // Paused from a callback during the update
            if (run !== currentRun) return

            if (end) {
                playing = false
                options.onComplete?.()
                return
            }

            if (pause) {
                playing = false
                options.onPause?.(false)
                return
            }

            requestId = requestAnimationFrame(step)
        }

        // Paused from a callback before the first frame
        if (run !== currentRun) return

        requestId = requestAnimationFrame(step)
    }

    const pause = () => {
        if (!playing) return

        playing = false
        currentRun++
        cancelAnimationFrame(requestId)
        options.onPause?.(true)
    }

    const getStatus = (): LightingStatus => ({
        playing,
        ended: currentTime === total,
        started: currentTime > 0,
        currentTime,
        currentTimeIndex,
        total,
    })

    const findNextPauseTime = () => {
        const frame = frames.find(
            (frame) => frame.type === FrameType.Pause && frame.startAt > currentTime,
        )

        if (frame) return frame.startAt
        return total
    }

    const findPrevPauseTime = () => {
        const frame = [...frames]
            .reverse()
            .find(
                (frame) => frame.type === FrameType.Pause && frame.startAt < currentTime,
            )

        if (frame) return frame.startAt
        return 0
    }

    return {
        prepare,
        play,
        pause,
        seek,
        total,
        getStatus,
        findNextPauseTime,
        findPrevPauseTime,
        __dev: { options, frames },
    }
}
