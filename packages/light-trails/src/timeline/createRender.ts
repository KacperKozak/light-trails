import { limit, mapValues } from '../helpers'
import { ElementRenderer, isElementRenderer } from '../renderers/styleRenderer'
import { FrameType, TrailFrame, TrailFrameSet, TrailFrameTween, Values } from '../types'
import { shouldSkipFrame } from './shouldSkipFrame'

type ValuesFrame = TrailFrameSet | TrailFrameTween

interface ElementTarget {
    renderer: ElementRenderer
    /** All frames of the element, in timeline order */
    frames: ValuesFrame[]
    /** Frames grouped by the value they change, in timeline order */
    tracks: [key: string, frames: ValuesFrame[]][]
    /** How many frames had started in the last render, -1 when any was still running */
    settledCount: number
}

const initialValue = (frame: ValuesFrame, key: string) =>
    frame.type === FrameType.Tween ? frame.values[key](0) : frame.values[key][0]

const startedValue = (frame: ValuesFrame, key: string, currentTime: number) => {
    if (frame.type === FrameType.Set) return frame.values[key][1]

    const n = frame.duration ? limit((currentTime - frame.startAt) / frame.duration) : 1
    return frame.values[key](frame.easing(n))
}

const groupByElement = (frames: TrailFrame[]) => {
    const targets = new Map<ElementRenderer, ElementTarget>()
    const others: TrailFrame[] = []

    for (const frame of frames) {
        if (!('renderer' in frame) || !isElementRenderer(frame.renderer)) {
            others.push(frame)
            continue
        }

        const { renderer } = frame
        let target = targets.get(renderer)
        if (!target) {
            target = { renderer, frames: [], tracks: [], settledCount: -1 }
            targets.set(renderer, target)
        }

        target.frames.push(frame)
        for (const key of Object.keys(frame.values)) {
            const track = target.tracks.find(([trackKey]) => trackKey === key)
            if (track) track[1].push(frame)
            else target.tracks.push([key, [frame]])
        }
    }

    return { targets: [...targets.values()], others }
}

/**
 * Every render computes the state only from the given time, never from the previous
 * render, so the animation can go in any direction. Elements are written once per render
 * and only when something has changed.
 */
export const createRender = (frames: TrailFrame[]) => {
    const { targets, others } = groupByElement(frames)

    const renderElement = (
        target: ElementTarget,
        currentTime: number,
        currentTimeIndex: number,
        force: boolean,
    ) => {
        const { renderer, tracks } = target
        let startedCount = 0
        let running = false

        // Frames are sorted, so the started ones are always at the beginning
        for (const frame of target.frames) {
            if (shouldSkipFrame(currentTime, currentTimeIndex, frame)) break
            startedCount++
            if (currentTime < frame.startAt + frame.duration) running = true
        }

        const settledCount = running ? -1 : startedCount
        const isSame =
            !running &&
            settledCount === target.settledCount &&
            renderer.isLastWriter(target)

        target.settledCount = settledCount
        if (isSame && !force) return

        const values: Values = {}
        for (const [key, trackFrames] of tracks) {
            let current: ValuesFrame | undefined
            for (const frame of trackFrames) {
                if (shouldSkipFrame(currentTime, currentTimeIndex, frame)) break
                current = frame
            }
            values[key] = current
                ? startedValue(current, key, currentTime)
                : initialValue(trackFrames[0], key)
        }

        renderer.write(values, target, force)
    }

    /** `force` writes also unchanged values, in case something else has modified them */
    return (currentTime: number, currentTimeIndex: number, force = false) => {
        for (let i = others.length - 1; i >= 0; i--) {
            const frame = others[i]
            switch (frame.type) {
                case FrameType.Tween:
                    frame.renderer(mapValues(frame.values, (val) => val(0)))
                    break

                case FrameType.Set:
                    frame.renderer(mapValues(frame.values, (val) => val[0]))
                    break

                case FrameType.Callback:
                    if (
                        frame.isAfter !== false &&
                        shouldSkipFrame(currentTime, currentTimeIndex, frame)
                    ) {
                        frame.isAfter = false
                        frame.callback(false)
                    }
                    break
            }
        }

        for (const target of targets) {
            renderElement(target, currentTime, currentTimeIndex, force)
        }

        for (const frame of others) {
            if (shouldSkipFrame(currentTime, currentTimeIndex, frame)) continue

            switch (frame.type) {
                case FrameType.Tween:
                case FrameType.Set:
                    frame.renderer(
                        Object.fromEntries(
                            Object.keys(frame.values).map((key) => [
                                key,
                                startedValue(frame, key, currentTime),
                            ]),
                        ),
                    )
                    break

                case FrameType.Callback:
                    if (!frame.isAfter) {
                        frame.isAfter = true
                        frame.callback(true)
                    }
                    break
            }
        }
    }
}
