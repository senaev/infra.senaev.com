/** Android refuses to create a file or a folder with one of them. */
const FORBIDDEN_CHARACTERS = new Set('\\:*?"<>|\u007F');

function isForbiddenCharacter(character: string): boolean {
    // Everything before the space is a control character, such as a line break.
    return character < ' ' || FORBIDDEN_CHARACTERS.has(character);
}

/** Checks the name of one file or folder, not a path. */
export function isNameAllowedOnAndroid(name: string): boolean {
    return ![...name].some(isForbiddenCharacter);
}

/** Like `isNameAllowedOnAndroid`, also without what only Windows forbids. */
export function isNameAllowedOnDevices(name: string): boolean {
    return !name.endsWith('.') && !name.endsWith(' ') && isNameAllowedOnAndroid(name);
}
