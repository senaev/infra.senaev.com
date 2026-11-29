import {
    describe,
    expect,
    test,
} from 'vitest';

import { getObjectEntries } from '../getObjectEntries/getObjectEntries';

import { mapObjectKeys } from './mapObjectKeys';

describe('mapObjectKeys', () => {
    test('empty object', () => {
        const mapObjectKeysResult = mapObjectKeys({}, () => {
            return '123321123';
        });

        expect(mapObjectKeysResult).to.eql({});
    });

    test('passing key and value params', () => {
        const initialObject = {
            1: 4,
            2: 5,
            3: 6,
        };

        const mapObjectKeysResult = mapObjectKeys(initialObject, (key, value) => {
            return `propertyName_${key}_${value}`;
        });

        expect(mapObjectKeysResult).to.eql({
            propertyName_1_4: 4,
            propertyName_2_5: 5,
            propertyName_3_6: 6,
        });
    });

    test('use last iterable value when keys are the same', () => {
        const initialObject = {
            1: 4,
            2: 5,
            3: 6,
        };

        const entries = getObjectEntries(initialObject);
        const lastIterableValue = entries[entries.length - 1]![1];

        const mapObjectKeysResult = mapObjectKeys(initialObject, () => {
            return 'propertyName';
        });

        expect(mapObjectKeysResult).to.eql({
            propertyName: lastIterableValue,
        });
    });
});
