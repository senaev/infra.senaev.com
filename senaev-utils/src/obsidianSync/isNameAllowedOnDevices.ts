/** Android refuses to create a file or a folder with one of them. */
const FORBIDDEN_CHARACTERS = new Set('\\:*?"<>|\u007F');

function isForbiddenCharacter(character: string): boolean {
    // Everything before the space is a control character, such as a line break.
    return character < ' ' || FORBIDDEN_CHARACTERS.has(character);
}

/** Checks the name of one file or folder, not a path: some devices cannot save every name that a Mac can. */
export function isNameAllowedOnDevices(name: string): boolean {
    return !name.endsWith('.') && !name.endsWith(' ') && ![...name].some(isForbiddenCharacter);
}
