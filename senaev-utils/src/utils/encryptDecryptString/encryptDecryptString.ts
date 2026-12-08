import {
    base64url,
    EncryptJWT,
    jwtDecrypt,
} from 'jose';

export function encryptString({
    string,
    secret,
}: {
    string: string;
    secret: string;
}): Promise<string> {
    const jwt = new EncryptJWT({
        string,
    })
        .setProtectedHeader({
            alg: 'dir',
            enc: 'A128CBC-HS256',
        });
    const key = base64url.decode(secret);

    return jwt.encrypt(key);
}

export async function decryptString({
    string,
    secret,
}: {
    string: string;
    secret: string;
}): Promise<string> {
    const key = base64url.decode(secret);
    const { payload } = await jwtDecrypt(string, key);

    return payload.string as string;
}
