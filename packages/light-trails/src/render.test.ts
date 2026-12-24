import { describe, expect, test } from 'bun:test'
import {
    cascade,
    delay,
    fromTo,
    lightTrails,
    parallel,
    sequence,
    set,
    SimpleTrailFunction,
    styleRenderer,
    trail,
    TrailFrame,
    TrailFunction,
    val,
    Values,
} from './'

let writes = 0

const createElement = () => {
    const style = new Proxy({} as Values, {
        set(target, key: string, value) {
            writes++
            target[key] = value
            return true
        },
    })
    return { style } as unknown as HTMLElement
}

const createRandom = (seed: number) => () =>
    (seed = (seed * 16807) % 2147483647) / 2147483647

/** The simplest correct algorithm: everything back to the start, then apply in order */
const expectedValues = (frames: TrailFrame[], time: number, element: HTMLElement) => {
    const values: Values = {}
    const own = frames.filter(
        (frame) =>
            'renderer' in frame && (frame.renderer as unknown) === styleRenderer(element),
    )

    for (const frame of [...own].reverse()) {
        if (frame.type === 'Tween')
            for (const key in frame.values) values[key] = frame.values[key](0)
        if (frame.type === 'Set')
            for (const key in frame.values) values[key] = frame.values[key][0]
    }
    for (const frame of own) {
        if (frame.startAt > time) continue
        if (frame.startAt === time && frame.startIndex > 0) continue
        if (frame.type === 'Tween') {
            const n = Math.min((time - frame.startAt) / frame.duration, 1)
            for (const key in frame.values)
                values[key] = frame.values[key](frame.easing(n))
        }
        if (frame.type === 'Set')
            for (const key in frame.values) values[key] = frame.values[key][1]
    }
    return values
}

const expectedStyle = ({ x, y, rotate, scale, ...styles }: Values) => {
    const transform = [
        (x !== undefined || y !== undefined) && `translate(${x ?? 0}, ${y ?? 0})`,
        rotate !== undefined && `rotate(${rotate})`,
        scale !== undefined && `scale(${scale})`,
    ]
        .filter(Boolean)
        .join(' ')
    return transform ? { ...styles, transform } : styles
}

const createRandomTrail = (random: () => number, elements: HTMLElement[]) => {
    const int = (max: number) => Math.floor(random() * max)

    const createOperator = (): TrailFunction => {
        const all: Values = {
            opacity: val(int(5), int(5)),
            x: val(int(50), int(50), 'px'),
            y: val(int(50), int(50), 'px'),
            scale: val(int(5), int(5)),
            rotate: val(int(90), int(90), 'deg'),
        }
        const keys = Object.keys(all).filter(() => random() < 0.4)
        const type = random()
        if (type < 0.2) return delay(int(10) * 10)
        if (type < 0.4) return set({ display: ['none', 'block'], opacity: [int(5), 1] })
        return fromTo(
            Object.fromEntries(keys.map((key) => [key, all[key]])),
            (1 + int(10)) * 10,
        )
    }

    // More trails than elements, so some elements are animated by several of them
    const trails: SimpleTrailFunction[] = Array.from({ length: 6 }, () =>
        trail(
            styleRenderer(elements[int(elements.length)]),
            Array.from({ length: 1 + int(5) }, createOperator),
        ),
    )

    return parallel([
        sequence(trails.slice(0, 2)),
        cascade(trails.slice(2, 4), { offset: (i) => i * 30 }),
        ...trails.slice(4),
    ])
}

describe('render', () => {
    test('gives the same result in any direction', () => {
        for (let seed = 1; seed <= 300; seed++) {
            const random = createRandom(seed)
            const elements = [createElement(), createElement(), createElement()]
            const anim = lightTrails(createRandomTrail(random, elements))
            const { frames } = anim.__dev

            const steps = Array.from({ length: 11 }, (_, i) => (anim.total * i) / 10)
            const jumps = Array.from({ length: 20 }, () =>
                random() < 0.5
                    ? frames[Math.floor(random() * frames.length)].startAt
                    : random() * anim.total,
            )

            for (const time of [...steps, ...[...steps].reverse(), ...jumps]) {
                anim.seek(time, 0)
                for (const element of elements) {
                    expect({ ...element.style } as Values).toEqual(
                        expectedStyle(expectedValues(frames, time, element)),
                    )
                }
            }
        }
    })

    test('writes only changed values', () => {
        const element = createElement()
        const anim = lightTrails(
            trail(styleRenderer(element), [
                delay(100),
                fromTo({ opacity: val(0, 1), x: val(0, 50, 'px') }, 100),
                delay(100),
            ]),
        )
        const countWrites = (time: number) => {
            writes = 0
            anim.seek(time)
            return writes
        }

        expect(countWrites(0)).toBe(2)
        expect(countWrites(50)).toBe(0)
        expect(countWrites(150)).toBe(2)
        expect(countWrites(220)).toBe(2)
        expect(countWrites(250)).toBe(0)
        expect(countWrites(50)).toBe(2)
    })

    test('takes the element back from another animation', () => {
        const element = createElement()
        const create = (from: number, to: number) =>
            lightTrails(
                trail(styleRenderer(element), [
                    fromTo({ opacity: val(from, to) }, 100),
                    delay(100),
                ]),
            )
        const a = create(0, 1)
        const b = create(5, 6)

        a.seek(150)
        b.seek(150)
        expect(element.style.opacity as unknown).toBe(6)
        a.seek(160)
        expect(element.style.opacity as unknown).toBe(1)
    })

    test('prepare() restores styles modified from outside', () => {
        const element = createElement()
        const anim = lightTrails(
            trail(styleRenderer(element), [fromTo({ opacity: val(0, 1) }, 100)]),
        )

        anim.prepare()
        element.style.opacity = '0.5'
        anim.prepare()
        expect(element.style.opacity as unknown).toBe(0)
    })
})
