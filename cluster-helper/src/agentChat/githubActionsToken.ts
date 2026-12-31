import {
    createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey,
} from 'jose';
import { isString } from 'senaev-utils/src/utils/String/isString';

// https://docs.github.com/en/actions/reference/security/oidc
const GITHUB_ACTIONS_ISSUER = 'https://token.actions.githubusercontent.com';

export const REPOSITORY_OWNER = 'senaev';

export const githubActionsKeys: JWTVerifyGetKey = createRemoteJWKSet(new URL(`${GITHUB_ACTIONS_ISSUER}/.well-known/jwks`));

/**
 * The repository (`owner/name`) whose workflow got this token from GitHub. Throws for a token that
 * GitHub did not sign for this audience, or signed for a repository of another owner.
 */
export async function verifyGithubActionsToken({
    token, audience, keys,
}: {
    token: string;
    audience: string;
    keys: JWTVerifyGetKey;
}): Promise<string> {
    const { payload } = await jwtVerify(token, keys, {
        issuer: GITHUB_ACTIONS_ISSUER,
        audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp'],
    });
    const { repository, repository_owner: owner } = payload;

    if (!isString(repository) || owner !== REPOSITORY_OWNER) {
        throw new Error('The token is not from a repository of the owner');
    }

    return repository;
}
