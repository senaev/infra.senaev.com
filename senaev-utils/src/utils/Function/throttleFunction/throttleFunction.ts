import { Subject, throttleTime } from 'rxjs';

import { Milliseconds } from '../../../types/Time/Milliseconds';

export function throttleFunction(func: VoidFunction, delay: Milliseconds): VoidFunction {
    const subject = new Subject();

    const throttleTimeResult = throttleTime(delay, undefined, {
        leading: true,
        trailing: true,
    });

    subject
        .pipe(throttleTimeResult)
        .subscribe(func);

    return () => {
        subject.next(undefined);
    };
}
