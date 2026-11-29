import {
    describe,
    expect,
    it,
} from 'vitest';

import { generateHexString } from '../../String';

import { mapObjectKeys } from './';

describe('mapObjectKeys', () => {
    it('empty object', () => {
        const mapObjectKeysResult = mapObjectKeys({}, () => {
            return generateHexString(64);
        });

        expect(mapObjectKeysResult).toEqual({});
    });
    it('passing key and value params', () => {
        const initialObject = {
            1: 4,
            2: 5,
            3: 6,
        };

        const mapObjectKeysResult = mapObjectKeys(initialObject, (key, value) => {
            return `propertyName_${key}_${value}`;
        });

        expect(mapObjectKeysResult).toEqual({
            propertyName_1_4: 4,
            propertyName_2_5: 5,
            propertyName_3_6: 6,
        });
    });

    it('use last iterable value when keys are the same', () => {
        const initialObject = {
            1: 4,
            2: 5,
            3: 6,
        };

        const entries = Object.entries(initialObject);

        const lastIterableValue = entries[entries.length - 1]![1];

        const mapObjectKeysResult = mapObjectKeys(initialObject, () => {
            return 'propertyName';
        });

        expect(mapObjectKeysResult).toEqual({
            propertyName: lastIterableValue,
        });
    });
});
