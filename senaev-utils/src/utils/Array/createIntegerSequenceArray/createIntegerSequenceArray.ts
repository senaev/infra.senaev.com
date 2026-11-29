import { Integer } from '../../../types/Number/Integer';

export const createIntegerSequenceArray = (start: Integer, end: Integer): Integer[] => {
    return Array.from({ length: end - start + 1 }, (_, i) => {
        return start + i;
    });
};
