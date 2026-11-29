import {
    describe,
    expect,
    it,
} from 'vitest';

import { deleteUndefinedProperties } from './';

describe('deleteUndefinedProperties', () => {
    it('delete properties', () => {
        const object = {
            foo: '',
            bar: null,
            baz: undefined,
        };

        const deleteUndefinedPropertiesResult = deleteUndefinedProperties(object);

        expect(deleteUndefinedPropertiesResult).toStrictEqual({
            foo: '',
            bar: null,
        });
    });
});
