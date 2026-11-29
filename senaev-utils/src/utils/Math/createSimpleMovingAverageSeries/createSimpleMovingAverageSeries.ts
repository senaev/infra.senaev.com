import { PositiveInteger } from '../../../types/Number/PositiveInteger';
import { mean } from '../mean/mean';

export function createSimpleMovingAverageSeries({
    series,
    windowSize,
}: {
    series: number[];
    windowSize: PositiveInteger;
}): (number | undefined)[] {
    const movingAverageData: (number | undefined)[] = [];

    for (let i = 0; i < series.length; i++) {
        if (i < windowSize - 1) {
            movingAverageData.push(undefined);
        } else {
            const slice2 = series.slice(i - windowSize + 1, i + 1);
            const meanResult = mean(slice2);

            movingAverageData.push(meanResult);
        }
    }

    return movingAverageData;
}
