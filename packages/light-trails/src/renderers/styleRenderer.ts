import { Renderer, Values } from '../types'

/** Renderer of an element, remembers what was written to skip unchanged values */
export interface ElementRenderer extends Renderer {
    write: (values: Values, writer?: object, force?: boolean) => void
    isLastWriter: (writer: object) => boolean
    /** Only for inspector */
    __EL: ElementCSSInlineStyle
}

const TRANSFORM_KEYS = new Set([
    'x',
    'y',
    'scale',
    'scaleX',
    'scaleY',
    'skewX',
    'skewY',
    'rotate',
])

// One renderer per element, so separate trails and animations share the written state
const elementRenderers = new WeakMap<ElementCSSInlineStyle, ElementRenderer>()

export const isElementRenderer = (renderer: Renderer): renderer is ElementRenderer =>
    '__EL' in renderer

export const styleRenderer = (
    element: ElementCSSInlineStyle | HTMLElement,
): ElementRenderer => {
    const existing = elementRenderers.get(element)
    if (existing) return existing

    const written: Values = {}
    // `transform` is one CSS property, so parts set by other frames have to be remembered
    const transforms: Values = {}
    let lastWriter: object | undefined

    const write = (values: Values, writer?: object, force = false) => {
        lastWriter = writer
        const styles: Values = {}
        let stylesChanged = force
        let transformChanged = false

        for (const key in values) {
            const value = values[key]

            if (TRANSFORM_KEYS.has(key)) {
                if (value === undefined) continue
                if (force || transforms[key] !== value) transformChanged = true
                transforms[key] = value
            } else if (key === 'text') {
                if (value === undefined || (!force && written.text === value)) continue
                if (element instanceof HTMLElement) element.textContent = value
                written.text = value
            } else {
                if (written[key] !== value) stylesChanged = true
                styles[key] = value
            }
        }

        // Styles are written together, because shorthands can reset other properties
        if (stylesChanged) {
            Object.assign(written, styles)
            setCssValue(element, styles)
        }

        if (transformChanged) {
            setCssValue(element, { transform: getTransform(transforms) })
        }
    }

    const renderer: ElementRenderer = Object.assign(
        // Called directly it always writes, like any other renderer
        (values: Values) => write(values, undefined, true),
        {
            write,
            isLastWriter: (writer: object) => lastWriter === writer,
            __EL: element,
        },
    )

    elementRenderers.set(element, renderer)
    return renderer
}

const getTransform = (values: Values) => {
    const val = []

    if (values.x !== undefined || values.y !== undefined) {
        const { x = 0, y = 0 } = values
        val.push(`translate(${x}, ${y})`)
    }

    if (values.rotate !== undefined) {
        val.push(`rotate(${values.rotate})`)
    }

    if (values.scale !== undefined) {
        val.push(`scale(${values.scale})`)
    }

    if (values.scaleX !== undefined) {
        val.push(`scaleX(${values.scaleX})`)
    }

    if (values.scaleY !== undefined) {
        val.push(`scaleY(${values.scaleY})`)
    }

    if (values.skewX !== undefined) {
        val.push(`skewX(${values.skewX})`)
    }

    if (values.skewY !== undefined) {
        val.push(`skewY(${values.skewY})`)
    }

    if (!val.length) {
        return undefined
    }

    return val.join(' ')
}

export const setCssValue = (el: ElementCSSInlineStyle, value: any) => {
    Object.assign(el.style, value)
}
