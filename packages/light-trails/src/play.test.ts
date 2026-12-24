import { beforeEach, describe, expect, jest, test } from 'bun:test'
import {
    action,
    delay,
    fromTo,
    lightTrails,
    parallel,
    pause,
    sequence,
    set,
    styleRenderer,
    trail,
    val,
} from './'

const FRAME = 10

let now = 0
let lastId = 0
let queue = new Map<number, (time: number) => void>()

const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
        now += FRAME
        const callbacks = queue
        queue = new Map()
        callbacks.forEach((callback) => callback(now))
    }
}

beforeEach(() => {
    now = 0
    queue = new Map()
    Object.assign(globalThis, {
        requestAnimationFrame: (callback: (time: number) => void) => {
            queue.set(++lastId, callback)
            return lastId
        },
        cancelAnimationFrame: (id: number) => queue.delete(id),
    })
})

const objectTrail = (target: object, operators: Parameters<typeof trail>[1]) =>
    trail((values) => Object.assign(target, values), operators)

describe('play', () => {
    test('plays to the end and completes once', () => {
        const values = { x: -1 }
        const onComplete = jest.fn()
        const anim = lightTrails(objectTrail(values, [fromTo({ x: val(0, 1) }, 100)]), {
            onComplete,
        })

        anim.play()
        tick(30)

        expect(values.x).toBe(1)
        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(anim.getStatus()).toMatchObject({ playing: false, ended: true })
        expect(queue.size).toBe(0)
    })

    test.each(['play', 'seek'])('applies all frames placed at the end (%s)', (method) => {
        const a = { done: false }
        const b = { done: false }
        const callback = jest.fn()
        const end = () => [delay(100), set({ done: [false, true] })]
        const anim = lightTrails(
            parallel([
                objectTrail(a, end()),
                objectTrail(b, [...end(), action(callback)]),
            ]),
        )

        if (method === 'play') {
            anim.play()
            tick(30)
        } else {
            anim.seek(anim.total)
        }

        expect([a.done, b.done]).toEqual([true, true])
        expect(callback).toHaveBeenLastCalledWith(true)
    })

    test('plays again from the beginning after the end', () => {
        const values = { x: -1 }
        let completed = 0
        const anim = lightTrails(objectTrail(values, [fromTo({ x: val(0, 1) }, 100)]), {
            onComplete() {
                if (++completed < 3) anim.play()
            },
        })

        anim.play()
        tick(14)
        expect(completed).toBe(1)
        expect(values.x).toBeLessThan(1)
        tick(60)
        expect(completed).toBe(3)
        expect(values.x).toBe(1)
    })

    test('stops at pause() and continues', () => {
        const onPause = jest.fn()
        const onComplete = jest.fn()
        const anim = lightTrails(trail(jest.fn(), [delay(50), pause(), delay(50)]), {
            onPause,
            onComplete,
        })

        anim.play()
        tick(30)
        expect(anim.getStatus()).toMatchObject({ playing: false, currentTime: 50 })
        expect(onPause.mock.calls).toEqual([[false]])

        anim.play()
        tick(30)
        expect(onComplete).toHaveBeenCalledTimes(1)
    })

    test('completes when resumed from pause() at the end', () => {
        const onComplete = jest.fn()
        const end = () => trail(jest.fn(), [delay(50), pause()])
        const anim = lightTrails(parallel([end(), end()]), { onComplete })

        for (let i = 0; i < 3; i++) {
            anim.play()
            tick(20)
        }

        expect(onComplete).toHaveBeenCalledTimes(1)
    })
})

describe('manual pause', () => {
    test('stops immediately and reports once', () => {
        const onPause = jest.fn()
        const anim = lightTrails(trail(jest.fn(), [delay(1000)]), { onPause })

        anim.play()
        tick(5)
        const { currentTime } = anim.getStatus()
        anim.pause()
        anim.pause()
        tick(5)

        expect(anim.getStatus().currentTime).toBe(currentTime)
        expect(onPause.mock.calls).toEqual([[true]])
    })

    test('does not speed up when resumed in the same frame', () => {
        const anim = lightTrails(trail(jest.fn(), [delay(1000)]))

        anim.play()
        tick(5)
        const { currentTime } = anim.getStatus()
        anim.pause()
        anim.play()
        expect(queue.size).toBe(1)
        tick(11)

        expect(anim.getStatus().currentTime - currentTime).toBe(100)
    })

    test('can be paused and resumed from onUpdate', () => {
        let restarted = false
        const anim = lightTrails(trail(jest.fn(), [delay(1000)]), {
            onUpdate() {
                if (restarted) return
                restarted = true
                anim.pause()
                anim.play()
            },
        })

        anim.play()
        tick(5)
        expect(queue.size).toBe(1)
    })
})

describe('action', () => {
    test('reports only changes', () => {
        const callback = jest.fn()
        const anim = lightTrails(
            trail(jest.fn(), [delay(50), action(callback), delay(50)]),
        )

        anim.play()
        tick(30)
        expect(callback.mock.calls).toEqual([[false], [true]])

        anim.seek(20)
        anim.seek(10)
        expect(callback.mock.calls).toEqual([[false], [true], [false]])
    })

    test('fires on every replay, even at the beginning', () => {
        const callback = jest.fn()
        const anim = lightTrails(trail(jest.fn(), [action(callback), delay(50)]))

        anim.play()
        tick(20)
        anim.play()
        tick(20)

        expect(callback.mock.calls.filter(([isAfter]) => isAfter)).toHaveLength(2)
    })
})

describe('transform', () => {
    const createElement = () => ({ style: { transform: '' } }) as unknown as HTMLElement

    test('keeps parts animated by previous frames', () => {
        const el = createElement()
        const anim = lightTrails(
            trail(styleRenderer(el), [
                fromTo({ x: val(0, 50, 'px') }, 100),
                fromTo({ rotate: val(0, 90, 'deg') }, 100),
            ]),
        )

        anim.seek(150)
        expect(el.style.transform).toBe('translate(50px, 0) rotate(45deg)')
        anim.seek(0)
        expect(el.style.transform).toBe('translate(0px, 0) rotate(0deg)')
    })

    test('merges separate trails of the same element', () => {
        const el = createElement()
        const anim = lightTrails(
            parallel([
                trail(styleRenderer(el), [fromTo({ x: val(0, 50, 'px') }, 100)]),
                trail(styleRenderer(el), [fromTo({ scale: val(0, 1) }, 100)]),
            ]),
        )

        anim.seek(100)
        expect(el.style.transform).toBe('translate(50px, 0) scale(1)')
    })
})

describe('empty composition', () => {
    test('has no duration and does not move other trails', () => {
        expect(lightTrails(parallel([])).total).toBe(0)
        expect(lightTrails(sequence([delay(100), parallel([]), delay(50)])).total).toBe(
            150,
        )
    })
})
