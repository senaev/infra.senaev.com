import {
    describe, expect, it,
} from 'vitest';

import { dailyMetricQualityColor } from './dailyMetricColor';

describe('dailyMetricQualityColor', () => {
    it('hits the palette colors at its 11 points', () => {
        const colors = [
            0,
            0.5,
            1,
        ].map((quality) => dailyMetricQualityColor(quality).background);

        expect(colors).toEqual([
            '#a50026',
            '#ffffbf',
            '#006837',
        ]);
    });

    it('blends between two palette colors', () => {
        const color = dailyMetricQualityColor(0.05).background;

        expect(color).not.toBe('#a50026');
        expect(color).not.toBe('#d73027');
        expect(color).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('clamps qualities out of 0..1', () => {
        const colors = [
            -1,
            2,
        ].map((quality) => dailyMetricQualityColor(quality).background);

        expect(colors).toEqual([
            '#a50026',
            '#006837',
        ]);
    });

    it('uses dark text on light colors and white text on dark ones', () => {
        const darkText = [
            0,
            0.5,
            1,
        ].map((quality) => dailyMetricQualityColor(quality).darkText);

        expect(darkText).toEqual([
            false,
            true,
            false,
        ]);
    });
});
