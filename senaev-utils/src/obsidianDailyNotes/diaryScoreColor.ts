/**
 * Colors of diary score values: a gradient through the 11 colors of the ColorBrewer RdYlGn palette,
 * from dark red for the worst value, through yellow, to dark green for the best. Between two colors
 * of the palette, the gradient blends in OKLab, so the steps look even and the middle is not muddy.
 */

type Rgb = [number, number, number];

type Lab = [number, number, number];

const PALETTE = [
    '#a50026',
    '#d73027',
    '#f46d43',
    '#fdae61',
    '#fee08b',
    '#ffffbf',
    '#d9ef8b',
    '#a6d96a',
    '#66bd63',
    '#1a9850',
    '#006837',
];

const GRADIENT: Lab[] = PALETTE.map((hex) => {
    const rgb = parseHex(hex);

    return toOklab(rgb);
});

/** Relative luminance where black and white text have the same contrast (WCAG). */
const EQUAL_CONTRAST_LUMINANCE = 0.179;

export type DiaryScoreColor = {
    /** `#rrggbb` */
    background: string;
    /** Whether the text on `background` should be dark rather than white. */
    darkText: boolean;
};

/**
 * Returns the color of a value of `quality` from 0 (worst) to 1 (best), see `diaryScoreValueQuality`.
 */
export function diaryScoreQualityColor(quality: number): DiaryScoreColor {
    const position = clamp(quality) * (GRADIENT.length - 1);
    const floor = Math.floor(position);
    const index = Math.min(floor, GRADIENT.length - 2);
    const mixed = mix(GRADIENT[index]!, GRADIENT[index + 1]!, position - index);
    const rgb = fromOklab(mixed);
    const luminance = relativeLuminance(rgb);

    return {
        background: formatHex(rgb),
        darkText: luminance > EQUAL_CONTRAST_LUMINANCE,
    };
}

function clamp(value: number): number {
    const atLeastZero = Math.max(0, value);

    return Math.min(1, atLeastZero);
}

function mix(from: Lab, to: Lab, share: number): Lab {
    return [
        from[0] + (to[0] - from[0]) * share,
        from[1] + (to[1] - from[1]) * share,
        from[2] + (to[2] - from[2]) * share,
    ];
}

function parseHex(hex: string): Rgb {
    const digits = hex.slice(1);
    const value = parseInt(digits, 16);

    return [
        (value >> 16) / 255,
        ((value >> 8) & 0xff) / 255,
        (value & 0xff) / 255,
    ];
}

function formatHex(rgb: Rgb): string {
    const channels = rgb.map((channel) => {
        const byte = Math.round(clamp(channel) * 255);

        return byte.toString(16).padStart(2, '0');
    });

    return `#${channels.join('')}`;
}

function toLinear(channel: number): number {
    if (channel <= 0.04045) {
        return channel / 12.92;
    }

    return ((channel + 0.055) / 1.055) ** 2.4;
}

function fromLinear(channel: number): number {
    if (channel <= 0.0031308) {
        return channel * 12.92;
    }

    return 1.055 * channel ** (1 / 2.4) - 0.055;
}

function relativeLuminance(rgb: Rgb): number {
    const [
        red,
        green,
        blue,
    ] = rgb.map(toLinear) as Rgb;

    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// sRGB <-> OKLab, matrices from https://bottosson.github.io/posts/oklab/

function toOklab(rgb: Rgb): Lab {
    const [
        red,
        green,
        blue,
    ] = rgb.map(toLinear) as Rgb;
    const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
    const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
    const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);

    return [
        0.2104542553 * long + 0.7936177850 * medium - 0.0040720468 * short,
        1.9779984951 * long - 2.4285922050 * medium + 0.4505937099 * short,
        0.0259040371 * long + 0.7827717662 * medium - 0.8086757660 * short,
    ];
}

function fromOklab(lab: Lab): Rgb {
    const [
        lightness,
        a,
        b,
    ] = lab;
    const long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const short = (lightness - 0.0894841775 * a - 1.2914855480 * b) ** 3;

    return [
        fromLinear(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short),
        fromLinear(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short),
        fromLinear(-0.0041960863 * long - 0.7034186147 * medium + 1.7076147010 * short),
    ];
}
