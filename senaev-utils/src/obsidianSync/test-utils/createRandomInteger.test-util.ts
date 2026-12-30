/** The same numbers on every run. */
export function createRandomInteger(seed: number): (max: number) => number {
    let state = seed;

    return (max) => {
        state = ((state * 1_103_515_245) + 12_345) % 2_147_483_648;

        return Math.floor(state / 65_536) % max;
    };
}
